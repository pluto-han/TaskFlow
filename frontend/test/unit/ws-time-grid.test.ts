import { describe, expect, it } from "vitest";
import type { WorkspaceBoard } from "../../src/workspace/dag";
import {
  exportWorkspaceJSON,
  parseImport,
} from "../../src/workspace/importExport";
import {
  computeDownstreamShifts,
  detectScheduleInversions,
  formatDurationClock,
  formatDurationShort,
  formatMinuteOfDay,
  layoutDayEvents,
  snapMinutes,
  summarizeDailyStats,
} from "../../src/workspace/timeGrid";

describe("timeGrid layout and snapping", () => {
  it("lays out 3 overlapping events into equal-width columns", () => {
    const placed = layoutDayEvents([
      { id: "a", startMin: 780, durationMin: 60 }, // 13:00-14:00
      { id: "b", startMin: 780, durationMin: 30 }, // 13:00-13:30
      { id: "c", startMin: 750, durationMin: 45 }, // 12:30-13:15
    ]);
    expect(placed).toHaveLength(3);
    for (const p of placed) {
      expect(p.colCount).toBe(3);
      expect(p.widthPct).toBeCloseTo(100 / 3, 4);
    }
    expect(new Set(placed.map((p) => p.col))).toEqual(new Set([0, 1, 2]));
  });

  it("enforces 24px minimum height and clips midnight overflow", () => {
    const placed = layoutDayEvents([
      { id: "short", startMin: 540, durationMin: 10 },
      { id: "late", startMin: 1410, durationMin: 60 }, // 23:30 + 60m -> clipped at 24:00
    ]);
    const shortEv = placed.find((p) => p.id === "short")!;
    const lateEv = placed.find((p) => p.id === "late")!;
    expect(shortEv.heightPx).toBe(24);
    expect(shortEv.clipped).toBe(false);
    expect(lateEv.clipped).toBe(true);
    expect(lateEv.heightPx).toBeCloseTo(37, 1);
  });

  it("snaps to 15m default and 5m Alt precision", () => {
    expect(snapMinutes(548, 15)).toBe(555);
    expect(snapMinutes(548, 5)).toBe(550);
    expect(snapMinutes(-10, 15)).toBe(0);
    expect(snapMinutes(1500, 15)).toBe(1425);
  });

  it("formats times and durations cleanly", () => {
    expect(formatMinuteOfDay(630)).toBe("10:30");
    expect(formatMinuteOfDay(630, true)).toBe("10:30a");
    expect(formatMinuteOfDay(810, true)).toBe("1:30p");
    expect(formatDurationShort(90)).toBe("1h 30m");
    expect(formatDurationClock(90)).toBe("1:30");
  });
});

