import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceProvider } from "../../src/workspace/store";
import { DetailPane } from "../../src/workspace/DetailPane";
import { QuickAddBar } from "../../src/workspace/QuickAddBar";
import { shortSyntax } from "../../src/workspace/shortSyntax";
vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({ authorize: (fn: CallableFunction) => fn({}) }),
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const options = ["Ship", "Ship v1.0", "Ship/Ops", "tomorrow"].map((path) => ({
  id: path,
  name: path.split("/").at(-1)!,
  path,
}));
const today = "2026-12-27";
it.each([
  ["today", today],
  ["tomorrow", "2026-12-28"],
  ["tomorrow 3pm", "2026-12-28T15:00"],
  ["next mon", "2026-12-28"],
  ["in 3d", "2026-12-30"],
  ["due:fri", "2027-01-01"],
  ["due:tomorrow", "2026-12-28"],
])("parses %s", (text, due) => {
  expect(shortSyntax("Plan " + text, options, today)).toMatchObject({
    title: "Plan",
    due,
  });
});
it.each(["Ship", "Ship v1.0", "Ship/Ops", "tomorrow"])(
  "binds @%s only as a folder",
  (name) => {
    const result = shortSyntax(
      "Plan @" + (name.includes(" ") ? '"' + name + '"' : name),
      options,
      today,
    );
    expect(result).toMatchObject({ title: "Plan", folderId: name, due: "" });
  },
);
it("respects explicit priority and leaves dismissed tokens verbatim", () => {
  const input = "Plan tomorrow @Ship due:2026-12-30 #tag";
  const result = shortSyntax(input, options, today);
  expect(result).toMatchObject({
    title: "Plan tomorrow #tag",
    due: "2026-12-30",
    folderId: "Ship",
  });
  expect(result.tokens).toHaveLength(3);
  expect(
    shortSyntax(input, options, today, new Set(result.tokens.map((t) => t.id))),
  ).toEqual({
    title: input,
    due: "",
    folderId: "",
    priority: "",
    estimateMin: null,
    tokens: [],
  });
  expect(shortSyntax("Plan due:2026-02-31 today", options, today).due).toBe("");
  expect(shortSyntax("Review PR 30m", options, today)).toMatchObject({
    title: "Review PR",
    estimateMin: 30,
  });
  expect(shortSyntax("Deep work 1h30m", options, today)).toMatchObject({
    title: "Deep work",
    estimateMin: 90,
  });
});
const task = {
  id: "a",
  title: "Plan",
  version: 3,
  number: 8,
  description: "**Ready** ~~done~~",
  folder_id: "f",
  sort_key: "a0",
  status: "open",
  due: "",
  start_date: "",
};
const empty = {
  tasks: {},
  folders: {},
  edges: [],
  next_order: {},
  timezone: "Pacific/Kiritimati",
};
async function setup() {
  vi.stubGlobal("EventSource", undefined);
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        ...empty,
        seq: 0,
        tasks: { a: task },
        folders: { f: { id: "f", name: "Ship", parent_id: "" } },
      }),
    );
  let seq = 0;
  fetch.mockImplementation((_url, init) => {
    const op = JSON.parse(init.body).ops[0];
    const after =
      op.type === "delete_task"
        ? empty
        : {
            ...empty,
            tasks: { [op.task.id]: { ...task, ...op.task, version: 4 + seq } },
          };
    return Promise.resolve(
      Response.json({
        seq: ++seq,
        actor: "Claude Code",
        effects: {
          before: {
            ...empty,
            tasks: op.type === "create_task" ? {} : { a: task },
          },
          after,
        },
      }),
    );
  });
  vi.stubGlobal("fetch", fetch);
  const close = vi.fn();
  render(
    <WorkspaceProvider>
      <QuickAddBar />
      <DetailPane taskId="a" onClose={close} onSelect={vi.fn()} />
    </WorkspaceProvider>,
  );
  await screen.findByLabelText("Title");
  return {
    close,
    fetch,
    op: () => JSON.parse(fetch.mock.calls.at(-1)![1].body).ops[0],
  };
}
it("autocompletes @folder mid-string at caret position", async () => {
  await setup();
  const input = screen.getByLabelText("Quick add") as HTMLInputElement;
  fireEvent.change(input, {
    target: { value: "Audit @Sh tomorrow 30m", selectionStart: 9 },
  });
  fireEvent.click(screen.getByRole("option", { name: "Ship" }));
  expect(input).toHaveValue("Audit @Ship tomorrow 30m");
});

