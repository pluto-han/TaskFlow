import type { WorkspaceBoard } from "../dag";

export const EXTERNAL_SYNC_CONFIG_KEY = "taskflow:external-sync-config";
export const EXTERNAL_BACKUP_FILENAME = "taskflow-backup.json";
export const EXTERNAL_CONFLICT_COPY_FILENAME = "taskflow-backup-conflict.json";
export const DEFAULT_DEBOUNCE_MS = 30_000;
export const MAX_SYNC_LOGS = 10;

export type ExternalSyncTargetKind = "fs-directory" | "s3" | "webdav";
export type ExternalSyncInterval = "15m" | "1h" | "manual";
export type ExternalSyncStatus =
  | "unconfigured"
  | "idle"
  | "syncing"
  | "permission_required"
  | "conflict"
  | "error";
export type ConflictResolution = "use_backup" | "save_copy" | "overwrite";

export interface ExternalBackupEnvelope {
  schema_version: 1;
  revision: number;
  exported_at: string;
  device_id: string;
  board: WorkspaceBoard;
}

export interface ExternalSyncMeta {
  etag?: string;
  revision?: number;
  exportedAt?: string;
  lastModified?: number;
  taskCount?: number;
}

export interface ExternalSyncTarget {
  readonly kind: ExternalSyncTargetKind;
  readonly displayName: string;
  checkPermission?(): Promise<"granted" | "prompt" | "denied">;
  requestPermission?(): Promise<boolean>;
  testConnection(): Promise<void>;
  readMeta(): Promise<ExternalSyncMeta | null>;
  readSnapshot(): Promise<string>;
  writeSnapshot(
    json: string,
    expectedEtag?: string,
  ): Promise<{ etag?: string }>;
  writeConflictCopy(json: string, filename: string): Promise<void>;
}

export class ExternalSyncConflictError extends Error {
  constructor(message = "Remote backup changed before write") {
    super(message);
    this.name = "ExternalSyncConflictError";
  }
}

export interface ExternalSyncLogEntry {
  timestamp: number;
  message: string;
}

export interface S3TargetConfig {
  endpoint: string;
  bucket: string;
  objectKey: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export interface WebDavTargetConfig {
  endpoint: string;
  filePath: string;
  username: string;
  password: string;
}

export interface ExternalSyncConfig {
  targetKind: ExternalSyncTargetKind | null;
  displayName: string;
  interval: ExternalSyncInterval;
  lastSyncedAt: number | null;
  lastEtag?: string;
  lastRevision?: number;
  lastConflictCopyName?: string;
  logs: ExternalSyncLogEntry[];
  s3?: S3TargetConfig;
  webdav?: WebDavTargetConfig;
}

export interface ExternalSyncConflictInfo {
  localEditedAt: number;
  localTaskCount: number;
  remoteEditedAt: number | null;
  remoteTaskCount: number | null;
  remoteEtag?: string;
  remoteRevision?: number;
  localJson: string;
  remoteJson?: string;
}

export interface ExternalSyncState {
  status: ExternalSyncStatus;
  config: ExternalSyncConfig;
  pendingChanges: number;
  nextCheckAt: number | null;
  conflict: ExternalSyncConflictInfo | null;
  lastError: string | null;
  resolvedNotice: string | null;
}

export function createDefaultExternalSyncConfig(): ExternalSyncConfig {
  return {
    targetKind: null,
    displayName: "",
    interval: "15m",
    lastSyncedAt: null,
    logs: [],
  };
}

export function loadExternalSyncConfig(): ExternalSyncConfig {
  try {
    const raw = window.localStorage.getItem(EXTERNAL_SYNC_CONFIG_KEY);
    if (!raw) return createDefaultExternalSyncConfig();
    const parsed = JSON.parse(raw) as Partial<ExternalSyncConfig>;
    return {
      ...createDefaultExternalSyncConfig(),
      ...parsed,
      logs: Array.isArray(parsed.logs)
        ? parsed.logs.slice(0, MAX_SYNC_LOGS)
        : [],
    };
  } catch {
    return createDefaultExternalSyncConfig();
  }
}

export function saveExternalSyncConfig(config: ExternalSyncConfig): void {
  try {
    window.localStorage.setItem(
      EXTERNAL_SYNC_CONFIG_KEY,
      JSON.stringify({
        ...config,
        logs: config.logs.slice(0, MAX_SYNC_LOGS),
      }),
    );
  } catch {
    /* Ignore storage quota failures. */
  }
}

export function clearExternalSyncConfig(): void {
  try {
    window.localStorage.removeItem(EXTERNAL_SYNC_CONFIG_KEY);
  } catch {
    /* Ignore storage failures. */
  }
}

export function serializeBackupEnvelope(params: {
  board: WorkspaceBoard;
  revision: number;
  deviceId: string;
  exportedAt?: string;
}): string {
  const envelope: ExternalBackupEnvelope = {
    schema_version: 1,
    revision: params.revision,
    exported_at: params.exportedAt ?? new Date().toISOString(),
    device_id: params.deviceId,
    board: params.board,
  };
  return JSON.stringify(envelope, null, 2);
}

export function parseBackupEnvelope(raw: string): ExternalBackupEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("Backup file is not valid JSON.");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Backup file has an invalid structure.");
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.schema_version === 1 && obj.board && typeof obj.board === "object") {
    return {
      schema_version: 1,
      revision: typeof obj.revision === "number" ? obj.revision : 0,
      exported_at:
        typeof obj.exported_at === "string"
          ? obj.exported_at
          : new Date().toISOString(),
      device_id: typeof obj.device_id === "string" ? obj.device_id : "unknown",
      board: obj.board as WorkspaceBoard,
    };
  }
  // Also accept raw version-1 TaskFlow export format for seamless recovery.
  if (obj.version === 1 && obj.tasks && typeof obj.tasks === "object") {
    return {
      schema_version: 1,
      revision: 0,
      exported_at:
        typeof obj.exported_at === "string"
          ? obj.exported_at
          : new Date().toISOString(),
      device_id: "manual-export",
      board: {
        folders: (obj.folders as WorkspaceBoard["folders"]) ?? {},
        tasks: obj.tasks as WorkspaceBoard["tasks"],
        edges: (obj.edges as WorkspaceBoard["edges"]) ?? [],
        next_order: (obj.next_order as WorkspaceBoard["next_order"]) ?? {},
        timezone: typeof obj.timezone === "string" ? obj.timezone : "UTC",
      },
    };
  }
  throw new Error("Unrecognized TaskFlow backup format.");
}

