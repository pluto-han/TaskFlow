import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DailyStatsPopover } from "../../src/workspace/DailyStatsPopover";
import { DetailPane } from "../../src/workspace/DetailPane";
import { SchedulePanel } from "../../src/workspace/SchedulePanel";
import { WorkspaceProvider } from "../../src/workspace/store";
import { TASK_DRAG_MIME } from "../../src/workspace/TaskRow";
import { setActiveDraggedTaskId } from "../../src/workspace/timeGrid";

vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({
    authorize: (fn: CallableFunction) => fn({ csrfToken: "test" }),
  }),
}));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-29T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const today = "2026-12-29";
const snapshot = {
  seq: 1,
  timezone: "UTC",
  folders: {},
  next_order: {},
  edges: [{ before_id: "t1", after_id: "t2" }],
  tasks: {
    t1: {
      id: "t1",
      folder_id: "",
      title: "Design spec",
      description: "",
      sort_key: "a0",
      status: "open",
      start_date: "",
      due_from: "",
      due: today,
      paused: false,
      archived: false,
      number: 1,
      created_at: 1,
      version: 1,
      estimate_min: 60,
      scheduled_date: today,
      scheduled_start_min: 600, // 10:00
      scheduled_duration_min: 60,
    },
    t2: {
      id: "t2",
      folder_id: "",
      title: "Build UI",
      description: "",
      sort_key: "a1",
      status: "open",
      start_date: "",
      due_from: "",
      due: today,
      paused: false,
      archived: false,
      number: 2,
      created_at: 2,
      version: 1,
      estimate_min: 45,
      scheduled_date: today,
      scheduled_start_min: 570, // 09:30 -> inverted before t1 finishes at 11:00
      scheduled_duration_min: 60,
    },
    t3: {
      id: "t3",
      folder_id: "",
      title: "Unscheduled task",
      description: "",
      sort_key: "a2",
      status: "open",
      start_date: "",
      due_from: "",
      due: today,
      paused: false,
      archived: false,
      number: 3,
      created_at: 3,
      version: 1,
      estimate_min: 30,
    },
  },
};

it("renders DailyStatsPopover without any timer controls and shows DAG inversion warning", async () => {
  vi.stubGlobal("EventSource", undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValueOnce(Response.json(snapshot)),
  );
  const select = vi.fn();
  render(
    <WorkspaceProvider>
      <DailyStatsPopover date={today} />
      <SchedulePanel days={[today]} onSelect={select} />
    </WorkspaceProvider>,
  );

  expect(await screen.findByText("Design spec")).toBeVisible();
  expect(
    screen.getByLabelText("Scheduled before prerequisite ends"),
  ).toBeVisible();

  fireEvent.click(screen.getByLabelText("Daily summary"));
  const dialog = screen.getByRole("dialog", { name: "Daily summary" });
  expect(dialog).toHaveTextContent("Remaining");
  expect(dialog).toHaveTextContent("Completed");
  expect(dialog).toHaveTextContent("Free");
  expect(dialog).not.toHaveTextContent(/Timer|Pomodoro|Start focus/i);
});

it("schedules a dragged task on drop with 15m snap", async () => {
  vi.stubGlobal("EventSource", undefined);
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json(snapshot))
    .mockImplementationOnce((_url, init) => {
      const op = JSON.parse(init.body).ops[0];
      return Promise.resolve(
        Response.json({
          seq: 2,
          actor: "You",
          effects: {
            before: { folders: {}, tasks: {}, edges: [], next_order: {}, timezone: "" },
            after: {
              folders: {},
              tasks: { [op.task.id]: { ...snapshot.tasks.t3, ...op.task, version: 2 } },
              edges: [],
              next_order: {},
              timezone: "",
            },
          },
        }),
      );
    });
  vi.stubGlobal("fetch", fetchMock);

  const { container } = render(
    <WorkspaceProvider>
      <SchedulePanel days={[today]} onSelect={vi.fn()} />
    </WorkspaceProvider>,
  );
  await screen.findByText("Design spec");
  const col = container.querySelector(`.sched-day-col[data-day="${today}"]`)!;
  vi.spyOn(col, "getBoundingClientRect").mockReturnValue({
    top: 0,
    left: 0,
    right: 300,
    bottom: 888,
    width: 300,
    height: 888,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });

  const dataTransfer = {
    types: [TASK_DRAG_MIME],
    dropEffect: "none",
    getData: (mime: string) => (mime === TASK_DRAG_MIME ? "t3" : ""),
  };
  // y = 74px => 1 hour after 9 AM => 10:00 (600 min)
  const dropEvent = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperties(dropEvent, {
    clientY: { value: 74 },
    altKey: { value: false },
    dataTransfer: { value: dataTransfer },
  });
  fireEvent(col, dropEvent);

  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  const sent = JSON.parse(fetchMock.mock.calls[1][1].body);
  expect(sent.ops[0]).toMatchObject({
    type: "update_task",
    task: {
      id: "t3",
      scheduled_date: today,
      scheduled_start_min: 600,
      scheduled_duration_min: 30,
    },
  });
});