it("autocompletes and submits after escaping a due chip", async () => {
  const { op, fetch } = await setup();
  const input = screen.getByLabelText("Quick add");
  fireEvent.change(input, { target: { value: "Write @Sh" } });
  fireEvent.click(screen.getByRole("option", { name: "Ship" }));
  expect(input).toHaveValue("Write @Ship ");
  expect(screen.getByLabelText("Dismiss @Ship")).toBeVisible();
  fireEvent.change(input, { target: { value: "Write @Ship due:fri #tag" } });
  fireEvent.click(screen.getByLabelText("Dismiss due:fri"));
  expect(input).toHaveValue("Write @Ship due:fri #tag");
  fireEvent.submit(input.closest("form")!);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(op()).toMatchObject({
    type: "create_task",
    task: {
      title: "Write due:fri #tag",
      folder_id: "f",
      due: "",
      sort_key: "a1",
    },
  });
  expect(input).toHaveValue("");
});
it("renders GFM, edits with the current version, omits legacy #N/actor noise, and sets priority", async () => {
  const { op } = await setup();
  expect(screen.queryByText("#8")).toBeNull();
  expect(screen.queryByText(/v3/)).toBeNull();
  expect((await screen.findByText("done")).tagName).toBe("DEL");
  const input = screen.getByLabelText("Title");
  fireEvent.change(input, { target: { value: "Release" } });
  fireEvent.blur(input);
  await waitFor(() =>
    expect(op()).toMatchObject({
      type: "update_task",
      expected_version: 3,
      task: { title: "Release" },
    }),
  );
  expect(screen.queryByText("by Claude Code")).toBeNull();
  fireEvent.click(screen.getByLabelText("Edit description"));
  const area = screen.getByLabelText("Description");
  fireEvent.change(area, { target: { value: "**Approved**" } });
  fireEvent.blur(area);
  expect(screen.queryByLabelText("Description")).toBeNull();
  expect((await screen.findByText("Approved")).tagName).toBe("STRONG");
  expect(op().expected_version).toBe(4);

  // Set priority via Add property menu
  fireEvent.click(screen.getByLabelText("Add property"));
  fireEvent.click(screen.getByRole("menuitem", { name: "Priority: High" }));
  await waitFor(() =>
    expect(op()).toMatchObject({
      type: "update_task",
      task: { priority: "high" },
    }),
  );
  expect(screen.getByLabelText("Priority: high")).toBeVisible();

  // More menu must not duplicate Pause and offers instant Skip task
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  expect(screen.queryByRole("menuitem", { name: /Pause/i })).toBeNull();
  expect(screen.getByRole("menuitem", { name: "Skip task" })).toBeVisible();
  expect(screen.getByRole("menuitem", { name: "Delete" })).toBeVisible();

  // Esc discards unsaved Markdown edit; Cmd/Ctrl+Enter saves
  fireEvent.click(screen.getByLabelText("Edit description"));
  const mdArea = screen.getByLabelText("Description");
  fireEvent.change(mdArea, { target: { value: "Discard me" } });
  fireEvent.keyDown(mdArea, { key: "Escape" });
  expect(screen.queryByLabelText("Description")).toBeNull();
  expect(await screen.findByText("Approved")).toBeVisible();

  fireEvent.click(screen.getByLabelText("Edit description"));
  const mdArea2 = screen.getByLabelText("Description");
  fireEvent.change(mdArea2, { target: { value: "**Saved via shortcut**" } });
  fireEvent.keyDown(mdArea2, { key: "Enter", ctrlKey: true });
  expect(screen.queryByLabelText("Description")).toBeNull();
  expect(await screen.findByText("Saved via shortcut")).toBeVisible();

  // Clicking Done also saves edits
  fireEvent.click(screen.getByLabelText("Edit description"));
  const mdArea3 = screen.getByLabelText("Description");
  fireEvent.change(mdArea3, { target: { value: "**Saved via Done**" } });
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.queryByLabelText("Description")).toBeNull();
  expect(await screen.findByText("Saved via Done")).toBeVisible();
});

