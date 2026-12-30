import { describe, expect, it } from "vitest";
import { ApiError } from "../../src/api/client";
import {
  DEFAULT_WORKSPACE_PREFS,
  type WorkspaceBoard,
} from "../../src/workspace/dag";
import {
  findDependencyPath,
  isValidSortKey,
  planLocalMutation,
  planLocalUndo,
} from "../../src/workspace/storage/localValidator";

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";
const ID_C = "33333333-3333-4333-8333-333333333333";
const FOLDER_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const FOLDER_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function emptyBoard(): WorkspaceBoard {
  return {
    folders: {},
    tasks: {},
    edges: [],
    next_order: {},
    timezone: "UTC",
    prefs: { ...DEFAULT_WORKSPACE_PREFS },
    prefs_version: 0,
  };
}

describe("localValidator", () => {
  it("allocates monotonic task numbers and tracks created_at / completed_at", () => {
    const step1 = planLocalMutation(
      emptyBoard(),
      [
        { type: "create_task", task: { id: ID_A, title: "First" } },
        { type: "create_task", task: { id: ID_B, title: "Second" } },
      ],
      { now: 1000, nextTaskNumber: 1 },
    );
    expect(step1.board.tasks[ID_A].number).toBe(1);
    expect(step1.board.tasks[ID_B].number).toBe(2);
    expect(step1.board.tasks[ID_A].created_at).toBe(1000);
    expect(step1.board.tasks[ID_A].completed_at).toBe(0);
    expect(step1.nextTaskNumber).toBe(3);

    const step2 = planLocalMutation(
      step1.board,
      [
        {
          type: "update_task",
          expected_version: 1,
          task: { ...step1.board.tasks[ID_A], status: "done" },
        },
      ],
      { now: 5000, nextTaskNumber: step1.nextTaskNumber },
    );
    expect(step2.board.tasks[ID_A].number).toBe(1);
    expect(step2.board.tasks[ID_A].completed_at).toBe(5000);
    expect(step2.board.tasks[ID_A].version).toBe(2);
  });

  it("rejects direct and multi-hop dependency cycles with canonical cyclePath", () => {
    const { board } = planLocalMutation(
      emptyBoard(),
      [
        { type: "create_task", task: { id: ID_A, title: "A" } },
        { type: "create_task", task: { id: ID_B, title: "B" } },
        { type: "create_task", task: { id: ID_C, title: "C" } },
        { type: "add_dependency", edge: { before_id: ID_A, after_id: ID_B } },
        { type: "add_dependency", edge: { before_id: ID_B, after_id: ID_C } },
      ],
      { now: 1000 },
    );

    expect(findDependencyPath(board.edges, ID_A, ID_C)).toEqual([
      ID_A,
      ID_B,
      ID_C,
    ]);

    let caught: unknown;
    try {
      planLocalMutation(board, [
        { type: "add_dependency", edge: { before_id: ID_C, after_id: ID_A } },
      ]);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ApiError);
    expect((caught as ApiError).code).toBe("CYCLE_DETECTED");
    expect((caught as ApiError).cyclePath).toEqual([ID_A, ID_B, ID_C]);

    // Self-loop is also rejected.
    expect(() =>
      planLocalMutation(board, [
        { type: "add_dependency", edge: { before_id: ID_A, after_id: ID_A } },
      ]),
    ).toThrow(ApiError);
  });

  it("validates priority and timeboxing invariants", () => {
    const base = emptyBoard();

    // Invalid priority
    expect(() =>
      planLocalMutation(base, [
        {
          type: "create_task",
          task: {
            id: ID_A,
            title: "Bad priority",
            priority: "urgent" as never,
          },
        },
      ]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_INPUT" }));

    // Half-baked timeblock: start/duration without scheduled_date
    expect(() =>
      planLocalMutation(base, [
        {
          type: "create_task",
          task: {
            id: ID_A,
            title: "Missing date",
            scheduled_start_min: 600,
            scheduled_duration_min: 30,
          },
        },
      ]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_INPUT" }));

    // Half-baked timeblock: start without duration
    expect(() =>
      planLocalMutation(base, [
        {
          type: "create_task",
          task: {
            id: ID_A,
            title: "Missing duration",
            scheduled_date: "2026-12-30",
            scheduled_start_min: 600,
          },
        },
      ]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_INPUT" }));

    // Out-of-range estimate_min
    expect(() =>
      planLocalMutation(base, [
        {
          type: "create_task",
          task: {
            id: ID_A,
            title: "Bad estimate",
            estimate_min: 0,
          },
        },
      ]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_INPUT" }));

    // Valid date-only schedule and valid full timeblock
    const ok = planLocalMutation(base, [
      {
        type: "create_task",
        task: {
          id: ID_A,
          title: "Date only",
          priority: "high",
          scheduled_date: "2026-12-30",
        },
      },
      {
        type: "create_task",
        task: {
          id: ID_B,
          title: "Full timeblock",
          priority: "low",
          estimate_min: 45,
          scheduled_date: "2026-12-30",
          scheduled_start_min: 540,
          scheduled_duration_min: 60,
        },
      },
    ]);
    expect(ok.board.tasks[ID_A].scheduled_date).toBe("2026-12-30");
    expect(ok.board.tasks[ID_B].scheduled_duration_min).toBe(60);
  });

  it("enforces folder uniqueness, parent cycles, and cascading delete", () => {
    const step1 = planLocalMutation(emptyBoard(), [
      { type: "create_folder", folder: { id: FOLDER_1, name: "Work" } },
      {
        type: "create_folder",
        folder: { id: FOLDER_2, name: "Sub", parent_id: FOLDER_1 },
      },
      {
        type: "create_task",
        task: { id: ID_A, title: "Inside sub", folder_id: FOLDER_2 },
      },
    ]);

    // Duplicate sibling name -> CONFLICT
    expect(() =>
      planLocalMutation(step1.board, [
        { type: "create_folder", folder: { id: ID_C, name: "Work" } },
      ]),
    ).toThrowError(expect.objectContaining({ code: "CONFLICT" }));

    // Folder parent cycle -> INVALID_REQUEST
    expect(() =>
      planLocalMutation(step1.board, [
        {
          type: "update_folder",
          folder: { ...step1.board.folders[FOLDER_1], parent_id: FOLDER_2 },
        },
      ]),
    ).toThrowError(expect.objectContaining({ code: "INVALID_REQUEST" }));

    // Cascading delete removes child folder and its tasks
    const deleted = planLocalMutation(step1.board, [
      { type: "delete_folder", folder: { id: FOLDER_1 } },
    ]);
    expect(deleted.board.folders).toEqual({});
    expect(deleted.board.tasks).toEqual({});
  });

  it("supports exact undo and rejects stale undo with UNDO_CONFLICT", () => {
    const step1 = planLocalMutation(
      emptyBoard(),
      [
        { type: "create_task", task: { id: ID_A, title: "Draft" } },
        { type: "create_task", task: { id: ID_B, title: "Review" } },
      ],
      { now: 1000 },
    );
    const step2 = planLocalMutation(
      step1.board,
      [
        {
          type: "update_task",
          task: { ...step1.board.tasks[ID_A], status: "done" },
        },
        { type: "add_dependency", edge: { before_id: ID_A, after_id: ID_B } },
      ],
      { now: 2000 },
    );

    const undone = planLocalUndo(step2.board, step2.effects);
    expect(undone.board.tasks[ID_A].status).toBe("open");
    expect(undone.board.edges).toEqual([]);

    // Modifying task A after step2 makes undoing step2 fail with UNDO_CONFLICT
    const step3 = planLocalMutation(step2.board, [
      {
        type: "update_task",
        task: { ...step2.board.tasks[ID_A], title: "Renamed" },
      },
    ]);
    expect(() => planLocalUndo(step3.board, step2.effects)).toThrowError(
      expect.objectContaining({ code: "UNDO_CONFLICT" }),
    );
  });

  it("validates fractional-indexing sort keys", () => {
    expect(isValidSortKey("a0")).toBe(true);
    expect(isValidSortKey("a0V")).toBe(true);
    expect(isValidSortKey("")).toBe(false);
    expect(isValidSortKey("a00")).toBe(false);
    expect(isValidSortKey("A00000000000000000000000000")).toBe(false);
  });
});
