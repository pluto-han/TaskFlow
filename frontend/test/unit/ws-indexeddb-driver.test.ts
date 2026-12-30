import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../src/api/client";
import {
  createIDBRecordStore,
  createIndexedDBDriver,
  createMemoryRecordStore,
} from "../../src/workspace/storage/indexeddb";

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";
const FOLDER_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

/** Minimal in-memory IDBFactory mock to exercise real IndexedDB store/tx code paths. */
function createFakeIDBFactory(): IDBFactory {
  const databases = new Map<string, Map<string, Map<IDBValidKey, unknown>>>();

  function makeRequest<T>(run: () => T): IDBRequest<T> {
    const req: Record<string, unknown> = {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
    };
    queueMicrotask(() => {
      try {
        req.result = run();
        if (typeof req.onsuccess === "function") {
          (req.onsuccess as () => void)();
        }
      } catch (err) {
        req.error = err;
        if (typeof req.onerror === "function") {
          (req.onerror as () => void)();
        }
      }
    });
    return req as unknown as IDBRequest<T>;
  }

  return {
    open(name: string) {
      const req: Record<string, unknown> = {
        result: undefined,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };
      queueMicrotask(() => {
        let stores = databases.get(name);
        const isNew = !stores;
        if (!stores) {
          stores = new Map();
          databases.set(name, stores);
        }
        const keyPaths = new Map<string, string>();
        const db = {
          objectStoreNames: {
            contains: (storeName: string) => stores!.has(storeName),
          },
          createObjectStore: (
            storeName: string,
            opts?: IDBObjectStoreParameters,
          ) => {
            stores!.set(storeName, new Map());
            if (typeof opts?.keyPath === "string") {
              keyPaths.set(storeName, opts.keyPath);
            }
          },
          transaction: (storeNames: string[]) => {
            const tx: Record<string, unknown> = {
              oncomplete: null,
              onerror: null,
              onabort: null,
              objectStore: (storeName: string) => {
                const map = stores!.get(storeName)!;
                const kp = keyPaths.get(storeName);
                return {
                  get: (key: IDBValidKey) =>
                    makeRequest(() => structuredClone(map.get(key))),
                  getAll: () =>
                    makeRequest(() =>
                      Array.from(map.values()).map((v) => structuredClone(v)),
                    ),
                  put: (value: unknown, key?: IDBValidKey) =>
                    makeRequest(() => {
                      const k =
                        key ??
                        (kp
                          ? ((value as Record<string, unknown>)[kp] as IDBValidKey)
                          : undefined);
                      map.set(k!, structuredClone(value));
                      return k!;
                    }),
                  delete: (key: IDBValidKey) =>
                    makeRequest(() => {
                      map.delete(key);
                      return undefined;
                    }),
                  clear: () =>
                    makeRequest(() => {
                      map.clear();
                      return undefined;
                    }),
                };
              },
            };
            void storeNames;
            setTimeout(() => {
              if (typeof tx.oncomplete === "function") {
                (tx.oncomplete as () => void)();
              }
            }, 0);
            return tx as unknown as IDBTransaction;
          },
        };
        req.result = db;
        if (isNew && typeof req.onupgradeneeded === "function") {
          (req.onupgradeneeded as () => void)();
        }
        if (typeof req.onsuccess === "function") {
          (req.onsuccess as () => void)();
        }
      });
      return req as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;
}

describe("IndexedDBDriver", () => {
  it("persists snapshots across driver reloads and requests browser storage persistence", async () => {
    const idb = createFakeIDBFactory();
    const requestPersistence = vi.fn(async () => true);

    const driver1 = createIndexedDBDriver({
      idb,
      dbName: "test_local_v1",
      now: () => 1000,
      requestPersistence,
    });
    const initial = await driver1.loadSnapshot();
    expect(initial.seq).toBe(0);
    expect(requestPersistence).toHaveBeenCalledTimes(1);

    const batch = await driver1.applyMutations(crypto.randomUUID(), [
      { type: "create_folder", folder: { id: FOLDER_1, name: "Inbox" } },
      {
        type: "create_task",
        task: { id: ID_A, title: "Write tests", folder_id: FOLDER_1 },
      },
    ]);
    expect(batch.seq).toBe(1);
    expect(batch.effects.after.tasks[ID_A].number).toBe(1);

    // Re-open with a fresh driver instance backed by the same fake IDBFactory
    const driver2 = createIndexedDBDriver({
      idb,
      dbName: "test_local_v1",
      requestPersistence,
    });
    const reloaded = await driver2.loadSnapshot();
    expect(reloaded.seq).toBe(1);
    expect(reloaded.board.folders[FOLDER_1].name).toBe("Inbox");
    expect(reloaded.board.tasks[ID_A].title).toBe("Write tests");

    const meta = await driver2.getMeta();
    expect(meta.next_task_number).toBe(2);
    expect(meta.revision).toBe(1);
  });

  it("supports undo, restores deleted edges/tasks, and prunes undo log to maxUndoEntries", async () => {
    const store = createMemoryRecordStore();
    const driver = createIndexedDBDriver({
      store,
      maxUndoEntries: 50,
      now: () => 2000,
      requestPersistence: async () => true,
    });

    await driver.applyMutations(crypto.randomUUID(), [
      { type: "create_task", task: { id: ID_A, title: "A" } },
      { type: "create_task", task: { id: ID_B, title: "B" } },
      { type: "add_dependency", edge: { before_id: ID_A, after_id: ID_B } },
    ]);
    const delBatch = await driver.applyMutations(crypto.randomUUID(), [
      { type: "delete_task", task: { id: ID_A } },
    ]);
    expect((await driver.loadSnapshot()).board.tasks[ID_A]).toBeUndefined();

    // Undo restores both task A and edge A -> B
    const undoBatch = await driver.undo(delBatch.seq);
    expect(undoBatch.undo_of_seq).toBe(delBatch.seq);
    const afterUndo = await driver.loadSnapshot();
    expect(afterUndo.board.tasks[ID_A].title).toBe("A");
    expect(afterUndo.board.edges).toEqual([{ before_id: ID_A, after_id: ID_B }]);

    // Write 55 more mutations and confirm undo log stays capped at 50 entries
    for (let i = 0; i < 55; i++) {
      const snap = await driver.loadSnapshot();
      await driver.applyMutations(crypto.randomUUID(), [
        {
          type: "update_task",
          task: { ...snap.board.tasks[ID_B], title: `B-${i}` },
        },
      ]);
    }
    const history = await driver.loadHistory(100);
    expect(history).toHaveLength(50);
    expect(history[0].seq).toBe(58);
    expect(history[history.length - 1].seq).toBe(9);

    // Attempting to undo a pruned entry throws UNDO_CONFLICT
    await expect(driver.undo(1)).rejects.toMatchObject({
      code: "UNDO_CONFLICT",
    });
  });

  it("rejects cycle mutations without mutating persisted state", async () => {
    const driver = createIndexedDBDriver({
      store: createMemoryRecordStore(),
      requestPersistence: async () => true,
    });
    await driver.applyMutations(crypto.randomUUID(), [
      { type: "create_task", task: { id: ID_A, title: "A" } },
      { type: "create_task", task: { id: ID_B, title: "B" } },
      { type: "add_dependency", edge: { before_id: ID_A, after_id: ID_B } },
    ]);

    await expect(
      driver.applyMutations(crypto.randomUUID(), [
        { type: "add_dependency", edge: { before_id: ID_B, after_id: ID_A } },
      ]),
    ).rejects.toBeInstanceOf(ApiError);

    const snap = await driver.loadSnapshot();
    expect(snap.seq).toBe(1);
    expect(snap.board.edges).toEqual([{ before_id: ID_A, after_id: ID_B }]);
  });

  it("loads example plan and supports JSON export and import round-trip", async () => {
    const driver1 = createIndexedDBDriver({
      store: createMemoryRecordStore(),
      requestPersistence: async () => true,
    });
    const example = await driver1.loadExamplePlan();
    expect(Object.keys(example.effects.after.folders)).toHaveLength(1);
    expect(Object.keys(example.effects.after.tasks)).toHaveLength(5);
    expect(example.effects.after.edges).toHaveLength(5);

    const exported = await driver1.exportJson();
    const driver2 = createIndexedDBDriver({
      store: createMemoryRecordStore(),
      requestPersistence: async () => true,
    });
    await driver2.importJson(exported);
    const snap2 = await driver2.loadSnapshot();
    expect(Object.keys(snap2.board.folders)).toHaveLength(1);
    expect(Object.keys(snap2.board.tasks)).toHaveLength(5);
    expect(snap2.board.edges).toHaveLength(5);
  });

  it("supports replaceAll through createIDBRecordStore", async () => {
    const idb = createFakeIDBFactory();
    const idbStore = createIDBRecordStore(idb, "replace_test");
    const driver = createIndexedDBDriver({
      store: idbStore,
      requestPersistence: async () => true,
    });
    await driver.loadExamplePlan();
    const snap = await driver.loadSnapshot();
    await driver.replaceBoard({ ...snap.board, timezone: "Asia/Shanghai" });
    const after = await driver.loadSnapshot();
    expect(after.board.timezone).toBe("Asia/Shanghai");
    expect(await driver.loadHistory()).toEqual([]);
  });

  it("persists DAG templates CRUD and task block_note/blocked_at metadata in IndexedDB", async () => {
    const idb = createFakeIDBFactory();
    const driver = createIndexedDBDriver({
      idb,
      dbName: "templates_and_block_test",
      now: () => 5000,
      requestPersistence: async () => true,
    });

    await driver.applyMutations(crypto.randomUUID(), [
      { type: "create_folder", folder: { id: FOLDER_1, name: "Launch" } },
      {
        type: "create_task",
        task: {
          id: ID_A,
          folder_id: FOLDER_1,
          title: "Verify PR #412",
          paused: true,
          block_note: "Mentor reviewing PR #412",
        },
      },
    ]);

    const snap = await driver.loadSnapshot();
    expect(snap.board.tasks[ID_A].paused).toBe(true);
    expect(snap.board.tasks[ID_A].block_note).toBe("Mentor reviewing PR #412");
    expect(snap.board.tasks[ID_A].blocked_at).toBe(5000);

    // Resuming clears block_note and blocked_at.
    await driver.applyMutations(crypto.randomUUID(), [
      {
        type: "update_task",
        task: { ...snap.board.tasks[ID_A], paused: false },
      },
    ]);
    const resumed = await driver.loadSnapshot();
    expect(resumed.board.tasks[ID_A].paused).toBe(false);
    expect(resumed.board.tasks[ID_A].block_note).toBeUndefined();
    expect(resumed.board.tasks[ID_A].blocked_at).toBeUndefined();

    // Templates CRUD
    const saved = await driver.saveTemplate!({
      id: "tpl-release",
      name: "Software Release (vX.Y)",
      icon: "rocket",
      color: "#1B7A52",
      anchor_mode: "end",
      tasks: [{ key: "t1", title: "Cut RC", offset_days: -1 }],
      edges: [],
      created_at: 0,
      updated_at: 0,
    });
    expect(saved.created_at).toBe(5000);
    expect(await driver.listTemplates!()).toHaveLength(1);

    await driver.deleteTemplate!("tpl-release");
    expect(await driver.listTemplates!()).toHaveLength(0);
  });
});