it("supports Custom defer by days (start_date only) and Block (until resumed) with note", async () => {
  const { op } = await setup();

  // Open Defer -> Custom… -> Defer by days (3 days)
  fireEvent.click(screen.getByRole("button", { name: "Defer" }));
  fireEvent.click(screen.getByRole("menuitem", { name: /Custom…/i }));
  const daysInput = screen.getByLabelText("Defer by days count");
  fireEvent.change(daysInput, { target: { value: "3" } });
  fireEvent.click(screen.getByRole("button", { name: "Defer task" }));
  await waitFor(() =>
    expect(op()).toMatchObject({
      type: "update_task",
      task: { start_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) },
    }),
  );
  expect((op() as { task: { paused?: boolean } }).task.paused).not.toBe(true);

  // Open Defer -> Custom… -> Block (until resumed) with optional note
  fireEvent.click(screen.getByRole("button", { name: "Defer" }));
  fireEvent.click(screen.getByRole("menuitem", { name: /Custom…/i }));
  fireEvent.click(
    screen.getByRole("radio", { name: /Block \(until resumed\)/i }),
  );
  fireEvent.change(screen.getByLabelText("Block note"), {
    target: { value: "Mentor reviewing PR #412" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Block task" }));
  await waitFor(() =>
    expect(op()).toMatchObject({
      type: "update_task",
      task: { paused: true, block_note: "Mentor reviewing PR #412" },
    }),
  );
  expect(screen.getByRole("button", { name: "Resume task" })).toBeVisible();
});
it("defers on the workspace calendar via scheduled_date and only deletes on confirmation", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-27T18:00Z"));
  const { fetch, op, close } = await setup();
  fireEvent.click(screen.getByRole("button", { name: "Defer" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Tomorrow" }));
  await waitFor(() =>
    expect(op()).toMatchObject({
      expected_version: 3,
      task: {
        scheduled_date: "2026-12-29",
        scheduled_start_min: null,
        scheduled_duration_min: null,
        start_date: "",
      },
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
  expect(screen.getByRole("dialog")).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByText("Delete task"));
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(op()).toEqual({ type: "delete_task", task: { id: "a" } });
});
it("uses Prerequisite/Follow-up labels and prerequisite-not-done status text", async () => {
  vi.stubGlobal("EventSource", undefined);
  const fetch = vi.fn().mockResolvedValueOnce(
    Response.json({
      ...empty,
      seq: 0,
      tasks: {
        p1: { ...task, id: "p1", title: "Spec", number: 1 },
        p2: { ...task, id: "p2", title: "Review", number: 2 },
        a: { ...task, id: "a", title: "Build", number: 3 },
        c: { ...task, id: "c", title: "Ship", number: 4 },
      },
      edges: [
        { before_id: "p1", after_id: "a" },
        { before_id: "p2", after_id: "a" },
        { before_id: "a", after_id: "c" },
      ],
      folders: { f: { id: "f", name: "Ship", parent_id: "" } },
    }),
  );
  vi.stubGlobal("fetch", fetch);
  render(
    <WorkspaceProvider>
      <DetailPane taskId="a" onClose={vi.fn()} onSelect={vi.fn()} />
    </WorkspaceProvider>,
  );
  await screen.findByLabelText("Title");
  expect(screen.getByText("2 prerequisites not done")).toBeVisible();
  expect(screen.getByRole("group", { name: "Prerequisites" })).toHaveTextContent(
    "Prerequisites",
  );
  expect(screen.getByRole("group", { name: "Follow-ups" })).toHaveTextContent(
    "Follow-ups",
  );
  expect(screen.getByRole("button", { name: "Prerequisite" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Follow-up" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Before" })).toBeNull();
  expect(screen.queryByRole("button", { name: "After" })).toBeNull();
});

it("defaults new tasks created in Today QuickAddBar to today's planned date", async () => {
  vi.stubGlobal("EventSource", undefined);
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        ...empty,
        seq: 0,
        tasks: {},
        folders: {},
      }),
    )
    .mockImplementation((_url, init) => {
      const op = JSON.parse(init.body).ops[0];
      return Promise.resolve(
        Response.json({
          seq: 1,
          actor: "You",
          effects: {
            before: empty,
            after: { ...empty, tasks: { [op.task.id]: op.task } },
          },
        }),
      );
    });
  vi.stubGlobal("fetch", fetch);
  render(
    <WorkspaceProvider>
      <QuickAddBar defaultScheduledDate="2026-12-29" />
    </WorkspaceProvider>,
  );
  const input = await screen.findByLabelText("Quick add");
  fireEvent.change(input, { target: { value: "Buy milk" } });
  fireEvent.submit(input.closest("form")!);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(JSON.parse(fetch.mock.calls[1][1].body).ops[0]).toMatchObject({
    type: "create_task",
    task: {
      title: "Buy milk",
      due: "",
      scheduled_date: "2026-12-29",
    },
  });
});

it("recalculates sort_key when moving an unfiled task into a folder so it appends below the DAG chain", async () => {
  vi.stubGlobal("EventSource", undefined);
  const initialBoard = {
    ...empty,
    folders: {
      ship: { id: "ship", name: "Ship v1.0", parent_id: "", sort_key: "a0" },
    },
    tasks: {
      t1: { ...task, id: "t1", folder_id: "ship", title: "Plan release", sort_key: "a0", number: 1 },
      t2: { ...task, id: "t2", folder_id: "ship", title: "Reserve domain", sort_key: "a1", number: 2 },
      t3: { ...task, id: "t3", folder_id: "ship", title: "Launch", sort_key: "a2", number: 3 },
      u1: { ...task, id: "u1", folder_id: "", title: "555", sort_key: "a0", number: 4 },
    },
    edges: [
      { before_id: "t1", after_id: "t2" },
      { before_id: "t2", after_id: "t3" },
    ],
  };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ ...initialBoard, seq: 0 }))
    .mockImplementation((_url, init) => {
      const op = JSON.parse(init.body).ops[0];
      return Promise.resolve(
        Response.json({
          seq: 1,
          actor: "You",
          effects: {
            before: initialBoard,
            after: {
              ...initialBoard,
              tasks: { ...initialBoard.tasks, [op.task.id]: op.task },
            },
          },
        }),
      );
    });
  vi.stubGlobal("fetch", fetch);
  render(
    <WorkspaceProvider>
      <DetailPane taskId="u1" onClose={vi.fn()} onSelect={vi.fn()} />
    </WorkspaceProvider>,
  );
  await screen.findByLabelText("Title");
  fireEvent.click(screen.getByRole("button", { name: "Move" }));
  const shipBtn = await screen.findByRole("button", { name: "Ship v1.0" });
  fireEvent.click(shipBtn);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  const op = JSON.parse(fetch.mock.calls[1][1].body).ops[0];
  expect(op).toMatchObject({
    type: "update_task",
    task: {
      id: "u1",
      folder_id: "ship",
    },
  });
  expect(op.task.sort_key > "a2").toBe(true);
});