export function intervalToMs(interval: ExternalSyncInterval): number | null {
  if (interval === "15m") return 15 * 60 * 1000;
  if (interval === "1h") return 60 * 60 * 1000;
  return null;
}

export interface ExternalSyncSchedulerOptions {
  target: ExternalSyncTarget;
  initialConfig?: ExternalSyncConfig;
  getSnapshot: () => Promise<{
    board: WorkspaceBoard;
    revision: number;
    deviceId: string;
  }>;
  replaceBoard: (board: WorkspaceBoard) => Promise<void>;
  debounceMs?: number;
  now?: () => number;
  persistConfig?: (config: ExternalSyncConfig) => void;
}

export class ExternalSyncScheduler {
  private readonly target: ExternalSyncTarget;
  private readonly getSnapshot: ExternalSyncSchedulerOptions["getSnapshot"];
  private readonly replaceBoard: ExternalSyncSchedulerOptions["replaceBoard"];
  private readonly debounceMs: number;
  private readonly now: () => number;
  private readonly persistConfig: (config: ExternalSyncConfig) => void;

  private state: ExternalSyncState;
  private listeners = new Set<() => void>();
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private periodicTimer: ReturnType<typeof setInterval> | null = null;
  private visibilityHandler: (() => void) | null = null;
  private inFlight: Promise<boolean> | null = null;
  private started = false;

  constructor(options: ExternalSyncSchedulerOptions) {
    this.target = options.target;
    this.getSnapshot = options.getSnapshot;
    this.replaceBoard = options.replaceBoard;
    this.debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    this.now = options.now ?? (() => Date.now());
    this.persistConfig = options.persistConfig ?? saveExternalSyncConfig;

    const base = options.initialConfig ?? loadExternalSyncConfig();
    const config: ExternalSyncConfig = {
      ...base,
      targetKind: options.target.kind,
      displayName: options.target.displayName || base.displayName,
    };
    this.state = {
      status: "idle",
      config,
      pendingChanges: 0,
      nextCheckAt: null,
      conflict: null,
      lastError: null,
      resolvedNotice: null,
    };
  }

