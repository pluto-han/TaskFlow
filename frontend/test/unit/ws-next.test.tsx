import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NextView } from "../../src/workspace/NextView";
import { WorkspaceProvider } from "../../src/workspace/store";

vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({
    authorize: (fn: CallableFunction) => fn({ csrfToken: "test" }),
  }),
}));
const empty = {
  timezone: "Pacific/Kiritimati",
  folders: {},
  tasks: {},
  next_order: {},
  edges: [],
  seq: 0,
};
function task(id: string, due = "") {
  return {
    id,
    title: id,
    description: "",
    status: "open",
    due,
    due_from: "",
    sort_key: "a0",
    start_date: "",
    version: 1,
    folder_id: "",
  };
}
const plan = {
  ...empty,
  tasks: { Plan: task("Plan"), Launch: task("Launch", "2026-12-28") },
  edges: [{ before_id: "Plan", after_id: "Launch" }],
};
const fetchMock = vi.fn();
function setup(snapshot: object) {
  vi.stubGlobal("EventSource", undefined);
  vi.stubGlobal(
    "fetch",
    fetchMock.mockReset().mockResolvedValueOnce(Response.json(snapshot)),
  );
  const select = vi.fn();
  render(
    <WorkspaceProvider>
      <NextView onSelect={select} />
    </WorkspaceProvider>,
  );
  return select;
}
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});
it("groups effective deadlines by the workspace calendar date", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-27T18:00Z"));
  setup({
    ...plan,
    tasks: {
      ...plan.tasks,
      Late: task("Late", "2026-12-27"),
      Soon: task("Soon", "2026-12-30"),
      Future: task("Future", "2027-01-15"),
      Free: task("Free"),
    },
  });
  await screen.findByText("Plan");
  for (const [name, title] of [
    ["Overdue", "Late"],
    ["Today", "Plan"],
    ["Next 7 days", "Soon"],
    ["Later", "Future"],
    ["No due date", "Free"],
  ]) {
    expect(
      within(screen.getByRole("region", { name })).getByText(title),
    ).toBeVisible();
  }
  expect(screen.getByText(/Follow-up/)).toBeVisible();
});
it("reveals downstream tasks on demand and selects one", async () => {
  const select = setup(plan);
  const toggle = await screen.findByLabelText("Downstream tasks for Plan");
  expect(localStorage.length).toBe(0);
  expect(screen.queryByText("Launch")).toBeNull();
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  fireEvent.click(screen.getByText("Launch"));
  expect(select).toHaveBeenCalledWith("Launch");
  fireEvent.click(toggle);
  expect(screen.queryByText("Launch")).toBeNull();
});
it("highlights a newly ready task before the completion request resolves", async () => {
  setup(plan);
  let resolve!: (r: Response) => void;
  fetchMock.mockReturnValueOnce(
    new Promise<Response>((r) => {
      resolve = r;
    }),
  );
  fireEvent.click(await screen.findByLabelText("Complete Plan"));
  expect((await screen.findByText("Launch")).closest(".ws-task")).toHaveClass(
    "unlocked",
  );
  expect(screen.queryByText("Plan")).toBeNull();
  const { ops } = JSON.parse(fetchMock.mock.calls[1][1].body);
  expect(ops[0]).toMatchObject({
    type: "update_task",
    expected_version: 1,
    task: { id: "Plan", status: "done" },
  });
  await act(async () =>
    resolve(
      Response.json({
        seq: 1,
        effects: {
          before: empty,
          after: { ...empty, tasks: { Plan: ops[0].task } },
        },
      }),
    ),
  );
  expect(screen.getByText("Launch")).toBeVisible();
});
it("loads the example plan from an empty workspace", async () => {
  setup(empty);
  fetchMock.mockResolvedValueOnce(
    Response.json({ seq: 1, effects: { before: empty, after: plan } }),
  );
  fireEvent.click(await screen.findByText('Load "Ship v1.0" example plan'));
  expect(await screen.findByText("Plan")).toBeVisible();
  expect(fetchMock).toHaveBeenLastCalledWith(
    "/api/v1/example-plan",
    expect.objectContaining({ method: "POST" }),
  );
});
it("expands a diamond downstream chain without duplicate React keys", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    setup({
      ...empty,
      tasks: {
        Root: task("Root"),
        Left: task("Left"),
        Right: task("Right"),
        End: task("End"),
      },
      edges: [
        { before_id: "Root", after_id: "Left" },
        { before_id: "Root", after_id: "Right" },
        { before_id: "Left", after_id: "End" },
        { before_id: "Right", after_id: "End" },
      ],
    });
    fireEvent.click(await screen.findByLabelText("Downstream tasks for Root"));
    expect(screen.getByText("Left")).toBeVisible();
    expect(screen.getByText("Right")).toBeVisible();
    expect(screen.getByText("End")).toBeVisible();
    expect(error).not.toHaveBeenCalled();
  } finally {
    error.mockRestore();
  }
});
it("collapses, unfolds, folds back, and reopens tasks done today", async () => {
  setup(plan);
  fetchMock.mockResolvedValueOnce(
    Response.json({
      seq: 1,
      created_at: Date.now(),
      effects: {
        before: { ...empty, tasks: { Plan: plan.tasks.Plan } },
        after: {
          ...empty,
          tasks: { Plan: { ...plan.tasks.Plan, status: "done", version: 2 } },
        },
      },
    }),
  );
  fireEvent.click(await screen.findByLabelText("Complete Plan"));
  const fold = await screen.findByRole("button", { name: "1 done today" });
  expect(fold).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByLabelText("Reopen Plan")).toBeNull();
  fireEvent.click(fold);
  expect(fold).toHaveAttribute("aria-expanded", "true");
  expect(await screen.findByLabelText("Reopen Plan")).toBeVisible();
  fireEvent.click(fold);
  expect(fold).toHaveAttribute("aria-expanded", "false");
  await waitFor(() => expect(screen.queryByLabelText("Reopen Plan")).toBeNull());
  fireEvent.click(fold);
  fetchMock.mockResolvedValueOnce(
    Response.json({
      seq: 2,
      created_at: Date.now(),
      effects: {
        before: {
          ...empty,
          tasks: { Plan: { ...plan.tasks.Plan, status: "done", version: 2 } },
        },
        after: {
          ...empty,
          tasks: { Plan: { ...plan.tasks.Plan, status: "open", version: 3 } },
        },
      },
    }),
  );
  fireEvent.click(await screen.findByLabelText("Reopen Plan"));
  expect(await screen.findByLabelText("Complete Plan")).toBeVisible();
  expect(screen.queryByRole("button", { name: /done today/ })).toBeNull();
});
it("hydrates done-today tasks from history on reload", async () => {
  const now = Date.now();
  const doneTask = { ...task("Shipped"), status: "done", version: 2 };
  vi.stubGlobal("EventSource", undefined);
  vi.stubGlobal(
    "fetch",
    fetchMock
      .mockReset()
      .mockResolvedValueOnce(
        Response.json({
          ...empty,
          seq: 1,
          tasks: { Shipped: doneTask },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          batches: [
            {
              seq: 1,
              created_at: now,
              effects: {
                before: { ...empty, tasks: { Shipped: task("Shipped") } },
                after: { ...empty, tasks: { Shipped: doneTask } },
              },
            },
          ],
        }),
      ),
  );
  render(
    <WorkspaceProvider>
      <NextView onSelect={vi.fn()} />
    </WorkspaceProvider>,
  );
  const fold = await screen.findByRole("button", { name: "1 done today" });
  expect(fold).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(fold);
  expect(await screen.findByText("Shipped")).toBeVisible();
});

