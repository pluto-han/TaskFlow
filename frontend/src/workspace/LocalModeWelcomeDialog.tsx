import "../styles/ws-external-sync.css";

export const LOCAL_WELCOME_SEEN_KEY = "taskflow:local-welcome-seen";

export function hasSeenLocalWelcome(): boolean {
  try {
    return window.localStorage.getItem(LOCAL_WELCOME_SEEN_KEY) === "1";
  } catch {
    return true;
  }
}

export function markLocalWelcomeSeen(): void {
  try {
    window.localStorage.setItem(LOCAL_WELCOME_SEEN_KEY, "1");
  } catch {
    /* Ignore storage failures. */
  }
}

export function LocalModeWelcomeDialog({
  onDismiss,
  onOpenSyncSettings,
}: {
  onDismiss: () => void;
  onOpenSyncSettings: () => void;
}) {
  return (
    <div
      className="ws-sync-scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ws-local-welcome-title"
    >
      <div className="ws-sync-modal" style={{ width: "min(480px, 100%)" }}>
        <div>
          <h2 id="ws-local-welcome-title" className="ws-sync-modal-title">
            Using local browser storage
          </h2>
          <p className="ws-sync-modal-sub">
            Your tasks are currently stored only in this browser. Clearing
            browser site data will erase them.
          </p>
          <p className="ws-sync-modal-sub" style={{ marginTop: 8 }}>
            To back up automatically or sync across multiple devices, open Sync
            settings anytime to configure a backup or sign in.
          </p>
        </div>
        <div
          className="ws-sync-actions"
          style={{ justifyContent: "flex-end", marginTop: 4 }}
        >
          <button
            type="button"
            className="ws-sync-btn secondary"
            onClick={() => {
              markLocalWelcomeSeen();
              onOpenSyncSettings();
            }}
          >
            Open Sync settings
          </button>
          <button
            type="button"
            className="ws-sync-btn primary"
            onClick={() => {
              markLocalWelcomeSeen();
              onDismiss();
            }}
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
