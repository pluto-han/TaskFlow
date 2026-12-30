import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CalendarView } from "../../src/workspace/CalendarView";
import { WorkspaceProvider } from "../../src/workspace/store";

vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({
    authorize: (fn: CallableFunction) => fn({ csrfToken: "test" }),
  }),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const empty = {
  timezone: "UTC",
  folders: {
    f1: {
      id: "f1",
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
  },
  tasks: {
    t1: {
      id: "t1",
      folder_id: "f1",
      title: "Release build",
      description: "",
      sort_key: "a0",
      status: "open",
      start_date: "",
      due_from: "",
      due: "2026-12-28",
      paused: false,
      archived: false,
      number: 1,
      created_at: 1766800000000,
      version: 1,
    },
    t2: {
      id: "t2",
      folder_id: "f1",
      title: "Overdue audit",
      description: "",
      sort_key: "a1",
      status: "open",
      start_date: "",
      due_from: "",
      due: "2026-12-25",
      paused: false,
      archived: false,
      number: 2,
      created_at: 1766600000000,
      version: 1,
    },
    t3: {
      id: "t3",
      folder_id: "f1",
      title: "Finished setup",
      description: "",
      sort_key: "a2",
      status: "done",
      start_date: "",
      due_from: "",
      due: "2026-12-27",
      paused: false,
      archived: false,
      number: 3,
      created_at: 1766700000000,
      version: 1,
    },
  },
  edges: [],
  next_order: {},
  seq: 1,
};

function setup() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-27T12:00:00Z"));
  vi.stubGlobal("EventSource", undefined);
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(empty));
  vi.stubGlobal("fetch", fetch);
  const select = vi.fn();
  render(
    <WorkspaceProvider>
      <CalendarView onSelect={select} />
    </WorkspaceProvider>,
  );
  return { fetch, select };
}

it("renders month view with today disc, overdue/upcoming dots, heat tint, and day selection", async () => {
  const { select } = setup();
  fireEvent.click(await screen.findByRole("button", { name: "Month" }));
  expect(
    await screen.findByRole("heading", { name: "December 2026" }),
  ).toBeVisible();
  const todayBtn = screen.getByRole("button", {
    name: "Sunday, Dec 27",
  });
  expect(todayBtn).toHaveAttribute("aria-current", "date");
  expect(todayBtn).toHaveAttribute("aria-pressed", "true");
  expect(todayBtn.querySelector(".heat-1")).toBeTruthy();

  const overdueBtn = screen.getByRole("button", { name: "Friday, Dec 25" });
  expect(overdueBtn.querySelector(".cal-dots i.overdue")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Monday, Dec 28" }));
  const taskButton = await screen.findByText("Release build");
  expect(taskButton).toBeVisible();
  fireEvent.click(taskButton);
  expect(select).toHaveBeenCalledWith("t1");
});

it("creates a task on the selected day via QuickAddBar", async () => {
  const { fetch } = setup();
  fireEvent.click(await screen.findByRole("button", { name: "Month" }));
  await screen.findByRole("heading", { name: "December 2026" });
  fireEvent.click(screen.getByRole("button", { name: "Monday, Dec 28" }));

  fetch.mockImplementationOnce((_url, init) => {
    const op = JSON.parse(init.body).ops[0];
    return Promise.resolve(
      Response.json({
        seq: 2,
        actor: "You",
        effects: {
          before: { folders: {}, tasks: {}, edges: [], next_order: {}, timezone: "" },
          after: {
            folders: {},
            tasks: { [op.task.id]: { ...op.task, status: "open", version: 1, number: 4 } },
            edges: [],
            next_order: {},
            timezone: "",
          },
        },
      }),
    );
  });

  const input = screen.getByLabelText("Quick add");
  fireEvent.change(input, { target: { value: "Publish blog post" } });
  fireEvent.submit(input.closest("form")!);

  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  const sent = JSON.parse(fetch.mock.calls[1][1].body);
  expect(sent.ops[0]).toMatchObject({
    type: "create_task",
    task: { title: "Publish blog post", due: "2026-12-28" },
  });
});

it("defaults to Week and switches between Week, Month, and Year modes", async () => {
  setup();
  expect(
    await screen.findByRole("heading", { name: /Dec 21 – Dec 25, 2026/ }),
  ).toBeVisible();
  expect(screen.getByLabelText("Unscheduled backlog")).toBeVisible();
  expect(screen.getByText("Release build")).toBeVisible();

  fireEvent.click(screen.getByLabelText("Collapse unscheduled tasks"));
  expect(screen.queryByLabelText("Unscheduled backlog")).toBeNull();
  fireEvent.click(screen.getByLabelText("Expand unscheduled tasks"));
  expect(screen.getByLabelText("Unscheduled backlog")).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Month" }));
  expect(screen.getByRole("heading", { name: "December 2026" })).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Year" }));
  expect(screen.getByRole("heading", { name: "2026" })).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Mar" }));
  expect(screen.getByRole("heading", { name: "March 2026" })).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Today" }));
  expect(screen.getByRole("heading", { name: "December 2026" })).toBeVisible();
});

it("prefers completed_at over due date for completion heat tint", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-27T12:00:00Z"));
  vi.stubGlobal("EventSource", undefined);
  const completedDec26 = {
    ...empty.tasks.t3,
    due: "2026-12-28",
    completed_at: Date.UTC(2026, 11, 26, 10, 0, 0),
  };
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValueOnce(
      Response.json({
        ...empty,
        tasks: { t1: empty.tasks.t1, t3: completedDec26 },
      }),
    ),
  );
  render(
    <WorkspaceProvider>
      <CalendarView onSelect={vi.fn()} />
    </WorkspaceProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Month" }));
  await screen.findByRole("heading", { name: "December 2026" });
  const dec26 = screen.getByRole("button", { name: "Saturday, Dec 26" });
  const dec28 = screen.getByRole("button", { name: "Monday, Dec 28" });
  expect(dec26.querySelector(".heat-1")).toBeTruthy();
  expect(dec28.querySelector(".heat-1")).toBeNull();
});

it("switches Week view to 2x4 Board layout and supports inline card quick-add", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-29T10:00:00Z"));
  const { createIndexedDBDriver, createMemoryRecordStore } = await import(
    "../../src/workspace/storage/indexeddb"
  );
  const driver = createIndexedDBDriver({
    store: createMemoryRecordStore(),
    requestPersistence: async () => true,
  });

  render(
    <WorkspaceProvider driver={driver}>
      <CalendarView onSelect={vi.fn()} />
    </WorkspaceProvider>,
  );

  fireEvent.click(await screen.findByRole("button", { name: "Board" }));
  const boardRegion = await screen.findByRole("region", { name: "Week board" });
  expect(boardRegion.querySelectorAll(".cal-board-card")).toHaveLength(8);
  expect(screen.getByRole("region", { name: "No Date" })).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: /Add task to No Date/i }));
  const input = screen.getByLabelText("New task for No Date");
  fireEvent.change(input, { target: { value: "Review architecture notes" } });
  fireEvent.submit(input.closest("form")!);

  await waitFor(async () => {
    const snap = await driver.loadSnapshot();
    expect(
      Object.values(snap.board.tasks).some(
        (t) => t.title === "Review architecture notes",
      ),
    ).toBe(true);
  });
});
