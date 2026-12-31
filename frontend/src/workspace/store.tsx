import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { ApiError } from "../api/client";
import type { Batch, Operation } from "../api/dag";
import type { User } from "../api/types";
import { useAuth } from "../auth/AuthProvider";
import { generateUUID } from "../lib/uuid";
import {
  DEFAULT_WORKSPACE_PREFS,
  deriveView,
  resolveWorkspacePrefs,
  type WorkspaceBoard,
  type WorkspaceEdge,
  type WorkspaceTemplate,
  type BoardView,
} from "./dag";
import type { StorageMode, WorkspaceStorageDriver } from "./storage/driver";
import { createIndexedDBDriver } from "./storage/indexeddb";
import { createRemoteServerDriver } from "./storage/remote";

const empty: WorkspaceBoard = {
  folders: {},
  tasks: {},
  next_order: {},
  edges: [],
  timezone: "UTC",
  prefs: DEFAULT_WORKSPACE_PREFS,
  prefs_version: 0,
};
const matches = (edge: WorkspaceEdge) => (other: WorkspaceEdge) =>
  edge.before_id === other.before_id && edge.after_id === other.after_id;

function optimistic(board: WorkspaceBoard, ops: Operation[]) {
  const b = structuredClone(board);
  function removeTask(id: string) {
    delete b.tasks[id];
    delete b.next_order[id];
    b.edges = b.edges.filter((e) => e.before_id !== id && e.after_id !== id);
  }
  function removeFolder(id: string) {
    delete b.folders[id];
    for (const f of Object.values(b.folders))
      if (f.parent_id === id) removeFolder(f.id);
    for (const t of Object.values(b.tasks))
      if (t.folder_id === id) removeTask(t.id);
  }
  for (const op of ops) {
    switch (op.type) {
      case "create_folder":
      case "update_folder": {
        const f = op.folder;
        b.folders[f.id] = {
          parent_id: "",
          description: "",
          color: "",
          icon: "",
          archived: false,
          hidden_from_next: false,
          pinned: false,
          sort_mode: "manual",
          sort_key: "a0",
          ...f,
          version: (b.folders[f.id]?.version ?? 0) + 1,
        };
        break;
      }
      case "delete_folder":
        removeFolder(op.folder.id);
        break;
      case "create_task":
      case "update_task": {
        const t = op.task;
        const prev = b.tasks[t.id];
        const nextStatus = t.status ?? prev?.status ?? "open";
        const isClosed = nextStatus === "done" || nextStatus === "dropped";
        const completed_at = !isClosed
          ? 0
          : !prev || prev.status !== nextStatus
            ? Date.now()
            : prev.completed_at ?? 0;
        b.tasks[t.id] = {
          folder_id: "",
          description: "",
          sort_key: "a0",
          status: "open",
          start_date: "",
          due_from: "",
          due: "",
          paused: false,
          archived: false,
          number: 0,
          created_at: Date.now(),
          ...t,
          completed_at,
          version: (prev?.version ?? 0) + 1,
        };
        break;
      }
      case "delete_task":
        removeTask(op.task.id);
        break;
      case "add_dependency":
        if (!b.edges.some(matches(op.edge))) b.edges.push(op.edge);
        break;
      case "remove_dependency":
        b.edges = b.edges.filter((e) => !matches(op.edge)(e));
        break;
      case "set_next_order":
        if (op.sort_key) b.next_order[op.task.id] = op.sort_key;
        else delete b.next_order[op.task.id];
        break;
      case "set_task_assignees": {
        const prev = b.tasks[op.task_id];
        if (prev) {
          b.tasks[op.task_id] = {
            ...prev,
            assignees: [...op.assignee_ids],
            version: prev.version + 1,
          };
        }
        break;
      }
      case "set_timezone":
        b.timezone = op.timezone;
        break;
      case "set_prefs":
        b.prefs = resolveWorkspacePrefs({ ...b.prefs, ...op.prefs });
        b.prefs_version = (b.prefs_version ?? 0) + 1;
        break;
    }
  }
  return b;
}

function merge(board: WorkspaceBoard, { before, after }: Batch["effects"]) {
  const b = { ...board };
  for (const key of ["tasks", "folders", "next_order"] as const) {
    const rows = { ...board[key] };
    for (const id of Object.keys(before[key])) delete rows[id];
    Object.assign(rows, after[key]);
    Object.assign(b, { [key]: rows });
  }
  b.edges = board.edges
    .filter((e) => !before.edges.some(matches(e)))
    .concat(after.edges);
  b.timezone = after.timezone || board.timezone;
  if (after.prefs) b.prefs = resolveWorkspacePrefs(after.prefs);
  if (typeof after.prefs_version === "number")
    b.prefs_version = after.prefs_version;
  return b;
}

