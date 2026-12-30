import type {
  ConflictResolution,
  ExternalSyncConflictInfo,
} from "./storage/externalSync";
import "../styles/ws-external-sync.css";

function formatEditedAgo(ts: number | null, now = Date.now()): string {
  if (!ts) return "Recently edited";
  const diffMin = Math.max(0, Math.round((now - ts) / 60_000));
  if (diffMin < 1) return "Edited just now";
  if (diffMin < 60) return `Edited ${diffMin} min ago`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `Edited ${diffHours} hr ago`;
  return `Edited ${new Date(ts).toLocaleDateString()}`;
}

export function ExternalSyncConflictDialog({
  conflict,
  busy = false,
  onResolve,
  onClose,
}: {
  conflict: ExternalSyncConflictInfo;
  busy?: boolean;
  onResolve: (decision: ConflictResolution) => void | Promise<void>;
  onClose?: () => void;
}) {
  return (
    <div
      className="ws-sync-scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ws-sync-conflict-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose?.();
      }}
    >
      <div className="ws-sync-modal">
        <div>
          <h2 id="ws-sync-conflict-title" className="ws-sync-modal-title">
            Backup file has newer changes
          </h2>
          <p className="ws-sync-modal-sub">
            Another device updated your backup file. Auto-sync is paused until
            you choose how to continue.
          </p>
        </div>

        <div className="ws-sync-compare">
          <div className="ws-sync-compare-box">
            <span className="ws-sync-pill">This browser</span>
            <span className="ws-sync-compare-time">
              {formatEditedAgo(conflict.localEditedAt)}
            </span>
            <span className="ws-sync-compare-count">
              {conflict.localTaskCount} tasks
            </span>
          </div>
          <div className="ws-sync-compare-box">
            <span className="ws-sync-pill remote">Backup file</span>
            <span className="ws-sync-compare-time">
              {formatEditedAgo(conflict.remoteEditedAt)}
            </span>
            <span className="ws-sync-compare-count">
              {conflict.remoteTaskCount !== null
                ? `${conflict.remoteTaskCount} tasks`
                : "Updated remotely"}
            </span>
          </div>
        </div>

        <div className="ws-sync-option-list">
          <div className="ws-sync-option-row">
            <div>
              <p className="ws-sync-option-title">Use backup file</p>
              <p className="ws-sync-option-desc">
                Replace this browser&apos;s tasks with the newer backup file.
              </p>
            </div>
            <button
              type="button"
              className="ws-sync-btn primary"
              disabled={busy}
              onClick={() => void onResolve("use_backup")}
            >
              Use backup
            </button>
          </div>

          <div className="ws-sync-option-row">
            <div>
              <p className="ws-sync-option-title">Keep both</p>
              <p className="ws-sync-option-desc">
                Save this browser&apos;s tasks to a separate copy and keep the
                backup untouched.
              </p>
            </div>
            <button
              type="button"
              className="ws-sync-btn secondary"
              disabled={busy}
              onClick={() => void onResolve("save_copy")}
            >
              Save copy
            </button>
          </div>

          <div className="ws-sync-option-row">
            <div>
              <p className="ws-sync-option-title">Overwrite backup</p>
              <p className="ws-sync-option-desc">
                Replace the backup file with this browser&apos;s tasks.
              </p>
            </div>
            <button
              type="button"
              className="ws-sync-btn danger-outline"
              disabled={busy}
              onClick={() => void onResolve("overwrite")}
            >
              Overwrite
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