it("suggests @folder, @due, and @priority on @ and parses them into task fields", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-29T12:00:00Z"));
  vi.stubGlobal("EventSource", undefined);
  const initialBoard = {
    ...empty,
    timezone: "UTC",
    folders: {
      ship: { id: "ship", name: "Ship", parent_id: "", sort_key: "a0" },
    },
    tasks: {},
  };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ ...initialBoard, seq: 0 }))
    .mockImplementation((_url, init) => {
      const op = JSON.parse(init.body).ops[0];
      return Promise.resolve(
        Response.json({
          seq: 1,
          actor: "You",
          effects: {
            before: initialBoard,
            after: { ...initialBoard, tasks: { [op.task.id]: op.task } },
          },
        }),
      );
    });
  vi.stubGlobal("fetch", fetch);
  render(
    <WorkspaceProvider>
      <QuickAddBar />
    </WorkspaceProvider>,
  );
  const input = await screen.findByLabelText("Quick add");

  // Typing "@" shows @folder, @due, @priority commands
  fireEvent.change(input, { target: { value: "Release @", selectionStart: 9 } });
  expect(screen.getByRole("option", { name: /@folder/ })).toBeVisible();
  expect(screen.getByRole("option", { name: /@due/ })).toBeVisible();
  expect(screen.getByRole("option", { name: /@priority/ })).toBeVisible();

  // Pick @folder -> opens folder list -> pick Ship
  fireEvent.click(screen.getByRole("option", { name: /@folder/ }));
  expect(input).toHaveValue("Release @folder:");
  fireEvent.click(screen.getByRole("option", { name: "Ship" }));
  expect(input).toHaveValue("Release @folder:Ship ");

  // Type @due: -> pick Tomorrow
  const withDue = "Release @folder:Ship @due:";
  fireEvent.change(input, {
    target: { value: withDue, selectionStart: withDue.length },
  });
  fireEvent.click(screen.getByRole("option", { name: /Tomorrow/ }));
  expect(input).toHaveValue("Release @folder:Ship @due:tomorrow ");

  // Type @priority: -> pick High
  const withPrio = "Release @folder:Ship @due:tomorrow @priority:";
  fireEvent.change(input, {
    target: { value: withPrio, selectionStart: withPrio.length },
  });
  fireEvent.click(screen.getByRole("option", { name: "High" }));
  expect(input).toHaveValue(
    "Release @folder:Ship @due:tomorrow @priority:high ",
  );

  fireEvent.submit(input.closest("form")!);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(JSON.parse(fetch.mock.calls[1][1].body).ops[0]).toMatchObject({
    type: "create_task",
    task: {
      title: "Release",
      folder_id: "ship",
      due: "2026-12-30",
      priority: "high",
    },
  });
});