it("sizes drag-over ghost to match the dragged task duration", async () => {
  vi.stubGlobal("EventSource", undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValueOnce(Response.json(snapshot)),
  );
  const { container } = render(
    <WorkspaceProvider>
      <SchedulePanel days={[today]} onSelect={vi.fn()} />
    </WorkspaceProvider>,
  );
  await screen.findByText("Design spec");
  const col = container.querySelector(`.sched-day-col[data-day="${today}"]`)!;
  vi.spyOn(col, "getBoundingClientRect").mockReturnValue({
    top: 0,
    left: 0,
    right: 300,
    bottom: 888,
    width: 300,
    height: 888,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });

  setActiveDraggedTaskId("t3"); // 30m estimate
  const overEvent = new Event("dragover", { bubbles: true, cancelable: true });
  Object.defineProperties(overEvent, {
    clientY: { value: 74 },
    altKey: { value: false },
    dataTransfer: { value: { types: [TASK_DRAG_MIME], dropEffect: "none" } },
  });
  fireEvent(col, overEvent);
  const ghost = container.querySelector(".sched-ghost") as HTMLElement;
  expect(ghost).not.toBeNull();
  expect(ghost.textContent).toContain("10:00 – 10:30");
  expect(ghost.style.height).toBe("37px");
  setActiveDraggedTaskId(null);
});

it("supports drag-to-create on an empty time slot with inline quick-create popover", async () => {
  const { createIndexedDBDriver, createMemoryRecordStore } = await import(
    "../../src/workspace/storage/indexeddb"
  );
  const driver = createIndexedDBDriver({
    store: createMemoryRecordStore(),
    requestPersistence: async () => true,
  });

  const { container } = render(
    <WorkspaceProvider driver={driver}>
      <SchedulePanel days={[today]} onSelect={vi.fn()} />
    </WorkspaceProvider>,
  );
  const col = await waitFor(() => {
    const el = container.querySelector(`.sched-day-col[data-day="${today}"]`);
    expect(el).not.toBeNull();
    return el as HTMLElement;
  });
  vi.spyOn(col, "getBoundingClientRect").mockReturnValue({
    top: 0,
    left: 0,
    right: 300,
    bottom: 888,
    width: 300,
    height: 888,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });

  // Drag from 15:00 (6h after 09:00 = 444px) to 16:30 (7.5h = 555px)
  fireEvent.pointerDown(col, { button: 0, clientY: 444 });
  fireEvent.pointerMove(col, { clientY: 555 });
  fireEvent.pointerUp(col, { clientY: 555 });

  const input = await screen.findByLabelText("Scheduled task title");
  fireEvent.change(input, { target: { value: "Draft v1.0 migration guide" } });
  fireEvent.submit(input.closest("form")!);

  await waitFor(async () => {
    const snap = await driver.loadSnapshot();
    const created = Object.values(snap.board.tasks).find(
      (t) => t.title === "Draft v1.0 migration guide",
    );
    expect(created).toMatchObject({
      scheduled_date: today,
      scheduled_start_min: 900,
      scheduled_duration_min: 90,
    });
  });
});