  getState(): ExternalSyncState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(patch: Partial<ExternalSyncState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  private updateConfig(patch: Partial<ExternalSyncConfig>, logMessage?: string): ExternalSyncConfig {
    const logs = logMessage
      ? [
          { timestamp: this.now(), message: logMessage },
          ...this.state.config.logs,
        ].slice(0, MAX_SYNC_LOGS)
      : this.state.config.logs;
    const next: ExternalSyncConfig = {
      ...this.state.config,
      ...patch,
      logs,
    };
    this.persistConfig(next);
    return next;
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.resetPeriodicTimer();

    if (typeof document !== "undefined") {
      this.visibilityHandler = () => {
        if (
          document.visibilityState === "visible" &&
          this.state.config.interval !== "manual" &&
          this.state.status === "idle"
        ) {
          void this.syncNow();
        }
      };
      document.addEventListener("visibilitychange", this.visibilityHandler);
    }

    // Check permission right away so returning sessions show Re-authorize if needed.
    if (this.target.checkPermission) {
      void this.target.checkPermission().then((perm) => {
        if (this.started && perm !== "granted") {
          this.emit({ status: "permission_required", nextCheckAt: null });
        }
      });
    }
  }

  stop(): void {
    this.started = false;
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.periodicTimer !== null) {
      clearInterval(this.periodicTimer);
      this.periodicTimer = null;
    }
    if (this.visibilityHandler && typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.visibilityHandler);
      this.visibilityHandler = null;
    }
  }

  setIntervalMode(interval: ExternalSyncInterval): void {
    const config = this.updateConfig({ interval });
    this.emit({ config });
    if (this.started) this.resetPeriodicTimer();
  }

  private resetPeriodicTimer(): void {
    if (this.periodicTimer !== null) {
      clearInterval(this.periodicTimer);
      this.periodicTimer = null;
    }
    const ms = intervalToMs(this.state.config.interval);
    if (!ms) {
      this.emit({ nextCheckAt: null });
      return;
    }
    this.emit({ nextCheckAt: this.now() + ms });
    this.periodicTimer = setInterval(() => {
      if (this.state.status === "idle") {
        this.emit({ nextCheckAt: this.now() + ms });
        void this.syncNow();
      }
    }, ms);
  }

  notifyLocalChange(): void {
    const pendingChanges = this.state.pendingChanges + 1;
    this.emit({ pendingChanges, resolvedNotice: null });
    if (
      !this.started ||
      this.state.config.interval === "manual" ||
      this.state.status === "conflict" ||
      this.state.status === "permission_required"
    ) {
      return;
    }
    if (this.debounceTimer !== null) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      if (this.state.status === "idle") {
        void this.syncNow();
      }
    }, this.debounceMs);
  }

  async reauthorize(): Promise<boolean> {
    if (!this.target.requestPermission) {
      this.emit({ status: "idle", lastError: null });
      return this.syncNow();
    }
    const granted = await this.target.requestPermission();
    if (!granted) {
      this.emit({ status: "permission_required" });
      return false;
    }
    this.emit({ status: "idle", lastError: null });
    if (this.started) this.resetPeriodicTimer();
    return this.syncNow();
  }

  syncNow(): Promise<boolean> {
    if (this.inFlight) return this.inFlight;
    const run = this.executeSync().finally(() => {
      if (this.inFlight === run) this.inFlight = null;
    });
    this.inFlight = run;
    return run;
  }

  private async executeSync(): Promise<boolean> {
    if (this.state.status === "conflict") return false;

    if (this.target.checkPermission) {
      const perm = await this.target.checkPermission();
      if (perm !== "granted") {
        this.emit({ status: "permission_required", nextCheckAt: null });
        return false;
      }
    }

    this.emit({ status: "syncing", lastError: null });
    try {
      const snap = await this.getSnapshot();
      const localEditedAt = this.now();
      const localJson = serializeBackupEnvelope({
        board: snap.board,
        revision: snap.revision,
        deviceId: snap.deviceId,
        exportedAt: new Date(localEditedAt).toISOString(),
      });
      const localTaskCount = Object.keys(snap.board.tasks).length;

      const meta = await this.target.readMeta();
      const { lastEtag, lastRevision } = this.state.config;

      const etagChanged =
        Boolean(meta?.etag) && Boolean(lastEtag) && meta!.etag !== lastEtag;
      const revChanged =
        meta?.revision !== undefined &&
        lastRevision !== undefined &&
        meta.revision !== lastRevision;
      const remoteExistsOnFirstSync =
        meta !== null &&
        lastEtag === undefined &&
        lastRevision === undefined &&
        meta.revision !== undefined &&
        meta.revision !== snap.revision;

      if (etagChanged || revChanged || remoteExistsOnFirstSync) {
        await this.enterConflict(localJson, localEditedAt, localTaskCount, meta);
        return false;
      }

      // Skip redundant write when nothing changed locally since last sync.
      if (
        meta !== null &&
        this.state.pendingChanges === 0 &&
        lastRevision !== undefined &&
        snap.revision === lastRevision
      ) {
        const ms = intervalToMs(this.state.config.interval);
        const config = this.updateConfig(
          {},
          "Checked · Already up to date",
        );
        this.emit({
          status: "idle",
          config,
          nextCheckAt: ms ? this.now() + ms : null,
        });
        return true;
      }

      let result: { etag?: string };
      try {
        result = await this.target.writeSnapshot(localJson, lastEtag);
      } catch (err) {
        if (err instanceof ExternalSyncConflictError) {
          const freshMeta = await this.target.readMeta().catch(() => meta);
          await this.enterConflict(
            localJson,
            localEditedAt,
            localTaskCount,
            freshMeta,
          );
          return false;
        }
        throw err;
      }

      const syncedAt = this.now();
      const ms = intervalToMs(this.state.config.interval);
      const config = this.updateConfig(
        {
          lastSyncedAt: syncedAt,
          lastEtag: result.etag ?? meta?.etag,
          lastRevision: snap.revision,
        },
        `Synced workspace to ${this.target.displayName}`,
      );
      this.emit({
        status: "idle",
        config,
        pendingChanges: 0,
        conflict: null,
        lastError: null,
        nextCheckAt: ms ? syncedAt + ms : null,
      });
      return true;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not sync backup.";
      this.emit({
        status: "error",
        lastError: message,
      });
      return false;
    }
  }

  private async enterConflict(
    localJson: string,
    localEditedAt: number,
    localTaskCount: number,
    meta: ExternalSyncMeta | null,
  ): Promise<void> {
    let remoteJson: string | undefined;
    let remoteEditedAt: number | null = meta?.lastModified ?? null;
    let remoteTaskCount: number | null = meta?.taskCount ?? null;
    let remoteRevision = meta?.revision;

    try {
      remoteJson = await this.target.readSnapshot();
      const parsed = parseBackupEnvelope(remoteJson);
      remoteTaskCount = Object.keys(parsed.board.tasks).length;
      remoteRevision = parsed.revision;
      const parsedTime = Date.parse(parsed.exported_at);
      if (Number.isFinite(parsedTime)) remoteEditedAt = parsedTime;
    } catch {
      /* Preserve partial metadata if reading remote body failed. */
    }

    const config = this.updateConfig(
      {},
      "Sync paused · Remote file was modified on another device",
    );
    this.emit({
      status: "conflict",
      config,
      nextCheckAt: null,
      conflict: {
        localEditedAt,
        localTaskCount,
        remoteEditedAt,
        remoteTaskCount,
        remoteEtag: meta?.etag,
        remoteRevision,
        localJson,
        remoteJson,
      },
    });
  }

  async resolveConflict(decision: ConflictResolution): Promise<boolean> {
    const conflict = this.state.conflict;
    if (!conflict) return false;
    this.emit({ status: "syncing", lastError: null });
    try {
      const ts = this.now();
      const ms = intervalToMs(this.state.config.interval);

      if (decision === "use_backup") {
        const raw = conflict.remoteJson ?? (await this.target.readSnapshot());
        const envelope = parseBackupEnvelope(raw);
        await this.replaceBoard(envelope.board);
        const config = this.updateConfig(
          {
            lastSyncedAt: ts,
            lastEtag: conflict.remoteEtag,
            lastRevision: envelope.revision,
          },
          `Loaded backup from ${this.target.displayName}`,
        );
        this.emit({
          status: "idle",
          config,
          pendingChanges: 0,
          conflict: null,
          resolvedNotice: "Loaded the newer backup file into this browser.",
          nextCheckAt: ms ? ts + ms : null,
        });
        return true;
      }

      if (decision === "save_copy") {
        await this.target.writeConflictCopy(
          conflict.localJson,
          EXTERNAL_CONFLICT_COPY_FILENAME,
        );
        const config = this.updateConfig(
          {
            lastSyncedAt: ts,
            lastEtag: conflict.remoteEtag,
            lastRevision: conflict.remoteRevision,
            lastConflictCopyName: EXTERNAL_CONFLICT_COPY_FILENAME,
          },
          `Saved local copy to ${EXTERNAL_CONFLICT_COPY_FILENAME}`,
        );
        this.emit({
          status: "idle",
          config,
          pendingChanges: 0,
          conflict: null,
          resolvedNotice: `Saved to ${EXTERNAL_CONFLICT_COPY_FILENAME}. Your remote backup was kept intact.`,
          nextCheckAt: ms ? ts + ms : null,
        });
        return true;
      }

      // decision === "overwrite"
      const result = await this.target.writeSnapshot(conflict.localJson);
      const snap = await this.getSnapshot();
      const config = this.updateConfig(
        {
          lastSyncedAt: ts,
          lastEtag: result.etag,
          lastRevision: snap.revision,
        },
        `Overwrote backup on ${this.target.displayName}`,
      );
      this.emit({
        status: "idle",
        config,
        pendingChanges: 0,
        conflict: null,
        resolvedNotice: "Replaced the backup file with this browser's tasks.",
        nextCheckAt: ms ? ts + ms : null,
      });
      return true;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not resolve conflict.";
      this.emit({ status: "error", lastError: message });
      return false;
    }
  }
}
