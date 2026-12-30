import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_WORKSPACE_PREFS,
  type WorkspaceBoard,
} from "../../src/workspace/dag";
import { parseImport } from "../../src/workspace/importExport";
import {
  EXTERNAL_CONFLICT_COPY_FILENAME,
  ExternalSyncConflictError,
  ExternalSyncScheduler,
  createDefaultExternalSyncConfig,
  parseBackupEnvelope,
  serializeBackupEnvelope,
  type ExternalSyncTarget,
} from "../../src/workspace/storage/externalSync";

function makeBoard(taskTitles: string[]): WorkspaceBoard {
  const tasks: WorkspaceBoard["tasks"] = {};
  taskTitles.forEach((title, idx) => {
    const id = `00000000-0000-4000-8000-00000000000${idx + 1}`;
    tasks[id] = {
      id,
      folder_id: "",
      title,
      description: "",
      sort_key: `a${idx}`,
      status: "open",
      start_date: "",
      due_from: "",
      due: "",
      paused: false,
      archived: false,
      number: idx + 1,
      created_at: 1000,
      version: 1,
    };
  });
  return {
    folders: {},
    tasks,
    edges: [],
    next_order: {},
    timezone: "UTC",
    prefs: { ...DEFAULT_WORKSPACE_PREFS },
    prefs_version: 0,
  };
}