it("allows adding, editing, and clearing schedule and estimate from DetailPane", async () => {
  vi.stubGlobal("EventSource", undefined);
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json(snapshot))
    .mockImplementation((_url, init) => {
      const op = JSON.parse(init.body).ops[0];
      const base = snapshot.tasks[op.task.id as keyof typeof snapshot.tasks];
      return Promise.resolve(
        Response.json({
          seq: fetchMock.mock.calls.length,
          actor: "You",
          effects: {
            before: { folders: {}, tasks: {}, edges: [], next_order: {}, timezone: "" },
            after: {
              folders: {},
              tasks: { [op.task.id]: { ...base, ...op.task, version: 2 } },
              edges: [],
              next_order: {},
              timezone: "",
            },
          },
        }),
      );
    });
  vi.stubGlobal("fetch", fetchMock);

  render(
    <WorkspaceProvider>
      <DetailPane taskId="t3" onClose={vi.fn()} onSelect={vi.fn()} />
    </WorkspaceProvider>,
  );

  expect(await screen.findByDisplayValue("Unscheduled task")).toBeVisible();

  // Add schedule via '+' menu
  fireEvent.click(screen.getByLabelText("Add property"));
  fireEvent.click(screen.getByRole("menuitem", { name: /^Schedule$/i }));
  fireEvent.click(screen.getByLabelText("Include time slot"));
  fireEvent.change(screen.getByLabelText("Schedule start time"), {
    target: { value: "11:00" },
  });
  fireEvent.change(screen.getByLabelText("Schedule duration"), {
    target: { value: "45" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));

  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(JSON.parse(fetchMock.mock.calls[1][1].body).ops[0]).toMatchObject({
    type: "update_task",
    task: {
      id: "t3",
      scheduled_date: today,
      scheduled_start_min: 660,
      scheduled_duration_min: 45,
    },
  });

  // Edit estimate chip
  fireEvent.click(screen.getByLabelText("Edit estimate"));
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  expect(JSON.parse(fetchMock.mock.calls[2][1].body).ops[0]).toMatchObject({
    type: "update_task",
    task: { id: "t3", estimate_min: null },
  });
});

it("preserves non-preset duration (e.g. 47m) in DetailPane schedule duration select", async () => {
  vi.stubGlobal("EventSource", undefined);
  const customSnap = {
    ...snapshot,
    tasks: {
      ...snapshot.tasks,
      t3: { ...snapshot.tasks.t3, estimate_min: 47 },
    },
  };
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json(customSnap))
    .mockImplementation((_url, init) => {
      const op = JSON.parse(init.body).ops[0];
      return Promise.resolve(
        Response.json({
          seq: fetchMock.mock.calls.length,
          actor: "You",
          effects: {
            before: { folders: {}, tasks: {}, edges: [], next_order: {}, timezone: "" },
            after: {
              folders: {},
              tasks: { [op.task.id]: { ...customSnap.tasks.t3, ...op.task, version: 2 } },
              edges: [],
              next_order: {},
              timezone: "",
            },
          },
        }),
      );
    });
  vi.stubGlobal("fetch", fetchMock);

  render(
    <WorkspaceProvider>
      <DetailPane taskId="t3" onClose={vi.fn()} onSelect={vi.fn()} />
    </WorkspaceProvider>,
  );

  expect(await screen.findByDisplayValue("Unscheduled task")).toBeVisible();
  fireEvent.click(screen.getByLabelText("Add property"));
  fireEvent.click(screen.getByRole("menuitem", { name: /^Schedule$/i }));
  fireEvent.click(screen.getByLabelText("Include time slot"));
  const durSelect = screen.getByLabelText(
    "Schedule duration",
  ) as HTMLSelectElement;
  expect(durSelect.value).toBe("47");
  expect(durSelect.selectedOptions[0]?.textContent).toBe("47m");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

  // Re-open schedule editor and confirm 47m is still selected
  fireEvent.click(screen.getByLabelText("Edit schedule"));
  const reopened = screen.getByLabelText(
    "Schedule duration",
  ) as HTMLSelectElement;
  expect(reopened.value).toBe("47");
  expect(reopened.selectedOptions[0]?.textContent).toBe("47m");
});
