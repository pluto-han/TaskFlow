import { useCallback, useEffect, useRef, useState } from "react";
import type { ExternalSyncController } from "./ExternalSyncPanel";
import { useWorkspace } from "./store";
import {
  ExternalSyncScheduler,
  clearExternalSyncConfig,
  createDefaultExternalSyncConfig,
  loadExternalSyncConfig,
  saveExternalSyncConfig,
  type ConflictResolution,
  type ExternalSyncConfig,
  type ExternalSyncInterval,
  type ExternalSyncState,
  type ExternalSyncTarget,
  type S3TargetConfig,
  type WebDavTargetConfig,
} from "./storage/externalSync";
import {
  clearDirectoryHandle,
  createLocalFolderSyncTarget,
  loadDirectoryHandle,
  pickSyncDirectory,
} from "./storage/externalSyncFs";
import {
  createS3SyncTarget,
  createWebDavSyncTarget,
} from "./storage/externalSyncRemote";

function createUnconfiguredState(config = loadExternalSyncConfig()): ExternalSyncState {
  return {
    status: "unconfigured",
    config,
    pendingChanges: 0,
    nextCheckAt: null,
    conflict: null,
    lastError: null,
    resolvedNotice: null,
  };
}

export function useExternalSync(): ExternalSyncController {
  const { board, seq, storageMode, replaceLocalBoard, getLocalMeta } =
    useWorkspace();
  const isLocal = storageMode === "local";

  const boardRef = useRef(board);
  useEffect(() => {
    boardRef.current = board;
  }, [board]);

  const schedulerRef = useRef<ExternalSyncScheduler | null>(null);
  const unsubRef = useRef<(() => void) | null>(null);
  const prevSeqRef = useRef<number | null>(null);

  const [state, setState] = useState<ExternalSyncState>(() =>
    createUnconfiguredState(),
  );

  const attachTarget = useCallback(
    (target: ExternalSyncTarget, initialConfig?: ExternalSyncConfig) => {
      unsubRef.current?.();
      schedulerRef.current?.stop();

      const scheduler = new ExternalSyncScheduler({
        target,
        initialConfig,
        getSnapshot: async () => {
          const meta = await getLocalMeta();
          return {
            board: boardRef.current,
            revision: meta.revision,
            deviceId: meta.device_id,
          };
        },
        replaceBoard: replaceLocalBoard,
      });
      schedulerRef.current = scheduler;
      setState(scheduler.getState());
      unsubRef.current = scheduler.subscribe(() => {
        setState(scheduler.getState());
      });
      scheduler.start();
      return scheduler;
    },
    [getLocalMeta, replaceLocalBoard],
  );

  // Restore saved external sync target on mount in local mode.
  useEffect(() => {
    if (!isLocal) return;
    let active = true;
    const saved = loadExternalSyncConfig();
    async function restore() {
      if (saved.targetKind === "fs-directory") {
        const handle = await loadDirectoryHandle();
        if (active && handle) {
          attachTarget(createLocalFolderSyncTarget(handle), saved);
        }
      } else if (saved.targetKind === "s3" && saved.s3) {
        attachTarget(createS3SyncTarget(saved.s3), saved);
      } else if (saved.targetKind === "webdav" && saved.webdav) {
        attachTarget(createWebDavSyncTarget(saved.webdav), saved);
      }
    }
    void restore();
    return () => {
      active = false;
      unsubRef.current?.();
      unsubRef.current = null;
      schedulerRef.current?.stop();
      schedulerRef.current = null;
    };
  }, [isLocal, attachTarget]);

  // Notify scheduler on local mutations (triggers 30s debounce).
  useEffect(() => {
    if (!isLocal) return;
    if (prevSeqRef.current === null) {
      prevSeqRef.current = seq;
      return;
    }
    if (seq !== prevSeqRef.current) {
      prevSeqRef.current = seq;
      schedulerRef.current?.notifyLocalChange();
    }
  }, [isLocal, seq]);

  const configureFolder = useCallback(async () => {
    const handle = await pickSyncDirectory();
    const base = loadExternalSyncConfig();
    const nextConfig: ExternalSyncConfig = {
      ...base,
      targetKind: "fs-directory",
      displayName: handle.name || "Local folder",
      s3: undefined,
      webdav: undefined,
      lastEtag: undefined,
      lastRevision: undefined,
    };
    saveExternalSyncConfig(nextConfig);
    const scheduler = attachTarget(
      createLocalFolderSyncTarget(handle),
      nextConfig,
    );
    await scheduler.syncNow();
  }, [attachTarget]);

  const configureS3 = useCallback(
    async (cfg: S3TargetConfig) => {
      await clearDirectoryHandle();
      const base = loadExternalSyncConfig();
      const nextConfig: ExternalSyncConfig = {
        ...base,
        targetKind: "s3",
        displayName: `${cfg.bucket}/${cfg.objectKey}`,
        s3: cfg,
        webdav: undefined,
        lastEtag: undefined,
        lastRevision: undefined,
      };
      saveExternalSyncConfig(nextConfig);
      const scheduler = attachTarget(createS3SyncTarget(cfg), nextConfig);
      await scheduler.syncNow();
    },
    [attachTarget],
  );

  const configureWebDav = useCallback(
    async (cfg: WebDavTargetConfig) => {
      await clearDirectoryHandle();
      const base = loadExternalSyncConfig();
      const nextConfig: ExternalSyncConfig = {
        ...base,
        targetKind: "webdav",
        displayName: cfg.filePath || "WebDAV",
        webdav: cfg,
        s3: undefined,
        lastEtag: undefined,
        lastRevision: undefined,
      };
      saveExternalSyncConfig(nextConfig);
      const scheduler = attachTarget(createWebDavSyncTarget(cfg), nextConfig);
      await scheduler.syncNow();
    },
    [attachTarget],
  );

  const setIntervalMode = useCallback((interval: ExternalSyncInterval) => {
    if (schedulerRef.current) {
      schedulerRef.current.setIntervalMode(interval);
    } else {
      const next = { ...loadExternalSyncConfig(), interval };
      saveExternalSyncConfig(next);
      setState(createUnconfiguredState(next));
    }
  }, []);

  const syncNow = useCallback(async () => {
    return (await schedulerRef.current?.syncNow()) ?? false;
  }, []);

  const reauthorize = useCallback(async () => {
    return (await schedulerRef.current?.reauthorize()) ?? false;
  }, []);

  const resolveConflict = useCallback(async (decision: ConflictResolution) => {
    return (await schedulerRef.current?.resolveConflict(decision)) ?? false;
  }, []);

  const disconnect = useCallback(async () => {
    unsubRef.current?.();
    unsubRef.current = null;
    schedulerRef.current?.stop();
    schedulerRef.current = null;
    await clearDirectoryHandle();
    clearExternalSyncConfig();
    setState(createUnconfiguredState(createDefaultExternalSyncConfig()));
  }, []);

  return {
    state,
    configureFolder,
    configureS3,
    configureWebDav,
    setIntervalMode,
    syncNow,
    reauthorize,
    resolveConflict,
    disconnect,
  };
}
