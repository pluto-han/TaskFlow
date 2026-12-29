import { expect, it } from "vitest";
import fixture from "../../../fixtures/dag_board.json";
import keys from "../../../fixtures/sort_key.json";
import {
  acyclic,
  deriveView,
  findPath,
  folderOpenTasks,
  sortKeyAfter,
  sortKeyBefore,
  sortKeyBetween,
  transitiveReduction,
  type WorkspaceBoard,
  type WorkspaceFolder,
  type WorkspaceTask,
} from "../../src/workspace/dag";

function task(id: string, fields: Partial<WorkspaceTask> = {}): WorkspaceTask {
  return {
    id,
    folder_id: "",
    title: "",
    description: "",
    sort_key: "",
    status: "open",
    start_date: "",
    due_from: "",
    due: "",
    paused: false,
    archived: false,
    number: 0,
    created_at: 0,
    version: 0,
    ...fields,
  };
}

function folder(
  id: string,
  fields: Partial<WorkspaceFolder> = {},
): WorkspaceFolder {
  return {
    id,
    parent_id: "",
    name: "",
    color: "",
    icon: "",
    description: "",
    sort_mode: "manual",
    sort_key: "",
    archived: false,
    hidden_from_next: false,
    version: 0,
    ...fields,
  };
}

function edge(before_id: string, after_id: string) {
  return { before_id, after_id };
}

// The shared Go fixture uses camelCase and omits zero values. Snapshot DTOs do neither.
function fixtureBoard(): WorkspaceBoard {
  const { folders, tasks, edges, timezone } = fixture.board;
  const board: WorkspaceBoard = {
    timezone,
    folders: {},
    tasks: {},
    edges: edges.map((e) => edge(e.beforeID, e.afterID)),
    next_order: {},
  };
  for (const f of Object.values(folders)) {
    board.folders[f.id] = folder(f.id, {
      hidden_from_next: "hiddenFromNext" in f && f.hiddenFromNext,
    });
  }
  for (const t of Object.values(tasks)) {
    board.tasks[t.id] = task(t.id, {
      folder_id: t.folderID,
      sort_key: "sortKey" in t ? t.sortKey : "",
      start_date: "startDate" in t ? t.startDate : "",
      due_from: "dueFrom" in t ? t.dueFrom : "",
      due: "due" in t ? t.due : "",
    });
  }
  return board;
}

it.each(keys)(
  "generates the shared key between '%s' and '%s'",
  (a, b, want) => {
    expect(sortKeyBetween(a, b)).toBe(want);
    if (!a) expect(sortKeyBefore(b)).toBe(want);
    if (!b) expect(sortKeyAfter(a)).toBe(want);
  },
);

it("rejects invalid bounds and exhausted keys", () => {
  expect(() => sortKeyBetween("a1", "a0")).toThrow();
  expect(() => sortKeyBetween("a0", "a0")).toThrow();
  expect(() => sortKeyBefore("a0!")).toThrow();
  expect(() => sortKeyBetween("a0", "a0" + "0".repeat(61) + "1")).toThrow();
});

it("finds the shortest cycle witness with sorted BFS tie-breaking", () => {
  const { edges } = fixtureBoard();
  const { beforeID, afterID } = fixture.cycleEdge;
  expect(acyclic(edges)).toBe(true);
  expect(acyclic([...edges, edge(beforeID, afterID)])).toBe(false);
  expect(findPath(edges, afterID, beforeID)).toEqual(fixture.path);
  expect(findPath(edges, beforeID, afterID)).toBeNull();
  expect(findPath(edges, "A", "A")).toEqual(["A"]);
});

it("reduces redundant and duplicate edges in topological order", () => {
  const { edges } = fixtureBoard();
  const redundant = [...edges, edges[0], edge("A", "B")];
  expect(findPath(redundant, "A", "B")).toEqual(["A", "B"]);
  expect(transitiveReduction(redundant)).toEqual([
    edge("A", "X"),
    edge("A", "Y"),
    edge("X", "B"),
    edge("Y", "B"),
  ]);
});

it("recomputes readiness at New York midnight after the DST change", () => {
  const board = fixtureBoard();
  fixture.instants.forEach((instant, i) => {
    const view = deriveView(board, new Date(instant));
    expect(view.summary.A).toEqual({
      status: fixture.statuses[i],
      not_started: i === 0,
      waiting_on: 0,
      steps: fixture.steps,
      unlocks: fixture.unlocks,
      effective_deadline: fixture.deadline,
    });
    expect(view.summary.B).toMatchObject({
      steps: { step: 3, total: 3 },
      waiting_on: 2,
      effective_deadline: "2026-12-30T24:00",
    });
    expect(view.next_tasks).toEqual(i ? fixture.next : []);
  });
});

