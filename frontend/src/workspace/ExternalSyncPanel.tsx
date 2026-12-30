import { useState } from "react";
import { ExternalSyncConflictDialog } from "./ExternalSyncConflictDialog";
import {
  clearExternalSyncConfig,
  createDefaultExternalSyncConfig,
  loadExternalSyncConfig,
  saveExternalSyncConfig,
  type ConflictResolution,
  type ExternalSyncConfig,
  type ExternalSyncInterval,
  type ExternalSyncState,
  type S3TargetConfig,
  type WebDavTargetConfig,
} from "./storage/externalSync";
import {
  clearDirectoryHandle,
  isFileSystemSyncSupported,
  pickSyncDirectory,
} from "./storage/externalSyncFs";
import {
  ExternalSyncRemoteError,
  createS3SyncTarget,
  createWebDavSyncTarget,
} from "./storage/externalSyncRemote";
import "../styles/ws-external-sync.css";

export interface ExternalSyncController {
  state: ExternalSyncState;
  configureFolder(): Promise<void>;
  configureS3(cfg: S3TargetConfig): Promise<void>;
  configureWebDav(cfg: WebDavTargetConfig): Promise<void>;
  setIntervalMode(interval: ExternalSyncInterval): void;
  syncNow(): Promise<boolean>;
  reauthorize(): Promise<boolean>;
  resolveConflict(decision: ConflictResolution): Promise<boolean>;
  disconnect(): Promise<void>;
}

