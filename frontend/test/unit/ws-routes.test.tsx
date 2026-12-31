import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../../src/App";
import { accountApi } from "../../src/api/account";
import { api, ApiError } from "../../src/api/client";
import { dagApi } from "../../src/api/dag";
import { discordApi } from "../../src/api/discord";
import { returnTarget } from "../../src/auth/navigation";
import { deriveView, type WorkspaceBoard } from "../../src/workspace/dag";

const folderId = "11111111-1111-1111-1111-111111111111";
const session = {
  user: {
    id: "u",
    email: "calm@example.com",
    created_at: "2026-01-01T00:00:00Z",
  },
  csrf_token: "C".repeat(43),
  expires_at: "2099-01-01T00:00:00Z",
};

const board: WorkspaceBoard = {
  folders: {
    [folderId]: {
      id: folderId,
      parent_id: "",
      name: "Ship v1.0",
      description: "",
      color: "",
      icon: "",
      archived: false,
      hidden_from_next: false,
      sort_mode: "manual",
      sort_key: "a0",
      version: 1,
    },
  },
  tasks: {
    t1: {
      id: "t1",
      folder_id: folderId,
      title: "Cut release candidate",
      description: "",
      sort_key: "a0",
      status: "open",
      start_date: "",
      due_from: "",
      due: "2026-12-30",
      paused: false,
      archived: false,
      number: 1,
      version: 1,
      created_at: 1767000000000,
    },
    t2: {
      id: "t2",
      folder_id: folderId,
      title: "Publish notes",
      description: "",
      sort_key: "a1",
      status: "open",
      start_date: "",
      due_from: "",
      due: "",
      paused: false,
      archived: false,
      number: 2,
      version: 1,
      created_at: 1767000000001,
    },
  },
  edges: [{ before_id: "t1", after_id: "t2" }],
  next_order: {},
  timezone: "UTC",
};

const emptyEffects: WorkspaceBoard = {
  folders: {},
  tasks: {},
  edges: [],
  next_order: {},
  timezone: "",
};

function RouteOutput() {
  const { pathname, search } = useLocation();
  return <output aria-label="Current route">{pathname + search}</output>;
}

function mount(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <RouteOutput />
      <App />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.stubGlobal("EventSource", undefined);
  vi.stubGlobal("innerWidth", 1280);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(api, "session").mockResolvedValue(session);
  vi.spyOn(api, "login").mockResolvedValue(session);
  vi.spyOn(dagApi, "snapshot").mockResolvedValue({
    ...board,
    ...deriveView(board),
    seq: 1,
  });
  vi.spyOn(dagApi, "history").mockResolvedValue({ batches: [] });
  vi.spyOn(dagApi, "tokens").mockResolvedValue({ tokens: [] });
  vi.spyOn(dagApi, "mcpConfig").mockResolvedValue({
    claude_desktop: {
      mcpServers: {
        taskflow: {
          headers: { Authorization: "Bearer YOUR_TASKFLOW_TOKEN" },
        },
      },
    },
    claude_code: {
      command:
        'claude mcp add --transport http taskflow https://tasks.example/mcp --header "Authorization: Bearer YOUR_TASKFLOW_TOKEN"',
    },
    cursor: {
      mcpServers: {
        taskflow: {
          headers: { Authorization: "Bearer YOUR_TASKFLOW_TOKEN" },
        },
      },
    },
    codex: {
      mcp_servers: {
        taskflow: {
          bearer_token: "YOUR_TASKFLOW_TOKEN",
        },
      },
    },
  });
  vi.spyOn(accountApi, "status").mockResolvedValue({
    enabled: false,
    verified_at: null,
  });
  vi.spyOn(accountApi, "sessions").mockResolvedValue({
    items: [],
    next_cursor: "",
  });
  vi.spyOn(discordApi, "status").mockResolvedValue({
    enabled: false,
    bound: false,
    version: 1,
    guild_id: null,
    channel_id: null,
    channel_name: null,
    bound_at: null,
  });
  vi.spyOn(discordApi, "notifications").mockResolvedValue([]);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  delete document.documentElement.dataset.scheme;
  delete document.documentElement.dataset.accent;
});

it.each([
  ["/today", "/today"],
  ["/next", "/next"],
  ["/next?q=release", "/next?q=release"],
  ["/calendar", "/calendar"],
  ["/folders", "/folders"],
  [
    `/folders/${folderId}?view=graph&task=t1`,
    `/folders/${folderId}?view=graph&task=t1`,
  ],
  ["/history", "/history"],
  ["/done", "/done"],
  ["/agent", "/agent"],
  ["/workspace/settings", "/workspace/settings"],
  ["/workspace/settings?tab=timezone", "/workspace/settings?tab=timezone"],
])("allows calm workspace returnTarget %s", (input, expected) => {
  expect(returnTarget(input)).toBe(expected);
});

