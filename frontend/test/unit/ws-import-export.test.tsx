import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { accountApi } from "../../src/api/account";
import type { Operation } from "../../src/api/dag";
import { notificationsApi } from "../../src/api/notifications";
import type { WorkspaceBoard } from "../../src/workspace/dag";
import {
  exportWorkspaceJSON,
  parseImport,
  parseTaskFlowImport,
  parseTodoistImport,
} from "../../src/workspace/importExport";
import { WorkspaceProvider } from "../../src/workspace/store";
import { useWorkspaceTheme } from "../../src/workspace/theme";
import { WorkspaceSettingsView } from "../../src/workspace/WorkspaceSettingsView";

const mockAuth = {
  authorize: (fn: CallableFunction) => fn({ csrfToken: "test" }),
  user: {
    id: "u-test",
    email: "user@example.com",
    created_at: "2026-01-01T00:00:00Z",
  },
  busy: false,
  error: "",
  refresh: vi.fn(),
  logout: vi.fn(),
  endSession: vi.fn(),
};

vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => mockAuth,
}));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  mockAuth.refresh.mockReset();
  mockAuth.logout.mockReset();
  mockAuth.endSession.mockReset();
});

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const empty: WorkspaceBoard = {
  folders: {},
  tasks: {},
  edges: [],
  next_order: {},
  timezone: "UTC",
};
const folder = (id: string, name: string, parent_id = "") => ({
  id,
  name,
  parent_id,
  color: "",
  icon: "",
  description: "",
  sort_mode: "manual" as const,
  sort_key: "a0",
  archived: false,
  hidden_from_next: false,
  pinned: false,
  version: 1,
});
const task = (id: string, title: string, folder_id = "") => ({
  id,
  title,
  folder_id,
  description: "",
  sort_key: "a0",
  status: "open" as const,
  start_date: "",
  due_from: "",
  due: "",
  paused: false,
  archived: false,
  number: 1,
  created_at: 1,
  version: 1,
});
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const tasksOf = (ops: Operation[]) =>
  ops.flatMap((op) => (op.type === "create_task" ? [op.task] : []));
const foldersOf = (ops: Operation[]) =>
  ops.flatMap((op) => (op.type === "create_folder" ? [op.folder] : []));
// Server-owned fields are assigned on create and never imported.
const portable = (row: object) =>
  Object.fromEntries(
    Object.entries(row).filter(
      ([k]) => !["version", "number", "created_at"].includes(k),
    ),
  );

const csv = [
  "\uFEFFTYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE,DATE_LANG,TIMEZONE",
  'task,"Write docs, then review","Line one',
  'with ""quotes""",4,1,,,2026-03-01,en,UTC',
  ",,,,,,,,,",
  "section,Launch,,,,,,,,",
  "task,Announce,,1,1,,,every day,en,UTC",
  "note,Ignored note,,,,,,,,",
  "task,Ship,,1,1,,,2026-02-30 09:00,en,UTC",
].join("\r\n");

it("parses Todoist CSV with quoted fields into deterministic create ops", () => {
  const ops = parseTodoistImport(csv, empty);
  const [root, section] = foldersOf(ops);
  expect(root).toMatchObject({ name: "Todoist import", parent_id: "" });
  expect(section).toMatchObject({ name: "Launch", parent_id: root.id });
  const tasks = tasksOf(ops);
  expect(tasks.map((t) => [t.title, t.folder_id, t.due])).toEqual([
    ["Write docs, then review", root.id, "2026-03-01"],
    ["Announce", section.id, ""],
    ["Ship", section.id, ""],
  ]);
  expect(tasks[0].description).toBe('Line one\r\nwith "quotes"');
  expect([...foldersOf(ops), ...tasks].every((r) => uuid.test(r.id))).toBe(
    true,
  );
  expect(tasks[1].sort_key! < tasks[2].sort_key!).toBe(true);
  expect(parseTodoistImport(csv, empty)).toEqual(ops);
});

it("keeps sibling folder names unique and skips rows already imported", () => {
  const board = {
    ...empty,
    folders: { [id(1)]: folder(id(1), "Todoist import") },
  };
  const [root] = foldersOf(parseTodoistImport(csv, board));
  expect(root.name).toBe("Todoist import (2)");
  const imported = structuredClone(empty);
  for (const op of parseTodoistImport(csv, empty))
    if (op.type === "create_task")
      imported.tasks[op.task.id] = task(op.task.id, op.task.title);
    else if (op.type === "create_folder")
      imported.folders[op.folder.id] = folder(op.folder.id, op.folder.name);
  expect(() => parseTodoistImport(csv, imported)).toThrow(
    "Nothing new to import.",
  );
});