it.each(["manual", "due", "start", "created"] as const)(
  "respects indirect dependencies in %s mode",
  (mode) => {
    const board = fixtureBoard();
    board.folders.F.sort_mode = mode;
    expect(folderOpenTasks(board, "F")).toEqual(fixture.folder);
  },
);

it.each(["paused", "archived", "done", "dropped"] as const)(
  "applies %s priority and blocking",
  (status) => {
    const closed = status === "done" || status === "dropped";
    const board: WorkspaceBoard = {
      timezone: "",
      next_order: {},
      folders: { F: folder("F", { archived: status !== "paused" }) },
      tasks: {
        a: task("a", {
          folder_id: "F",
          paused: true,
          status: closed ? status : "open",
        }),
        b: task("b"),
      },
      edges: [edge("a", "b")],
    };
    const { summary } = deriveView(board);
    expect(summary.a.status).toBe(status);
    expect(summary.b.status).toBe(closed ? "ready" : "waiting");
    expect(summary.a.unlocks).toBe(closed ? 0 : 1);
  },
);

it("orders Next by deadline, override, folder DFS rank, key and ID, and folders by mode", () => {
  const board: WorkspaceBoard = {
    timezone: "",
    next_order: { f: "a0" },
    edges: [],
    folders: {
      root: folder("root", { sort_key: "a0" }),
      child: folder("child", { parent_id: "root" }),
      hidden: folder("hidden", { hidden_from_next: true }),
    },
    tasks: {
      a: task("a", {
        folder_id: "root",
        sort_key: "a1",
        created_at: 2,
        start_date: "2026-03-07",
      }),
      b: task("b", {
        folder_id: "root",
        sort_key: "a1",
        created_at: 1,
        start_date: "2026-03-08",
      }),
      c: task("c", {
        folder_id: "root",
        sort_key: "a0",
        created_at: 3,
        due: "2026-03-09",
      }),
      d: task("d", { folder_id: "child", sort_key: "a0" }),
      e: task("e", { folder_id: "hidden" }),
      f: task("f", { folder_id: "child", sort_key: "a1" }),
    },
  };
  const now = new Date("2026-03-09T00:00Z");
  const view = deriveView(board, now);
  expect(view.next_tasks).toEqual(["c", "f", "a", "b", "d"]);
  expect(view.summary.e.status).toBe("ready");
  const expected = {
    manual: ["c", "a", "b"],
    due: ["c", "a", "b"],
    created: ["b", "a", "c"],
    start: ["a", "b", "c"],
  };
  for (const mode of Object.keys(expected) as WorkspaceFolder["sort_mode"][]) {
    board.folders.root.sort_mode = mode;
    expect(folderOpenTasks(board, "root")).toEqual(expected[mode]);
  }
  board.tasks.b.sort_key = "Zz";
  expect(deriveView(board, now).next_tasks).toEqual(["c", "f", "b", "a", "d"]);
});

it("drains external prerequisites before comparing ready local tasks", () => {
  const board = fixtureBoard();
  board.edges = [edge("Y", "B")];
  expect(folderOpenTasks(board, "F")).toEqual(["B", "A"]);
});

it("rejects cycles, dangling endpoints and disconnected folder trees", () => {
  const board = fixtureBoard();
  expect(() => deriveView({ ...board, edges: [edge("A", "A")] })).toThrow();
  expect(() =>
    deriveView({ ...board, edges: [edge("A", "missing")] }),
  ).toThrow();
  board.folders.F.parent_id = "F";
  expect(() => deriveView(board)).toThrow();
});

it("ranks Inbox tasks (empty folder_id) ahead of folders and unlocks cross-project follow-ups", () => {
  const { folders, tasks, edges } = fixture.inbox.board;
  const board: WorkspaceBoard = {
    timezone: "UTC",
    folders: {},
    tasks: {},
    edges: edges.map((e) => edge(e.beforeID, e.afterID)),
    next_order: {},
  };
  for (const f of Object.values(folders)) {
    board.folders[f.id] = folder(f.id, {
      pinned: "pinned" in f && f.pinned === true,
    });
  }
  for (const t of Object.values(tasks)) {
    board.tasks[t.id] = task(t.id, {
      folder_id: t.folderID,
      sort_key: "sortKey" in t ? t.sortKey : "",
      due: "due" in t ? t.due : "",
    });
  }
  const before = deriveView(board, new Date("2026-12-29T00:00Z"));
  expect(before.summary.A.effective_deadline).toBe(fixture.inbox.deadline);
  expect(before.summary.A.unlocks).toBe(1);
  expect(before.next_tasks).toEqual(fixture.inbox.next);

  board.tasks.A.status = "done";
  const after = deriveView(board, new Date("2026-12-29T00:00Z"));
  expect(after.summary.B.status).toBe("ready");
  expect(after.next_tasks).toEqual(fixture.inbox.afterDone);
});