export interface RevokedFolderNotice {
  folderId: string;
  folderIds: string[];
  folderName: string;
  at: number;
}

export interface RevokedToast {
  folderId: string;
  folderName: string;
}

interface State {
  board: WorkspaceBoard;
  view: BoardView;
  seq: number;
  storageMode: StorageMode;
  syncState: "loading" | "synced" | "reconnecting" | "error";
  undoToast: { seq: number; actor: string; label: string } | null;
  revokedFolders: Record<string, RevokedFolderNotice>;
  revokedToast: RevokedToast | null;
  sharingVersion: number;
  unlockedIds: ReadonlySet<string>;
  taskActors: Record<string, string>;
  completedAt: Record<string, number>;
  lastError: ApiError | null;
}

function createStore(driver: WorkspaceStorageDriver) {
  let state: State = {
    board: empty,
    view: deriveView(empty),
    seq: 0,
    storageMode: driver.mode,
    syncState: "loading",
    undoToast: null,
    revokedFolders: {},
    revokedToast: null,
    sharingVersion: 0,
    unlockedIds: new Set(),
    taskActors: {},
    completedAt: {},
    lastError: null,
  };
  const listeners = new Set<() => void>();
  function patch(update: Partial<State>) {
    state = { ...state, ...update };
    listeners.forEach((fn) => fn());
  }
  function display(board: WorkspaceBoard, previous = state.view) {
    const view = deriveView(board);
    const unlockedIds = new Set(
      Object.keys(view.summary).filter(
        (id) =>
          previous.summary[id]?.status === "waiting" &&
          view.summary[id].status === "ready",
      ),
    );
    return { board, view, unlockedIds };
  }
  // Serialize writes and wakes so a rollback never discards a remote batch.
  let queue = Promise.resolve();
  let active = false;
  let connected = true;
  function run(job: () => Promise<void>) {
    const result = queue.then(async () => {
      if (!active) return false;
      try {
        await job();
        return true;
      } catch (err) {
        patch({
          lastError:
            state.lastError?.code === "UNDO_CONFLICT"
              ? state.lastError
              : err instanceof ApiError
                ? err
                : new ApiError("INVALID_RESPONSE"),
          syncState: "error",
        });
        return false;
      }
    });
    queue = result.then(() => {});
    return result;
  }
  async function snapshot() {
    const { seq, board } = await driver.loadSnapshot();
    const tasks = board.tasks;
    const completedAt: Record<string, number> = {};
    for (const [id, ms] of Object.entries(state.completedAt)) {
      if (tasks[id]?.status === "done" || tasks[id]?.status === "dropped")
        completedAt[id] = ms;
    }
    for (const [id, task] of Object.entries(tasks)) {
      if (
        (task.status === "done" || task.status === "dropped") &&
        task.completed_at &&
        task.completed_at > 0
      ) {
        completedAt[id] = task.completed_at;
      }
    }
    const revokedFolders = { ...state.revokedFolders };
    for (const fid of Object.keys(board.folders)) {
      delete revokedFolders[fid];
    }
    patch({
      ...display({
        ...board,
        prefs: resolveWorkspacePrefs(board.prefs),
        prefs_version: board.prefs_version ?? 0,
      }),
      seq,
      taskActors: {},
      completedAt,
      revokedFolders,
      syncState: connected ? "synced" : "reconnecting",
    });
  }
  function apply(batch: Batch, base = state) {
    const { seq, actor, effects, events } = batch;
    const taskActors = { ...base.taskActors };
    const completedAt = { ...base.completedAt };
    for (const id of Object.keys(effects.before.tasks)) {
      delete taskActors[id];
      if (!effects.after.tasks[id]) delete completedAt[id];
    }
    for (const [id, task] of Object.entries(effects.after.tasks)) {
      taskActors[id] = actor || "You";
      const prev = effects.before.tasks[id] ?? base.board.tasks[id];
      if (task.status === "done" || task.status === "dropped") {
        completedAt[id] =
          task.completed_at ||
          (prev?.status !== task.status || !completedAt[id]
            ? batch.created_at || Date.now()
            : completedAt[id]);
      } else {
        delete completedAt[id];
      }
    }
    let nextBoard = merge(base.board, effects);
    let revokedFolders = base.revokedFolders;
    let revokedToast = base.revokedToast;
    let sharingVersion = base.sharingVersion;

    if (Array.isArray(events) && events.length > 0) {
      sharingVersion += 1;
      for (const ev of events) {
        if (ev.type === "access_revoked") {
          const folderName =
            base.board.folders[ev.folder_id]?.name ||
            nextBoard.folders[ev.folder_id]?.name ||
            "Shared folder";
          const folderIdSet = new Set<string>([
            ev.folder_id,
            ...(Array.isArray(ev.folder_ids) ? ev.folder_ids : []),
          ]);
          const taskIdSet = new Set<string>(
            Array.isArray(ev.task_ids) ? ev.task_ids : [],
          );
          for (const t of Object.values(nextBoard.tasks)) {
            if (t.folder_id && folderIdSet.has(t.folder_id)) {
              taskIdSet.add(t.id);
            }
          }
          const folders = { ...nextBoard.folders };
          for (const fid of folderIdSet) delete folders[fid];
          const tasks = { ...nextBoard.tasks };
          const nextOrder = { ...nextBoard.next_order };
          for (const tid of taskIdSet) {
            delete tasks[tid];
            delete nextOrder[tid];
            delete taskActors[tid];
            delete completedAt[tid];
          }
          const edges = nextBoard.edges.filter(
            (e) => !taskIdSet.has(e.before_id) && !taskIdSet.has(e.after_id),
          );
          nextBoard = {
            ...nextBoard,
            folders,
            tasks,
            next_order: nextOrder,
            edges,
          };
          const notice: RevokedFolderNotice = {
            folderId: ev.folder_id,
            folderIds: Array.from(folderIdSet),
            folderName,
            at: batch.created_at || Date.now(),
          };
          revokedFolders = { ...revokedFolders };
          for (const fid of folderIdSet) {
            revokedFolders[fid] = notice;
          }
          revokedToast = { folderId: ev.folder_id, folderName };
        }
      }
    }

    patch({
      ...display(nextBoard, base.view),
      taskActors,
      completedAt,
      revokedFolders,
      revokedToast,
      sharingVersion,
      seq,
    });
  }
  async function catchUp() {
    if (!driver.loadChanges) {
      await snapshot();
      return;
    }
    try {
      for (;;) {
        const since = state.seq;
        const page = await driver.loadChanges(since);
        for (const batch of page.batches)
          if (batch.seq > state.seq) apply(batch);
        // The global clock may advance without a delivery for this user.
        if (page.seq > state.seq) patch({ seq: page.seq });
        if (!page.has_more) break;
        if (state.seq <= since) throw new ApiError("INVALID_RESPONSE");
      }
      patch({ syncState: connected ? "synced" : "reconnecting" });
    } catch (err) {
      if (err instanceof ApiError && err.code === "RESYNC_REQUIRED")
        await snapshot();
      else throw err;
    }
  }
  function write(
    send: () => Promise<Batch>,
    label: string,
    ops?: Operation[],
    undoSeq?: number,
  ) {
    let succeeded = false;
    return run(async () => {
      const base = state;
      patch({ lastError: null });
      if (ops) {
        // Never render an invalid graph. Let the server return the canonical cycle path.
        try {
          const completedAt = { ...base.completedAt };
          for (const op of ops) {
            if (op.type === "update_task") {
              const prevStatus = base.board.tasks[op.task.id]?.status;
              if (op.task.status === "done" || op.task.status === "dropped") {
                if (prevStatus !== op.task.status || !completedAt[op.task.id]) {
                  completedAt[op.task.id] = Date.now();
                }
              } else {
                delete completedAt[op.task.id];
              }
            } else if (op.type === "delete_task") {
              delete completedAt[op.task.id];
            }
          }
          patch({ ...display(optimistic(base.board, ops)), completedAt });
        } catch {
          /* Await validation. */
        }
      }
      let batch: Batch;
      try {
        batch = await send();
      } catch (err) {
        patch({
          board: base.board,
          view: base.view,
          unlockedIds: base.unlockedIds,
          completedAt: base.completedAt,
        });
        if (!(err instanceof ApiError)) throw err;
        patch({ lastError: err });
        if (["CONFLICT", "UNDO_CONFLICT", "RESYNC_REQUIRED"].includes(err.code))
          await snapshot();
        return;
      }
      if (batch.seq === base.seq + 1) apply(batch, base);
      else {
        patch({
          board: base.board,
          view: base.view,
          unlockedIds: base.unlockedIds,
          completedAt: base.completedAt,
        });
        await catchUp();
      }
      succeeded = true;
      if (undoSeq === undefined)
        patch({
          undoToast: { seq: batch.seq, actor: batch.actor || "You", label },
        });
      else if (state.undoToast?.seq === undoSeq) patch({ undoToast: null });
    }).then((ran) => ran && succeeded);
  }
  return {
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    read: () => state,
    start() {
      active = true;
      void run(snapshot);
      const close = driver.subscribe?.(
        (seq) => {
          if (seq > state.seq)
            void run(async () => {
              if (seq > state.seq) await catchUp();
            });
        },
        (status) => {
          connected = status === "synced";
          // The server sends no initial cursor. Check for missed wakes on every open.
          if (connected)
            void run(state.syncState === "error" ? snapshot : catchUp);
          else patch({ syncState: status });
        },
      );
      return () => {
        active = false;
        close?.();
      };
    },
    midnight() {
      patch(display(state.board));
    },
    actions: {
      mutate: (ops: Operation[], label = "Workspace updated") =>
        write(
          () => driver.applyMutations(generateUUID(), ops),
          label,
          ops,
        ),
      undo: (seq: number) =>
        write(() => driver.undo(seq), "", undefined, seq),
      loadHistory: (limit = 100) => driver.loadHistory(limit),
      loadExamplePlan: () =>
        write(() => driver.loadExamplePlan(), "Loaded Ship v1.0"),
      listTemplates: () => driver.listTemplates?.() ?? Promise.resolve([]),
      saveTemplate: (template: WorkspaceTemplate) =>
        driver.saveTemplate
          ? driver.saveTemplate(template)
          : Promise.resolve(template),
      deleteTemplate: (id: string) =>
        driver.deleteTemplate ? driver.deleteTemplate(id) : Promise.resolve(),
      replaceLocalBoard: async (board: WorkspaceBoard) => {
        if (!driver.replaceBoard) return;
        await driver.replaceBoard(board);
        await run(snapshot);
      },
      getLocalMeta: async () => {
        if (driver.getMeta) return driver.getMeta();
        return { revision: state.seq, device_id: "local" };
      },
      refreshSnapshot: () => run(snapshot),
      dismissUndo: () => patch({ undoToast: null }),
      dismissRevokedToast: () => patch({ revokedToast: null }),
      clearRevokedFolder: (folderId: string) => {
        if (!state.revokedFolders[folderId]) return;
        const next = { ...state.revokedFolders };
        delete next[folderId];
        patch({ revokedFolders: next });
      },
      clearError: () => patch({ lastError: null }),
    },
  };
}