it("parses Todoist JSON projects, sections, and completed items", () => {
  const raw = JSON.stringify({
    projects: [
      { id: "p1", name: "Work" },
      { id: "p2", name: "Q/A", parent_id: "p1" },
    ],
    sections: [{ id: "s1", name: "Backlog", project_id: "p2" }],
    items: [
      { id: 1, content: "Plan", project_id: "p1", due: { date: "2026-04-02" } },
      {
        id: 2,
        content: "Test",
        project_id: "p2",
        section_id: "s1",
        checked: true,
      },
      { id: 3, content: "Loose", due: { datetime: "2026-04-03T10:30:00Z" } },
      { id: 4, content: "   " },
    ],
  });
  const ops = parseImport(raw, empty);
  const folders = foldersOf(ops);
  expect(folders.map((f) => f.name)).toEqual([
    "Work",
    "Q-A",
    "Backlog",
    "Todoist import",
  ]);
  expect(folders[1].parent_id).toBe(folders[0].id);
  expect(folders[2].parent_id).toBe(folders[1].id);
  expect(
    tasksOf(ops).map((t) => [t.title, t.folder_id, t.due, t.status]),
  ).toEqual([
    ["Plan", folders[0].id, "2026-04-02", "open"],
    ["Test", folders[2].id, "", "done"],
    ["Loose", folders[3].id, "2026-04-03T10:30", "open"],
  ]);
});

it.each([
  ["", "The import is empty."],
  ["{not json", "The JSON file is malformed."],
  ["{}", "No Todoist tasks found."],
  ["name,notes\nA,B", "Expected a Todoist CSV with TYPE and CONTENT columns."],
  ['TYPE,CONTENT\ntask,"open', "The CSV file has an unclosed quote."],
  [
    '{"version":1,"tasks":{"x":{"id":"x","title":"Bad"}}}',
    "invalid references",
  ],
])("rejects invalid import %j", (raw, error) => {
  expect(() => parseImport(raw, empty)).toThrow(error);
});

it("round-trips a TaskFlow export into equivalent operations", () => {
  const board: WorkspaceBoard = {
    timezone: "Europe/Berlin",
    folders: {
      [id(2)]: { ...folder(id(2), "Child", id(1)), sort_key: "a1" },
      [id(1)]: folder(id(1), "Parent"),
    },
    tasks: {
      [id(3)]: { ...task(id(3), "First", id(2)), due: "2026-05-01T09:00" },
      [id(4)]: {
        ...task(id(4), "Second", id(2)),
        status: "done",
        sort_key: "a1",
      },
    },
    edges: [{ before_id: id(3), after_id: id(4) }],
    next_order: { [id(3)]: "a5" },
  };
  const json = exportWorkspaceJSON(board, new Date("2026-06-01T00:00:00Z"));
  expect(JSON.parse(json)).toMatchObject({
    version: 1,
    exported_at: "2026-06-01T00:00:00.000Z",
    timezone: "Europe/Berlin",
    edges: board.edges,
    next_order: board.next_order,
  });
  const ops = parseTaskFlowImport(json, empty);
  expect(ops.map((op) => op.type)).toEqual([
    "create_folder",
    "create_folder",
    "create_task",
    "create_task",
    "add_dependency",
    "set_next_order",
  ]);
  const folders = foldersOf(ops);
  expect(folders.map((f) => f.id)).toEqual([id(1), id(2)]);
  for (const f of folders) expect(f).toEqual(portable(board.folders[f.id]));
  for (const t of tasksOf(ops)) expect(t).toEqual(portable(board.tasks[t.id]));
  expect(parseImport(json, empty)).toEqual(ops);
  expect(() => parseTaskFlowImport(json, board)).toThrow(
    "Nothing new to import.",
  );
});

function View() {
  return <WorkspaceSettingsView theme={useWorkspaceTheme()} />;
}
function mount(board = empty, initialEntry = "/workspace/settings") {
  vi.stubGlobal("EventSource", undefined);
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ ...board, seq: 1 }));
  vi.stubGlobal("fetch", fetch);
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <WorkspaceProvider>
        <View />
      </WorkspaceProvider>
    </MemoryRouter>,
  );
  return fetch;
}
// Batches without a timezone change carry an empty zone.
const unchanged = { ...empty, timezone: "" };
const sent = (fetch: ReturnType<typeof vi.fn>, call: number) =>
  JSON.parse(fetch.mock.calls[call][1].body);

