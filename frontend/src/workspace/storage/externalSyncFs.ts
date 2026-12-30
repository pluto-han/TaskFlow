import {
  EXTERNAL_BACKUP_FILENAME,
  parseBackupEnvelope,
  type ExternalSyncMeta,
  type ExternalSyncTarget,
} from "./externalSync";

export const SYNC_HANDLE_DB_NAME = "taskflow_sync_v1";
export const SYNC_HANDLE_DB_VERSION = 1;
const HANDLE_STORE = "handles";
const DIR_KEY = "directory";

export type DirectoryPermissionState = "granted" | "prompt" | "denied";

export interface SyncWritableStream {
  write(data: string): Promise<void>;
  close(): Promise<void>;
}

export interface SyncFileHandle {
  getFile(): Promise<{ text(): Promise<string>; lastModified: number; size: number }>;
  createWritable(): Promise<SyncWritableStream>;
}

export interface SyncDirectoryHandle {
  readonly name: string;
  queryPermission?(desc: { mode: "read" | "readwrite" }): Promise<DirectoryPermissionState>;
  requestPermission?(desc: { mode: "read" | "readwrite" }): Promise<DirectoryPermissionState>;
  getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<SyncFileHandle>;
}

type WindowWithPicker = Window & {
  showDirectoryPicker?: (options?: {
    mode?: "read" | "readwrite";
  }) => Promise<SyncDirectoryHandle>;
};

export function isFileSystemSyncSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as WindowWithPicker).showDirectoryPicker === "function"
  );
}

function openHandleDB(idb: IDBFactory, dbName = SYNC_HANDLE_DB_NAME): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = idb.open(dbName, SYNC_HANDLE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(HANDLE_STORE)) {
        db.createObjectStore(HANDLE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open sync handle store"));
  });
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB handle operation failed"));
  });
}

export async function saveDirectoryHandle(
  handle: SyncDirectoryHandle,
  idb: IDBFactory | undefined = typeof indexedDB !== "undefined" ? indexedDB : undefined,
): Promise<void> {
  if (!idb) return;
  const db = await openHandleDB(idb);
  const tx = db.transaction(HANDLE_STORE, "readwrite");
  await idbReq(tx.objectStore(HANDLE_STORE).put(handle, DIR_KEY));
  db.close();
}

export async function loadDirectoryHandle(
  idb: IDBFactory | undefined = typeof indexedDB !== "undefined" ? indexedDB : undefined,
): Promise<SyncDirectoryHandle | null> {
  if (!idb) return null;
  const db = await openHandleDB(idb);
  const tx = db.transaction(HANDLE_STORE, "readonly");
  const handle = await idbReq<SyncDirectoryHandle | undefined>(
    tx.objectStore(HANDLE_STORE).get(DIR_KEY),
  );
  db.close();
  return handle ?? null;
}

export async function clearDirectoryHandle(
  idb: IDBFactory | undefined = typeof indexedDB !== "undefined" ? indexedDB : undefined,
): Promise<void> {
  if (!idb) return;
  const db = await openHandleDB(idb);
  const tx = db.transaction(HANDLE_STORE, "readwrite");
  await idbReq(tx.objectStore(HANDLE_STORE).delete(DIR_KEY));
  db.close();
}

export async function pickSyncDirectory(): Promise<SyncDirectoryHandle> {
  if (!isFileSystemSyncSupported()) {
    throw new Error(
      "This browser does not support File System Access directory handles.",
    );
  }
  const picker = (window as WindowWithPicker).showDirectoryPicker!;
  const handle = await picker({ mode: "readwrite" });
  await saveDirectoryHandle(handle);
  return handle;
}

function isNotFoundError(err: unknown): boolean {
  return (
    err instanceof DOMException && err.name === "NotFoundError"
  ) || (typeof err === "object" && err !== null && (err as { name?: string }).name === "NotFoundError");
}

export function createLocalFolderSyncTarget(
  handle: SyncDirectoryHandle,
  filename = EXTERNAL_BACKUP_FILENAME,
): ExternalSyncTarget {
  async function writeFile(name: string, content: string): Promise<{ etag?: string }> {
    const fileHandle = await handle.getFileHandle(name, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();
    const file = await fileHandle.getFile();
    return { etag: `fs:${file.lastModified}:${file.size}` };
  }

  return {
    kind: "fs-directory",
    displayName: handle.name || "Local folder",

    async checkPermission() {
      if (!handle.queryPermission) return "granted";
      return handle.queryPermission({ mode: "readwrite" });
    },

    async requestPermission() {
      if (!handle.requestPermission) return true;
      const result = await handle.requestPermission({ mode: "readwrite" });
      return result === "granted";
    },

    async testConnection() {
      const perm = handle.queryPermission
        ? await handle.queryPermission({ mode: "readwrite" })
        : "granted";
      if (perm !== "granted") {
        throw new Error("Folder permission is required before syncing.");
      }
      await handle.getFileHandle(filename, { create: true });
    },

    async readMeta(): Promise<ExternalSyncMeta | null> {
      try {
        const fileHandle = await handle.getFileHandle(filename);
        const file = await fileHandle.getFile();
        const raw = await file.text();
        if (!raw.trim()) return null;
        const env = parseBackupEnvelope(raw);
        return {
          etag: `fs:${file.lastModified}:${file.size}`,
          revision: env.revision,
          exportedAt: env.exported_at,
          lastModified: file.lastModified,
          taskCount: Object.keys(env.board.tasks).length,
        };
      } catch (err) {
        if (isNotFoundError(err)) return null;
        throw err;
      }
    },

    async readSnapshot(): Promise<string> {
      const fileHandle = await handle.getFileHandle(filename);
      const file = await fileHandle.getFile();
      return file.text();
    },

    async writeSnapshot(json: string) {
      return writeFile(filename, json);
    },

    async writeConflictCopy(json: string, copyName: string) {
      await writeFile(copyName, json);
    },
  };
}
