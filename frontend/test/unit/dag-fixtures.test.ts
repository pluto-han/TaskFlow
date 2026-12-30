import { expect, it } from "vitest";
import fixture from "../../../fixtures/dag_board.json";
import keys from "../../../fixtures/sort_key.json";
import {
  acyclic,
  addDaysIso,
  deriveView,
  extractFolderTemplate,
  findPath,
  folderOpenTasks,
  instantiateTemplateOps,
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

it("unlocks single-prerequisite downstream immediately when skipped (dropped), but keeps multi-prerequisite downstream waiting", () => {
  const board: WorkspaceBoard = {
    timezone: "UTC",
    next_order: {},
    folders: { f1: folder("f1") },
    tasks: {
      p1: task("p1", { folder_id: "f1" }),
      p2: task("p2", { folder_id: "f1" }),
      sole: task("sole", { folder_id: "f1" }),
      multi: task("multi", { folder_id: "f1" }),
    },
    edges: [edge("p1", "sole"), edge("p1", "multi"), edge("p2", "multi")],
  };

  const before = deriveView(board, new Date("2026-12-29T00:00Z"));
  expect(before.summary.sole.status).toBe("waiting");
  expect(before.summary.sole.waiting_on).toBe(1);
  expect(before.summary.multi.waiting_on).toBe(2);

  // Skip p1 -> sole unlocks immediately; multi still waits on p2.
  board.tasks.p1.status = "dropped";
  const afterSkip = deriveView(board, new Date("2026-12-29T00:00Z"));
  expect(afterSkip.summary.p1.status).toBe("dropped");
  expect(afterSkip.summary.sole.status).toBe("ready");
  expect(afterSkip.summary.sole.waiting_on).toBe(0);
  expect(afterSkip.summary.multi.status).toBe("waiting");
  expect(afterSkip.summary.multi.waiting_on).toBe(1);

  // Block p2 with metadata -> status is paused and multi stays waiting.
  board.tasks.p2.paused = true;
  board.tasks.p2.block_note = "Waiting on mentor review";
  board.tasks.p2.blocked_at = 1766995200000;
  const afterBlock = deriveView(board, new Date("2026-12-29T00:00Z"));
  expect(afterBlock.summary.p2.status).toBe("paused");
  expect(afterBlock.summary.multi.status).toBe("waiting");
  expect(afterBlock.summary.multi.waiting_on).toBe(1);
});

it("extracts folder DAG template with end/start/none anchor modes and includeDetails toggle", () => {
  const board: WorkspaceBoard = {
    timezone: "UTC",
    next_order: {},
    folders: {
      rel: folder("rel", { name: "TaskFlow v1.0", icon: "rocket", color: "#1B7A52" }),
      other: folder("other", { name: "Other" }),
    },
    tasks: {
      a: task("a", {
        folder_id: "rel",
        title: "Verify migration",
        description: "Check rollback script",
        estimate_min: 45,
        priority: "high",
        due: "2026-01-10",
      }),
      b: task("b", {
        folder_id: "rel",
        title: "Cut RC",
        description: "Tag v1.0.0-rc1",
        estimate_min: 60,
        due: "2026-01-12",
      }),
      c: task("c", {
        folder_id: "rel",
        title: "Publish notes",
        due: "2026-01-13",
      }),
      arch: task("arch", {
        folder_id: "rel",
        title: "Old archived task",
        archived: true,
        due: "2026-01-01",
      }),
      ext: task("ext", { folder_id: "other", title: "External", due: "2026-01-09" }),
    },
    edges: [edge("a", "b"), edge("b", "c"), edge("ext", "a")],
  };

  const endTpl = extractFolderTemplate(board, "rel", {
    id: "tpl-1",
    name: "Software Release (vX.Y)",
    anchorMode: "end",
    includeDetails: true,
    now: 1000,
  });
  expect(endTpl.tasks).toHaveLength(3);
  expect(endTpl.tasks.map((t) => t.offset_days)).toEqual([-3, -1, 0]);
  expect(endTpl.tasks[0].description).toBe("Check rollback script");
  expect(endTpl.tasks[0].estimate_min).toBe(45);
  expect(endTpl.edges).toEqual([
    { before_key: "t1", after_key: "t2" },
    { before_key: "t2", after_key: "t3" },
  ]);

  const startSkeleton = extractFolderTemplate(board, "rel", {
    id: "tpl-2",
    name: "Release Skeleton",
    anchorMode: "start",
    includeDetails: false,
    now: 2000,
  });
  expect(startSkeleton.tasks.map((t) => t.offset_days)).toEqual([0, 2, 3]);
  expect(startSkeleton.tasks[0].description).toBeUndefined();
  expect(startSkeleton.tasks[0].estimate_min).toBeUndefined();

  const noDates = extractFolderTemplate(board, "rel", {
    id: "tpl-3",
    name: "No Dates",
    anchorMode: "none",
    includeDetails: false,
  });
  expect(noDates.tasks.map((t) => t.offset_days)).toEqual([null, null, null]);

  let seq = 0;
  const inst = instantiateTemplateOps(endTpl, {
    folderName: "Release v1.2",
    targetDate: "2026-02-15",
    existingFolders: board.folders,
    createId: () => `id-${++seq}`,
  });
  expect(inst.folderId).toBe("id-1");
  expect(inst.ops).toHaveLength(1 + 3 + 2);
  const createdTasks = inst.ops
    .filter((o) => o.type === "create_task")
    .map((o) => (o.type === "create_task" ? o.task : null)!);
  expect(createdTasks.map((t) => t.due)).toEqual([
    addDaysIso("2026-02-15", -3),
    addDaysIso("2026-02-15", -1),
    "2026-02-15",
  ]);
  expect(createdTasks.every((t) => t.status === "open" && t.folder_id === "id-1")).toBe(true);
});