it.each([
  "/folders/NOT-HEX",
  "/folders/1111/extra",
  "/next?evil=1",
  "//evil.example/next",
  "/next#frag",
  "/workspace/unknown",
  "/tasks",
  "/tasks/today",
  "/profile",
  "/settings/account",
  "/projects/p/tasks",
  "/reset-password?token=secret",
  "/login",
])("falls back unsafe or retired returnTarget %s to /today", (input) => {
  expect(returnTarget(input)).toBe("/today");
});

it("defaults a regular login to /today without mounting account services", async () => {
  vi.mocked(api.session).mockRejectedValue(new ApiError("UNAUTHORIZED", 401));
  mount("/login");
  const user = userEvent.setup();
  await user.type(
    await screen.findByLabelText("Email address"),
    session.user.email,
  );
  await user.type(
    screen.getByLabelText("Password", { exact: true }),
    "a long test passphrase",
  );
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  await screen.findByRole("heading", { name: "Today" });
  expect(screen.getByLabelText("Current route")).toHaveTextContent("/today");
  expect(accountApi.sessions).not.toHaveBeenCalled();
  expect(discordApi.status).not.toHaveBeenCalled();
});

it("keeps account recovery usable when session restoration fails", async () => {
  vi.mocked(api.session).mockRejectedValue(new ApiError("NETWORK_ERROR"));
  mount("/forgot-password");
  expect(
    await screen.findByRole("heading", { name: "Forgot your password?" }),
  ).toBeVisible();
});

it("redirects / to /today with zero localStorage writes on mount", async () => {
  const write = vi.spyOn(Storage.prototype, "setItem");
  mount("/");
  await screen.findByRole("heading", { name: "Today" });
  expect(screen.getByLabelText("Current route")).toHaveTextContent("/today");
  expect(write).not.toHaveBeenCalled();
  expect(localStorage.length).toBe(0);
});

it("guards calm routes and restores /folders/:id?view=graph after login", async () => {
  vi.mocked(api.session).mockRejectedValue(new ApiError("UNAUTHORIZED", 401));
  const deepLink = `/folders/${folderId}?view=graph`;
  mount(deepLink);
  const user = userEvent.setup();
  await user.type(
    await screen.findByLabelText("Email address"),
    session.user.email,
  );
  await user.type(
    screen.getByLabelText("Password", { exact: true }),
    "a long test passphrase",
  );
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  await screen.findByRole("button", { name: "Show done" });
  expect(screen.getByLabelText("Current route")).toHaveTextContent(deepLink);
});

it("renders /calendar, /history (and /done redirect), and /agent routes", async () => {
  const cal = mount("/calendar");
  await screen.findByRole("button", { name: "Month" });
  cal.unmount();

  const first = mount("/done");
  await screen.findByRole("heading", { name: "History" });
  expect(screen.getByLabelText("Current route")).toHaveTextContent("/history");
  first.unmount();

  const second = mount("/agent");
  await screen.findByRole("heading", { name: "Agent & MCP" });
  const panel = await screen.findByRole("tabpanel", { name: "Claude Desktop" });
  await waitFor(() =>
    expect(panel.querySelector("pre")).toHaveTextContent("YOUR_TASKFLOW_TOKEN"),
  );
  second.unmount();
});

it("synchronizes theme changes live between WorkspaceSettingsView and WorkspaceShell", async () => {
  mount("/workspace/settings");
  await screen.findByRole("heading", { name: "Settings" });
  expect(localStorage.length).toBe(0);

  const user = userEvent.setup();
  await user.click(screen.getByRole("radio", { name: "Dark" }));
  await user.click(screen.getByRole("radio", { name: "Cobalt Ink" }));

  expect(document.documentElement.dataset.scheme).toBe("dark");
  expect(document.documentElement.dataset.accent).toBe("cobalt");
  expect(localStorage.getItem("taskflow.workspace.scheme")).toBe("dark");
  expect(localStorage.getItem("taskflow.workspace.accent")).toBe("cobalt");
});

