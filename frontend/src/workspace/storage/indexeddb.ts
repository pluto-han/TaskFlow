import { ApiError } from "../../api/client";
import type { Batch, Operation } from "../../api/dag";
import { generateUUID } from "../../lib/uuid";
import {
  DEFAULT_WORKSPACE_PREFS,
  resolveWorkspacePrefs,
  type WorkspaceBoard,
  type WorkspaceTemplate,
} from "../dag";
import { exportWorkspaceJSON, parseTaskFlowImport } from "../importExport";
import type { WorkspaceStorageDriver } from "./driver";
import {
  isValidTimezone,
  planLocalMutation,
  planLocalUndo,
  validateBoard,
} from "./localValidator";

export const LOCAL_DB_NAME = "taskflow_local_v1";
export const LOCAL_DB_VERSION = 2;
export const DEFAULT_MAX_UNDO_ENTRIES = 50;

export interface LocalWorkspaceMeta {
  seq: number;
  next_task_number: number;
  revision: number;
  device_id: string;
}

export interface LocalPersistedState {
  meta: LocalWorkspaceMeta;
  board: WorkspaceBoard;
  undoLog: Batch[];
}

export interface LocalRecordStore {
  load(): Promise<LocalPersistedState | null>;
  save(
    meta: LocalWorkspaceMeta,
    board: WorkspaceBoard,
    newBatch?: Batch,
    pruneSeqs?: number[],
  ): Promise<void>;
  replaceAll(
    meta: LocalWorkspaceMeta,
    board: WorkspaceBoard,
    undoLog: Batch[],
  ): Promise<void>;
  listTemplates(): Promise<WorkspaceTemplate[]>;
  saveTemplate(template: WorkspaceTemplate): Promise<WorkspaceTemplate>;
  deleteTemplate(id: string): Promise<void>;
}

export interface IndexedDBDriver extends WorkspaceStorageDriver {
  readonly mode: "local";
  getMeta(): Promise<LocalWorkspaceMeta>;
  exportJson(): Promise<string>;
  importJson(rawJson: string): Promise<Batch>;
  replaceBoard(board: WorkspaceBoard): Promise<void>;
}

export interface IndexedDBDriverOptions {
  dbName?: string;
  idb?: IDBFactory;
  store?: LocalRecordStore;
  maxUndoEntries?: number;
  now?: () => number;
  requestPersistence?: () => Promise<boolean>;
}

function defaultTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && isValidTimezone(tz)) return tz;
  } catch {
    /* Fall back to UTC. */
  }
  return "UTC";
}

export function createInitialLocalBoard(timezone = defaultTimezone()): WorkspaceBoard {
  return {
    folders: {},
    tasks: {},
    edges: [],
    next_order: {},
    timezone,
    prefs: { ...DEFAULT_WORKSPACE_PREFS },
    prefs_version: 0,
  };
}