it("supports J/K keyboard cursor navigation and Enter selection without DAG noise on plain tasks", async () => {
  const select = setup({
    ...empty,
    tasks: {
      Alpha: task("Alpha"),
      Beta: task("Beta"),
    },
  });
  await screen.findByText("Alpha");
  expect(screen.queryByText(/Unlocks/)).toBeNull();
  expect(screen.queryByText(/Just unlocked/i)).toBeNull();
  expect(screen.getByRole("button", { name: "Group" })).toBeVisible();

  fireEvent.keyDown(window, { key: "j" });
  expect(screen.getByText("Alpha").closest(".ws-task")).toHaveClass("focused");
  fireEvent.keyDown(window, { key: "j" });
  expect(screen.getByText("Beta").closest(".ws-task")).toHaveClass("focused");

  // Enter/Space on a focused button must NOT be hijacked by list navigation
  const groupBtn = screen.getByRole("button", { name: "Group" });
  groupBtn.focus();
  fireEvent.keyDown(groupBtn, { key: "Enter" });
  expect(select).not.toHaveBeenCalled();

  groupBtn.blur();
  fireEvent.keyDown(document.body, { key: "Enter" });
  expect(select).toHaveBeenCalledWith("Beta");
});

it("filters to overdue, due-today, and scheduled-today tasks in today mode", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-27T18:00Z"));
  vi.stubGlobal("EventSource", undefined);
  vi.stubGlobal(
    "fetch",
    fetchMock.mockReset().mockResolvedValueOnce(
      Response.json({
        ...empty,
        tasks: {
          Late: task("Late", "2026-12-27"),
          DueToday: task("DueToday", "2026-12-28"),
          SchedToday: {
            ...task("SchedToday"),
            scheduled_date: "2026-12-28",
            scheduled_start_min: 600,
            scheduled_duration_min: 60,
          },
          DateOnlyToday: {
            ...task("DateOnlyToday"),
            scheduled_date: "2026-12-28",
            scheduled_start_min: null,
            scheduled_duration_min: null,
          },
          DateOnlyFuture: {
            ...task("DateOnlyFuture"),
            scheduled_date: "2026-12-30",
            scheduled_start_min: null,
            scheduled_duration_min: null,
          },
          Soon: task("Soon", "2026-12-30"),
          Free: task("Free"),
        },
      }),
    ),
  );
  render(
    <WorkspaceProvider>
      <NextView mode="today" onSelect={vi.fn()} />
    </WorkspaceProvider>,
  );
  expect(
    await screen.findByRole("heading", { name: "Today" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Late")).toBeVisible();
  expect(screen.getByText("DueToday")).toBeVisible();
  expect(screen.getByText("SchedToday")).toBeVisible();
  expect(screen.getByText("DateOnlyToday")).toBeVisible();
  expect(screen.queryByText("DateOnlyFuture")).toBeNull();
  expect(screen.queryByText("Soon")).toBeNull();
  expect(screen.queryByText("Free")).toBeNull();
});

it("renders collapsible Blocked section for paused tasks in Today view", async () => {
  setup({
    ...empty,
    tasks: {
      ReadyOne: task("ReadyOne"),
      BlockedOne: {
        ...task("BlockedOne"),
        paused: true,
        block_note: "Mentor reviewing PR #412",
        blocked_at: 1766995200000,
      },
    },
  });
  await screen.findByText("ReadyOne");
  const blockedSection = screen.getByRole("region", { name: "Blocked" });
  expect(blockedSection).toBeVisible();
  expect(screen.getByText("BlockedOne")).toBeVisible();
});

it("shows DAG-aware Rollover banner for yesterday unfinished tasks and surfaces downstream conflict shift", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-30T10:00Z"));
  vi.stubGlobal("EventSource", undefined);

  const { createIndexedDBDriver, createMemoryRecordStore } = await import(
    "../../src/workspace/storage/indexeddb"
  );
  const driver = createIndexedDBDriver({
    store: createMemoryRecordStore(),
    requestPersistence: async () => true,
  });
  const t1 = "11111111-1111-4111-8111-111111111101";
  const t2 = "11111111-1111-4111-8111-111111111102";
  await driver.applyMutations(crypto.randomUUID(), [
    {
      type: "create_task",
      task: {
        id: t1,
        title: "Finalize SSE",
        scheduled_date: "2026-12-29",
      },
    },
    {
      type: "create_task",
      task: {
        id: t2,
        title: "Run staging smoke suite",
        scheduled_date: "2026-12-30",
      },
    },
    { type: "add_dependency", edge: { before_id: t1, after_id: t2 } },
  ]);

  render(
    <WorkspaceProvider driver={driver}>
      <NextView mode="today" onSelect={vi.fn()} />
    </WorkspaceProvider>,
  );

  expect(
    await screen.findByText(/1 unfinished task from Tue, Dec 29/i),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Move all to Today" }));

  expect(
    await screen.findByText(/Downstream schedule conflict detected/i),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /Shift to Thu, Dec 31/i }));
  await waitFor(() =>
    expect(
      screen.queryByText(/Downstream schedule conflict detected/i),
    ).toBeNull(),
  );
  const snap = await driver.loadSnapshot();
  expect(snap.board.tasks[t1].scheduled_date).toBe("2026-12-30");
  expect(snap.board.tasks[t2].scheduled_date).toBe("2026-12-31");
});