it("switches theme live without storing defaults or linking to legacy settings", async () => {
  const write = vi.spyOn(Storage.prototype, "setItem");
  mount();
  const nav = screen.getByRole("navigation", { name: "Settings sections" });
  expect(
    await screen.findByRole("radio", { name: "Dark" }),
  ).toBeVisible();
  expect(write).not.toHaveBeenCalled();
  expect(localStorage.length).toBe(0);
  expect(
    screen.queryByRole("link", { name: /Account settings/ }),
  ).toBeNull();
  expect(document.querySelector('a[href="/settings/account"]')).toBeNull();
  expect(within(nav).getByRole("button", { name: "Appearance" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
  fireEvent.click(screen.getByRole("radio", { name: "Nordic Paper" }));
  expect(document.documentElement.dataset).toMatchObject({
    scheme: "dark",
    accent: "nordic",
  });
  expect(screen.getByRole("radio", { name: "Dark" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  expect(screen.getByRole("radio", { name: "Nordic Paper" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  expect(localStorage.getItem("taskflow.workspace.scheme")).toBe("dark");
  expect(localStorage.getItem("taskflow.workspace.accent")).toBe("nordic");
});

it("commits timezone, omits example plan from Data, imports, and exports", async () => {
  const fetch = mount();
  const nav = screen.getByRole("navigation", { name: "Settings sections" });

  fireEvent.click(within(nav).getByRole("button", { name: "Date & Timezone" }));
  const zone = await screen.findByRole("combobox", { name: "Timezone" });
  await waitFor(() => expect(zone).toHaveValue("UTC"));
  fetch.mockResolvedValueOnce(
    Response.json({
      seq: 2,
      actor: "",
      effects: { before: empty, after: { ...empty, timezone: "Asia/Tokyo" } },
    }),
  );
  fireEvent.change(zone, { target: { value: "Asia/Tokyo" } });
  expect(await screen.findByText("Timezone set to Asia/Tokyo.")).toBeVisible();
  expect(zone).toHaveValue("Asia/Tokyo");
  expect(fetch.mock.calls[1][0]).toBe("/api/v1/mutations");
  expect(sent(fetch, 1).ops).toEqual([
    { type: "set_timezone", timezone: "Asia/Tokyo" },
  ]);

  fireEvent.click(within(nav).getByRole("button", { name: "Import & Export" }));
  expect(screen.queryByText('Load "Ship v1.0" example plan')).toBeNull();

  fireEvent.change(screen.getByLabelText("Import data"), {
    target: { value: "nonsense" },
  });
  fireEvent.click(screen.getByText("Import from Todoist / JSON"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "TYPE and CONTENT",
  );
  expect(fetch).toHaveBeenCalledTimes(2);

  fetch.mockResolvedValueOnce(
    Response.json({
      seq: 3,
      actor: "",
      effects: { before: unchanged, after: unchanged },
    }),
  );
  fireEvent.change(screen.getByLabelText("Import data"), {
    target: { value: csv },
  });
  fireEvent.click(screen.getByText("Import from Todoist / JSON"));
  expect(await screen.findByText("Imported 3 tasks.")).toBeVisible();
  expect(sent(fetch, 2).ops).toHaveLength(5);
  expect(screen.getByLabelText("Import data")).toHaveValue("");

  const blob = vi.fn<(file: Blob) => string>(() => "blob:export");
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = blob;
      static revokeObjectURL = vi.fn();
    },
  );
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
  fireEvent.click(screen.getByText("Export workspace JSON"));
  expect(click).toHaveBeenCalledOnce();
  expect(JSON.parse(await blob.mock.calls[0][0].text())).toMatchObject({
    version: 1,
    timezone: "Asia/Tokyo",
  });
});

it("deep-links directly to ?tab=timezone", async () => {
  mount(empty, "/workspace/settings?tab=timezone");
  expect(
    await screen.findByRole("combobox", { name: "Timezone" }),
  ).toHaveValue("UTC");
  expect(
    screen.getByRole("heading", { name: "Date & Timezone", level: 2 }),
  ).toBeVisible();
});

it("renders Account tab with verification status, copy ID, refresh, and sign out", async () => {
  vi.spyOn(accountApi, "status").mockResolvedValue({
    enabled: true,
    verified_at: null,
  });
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });

  mount();
  const nav = screen.getByRole("navigation", { name: "Settings sections" });
  fireEvent.click(within(nav).getByRole("button", { name: "Profile" }));

  expect(await screen.findByText("user@example.com")).toBeVisible();
  expect(await screen.findByText("Not verified")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Copy account ID" }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith("u-test"));
  expect(await screen.findByText("Account ID copied")).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Refresh profile" }));
  expect(mockAuth.refresh).toHaveBeenCalledOnce();

  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(mockAuth.logout).toHaveBeenCalledOnce();
});

it("renders Security & sessions tab, opens Change password dialog, and revokes a session", async () => {
  vi.spyOn(accountApi, "sessions").mockResolvedValue({
    items: [
      {
        id: "s-cur",
        credential_kind: "browser",
        current: true,
        created_at: "2026-01-01T10:00:00Z",
        expires_at: "2026-02-01T10:00:00Z",
      },
      {
        id: "s-other",
        credential_kind: "browser",
        current: false,
        created_at: "2026-01-02T10:00:00Z",
        expires_at: "2026-02-02T10:00:00Z",
      },
    ],
    next_cursor: "",
  });
  const revokeSpy = vi.spyOn(accountApi, "revoke").mockResolvedValue(undefined);

  mount();
  const nav = screen.getByRole("navigation", { name: "Settings sections" });
  fireEvent.click(
    within(nav).getByRole("button", { name: "Security" }),
  );

  expect(await screen.findByText("This browser")).toBeVisible();
  expect(screen.getByText("Current session")).toBeVisible();
  expect(screen.getByText("Browser session")).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Change password" }));
  const pwDialog = await screen.findByRole("dialog", {
    name: "Change password",
  });
  expect(pwDialog).toBeVisible();
  fireEvent.click(within(pwDialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Change password" }),
    ).toBeNull(),
  );

  const otherRow = screen.getByText("Browser session").closest("li")!;
  fireEvent.click(within(otherRow).getByRole("button", { name: /End session/ }));
  const confirmDialog = await screen.findByRole("dialog", {
    name: "Sign out this session?",
  });
  fireEvent.click(
    within(confirmDialog).getByRole("button", { name: "Confirm sign out" }),
  );
  await waitFor(() =>
    expect(revokeSpy).toHaveBeenCalledWith(expect.anything(), "s-other", expect.any(AbortSignal)),
  );
  expect(await screen.findByText("Session signed out.")).toBeVisible();
});

it("renders Plugins tab with Discord and Telegram bindings, one-time code, and history", async () => {
  vi.spyOn(notificationsApi.discord, "status").mockResolvedValue({
    enabled: true,
    bound: false,
    version: 1,
    guild_id: null,
    channel_id: null,
    channel_name: null,
    bound_at: null,
    channel_enabled: true,
    pending_count: 0,
    cooldown_until: null,
    last_error: "",
  });
  vi.spyOn(notificationsApi.telegram, "status").mockResolvedValue({
    enabled: true,
    bound: false,
    version: 1,
    chat_id: null,
    username: null,
    first_name: null,
    bound_at: null,
    channel_enabled: true,
    pending_count: 0,
    cooldown_until: null,
    last_error: "",
  });
  vi.spyOn(notificationsApi.discord, "issue").mockResolvedValue({
    code: "ABC-123",
    expires_at: new Date(Date.now() + 300_000).toISOString(),
  });
  const historySpy = vi
    .spyOn(notificationsApi, "history")
    .mockResolvedValue([]);
  vi.spyOn(notificationsApi, "getPreferences").mockResolvedValue({
    prefs_version: 1,
    notifications: {
      default_lead_minutes: 15,
      priority_filter: "all",
      skip_blocked: true,
      quiet_hours: {
        enabled: false,
        start: "23:00",
        end: "08:00",
        policy: "defer",
      },
      morning_digest: {
        enabled: false,
        time: "08:30",
        channels: ["discord"],
      },
    },
  });

  mount();
  const nav = screen.getByRole("navigation", { name: "Settings sections" });
  fireEvent.click(within(nav).getByRole("button", { name: "Notifications" }));

  expect(await screen.findByRole("heading", { name: "Discord" })).toBeVisible();
  expect(await screen.findByRole("heading", { name: "Telegram" })).toBeVisible();
  expect(await screen.findAllByText("Not connected")).toHaveLength(2);

  fireEvent.click(screen.getByRole("button", { name: "Connect Discord" }));
  expect(
    await screen.findByText("/taskflow bind code:ABC-123"),
  ).toBeVisible();

  await waitFor(() => expect(historySpy).toHaveBeenCalledOnce());
  expect(await screen.findByText("No reminders sent yet.")).toBeVisible();
});