function createInitialMeta(): LocalWorkspaceMeta {
  return {
    seq: 0,
    next_task_number: 1,
    revision: 0,
    device_id: generateUUID(),
  };
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

function idbTransactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

function openLocalDatabase(idb: IDBFactory, dbName: string): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = idb.open(dbName, LOCAL_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("meta")) {
        db.createObjectStore("meta");
      }
      if (!db.objectStoreNames.contains("board")) {
        db.createObjectStore("board");
      }
      if (!db.objectStoreNames.contains("undo_log")) {
        db.createObjectStore("undo_log", { keyPath: "seq" });
      }
      if (!db.objectStoreNames.contains("templates")) {
        db.createObjectStore("templates", { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB"));
  });
}

export function createIDBRecordStore(
  idb: IDBFactory,
  dbName = LOCAL_DB_NAME,
): LocalRecordStore {
  let dbPromise: Promise<IDBDatabase> | null = null;
  function getDB(): Promise<IDBDatabase> {
    if (!dbPromise) {
      dbPromise = openLocalDatabase(idb, dbName).catch((err) => {
        dbPromise = null;
        throw err;
      });
    }
    return dbPromise;
  }

  return {
    async load() {
      const db = await getDB();
      const tx = db.transaction(["meta", "board", "undo_log"], "readonly");
      const [meta, board, undoLog] = await Promise.all([
        idbRequest<LocalWorkspaceMeta | undefined>(
          tx.objectStore("meta").get("state"),
        ),
        idbRequest<WorkspaceBoard | undefined>(
          tx.objectStore("board").get("current"),
        ),
        idbRequest<Batch[]>(tx.objectStore("undo_log").getAll()),
      ]);
      await idbTransactionDone(tx);
      if (!meta || !board) return null;
      return {
        meta,
        board: {
          ...board,
          prefs: resolveWorkspacePrefs(board.prefs),
          prefs_version: board.prefs_version ?? 0,
        },
        undoLog: Array.isArray(undoLog)
          ? [...undoLog].sort((a, b) => a.seq - b.seq)
          : [],
      };
    },

    async save(meta, board, newBatch, pruneSeqs = []) {
      const db = await getDB();
      const tx = db.transaction(["meta", "board", "undo_log"], "readwrite");
      tx.objectStore("meta").put(meta, "state");
      tx.objectStore("board").put(board, "current");
      const undoStore = tx.objectStore("undo_log");
      if (newBatch) undoStore.put(newBatch);
      for (const seq of pruneSeqs) undoStore.delete(seq);
      await idbTransactionDone(tx);
    },

    async replaceAll(meta, board, undoLog) {
      const db = await getDB();
      const tx = db.transaction(["meta", "board", "undo_log"], "readwrite");
      tx.objectStore("meta").put(meta, "state");
      tx.objectStore("board").put(board, "current");
      const undoStore = tx.objectStore("undo_log");
      undoStore.clear();
      for (const batch of undoLog) undoStore.put(batch);
      await idbTransactionDone(tx);
    },

    async listTemplates() {
      const db = await getDB();
      const tx = db.transaction(["templates"], "readonly");
      const all = await idbRequest<WorkspaceTemplate[]>(
        tx.objectStore("templates").getAll(),
      );
      await idbTransactionDone(tx);
      return Array.isArray(all)
        ? [...all].sort((a, b) => b.updated_at - a.updated_at)
        : [];
    },

    async saveTemplate(template) {
      const db = await getDB();
      const tx = db.transaction(["templates"], "readwrite");
      tx.objectStore("templates").put(template);
      await idbTransactionDone(tx);
      return structuredClone(template);
    },

    async deleteTemplate(id) {
      const db = await getDB();
      const tx = db.transaction(["templates"], "readwrite");
      tx.objectStore("templates").delete(id);
      await idbTransactionDone(tx);
    },
  };
}

export function createMemoryRecordStore(): LocalRecordStore {
  let saved: LocalPersistedState | null = null;
  const templates = new Map<string, WorkspaceTemplate>();
  return {
    async load() {
      return saved ? structuredClone(saved) : null;
    },
    async save(meta, board, newBatch, pruneSeqs = []) {
      const undoLog = saved ? structuredClone(saved.undoLog) : [];
      if (newBatch) undoLog.push(structuredClone(newBatch));
      const prune = new Set(pruneSeqs);
      saved = {
        meta: structuredClone(meta),
        board: structuredClone(board),
        undoLog: undoLog
          .filter((b) => !prune.has(b.seq))
          .sort((a, b) => a.seq - b.seq),
      };
    },
    async replaceAll(meta, board, undoLog) {
      saved = {
        meta: structuredClone(meta),
        board: structuredClone(board),
        undoLog: structuredClone(undoLog).sort((a, b) => a.seq - b.seq),
      };
    },
    async listTemplates() {
      return Array.from(templates.values())
        .map((t) => structuredClone(t))
        .sort((a, b) => b.updated_at - a.updated_at);
    },
    async saveTemplate(template) {
      const copy = structuredClone(template);
      templates.set(copy.id, copy);
      return structuredClone(copy);
    },
    async deleteTemplate(id) {
      templates.delete(id);
    },
  };
}

async function defaultRequestPersistence(): Promise<boolean> {
  try {
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.storage?.persist === "function"
    ) {
      return await navigator.storage.persist();
    }
  } catch {
    /* Ignore storage persistence errors in restricted contexts. */
  }
  return false;
}