function createMockTarget() {
  let remoteJson: string | null = null;
  let remoteEtag: string | undefined = undefined;
  const conflictCopies: Record<string, string> = {};
  let permission: "granted" | "prompt" | "denied" = "granted";
  let force412Once = false;

  const target: ExternalSyncTarget = {
    kind: "fs-directory",
    displayName: "iCloud Drive",
    checkPermission: vi.fn(async () => permission),
    requestPermission: vi.fn(async () => {
      permission = "granted";
      return true;
    }),
    testConnection: vi.fn(async () => {}),
    readMeta: vi.fn(async () => {
      if (!remoteJson) return null;
      const env = parseBackupEnvelope(remoteJson);
      return {
        etag: remoteEtag,
        revision: env.revision,
        exportedAt: env.exported_at,
        taskCount: Object.keys(env.board.tasks).length,
      };
    }),
    readSnapshot: vi.fn(async () => {
      if (!remoteJson) throw new Error("Not found");
      return remoteJson;
    }),
    writeSnapshot: vi.fn(async (json: string, expectedEtag?: string) => {
      if (force412Once) {
        force412Once = false;
        throw new ExternalSyncConflictError();
      }
      if (expectedEtag && remoteEtag && expectedEtag !== remoteEtag) {
        throw new ExternalSyncConflictError();
      }
      remoteJson = json;
      const env = parseBackupEnvelope(json);
      remoteEtag = `etag-rev-${env.revision}`;
      return { etag: remoteEtag };
    }),
    writeConflictCopy: vi.fn(async (json: string, filename: string) => {
      conflictCopies[filename] = json;
    }),
  };

  return {
    target,
    setRemote(board: WorkspaceBoard, revision: number, etag: string) {
      remoteJson = serializeBackupEnvelope({
        board,
        revision,
        deviceId: "other-device",
        exportedAt: "2026-12-30T10:00:00.000Z",
      });
      remoteEtag = etag;
    },
    setPermission(next: "granted" | "prompt" | "denied") {
      permission = next;
    },
    setForce412Once() {
      force412Once = true;
    },
    getRemoteJson: () => remoteJson,
    getConflictCopies: () => conflictCopies,
  };
}

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe("ExternalSyncScheduler", () => {
  it("debounces local edits, runs periodic checks, and writes versioned envelopes", async () => {
    vi.useFakeTimers();
    let board = makeBoard(["Task 1"]);
    const revision = 1;
    const mock = createMockTarget();

    const scheduler = new ExternalSyncScheduler({
      target: mock.target,
      initialConfig: {
        ...createDefaultExternalSyncConfig(),
        interval: "15m",
      },
      getSnapshot: async () => ({ board, revision, deviceId: "dev-a" }),
      replaceBoard: async (next) => {
        board = next;
      },
      debounceMs: 30_000,
      now: () => Date.now(),
      persistConfig: () => {},
    });

    scheduler.start();
    scheduler.notifyLocalChange();
    expect(mock.target.writeSnapshot).not.toHaveBeenCalled();

    // Advance past 30s debounce
    await vi.advanceTimersByTimeAsync(30_000);
    expect(mock.target.writeSnapshot).toHaveBeenCalledTimes(1);
    expect(scheduler.getState().status).toBe("idle");
    expect(scheduler.getState().config.lastRevision).toBe(1);

    // Periodic tick with no local edits checks and skips redundant write
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
    expect(mock.target.writeSnapshot).toHaveBeenCalledTimes(1);
    expect(scheduler.getState().config.logs[0].message).toBe(
      "Checked · Already up to date",
    );

    scheduler.stop();
  });

  it("blocks silent overwrite on ETag/revision mismatch and supports Use backup, Save copy, and Overwrite", async () => {
    let board = makeBoard(["Local Task"]);
    let revision = 1;
    const mock = createMockTarget();

    const scheduler = new ExternalSyncScheduler({
      target: mock.target,
      getSnapshot: async () => ({ board, revision, deviceId: "dev-a" }),
      replaceBoard: async (next) => {
        board = next;
        revision += 1;
      },
      persistConfig: () => {},
    });

    // Initial sync succeeds
    expect(await scheduler.syncNow()).toBe(true);
    expect(scheduler.getState().config.lastEtag).toBe("etag-rev-1");

    // Another device updates remote to rev 2 while local edits to rev 2
    mock.setRemote(makeBoard(["Remote A", "Remote B"]), 2, "etag-other-2");
    board = makeBoard(["Local Task", "Local New"]);
    revision = 2;
    scheduler.notifyLocalChange();

    // Pre-write check pauses auto-sync and enters conflict state
    expect(await scheduler.syncNow()).toBe(false);
    expect(scheduler.getState().status).toBe("conflict");
    expect(scheduler.getState().conflict?.localTaskCount).toBe(2);
    expect(scheduler.getState().conflict?.remoteTaskCount).toBe(2);

    // 1) Save copy preserves remote and writes conflict copy file
    expect(await scheduler.resolveConflict("save_copy")).toBe(true);
    expect(scheduler.getState().status).toBe("idle");
    expect(
      mock.getConflictCopies()[EXTERNAL_CONFLICT_COPY_FILENAME],
    ).toBeDefined();
    expect(
      parseBackupEnvelope(mock.getRemoteJson()!).board.tasks[
        "00000000-0000-4000-8000-000000000001"
      ].title,
    ).toBe("Remote A");

    // 2) Trigger another conflict and resolve with Use backup
    mock.setRemote(makeBoard(["Remote Winner"]), 5, "etag-other-5");
    revision = 3;
    expect(await scheduler.syncNow()).toBe(false);
    expect(scheduler.getState().status).toBe("conflict");
    expect(await scheduler.resolveConflict("use_backup")).toBe(true);
    expect(
      board.tasks["00000000-0000-4000-8000-000000000001"].title,
    ).toBe("Remote Winner");

    // 3) Trigger 412 race conflict on write and resolve with Overwrite
    mock.setForce412Once();
    board = makeBoard(["Force Local"]);
    revision = 6;
    expect(await scheduler.syncNow()).toBe(false);
    expect(scheduler.getState().status).toBe("conflict");
    expect(await scheduler.resolveConflict("overwrite")).toBe(true);
    expect(
      parseBackupEnvelope(mock.getRemoteJson()!).board.tasks[
        "00000000-0000-4000-8000-000000000001"
      ].title,
    ).toBe("Force Local");
  });

  it("pauses when folder permission needs re-authorization and resumes on reauthorize()", async () => {
    const board = makeBoard(["Task 1"]);
    const mock = createMockTarget();
    mock.setPermission("prompt");

    const scheduler = new ExternalSyncScheduler({
      target: mock.target,
      getSnapshot: async () => ({ board, revision: 1, deviceId: "dev-a" }),
      replaceBoard: async () => {},
      persistConfig: () => {},
    });

    expect(await scheduler.syncNow()).toBe(false);
    expect(scheduler.getState().status).toBe("permission_required");
    expect(mock.target.writeSnapshot).not.toHaveBeenCalled();

    expect(await scheduler.reauthorize()).toBe(true);
    expect(scheduler.getState().status).toBe("idle");
    expect(mock.target.writeSnapshot).toHaveBeenCalledTimes(1);
  });

  it("allows manual parseImport to import external sync backup envelopes", () => {
    const json = serializeBackupEnvelope({
      board: makeBoard(["Synced Task"]),
      revision: 3,
      deviceId: "dev-a",
    });
    const ops = parseImport(json, makeBoard([]));
    expect(ops).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "create_task",
          task: expect.objectContaining({ title: "Synced Task" }),
        }),
      ]),
    );
  });
});
