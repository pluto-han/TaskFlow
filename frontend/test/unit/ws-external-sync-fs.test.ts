import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_WORKSPACE_PREFS,
  type WorkspaceBoard,
} from "../../src/workspace/dag";
import { serializeBackupEnvelope } from "../../src/workspace/storage/externalSync";
import {
  createLocalFolderSyncTarget,
  isFileSystemSyncSupported,
  type DirectoryPermissionState,
  type SyncDirectoryHandle,
} from "../../src/workspace/storage/externalSyncFs";

function makeFakeDirectory(initialPerm: DirectoryPermissionState = "granted") {
  let perm: DirectoryPermissionState = initialPerm;
  let tick = 1000;
  const files = new Map<string, { content: string; lastModified: number }>();

  const handle: SyncDirectoryHandle = {
    name: "iCloud Drive / TaskFlow",
    queryPermission: vi.fn(async () => perm),
    requestPermission: vi.fn(async () => {
      perm = "granted";
      return perm;
    }),
    getFileHandle: vi.fn(async (name: string, opts?: { create?: boolean }) => {
      if (!files.has(name)) {
        if (!opts?.create) {
          const err = new Error("Not found");
          err.name = "NotFoundError";
          throw err;
        }
        files.set(name, { content: "", lastModified: tick++ });
      }
      return {
        getFile: async () => {
          const entry = files.get(name)!;
          return {
            text: async () => entry.content,
            lastModified: entry.lastModified,
            size: entry.content.length,
          };
        },
        createWritable: async () => {
          let nextContent = "";
          return {
            write: async (data: string) => {
              nextContent = data;
            },
            close: async () => {
              files.set(name, { content: nextContent, lastModified: tick++ });
            },
          };
        },
      };
    }),
  };

  return {
    handle,
    files,
    setPerm(next: DirectoryPermissionState) {
      perm = next;
    },
  };
}

const emptyBoard: WorkspaceBoard = {
  folders: {},
  tasks: {},
  edges: [],
  next_order: {},
  timezone: "UTC",
  prefs: { ...DEFAULT_WORKSPACE_PREFS },
  prefs_version: 0,
};

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).showDirectoryPicker;
});

describe("externalSyncFs", () => {
  it("detects File System Access API support cleanly", () => {
    expect(isFileSystemSyncSupported()).toBe(false);
    (window as unknown as Record<string, unknown>).showDirectoryPicker = vi.fn();
    expect(isFileSystemSyncSupported()).toBe(true);
  });

  it("reads, writes, reports metadata, and writes conflict copies", async () => {
    const fake = makeFakeDirectory("granted");
    const target = createLocalFolderSyncTarget(fake.handle);

    expect(await target.readMeta()).toBeNull();

    const json = serializeBackupEnvelope({
      board: emptyBoard,
      revision: 7,
      deviceId: "dev-1",
    });
    const wrote = await target.writeSnapshot(json);
    expect(wrote.etag).toMatch(/^fs:/);

    const meta = await target.readMeta();
    expect(meta?.revision).toBe(7);
    expect(meta?.etag).toBe(wrote.etag);
    expect(await target.readSnapshot()).toBe(json);

    await target.writeConflictCopy(json, "taskflow-backup-conflict.json");
    expect(fake.files.get("taskflow-backup-conflict.json")?.content).toBe(json);
  });

  it("reports prompt permission state and supports one-click re-authorization", async () => {
    const fake = makeFakeDirectory("prompt");
    const target = createLocalFolderSyncTarget(fake.handle);

    expect(await target.checkPermission?.()).toBe("prompt");
    await expect(target.testConnection()).rejects.toThrow(/permission/i);

    expect(await target.requestPermission?.()).toBe(true);
    expect(await target.checkPermission?.()).toBe("granted");
  });
});