describe("DAG schedule inversions and daily stats", () => {
  const board: WorkspaceBoard = {
    timezone: "UTC",
    folders: {},
    next_order: {},
    edges: [{ before_id: "a", after_id: "b" }],
    tasks: {
      a: {
        id: "a",
        folder_id: "",
        title: "Upstream",
        description: "",
        sort_key: "a0",
        status: "open",
        start_date: "",
        due_from: "",
        due: "2026-12-29",
        paused: false,
        archived: false,
        number: 1,
        created_at: 1,
        version: 1,
        estimate_min: 60,
        scheduled_date: "2026-12-29",
        scheduled_start_min: 840, // 14:00
        scheduled_duration_min: 60,
      },
      b: {
        id: "b",
        folder_id: "",
        title: "Downstream",
        description: "",
        sort_key: "a1",
        status: "open",
        start_date: "",
        due_from: "",
        due: "2026-12-29",
        paused: false,
        archived: false,
        number: 2,
        created_at: 2,
        version: 1,
        estimate_min: 45,
        scheduled_date: "2026-12-29",
        scheduled_start_min: 660, // 11:00 (before Upstream ends at 15:00)
        scheduled_duration_min: 60,
      },
      c: {
        id: "c",
        folder_id: "",
        title: "Done task",
        description: "",
        sort_key: "a2",
        status: "done",
        start_date: "",
        due_from: "",
        due: "",
        paused: false,
        archived: false,
        number: 3,
        created_at: 3,
        completed_at: Date.UTC(2026, 11, 29, 10, 0, 0),
        version: 1,
        estimate_min: 30,
      },
    },
  };

  it("detects when downstream is scheduled before prerequisite ends", () => {
    const inv = detectScheduleInversions(board);
    expect(inv.get("b")).toEqual(["a"]);
    expect(inv.has("a")).toBe(false);
  });

  it("computes downstream shift proposals when upstream moves later", () => {
    const shifts = computeDownstreamShifts(board, "a", "2026-12-29", 840, 60);
    expect(shifts).toHaveLength(1);
    expect(shifts[0]).toMatchObject({
      nextDate: "2026-12-29",
      nextStartMin: 900,
    });
  });

  it("summarizes remaining, completed, and free daily minutes", () => {
    const stats = summarizeDailyStats(board, "2026-12-29", 9, 18);
    expect(stats).toEqual({
      remainingMin: 105,
      completedMin: 30,
      scheduledMin: 120,
      freeMin: 420,
      completedCount: 1,
      remainingCount: 2,
      workEndLabel: "6 PM",
    });
  });

  it("separates back-to-back 15m blocks so 24px minimum height never occludes resize handles", () => {
    const placed = layoutDayEvents([
      { id: "s1", startMin: 900, durationMin: 15 }, // 15:00
      { id: "s2", startMin: 915, durationMin: 15 }, // 15:15
    ]);
    expect(placed).toHaveLength(2);
    expect(placed[0].colCount).toBe(2);
    expect(placed[1].colCount).toBe(2);
    expect(new Set(placed.map((p) => p.col))).toEqual(new Set([0, 1]));
  });

  it("detects cross-midnight inversions and propagates multi-hop A->B->C shifts with next-day rollover", () => {
    const chainBoard: WorkspaceBoard = {
      timezone: "UTC",
      folders: {},
      next_order: {},
      edges: [
        { before_id: "a", after_id: "b" },
        { before_id: "b", after_id: "c" },
      ],
      tasks: {
        a: {
          ...board.tasks.a,
          id: "a",
          scheduled_date: "2026-12-28",
          scheduled_start_min: 1410, // 23:30
          scheduled_duration_min: 60, // ends 2026-12-29 00:30
        },
        b: {
          ...board.tasks.b,
          id: "b",
          scheduled_date: "2026-12-29",
          scheduled_start_min: 0, // 00:00 (inverted!)
          scheduled_duration_min: 60,
        },
        c: {
          ...board.tasks.b,
          id: "c",
          scheduled_date: "2026-12-29",
          scheduled_start_min: 45, // 00:45 (will collide once b shifts to 00:30-01:30)
          scheduled_duration_min: 60,
        },
      },
    };

    const inv = detectScheduleInversions(chainBoard);
    expect(inv.get("b")).toEqual(["a"]);

    // Propagate A -> B -> C
    const shifts = computeDownstreamShifts(
      chainBoard,
      "a",
      "2026-12-29",
      1380, // 23:00
      30, // ends 23:30 -> B (60m) cannot fit on 2026-12-29, rolls to 2026-12-30 09:00, C rolls to 10:00
    );
    expect(shifts).toHaveLength(2);
    expect(shifts[0]).toMatchObject({
      task: { id: "b" },
      nextDate: "2026-12-30",
      nextStartMin: 540,
    });
    expect(shifts[1]).toMatchObject({
      task: { id: "c" },
      nextDate: "2026-12-30",
      nextStartMin: 600,
    });
  });

  it("computes Free time using merged work-window interval union and yesterday-scheduled completed duration", () => {
    const overlapBoard: WorkspaceBoard = {
      timezone: "UTC",
      folders: {},
      next_order: {},
      edges: [],
      tasks: {
        o1: { ...board.tasks.a, id: "o1", scheduled_start_min: 600, scheduled_duration_min: 60, estimate_min: 60 },
        o2: { ...board.tasks.a, id: "o2", scheduled_start_min: 600, scheduled_duration_min: 60, estimate_min: 60 },
        o3: { ...board.tasks.a, id: "o3", scheduled_start_min: 600, scheduled_duration_min: 60, estimate_min: 60 },
        sep: { ...board.tasks.a, id: "sep", scheduled_start_min: 720, scheduled_duration_min: 60, estimate_min: 60 },
        d1: {
          ...board.tasks.c,
          id: "d1",
          estimate_min: undefined,
          scheduled_date: "2026-12-28",
          scheduled_start_min: 600,
          scheduled_duration_min: 90,
          completed_at: Date.UTC(2026, 11, 29, 10, 0, 0),
        },
        s1: { ...board.tasks.c, id: "s1", estimate_min: 15, scheduled_date: "2026-12-29", scheduled_start_min: 900, scheduled_duration_min: 15, completed_at: Date.UTC(2026, 11, 29, 15, 15, 0) },
        s2: { ...board.tasks.c, id: "s2", estimate_min: 15, scheduled_date: "2026-12-29", scheduled_start_min: 915, scheduled_duration_min: 15, completed_at: Date.UTC(2026, 11, 29, 15, 30, 0) },
      },
    };
    const stats = summarizeDailyStats(overlapBoard, "2026-12-29", 9, 18);
    // Work window 9h (540m) - occupied union (60 + 60 + 30 = 150m) = 390m (6h 30m)
    expect(stats.freeMin).toBe(390);
    // Completed: 90 (d1 from yesterday's scheduled_duration_min) + 15 + 15 = 120m
    expect(stats.completedMin).toBe(120);
  });

  it("round-trips timeboxing fields through JSON export and import", () => {
    const uid = "11111111-1111-4111-8111-111111111111";
    const srcBoard: WorkspaceBoard = {
      timezone: "UTC",
      folders: {},
      next_order: {},
      edges: [],
      tasks: {
        [uid]: { ...board.tasks.a, id: uid },
      },
    };
    const emptyBoard: WorkspaceBoard = {
      timezone: "UTC",
      folders: {},
      next_order: {},
      edges: [],
      tasks: {},
    };
    const json = exportWorkspaceJSON(srcBoard);
    const ops = parseImport(json, emptyBoard);
    const taskOp = ops.find(
      (op) => op.type === "create_task" && op.task.title === "Upstream",
    );
    expect(taskOp).toBeDefined();
    if (taskOp && taskOp.type === "create_task") {
      expect(taskOp.task.estimate_min).toBe(60);
      expect(taskOp.task.scheduled_date).toBe("2026-12-29");
      expect(taskOp.task.scheduled_start_min).toBe(840);
      expect(taskOp.task.scheduled_duration_min).toBe(60);
    }
  });
});