export function createIndexedDBDriver(
  options: IndexedDBDriverOptions = {},
): IndexedDBDriver {
  const maxUndoEntries = options.maxUndoEntries ?? DEFAULT_MAX_UNDO_ENTRIES;
  const now = options.now ?? (() => Date.now());
  const requestPersistence =
    options.requestPersistence ?? defaultRequestPersistence;

  const store: LocalRecordStore =
    options.store ??
    (() => {
      const factory =
        options.idb ??
        (typeof indexedDB !== "undefined" ? indexedDB : undefined);
      if (factory) {
        return createIDBRecordStore(factory, options.dbName ?? LOCAL_DB_NAME);
      }
      return createMemoryRecordStore();
    })();

  let state: LocalPersistedState | null = null;
  let persistenceRequested = false;
  let queue: Promise<unknown> = Promise.resolve();

  function serialize<T>(job: () => Promise<T>): Promise<T> {
    const next = queue.then(job, job);
    queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async function ensureLoaded(): Promise<LocalPersistedState> {
    if (!persistenceRequested) {
      persistenceRequested = true;
      void requestPersistence();
    }
    if (state) return state;
    const loaded = await store.load();
    if (loaded) {
      state = loaded;
      return state;
    }
    const initial: LocalPersistedState = {
      meta: createInitialMeta(),
      board: createInitialLocalBoard(),
      undoLog: [],
    };
    await store.save(initial.meta, initial.board);
    state = initial;
    return state;
  }

  function computePruneSeqs(undoLog: Batch[], added: Batch): number[] {
    const total = undoLog.length + 1;
    if (total <= maxUndoEntries) return [];
    const overflow = total - maxUndoEntries;
    const sorted = [...undoLog, added].sort((a, b) => a.seq - b.seq);
    return sorted.slice(0, overflow).map((b) => b.seq);
  }

  async function commitMutation(id: string, ops: Operation[]): Promise<Batch> {
    const current = await ensureLoaded();
    const ts = now();
    const planned = planLocalMutation(current.board, ops, {
      now: ts,
      nextTaskNumber: current.meta.next_task_number,
    });
    const nextSeq = current.meta.seq + 1;
    const nextMeta: LocalWorkspaceMeta = {
      ...current.meta,
      seq: nextSeq,
      next_task_number: planned.nextTaskNumber,
      revision: current.meta.revision + 1,
    };
    const batch: Batch = {
      id,
      seq: nextSeq,
      actor: "You",
      created_at: ts,
      undo_of_seq: 0,
      effects: planned.effects,
    };
    const pruneSeqs = computePruneSeqs(current.undoLog, batch);
    await store.save(nextMeta, planned.board, batch, pruneSeqs);

    const pruneSet = new Set(pruneSeqs);
    state = {
      meta: nextMeta,
      board: planned.board,
      undoLog: [...current.undoLog, batch].filter((b) => !pruneSet.has(b.seq)),
    };
    return structuredClone(batch);
  }

  return {
    mode: "local",

    loadSnapshot() {
      return serialize(async () => {
        const current = await ensureLoaded();
        return {
          seq: current.meta.seq,
          board: structuredClone(current.board),
        };
      });
    },

    getMeta() {
      return serialize(async () => {
        const current = await ensureLoaded();
        return structuredClone(current.meta);
      });
    },

    applyMutations(id, ops) {
      return serialize(() => commitMutation(id, ops));
    },

    undo(targetSeq) {
      return serialize(async () => {
        const current = await ensureLoaded();
        const target = current.undoLog.find((b) => b.seq === targetSeq);
        if (!target) {
          throw new ApiError("UNDO_CONFLICT", 409);
        }
        const ts = now();
        const planned = planLocalUndo(current.board, target.effects);
        const nextSeq = current.meta.seq + 1;
        const nextMeta: LocalWorkspaceMeta = {
          ...current.meta,
          seq: nextSeq,
          revision: current.meta.revision + 1,
        };
        const batch: Batch = {
          id: generateUUID(),
          seq: nextSeq,
          actor: "You",
          created_at: ts,
          undo_of_seq: targetSeq,
          effects: planned.effects,
        };
        const pruneSeqs = computePruneSeqs(current.undoLog, batch);
        await store.save(nextMeta, planned.board, batch, pruneSeqs);

        const pruneSet = new Set(pruneSeqs);
        state = {
          meta: nextMeta,
          board: planned.board,
          undoLog: [...current.undoLog, batch].filter(
            (b) => !pruneSet.has(b.seq),
          ),
        };
        return structuredClone(batch);
      });
    },

    loadHistory(limit = 100) {
      return serialize(async () => {
        const current = await ensureLoaded();
        return [...current.undoLog]
          .sort((a, b) => b.seq - a.seq)
          .slice(0, limit)
          .map((b) => structuredClone(b));
      });
    },

    loadExamplePlan() {
      return serialize(async () => {
        const folderId = generateUUID();
        const titles = [
          "Plan release",
          "Reserve domain",
          "Write docs",
          "QA",
          "Launch",
        ];
        const taskIds = titles.map(() => generateUUID());
        const ops: Operation[] = [
          {
            type: "create_folder",
            folder: { id: folderId, name: "Ship v1.0" },
          },
          ...titles.map((title, i): Operation => ({
            type: "create_task",
            task: {
              id: taskIds[i],
              folder_id: folderId,
              title,
              sort_key: `a${i}`,
            },
          })),
          ...[
            [0, 1],
            [0, 2],
            [2, 3],
            [1, 4],
            [3, 4],
          ].map(([a, b]): Operation => ({
            type: "add_dependency",
            edge: { before_id: taskIds[a], after_id: taskIds[b] },
          })),
        ];
        return commitMutation(generateUUID(), ops);
      });
    },

    exportJson() {
      return serialize(async () => {
        const current = await ensureLoaded();
        return exportWorkspaceJSON(current.board, new Date(now()));
      });
    },

    listTemplates() {
      return serialize(() => store.listTemplates());
    },

    saveTemplate(template) {
      return serialize(async () => {
        const ts = now();
        const normalized: WorkspaceTemplate = {
          ...structuredClone(template),
          id: template.id || generateUUID(),
          name: template.name.trim(),
          created_at: template.created_at || ts,
          updated_at: ts,
        };
        if (!normalized.name) {
          throw new ApiError("INVALID_REQUEST", 400);
        }
        return store.saveTemplate(normalized);
      });
    },

    deleteTemplate(id) {
      return serialize(() => store.deleteTemplate(id));
    },

    importJson(rawJson) {
      return serialize(async () => {
        const current = await ensureLoaded();
        const ops = parseTaskFlowImport(rawJson, current.board);
        return commitMutation(generateUUID(), ops);
      });
    },

    replaceBoard(board) {
      return serialize(async () => {
        const current = await ensureLoaded();
        const normalized: WorkspaceBoard = {
          ...structuredClone(board),
          prefs: resolveWorkspacePrefs(board.prefs),
          prefs_version: board.prefs_version ?? 0,
        };
        validateBoard(normalized);
        const maxNum = Math.max(
          0,
          ...Object.values(normalized.tasks).map((t) => t.number || 0),
        );
        const nextMeta: LocalWorkspaceMeta = {
          ...current.meta,
          seq: current.meta.seq + 1,
          next_task_number: Math.max(current.meta.next_task_number, maxNum + 1),
          revision: current.meta.revision + 1,
        };
        await store.replaceAll(nextMeta, normalized, []);
        state = {
          meta: nextMeta,
          board: normalized,
          undoLog: [],
        };
      });
    },
  };
}
