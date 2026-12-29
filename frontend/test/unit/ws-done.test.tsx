import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DoneView } from "../../src/workspace/DoneView";
import { WorkspaceProvider } from "../../src/workspace/store";

vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({
    authorize: (fn: CallableFunction) => fn({ csrfToken: "test" }),
  }),
}));

const folderA = "11111111-1111-1111-1111-111111111111";
const folderB = "22222222-2222-2222-2222-222222222222";

function makeBoard() {
  const now = Date.UTC(2026, 11, 28, 12, 0, 0);
  const day = (offset: number, hour = 10) =>
    now + offset * 86400000 - (12 - hour) * 3600000;
  return {
    timezone: "UTC",
    seq: 10,
    folders: {
      [folderA]: {
        id: folderA,
        parent_id: "",
        name: "Ship v1.0",
        color: "",
        icon: "",
        description: "",
        sort_mode: "manual",
        sort_key: "a0",
        archived: false,
        hidden_from_next: false,
        version: 1,
      },
      [folderB]: {
        id: folderB,
        parent_id: "",
        name: "Personal",
        color: "",
        icon: "",
        description: "",
        sort_mode: "manual",
        sort_key: "a1",
        archived: false,
        hidden_from_next: false,
        version: 1,
      },
    },
    tasks: {
      t1: {
        id: "t1",
        folder_id: folderA,
        title: "Self-host Inter fonts",
        description: "",
        sort_key: "a0",
        status: "done",
        start_date: "",
        due_from: "",
        due: "",
        paused: false,
        archived: false,
        number: 1,
        created_at: day(-2),
        completed_at: day(0, 11),
        version: 2,
      },
      t2: {
        id: "t2",
        folder_id: folderB,
        title: "Book dentist",
        description: "",
        sort_key: "a0",
        status: "done",
        start_date: "",
        due_from: "",
        due: "",
        paused: false,
        archived: false,
        number: 2,
        created_at: day(-3),
        completed_at: day(-1, 9),
        version: 2,
      },
      t3: {
        id: "t3",
        folder_id: folderA,
        title: "Finalize OpenAPI contract",
        description: "",
        sort_key: "a1",
        status: "done",
        start_date: "",
        due_from: "",
        due: "",
        paused: false,
        archived: false,
        number: 3,
        created_at: day(-10),
        completed_at: day(-5, 14),
        version: 2,
      },
      t4: {
        id: "t4",
        folder_id: folderA,
        title: "Archive old mockups",
        description: "",
        sort_key: "a2",
        status: "done",
        start_date: "",
        due_from: "",
        due: "",
        paused: false,
        archived: false,
        number: 4,
        created_at: Date.UTC(2026, 10, 10),
        completed_at: Date.UTC(2026, 10, 15, 16),
        version: 2,
      },
      t5: {
        id: "t5",
        folder_id: folderB,
        title: "Legacy CSV adapter",
        description: "",
        sort_key: "a1",
        status: "dropped",
        start_date: "",
        due_from: "",
        due: "",
        paused: false,
        archived: false,
        number: 5,
        created_at: day(-3),
        completed_at: day(-1, 8),
        version: 2,
      },
      t6: {
        id: "t6",
        folder_id: folderA,
        title: "Next downstream task",
        description: "",
        sort_key: "a3",
        status: "open",
        start_date: "",
        due_from: "",
        due: "",
        paused: false,
        archived: false,
        number: 6,
        created_at: day(-2),
        completed_at: 0,
        version: 1,
      },
    },
    edges: [{ before_id: "t1", after_id: "t6" }],
    next_order: {},
  };
}

function setup(board: object = makeBoard(), batches: object[] = []) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-28T12:00:00Z"));
  vi.stubGlobal("EventSource", undefined);
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(board))
    .mockResolvedValueOnce(Response.json({ batches }));
  vi.stubGlobal("fetch", fetch);
  const select = vi.fn();
  render(
    <WorkspaceProvider>
      <DoneView onSelect={select} />
    </WorkspaceProvider>,
  );
  return { fetch, select };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("buckets tasks into semantic periods with collapsed prior-month archives", async () => {
  setup();
  expect(
    await screen.findByRole("heading", { name: "Done Logbook" }),
  ).toBeVisible();
  expect(
    within(screen.getByRole("region", { name: "Today" })).getByText(
      "Self-host Inter fonts",
    ),
  ).toBeVisible();
  expect(screen.getByText("Unlocked 1")).toBeVisible();
  expect(
    within(screen.getByRole("region", { name: "Yesterday" })).getByText(
      "Book dentist",
    ),
  ).toBeVisible();
  expect(
    within(screen.getByRole("region", { name: "Last 7 days" })).getByText(
      "Finalize OpenAPI contract",
    ),
  ).toBeVisible();
  // Dropped hidden by default.
  expect(screen.queryByText("Legacy CSV adapter")).toBeNull();
  // Older month archive collapsed by default and opens on click.
  const novBtn = screen.getByRole("button", {
    name: "November 2026 · 1 completed",
  });
  expect(novBtn).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText("Archive old mockups")).toBeNull();
  fireEvent.click(novBtn);
  expect(await screen.findByText("Archive old mockups")).toBeVisible();
});

