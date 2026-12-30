import { SettingsDialog } from "./SettingsDialog";

interface DisconnectChannelDialogProps {
  channel: "discord" | "telegram";
  targetLabel: string;
  pendingCount: number;
  otherChannelConnected: boolean;
  otherChannelSummary: string;
  busy: boolean;
  error: string;
  onConfirm: () => void;
  onClose: () => void;
}

export function DisconnectChannelDialog({
  channel,
  targetLabel,
  pendingCount,
  otherChannelConnected,
  otherChannelSummary,
  busy,
  error,
  onConfirm,
  onClose,
}: DisconnectChannelDialogProps) {
  const name = channel === "discord" ? "Discord" : "Telegram";

  return (
    <SettingsDialog title={`Disconnect ${name}?`} busy={busy} onClose={onClose}>
      <p>
        Stop sending reminders to <strong>{targetLabel}</strong>.
      </p>
      <div className="ws-impact-box">
        <p>
          •{" "}
          {pendingCount === 1
            ? `1 pending ${name} reminder will be canceled`
            : `${pendingCount} pending ${name} reminders will be canceled`}
        </p>
        {otherChannelConnected && (
          <p className="ws-impact-safe">
            • {otherChannelSummary} stays connected
          </p>
        )}
      </div>
      {error && (
        <div role="alert" className="ws-alert error">
          {error}
        </div>
      )}
      <div className="dialog-actions">
        <button
          type="button"
          className="text-btn"
          autoFocus
          disabled={busy}
          onClick={onClose}
        >
          Cancel
        </button>
        <button
          type="button"
          className="danger-btn"
          disabled={busy}
          onClick={onConfirm}
        >
          Disconnect {name}
        </button>
      </div>
    </SettingsDialog>
  );
}