function formatClock(ts: number | null): string {
  if (!ts) return "Never";
  return new Date(ts).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function formatNextCheck(nextCheckAt: number | null, interval: ExternalSyncInterval): string {
  if (interval === "manual") return "Manual";
  if (!nextCheckAt) return interval === "1h" ? "In 1 hr" : "In 15 min";
  const mins = Math.max(1, Math.round((nextCheckAt - Date.now()) / 60_000));
  return mins >= 60 ? `In ${Math.round(mins / 60)} hr` : `In ${mins} min`;
}

export function ExternalSyncPanel({
  controller,
  fsSupported = isFileSystemSyncSupported(),
}: {
  controller?: ExternalSyncController;
  fsSupported?: boolean;
}) {
  const [localConfig, setLocalConfig] = useState<ExternalSyncConfig>(() =>
    loadExternalSyncConfig(),
  );
  const [remoteEditorOpen, setRemoteEditorOpen] = useState(false);
  const [proto, setProto] = useState<"s3" | "webdav">("s3");
  const [s3Form, setS3Form] = useState<S3TargetConfig>(() => ({
    endpoint: localConfig.s3?.endpoint ?? "",
    bucket: localConfig.s3?.bucket ?? "",
    objectKey: localConfig.s3?.objectKey ?? "taskflow/workspace.json",
    region: localConfig.s3?.region ?? "auto",
    accessKeyId: localConfig.s3?.accessKeyId ?? "",
    secretAccessKey: localConfig.s3?.secretAccessKey ?? "",
  }));
  const [davForm, setDavForm] = useState<WebDavTargetConfig>(() => ({
    endpoint: localConfig.webdav?.endpoint ?? "",
    filePath: localConfig.webdav?.filePath ?? "taskflow-backup.json",
    username: localConfig.webdav?.username ?? "",
    password: localConfig.webdav?.password ?? "",
  }));
  const [testing, setTesting] = useState(false);
  const [testDiagnostic, setTestDiagnostic] = useState<{
    ok: boolean;
    title: string;
    hint?: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [conflictOpen, setConflictOpen] = useState(true);

  const state: ExternalSyncState = controller?.state ?? {
    status: localConfig.targetKind ? "idle" : "unconfigured",
    config: localConfig,
    pendingChanges: 0,
    nextCheckAt: null,
    conflict: null,
    lastError: null,
    resolvedNotice: null,
  };
  const { config } = state;
  const isConfigured = Boolean(config.targetKind);

  async function handleChooseFolder() {
    setBusy(true);
    setTestDiagnostic(null);
    try {
      if (controller) {
        await controller.configureFolder();
      } else {
        const handle = await pickSyncDirectory();
        const next: ExternalSyncConfig = {
          ...localConfig,
          targetKind: "fs-directory",
          displayName: handle.name || "Local folder",
        };
        saveExternalSyncConfig(next);
        setLocalConfig(next);
      }
      setRemoteEditorOpen(false);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setTestDiagnostic({
        ok: false,
        title: err instanceof Error ? err.message : "Could not open folder.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleTestConnection() {
    setTesting(true);
    setTestDiagnostic(null);
    try {
      const target =
        proto === "s3"
          ? createS3SyncTarget(s3Form)
          : createWebDavSyncTarget(davForm);
      await target.testConnection();
      setTestDiagnostic({
        ok: true,
        title: "Connection verified · Ready for scheduled sync",
      });
    } catch (err) {
      if (err instanceof ExternalSyncRemoteError) {
        setTestDiagnostic({
          ok: false,
          title: `Test failed: ${err.message}`,
          hint: err.hint,
        });
      } else {
        setTestDiagnostic({
          ok: false,
          title:
            err instanceof Error ? err.message : "Connection test failed.",
        });
      }
    } finally {
      setTesting(false);
    }
  }

  async function handleSaveRemote() {
    setBusy(true);
    setTestDiagnostic(null);
    try {
      if (proto === "s3") {
        if (controller) {
          await controller.configureS3(s3Form);
        } else {
          const next: ExternalSyncConfig = {
            ...localConfig,
            targetKind: "s3",
            displayName: `${s3Form.bucket}/${s3Form.objectKey}`,
            s3: s3Form,
            webdav: undefined,
          };
          saveExternalSyncConfig(next);
          setLocalConfig(next);
        }
      } else if (controller) {
        await controller.configureWebDav(davForm);
      } else {
        const next: ExternalSyncConfig = {
          ...localConfig,
          targetKind: "webdav",
          displayName: davForm.filePath || "WebDAV",
          webdav: davForm,
          s3: undefined,
        };
        saveExternalSyncConfig(next);
        setLocalConfig(next);
      }
      setRemoteEditorOpen(false);
    } finally {
      setBusy(false);
    }
  }

  function handleClearCredentials() {
    setS3Form((prev) => ({ ...prev, accessKeyId: "", secretAccessKey: "" }));
    setDavForm((prev) => ({ ...prev, username: "", password: "" }));
    setTestDiagnostic(null);
    if (!controller) {
      const next: ExternalSyncConfig = {
        ...localConfig,
        s3: undefined,
        webdav: undefined,
      };
      saveExternalSyncConfig(next);
      setLocalConfig(next);
    }
  }

  async function handleDisconnect() {
    setBusy(true);
    try {
      if (controller) {
        await controller.disconnect();
      } else {
        await clearDirectoryHandle();
        clearExternalSyncConfig();
        setLocalConfig(createDefaultExternalSyncConfig());
      }
    } finally {
      setBusy(false);
    }
  }

  function handleIntervalChange(interval: ExternalSyncInterval) {
    if (controller) {
      controller.setIntervalMode(interval);
    } else {
      const next = { ...localConfig, interval };
      saveExternalSyncConfig(next);
      setLocalConfig(next);
    }
  }

  const targetTitle =
    config.targetKind === "fs-directory"
      ? "Local Sync Folder"
      : config.targetKind === "s3"
        ? "S3 Compatible Storage"
        : "WebDAV Storage";

  return (
    <div className="ws-sync-stack">
      {!isConfigured && (
        <div className="ws-sync-banner warn" role="note">
          <div className="ws-sync-banner-copy">
            <p className="ws-sync-banner-title">
              Stored locally in this browser, clearing browser site data erases
              local tasks.
            </p>
            <p className="ws-sync-banner-desc">
              No TaskFlow account is required. Enable automatic external JSON
              sync below or export a backup.
            </p>
          </div>
        </div>
      )}

      {state.status === "permission_required" && (
        <div className="ws-sync-banner warn" role="status">
          <div className="ws-sync-banner-copy">
            <p className="ws-sync-banner-title">
              Folder permission paused after browser restart
            </p>
            <p className="ws-sync-banner-desc">
              Browsers require a one-click confirmation to resume writing to{" "}
              {config.displayName || "your sync folder"}.
              {state.pendingChanges > 0
                ? ` ${state.pendingChanges} local ${state.pendingChanges === 1 ? "edit" : "edits"} queued.`
                : ""}
            </p>
          </div>
          <button
            type="button"
            className="ws-sync-btn primary"
            disabled={busy}
            onClick={() => void controller?.reauthorize()}
          >
            Re-authorize folder
          </button>
        </div>
      )}

      {state.resolvedNotice && (
        <div className="ws-sync-banner ok" role="status">
          <div className="ws-sync-banner-copy">
            <p className="ws-sync-banner-title">
              Saved a local copy without overwriting the remote file
            </p>
            <p className="ws-sync-banner-desc">{state.resolvedNotice}</p>
          </div>
        </div>
      )}

      {state.status === "conflict" && state.conflict && !conflictOpen && (
        <div className="ws-sync-banner warn" role="alert">
          <div className="ws-sync-banner-copy">
            <p className="ws-sync-banner-title">
              Sync paused · Backup file has newer changes
            </p>
            <p className="ws-sync-banner-desc">
              Choose whether to use the backup file, save a local copy, or
              overwrite.
            </p>
          </div>
          <button
            type="button"
            className="ws-sync-btn primary"
            onClick={() => setConflictOpen(true)}
          >
            Resolve
          </button>
        </div>
      )}

      {remoteEditorOpen ? (
        <div className="ws-sync-card">
          <div className="ws-sync-card-head">
            <h3 className="ws-sync-card-title">S3 Compatible / WebDAV Target</h3>
            <div className="ws-sync-seg" role="group" aria-label="Protocol">
              <button
                type="button"
                aria-pressed={proto === "s3"}
                onClick={() => {
                  setProto("s3");
                  setTestDiagnostic(null);
                }}
              >
                S3 Compatible
              </button>
              <button
                type="button"
                aria-pressed={proto === "webdav"}
                onClick={() => {
                  setProto("webdav");
                  setTestDiagnostic(null);
                }}
              >
                WebDAV
              </button>
            </div>
          </div>

          {proto === "s3" ? (
            <>
              <div className="ws-sync-field">
                <label htmlFor="sync-s3-endpoint">Endpoint URL</label>
                <input
                  id="sync-s3-endpoint"
                  type="url"
                  placeholder="https://account.r2.cloudflarestorage.com"
                  value={s3Form.endpoint}
                  onChange={(e) =>
                    setS3Form({ ...s3Form, endpoint: e.target.value })
                  }
                />
              </div>
              <div className="ws-sync-form-grid">
                <div className="ws-sync-field">
                  <label htmlFor="sync-s3-bucket">Bucket</label>
                  <input
                    id="sync-s3-bucket"
                    type="text"
                    placeholder="my-taskflow-backups"
                    value={s3Form.bucket}
                    onChange={(e) =>
                      setS3Form({ ...s3Form, bucket: e.target.value })
                    }
                  />
                </div>
                <div className="ws-sync-field">
                  <label htmlFor="sync-s3-key">Object Key</label>
                  <input
                    id="sync-s3-key"
                    type="text"
                    placeholder="taskflow/workspace.json"
                    value={s3Form.objectKey}
                    onChange={(e) =>
                      setS3Form({ ...s3Form, objectKey: e.target.value })
                    }
                  />
                </div>
              </div>
              <div className="ws-sync-form-grid">
                <div className="ws-sync-field">
                  <label htmlFor="sync-s3-ak">Access Key ID</label>
                  <input
                    id="sync-s3-ak"
                    type="text"
                    value={s3Form.accessKeyId}
                    onChange={(e) =>
                      setS3Form({ ...s3Form, accessKeyId: e.target.value })
                    }
                  />
                </div>
                <div className="ws-sync-field">
                  <label htmlFor="sync-s3-sk">Secret Access Key</label>
                  <input
                    id="sync-s3-sk"
                    type="password"
                    value={s3Form.secretAccessKey}
                    onChange={(e) =>
                      setS3Form({ ...s3Form, secretAccessKey: e.target.value })
                    }
                  />
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="ws-sync-field">
                <label htmlFor="sync-dav-endpoint">WebDAV Endpoint URL</label>
                <input
                  id="sync-dav-endpoint"
                  type="url"
                  placeholder="https://cloud.example.com/remote.php/dav/files/you"
                  value={davForm.endpoint}
                  onChange={(e) =>
                    setDavForm({ ...davForm, endpoint: e.target.value })
                  }
                />
              </div>
              <div className="ws-sync-field">
                <label htmlFor="sync-dav-path">File Path</label>
                <input
                  id="sync-dav-path"
                  type="text"
                  placeholder="TaskFlow/taskflow-backup.json"
                  value={davForm.filePath}
                  onChange={(e) =>
                    setDavForm({ ...davForm, filePath: e.target.value })
                  }
                />
              </div>
              <div className="ws-sync-form-grid">
                <div className="ws-sync-field">
                  <label htmlFor="sync-dav-user">Username</label>
                  <input
                    id="sync-dav-user"
                    type="text"
                    value={davForm.username}
                    onChange={(e) =>
                      setDavForm({ ...davForm, username: e.target.value })
                    }
                  />
                </div>
                <div className="ws-sync-field">
                  <label htmlFor="sync-dav-pass">App Password</label>
                  <input
                    id="sync-dav-pass"
                    type="password"
                    value={davForm.password}
                    onChange={(e) =>
                      setDavForm({ ...davForm, password: e.target.value })
                    }
                  />
                </div>
              </div>
            </>
          )}

          <div className="ws-sync-card-head">
            <span className="ws-sync-card-sub">
              Credentials stay strictly in this browser. Clear anytime.
            </span>
            <div className="ws-sync-actions">
              <button
                type="button"
                className="ws-sync-btn secondary"
                onClick={() => setRemoteEditorOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="ws-sync-btn danger"
                onClick={handleClearCredentials}
              >
                Clear credentials
              </button>
              <button
                type="button"
                className="ws-sync-btn secondary"
                disabled={testing}
                onClick={() => void handleTestConnection()}
              >
                {testing ? "Testing…" : "Test Connection"}
              </button>
              <button
                type="button"
                className="ws-sync-btn primary"
                disabled={busy}
                onClick={() => void handleSaveRemote()}
              >
                Save &amp; Enable
              </button>
            </div>
          </div>

          {testDiagnostic && (
            <div
              className={`ws-sync-banner ${testDiagnostic.ok ? "ok" : "error"}`}
              role={testDiagnostic.ok ? "status" : "alert"}
            >
              <div className="ws-sync-banner-copy">
                <p className="ws-sync-banner-title">{testDiagnostic.title}</p>
                {testDiagnostic.hint && (
                  <p className="ws-sync-banner-desc">{testDiagnostic.hint}</p>
                )}
              </div>
              {!testDiagnostic.ok && (
                <span className="ws-sync-pill">Local data untouched</span>
              )}
            </div>
          )}
        </div>
      ) : !isConfigured ? (
        <div className="ws-sync-card">
          <div className="ws-sync-card-head">
            <div>
              <h3 className="ws-sync-card-title">Scheduled External JSON Sync</h3>
              <p className="ws-sync-card-sub">
                Auto-write versioned JSON snapshots directly from your browser
                to storage you own.
              </p>
            </div>
            <span className="ws-sync-pill">Not configured</span>
          </div>

          <div className="ws-sync-target-grid">
            <div
              className={`ws-sync-target-box ${fsSupported ? "highlighted" : "disabled"}`}
            >
              <div>
                {!fsSupported && (
                  <span
                    className="ws-sync-pill"
                    style={{ marginBottom: 8 }}
                  >
                    Unsupported in this browser
                  </span>
                )}
                <p className="ws-sync-target-title">
                  {fsSupported
                    ? "Local Sync Folder"
                    : "Local Sync Folder (Unavailable)"}
                </p>
                <p className="ws-sync-target-desc">
                  {fsSupported
                    ? "Write taskflow-backup.json into your iCloud Drive, OneDrive, Dropbox, or Syncthing folder via File System Access API."
                    : "This browser does not expose File System Access directory handles. Use Chrome/Edge for folder sync, or pick S3/WebDAV."}
                </p>
              </div>
              <div>
                <button
                  type="button"
                  className={`ws-sync-btn ${fsSupported ? "primary" : "secondary"}`}
                  disabled={!fsSupported || busy}
                  onClick={() => void handleChooseFolder()}
                >
                  {fsSupported
                    ? "Choose sync folder…"
                    : "Unavailable in this browser"}
                </button>
              </div>
            </div>

            <div
              className={`ws-sync-target-box ${!fsSupported ? "highlighted" : ""}`}
            >
              <div>
                <p className="ws-sync-target-title">S3 Compatible / WebDAV</p>
                <p className="ws-sync-target-desc">
                  Connect your own Cloudflare R2, MinIO, Nextcloud, or
                  Jianguoyun endpoint. Works in every browser.
                </p>
              </div>
              <div>
                <button
                  type="button"
                  className={`ws-sync-btn ${!fsSupported ? "primary" : "secondary"}`}
                  onClick={() => setRemoteEditorOpen(true)}
                >
                  Configure S3 / WebDAV…
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="ws-sync-card">
            <div className="ws-sync-card-head">
              <div>
                <h3 className="ws-sync-card-title">{targetTitle}</h3>
                <p className="ws-sync-card-sub ws-sync-mono">
                  {config.displayName}
                </p>
              </div>
              <span
                className={`ws-sync-pill ${state.status === "conflict" || state.status === "permission_required" ? "warn" : "synced"}`}
              >
                {state.status === "syncing"
                  ? "Syncing…"
                  : state.status === "conflict"
                    ? "Sync paused"
                    : state.status === "permission_required"
                      ? "Permission needed"
                      : state.status === "error"
                        ? "Sync error"
                        : "Synced"}
              </span>
            </div>

            <div className="ws-sync-meta-row">
              <div className="ws-sync-meta-item">
                <span className="ws-sync-meta-label">Last synced</span>
                <span className="ws-sync-meta-val">
                  {formatClock(config.lastSyncedAt)}
                </span>
              </div>
              {config.lastConflictCopyName && (
                <div className="ws-sync-meta-item">
                  <span className="ws-sync-meta-label">Conflict copy</span>
                  <span className="ws-sync-meta-val">
                    {config.lastConflictCopyName}
                  </span>
                </div>
              )}
              <div className="ws-sync-meta-item">
                <span className="ws-sync-meta-label">Next check</span>
                <span className="ws-sync-meta-val">
                  {formatNextCheck(state.nextCheckAt, config.interval)}
                </span>
              </div>
            </div>

            {state.lastError && (
              <div className="ws-sync-banner error" role="alert">
                <div className="ws-sync-banner-copy">
                  <p className="ws-sync-banner-title">{state.lastError}</p>
                </div>
              </div>
            )}

            <div className="ws-sync-actions">
              <button
                type="button"
                className="ws-sync-btn primary"
                disabled={busy || state.status === "syncing"}
                onClick={() => void controller?.syncNow()}
              >
                Sync now
              </button>
              <button
                type="button"
                className="ws-sync-btn secondary"
                disabled={busy}
                onClick={() => {
                  if (config.targetKind === "fs-directory") {
                    void handleChooseFolder();
                  } else {
                    setRemoteEditorOpen(true);
                  }
                }}
              >
                {config.targetKind === "fs-directory"
                  ? "Change folder"
                  : "Edit endpoint"}
              </button>
              <button
                type="button"
                className="ws-sync-btn danger"
                disabled={busy}
                onClick={() => void handleDisconnect()}
              >
                Disconnect
              </button>
            </div>
          </div>

          <div className="ws-sync-card">
            <div className="ws-sync-card-head">
              <div>
                <h3 className="ws-sync-card-title" style={{ fontSize: 13 }}>
                  Sync interval
                </h3>
                <p className="ws-sync-card-sub">
                  Runs while this tab is open, and shortly after edits.
                </p>
              </div>
              <div
                className="ws-sync-seg"
                role="group"
                aria-label="Sync interval"
              >
                {(
                  [
                    ["15m", "15 min"],
                    ["1h", "1 hour"],
                    ["manual", "Manual"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={config.interval === value}
                    onClick={() => handleIntervalChange(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {config.logs.length > 0 && (
            <div className="ws-sync-card">
              <h3 className="ws-sync-card-title" style={{ fontSize: 13 }}>
                Recent Sync Activity
              </h3>
              <div className="ws-sync-log-list">
                {config.logs.slice(0, 5).map((entry, idx) => (
                  <div
                    key={`${entry.timestamp}-${idx}`}
                    className="ws-sync-log-row"
                  >
                    <span className="ws-sync-log-time">
                      {formatClock(entry.timestamp)}
                    </span>
                    <span>{entry.message}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {state.status === "conflict" && state.conflict && conflictOpen && (
        <ExternalSyncConflictDialog
          conflict={state.conflict}
          busy={busy}
          onClose={() => setConflictOpen(false)}
          onResolve={async (decision) => {
            setBusy(true);
            try {
              await controller?.resolveConflict(decision);
            } finally {
              setBusy(false);
            }
          }}
        />
      )}
    </div>
  );
}