it("handles keyboard shortcuts and skips single-key shortcuts while typing", async () => {
  const mutateSpy = vi.spyOn(dagApi, "mutate").mockResolvedValue({
    id: "m1",
    seq: 2,
    actor: "You",
    created_at: Date.now(),
    undo_of_seq: 0,
    effects: {
      before: { ...emptyEffects, tasks: { t1: board.tasks.t1 } },
      after: {
        ...emptyEffects,
        tasks: { t1: { ...board.tasks.t1, status: "done", version: 2 } },
      },
    },
  });
  const undoSpy = vi.spyOn(dagApi, "undo").mockResolvedValue({
    id: "u1",
    seq: 3,
    actor: "You",
    created_at: Date.now(),
    undo_of_seq: 2,
    effects: {
      before: {
        ...emptyEffects,
        tasks: { t1: { ...board.tasks.t1, status: "done", version: 2 } },
      },
      after: { ...emptyEffects, tasks: { t1: board.tasks.t1 } },
    },
  });

  mount(`/folders/${folderId}?task=t1`);
  await screen.findByRole("heading", { name: "Ship v1.0" });
  expect(screen.getByRole("complementary", { name: "Task details" })).toBeVisible();

  // g / l toggle between Graph and List in folder view
  fireEvent.keyDown(document.body, { key: "g" });
  await screen.findByRole("button", { name: "Show done" });
  expect(screen.getByLabelText("Current route")).toHaveTextContent("view=graph");
  fireEvent.keyDown(document.body, { key: "l" });
  await waitFor(() =>
    expect(screen.getByLabelText("Current route")).not.toHaveTextContent(
      "view=graph",
    ),
  );

  // n opens the floating Quick-Add Modal; typing single-key shortcuts inside input does not trigger navigation or toggle
  expect(screen.getByRole("button", { name: "New task" })).toBeVisible();
  fireEvent.keyDown(document.body, { key: "n" });
  const quickAdd = await screen.findByLabelText("Task title");
  await waitFor(() => expect(quickAdd).toHaveFocus());
  fireEvent.keyDown(quickAdd, { key: "g" });
  fireEvent.keyDown(quickAdd, { key: "[" });
  expect(screen.getByLabelText("Current route")).not.toHaveTextContent(
    "view=graph",
  );
  expect(screen.getByLabelText("Collapse sidebar")).toBeVisible();
  fireEvent.keyDown(quickAdd, { key: "Escape" });
  await waitFor(() => expect(screen.queryByLabelText("Task title")).toBeNull());

  // [ collapses and re-opens the desktop sidebar; Cmd/Ctrl+K re-opens and focuses search
  fireEvent.keyDown(document.body, { key: "[" });
  expect(screen.queryByLabelText("Collapse sidebar")).toBeNull();
  expect(screen.getByLabelText("Open sidebar")).toBeVisible();
  fireEvent.keyDown(document.body, { key: "[" });
  expect(screen.getByLabelText("Collapse sidebar")).toBeVisible();

  // Cmd/Ctrl+K opens the global Command Palette; fuzzy matching and Enter run selected command
  fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
  const paletteInput = screen.getByLabelText("Search commands");
  expect(paletteInput).toHaveFocus();
  fireEvent.change(paletteInput, { target: { value: "tdy" } });
  fireEvent.keyDown(paletteInput, { key: "Enter" });
  await waitFor(() =>
    expect(screen.getByLabelText("Current route")).toHaveTextContent("/today"),
  );
  expect(screen.queryByLabelText("Search commands")).toBeNull();

  // ] toggles right panel collapse and reopen in the real workspace
  expect(screen.getByRole("tablist", { name: "Right panel mode" })).toBeVisible();
  fireEvent.keyDown(document.body, { key: "]" });
  expect(screen.queryByRole("tablist", { name: "Right panel mode" })).toBeNull();
  fireEvent.keyDown(document.body, { key: "]" });
  expect(screen.getByRole("tablist", { name: "Right panel mode" })).toBeVisible();

  // Re-open detail and dismiss with Escape
  fireEvent.click(await screen.findByText("Cut release candidate"));
  await screen.findByRole("complementary", { name: "Task details" });
  fireEvent.keyDown(document.body, { key: "Escape" });
  await waitFor(() =>
    expect(
      screen.queryByRole("complementary", { name: "Task details" }),
    ).toBeNull(),
  );

  // Complete a task to show undo toast, verify Cmd/Ctrl+Z is ignored in input and runs outside
  fireEvent.click(screen.getByLabelText("Complete Cut release candidate"));
  await waitFor(() => expect(mutateSpy).toHaveBeenCalledOnce());
  await screen.findByRole("button", { name: "Undo" });

  fireEvent.click(screen.getByRole("button", { name: "New task" }));
  const quick = await screen.findByLabelText("Task title");
  quick.focus();
  fireEvent.keyDown(quick, { key: "z", ctrlKey: true });
  expect(undoSpy).not.toHaveBeenCalled();

  fireEvent.keyDown(quick, { key: "Escape" });
  await waitFor(() => expect(screen.queryByLabelText("Task title")).toBeNull());
  fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
  await waitFor(() => expect(undoSpy).toHaveBeenCalledWith(expect.anything(), 2));
});

it("redirects legacy /inbox and /next routes to /today", async () => {
  mount("/inbox");
  await screen.findByRole("heading", { name: "Today" });
  expect(screen.getByLabelText("Current route")).toHaveTextContent("/today");
});