// Find the next local date boundary even across DST and fractional UTC offsets.
function untilMidnight(timeZone: string) {
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: timeZone || "UTC",
  });
  const now = Date.now(),
    today = date.format(now);
  let low = now,
    high = now + 36 * 3600000;
  while (high - low > 1) {
    const mid = Math.floor((high + low) / 2);
    if (date.format(mid) === today) low = mid;
    else high = mid;
  }
  return high - now;
}
const Context = createContext<
  (State & ReturnType<typeof createStore>["actions"] & { currentUser?: User | null }) | null
>(null);
export function WorkspaceProvider({
  children,
  driver,
}: {
  children: ReactNode;
  driver?: WorkspaceStorageDriver;
}) {
  const { authorize, storageMode, user } = useAuth();
  const [store] = useState(() =>
    createStore(
      driver ??
        (storageMode === "local"
          ? createIndexedDBDriver()
          : createRemoteServerDriver(authorize)),
    ),
  );
  const state = useSyncExternalStore(store.subscribe, store.read);
  useEffect(() => store.start(), [store]);
  const zone = state.board.timezone;
  useEffect(() => {
    let timer: number;
    function schedule() {
      timer = window.setTimeout(() => {
        store.midnight();
        schedule();
      }, untilMidnight(zone));
    }
    schedule();
    return () => window.clearTimeout(timer);
  }, [store, zone]);
  return (
    <Context.Provider value={{ ...state, ...store.actions, currentUser: user }}>
      {children}
    </Context.Provider>
  );
}
export function useWorkspace() {
  const context = useContext(Context);
  if (!context) throw new Error("WorkspaceProvider is required");
  return context;
}