it("auto-expands newest archive bucket when no recent completions exist", async () => {
  const b = makeBoard();
  setup({ ...b, tasks: { t4: b.tasks.t4 }, edges: [] });
  const novBtn = await screen.findByRole("button", {
    name: "November 2026 · 1 completed",
  });
  expect(novBtn).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("Archive old mockups")).toBeVisible();
});

it("toggles 30-day strip and 12-week matrix and filters by clicking a day cell", async () => {
  setup();
  const strip = await screen.findByRole("group", {
    name: "Last 30 days completion heatmap",
  });
  expect(within(strip).getAllByRole("button")).toHaveLength(30);

  // Switch to 7 days window, then expand matrix and click a November day (outside 7d window).
  fireEvent.click(screen.getByRole("button", { name: "7 days" }));
  fireEvent.click(screen.getByRole("button", { name: "12 weeks" }));
  const matrix = screen.getByRole("group", {
    name: "Last 12 weeks completion heatmap",
  });
  expect(screen.getByText("12-week total")).toBeVisible();
  expect(screen.getByText("Active days")).toBeVisible();
  const nov15 = within(matrix).getByRole("button", {
    name: "Sun, Nov 15: 1 completed",
  });
  fireEvent.click(nov15);
  expect(nov15).toHaveAttribute("aria-pressed", "true");
  expect(await screen.findByText("Archive old mockups")).toBeVisible();
  expect(screen.queryByText("Self-host Inter fonts")).toBeNull();

  // Clear button restores window view.
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  expect(await screen.findByText("Self-host Inter fonts")).toBeVisible();

  // Collapse back to 30-day strip.
  fireEvent.click(
    within(screen.getByRole("region", { name: "Completion rhythm" })).getByRole(
      "button",
      { name: "30 days" },
    ),
  );
  expect(
    screen.getByRole("group", { name: "Last 30 days completion heatmap" }),
  ).toBeVisible();
});

it("filters by folder, window, dropped toggle, switches to By folder, and reopens tasks", async () => {
  const { fetch } = setup();
  await screen.findByText("Self-host Inter fonts");

  // Toggle dropped tasks on.
  fireEvent.click(screen.getByRole("button", { name: "Dropped (1)" }));
  expect(await screen.findByText("Legacy CSV adapter")).toBeVisible();

  // Filter to Personal folder.
  fireEvent.click(screen.getByRole("button", { name: "All folders" }));
  fireEvent.click(screen.getByRole("menuitemradio", { name: "Personal" }));
  expect(screen.getByText("Book dentist")).toBeVisible();
  expect(screen.queryByText("Self-host Inter fonts")).toBeNull();

  // Switch to By folder mode.
  fireEvent.click(screen.getByRole("button", { name: "By folder" }));
  expect(screen.getByRole("region", { name: "Personal" })).toBeVisible();

  // Reopen via left TaskCheck.
  fetch.mockResolvedValueOnce(
    Response.json({
      seq: 11,
      actor: "You",
      created_at: Date.now(),
      undo_of_seq: 0,
      effects: {
        before: { timezone: "", folders: {}, tasks: {}, edges: [], next_order: {} },
        after: {
          timezone: "",
          folders: {},
          tasks: {
            t2: { ...makeBoard().tasks.t2, status: "open", completed_at: 0, version: 3 },
          },
          edges: [],
          next_order: {},
        },
      },
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Reopen Book dentist" }));
  await waitFor(() => expect(screen.queryByText("Book dentist")).toBeNull());
});

it("copies Markdown summary with live-region feedback and handles clipboard failure", async () => {
  const writeText = vi
    .fn()
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error("denied"));
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  setup();
  await screen.findByText("Self-host Inter fonts");

  const copyBtn = screen.getByRole("button", { name: "Copy Markdown" });
  const live = screen.getByRole("status");
  expect(copyBtn.contains(live)).toBe(false);

  fireEvent.click(copyBtn);
  await waitFor(() => expect(copyBtn).toHaveTextContent("Copied"));
  expect(copyBtn).toBeEnabled();
  expect(writeText.mock.calls[0][0]).toContain("## Today");
  expect(writeText.mock.calls[0][0]).toContain(
    "- [x] Self-host Inter fonts (Ship v1.0)",
  );

  fireEvent.click(copyBtn);
  await waitFor(() => expect(copyBtn).toHaveTextContent("Copy failed"));
  expect(copyBtn).toBeEnabled();
});
