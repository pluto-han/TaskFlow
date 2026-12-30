import { Check, Copy, ExternalLink, RefreshCw } from "lucide-react";
import type {
  TelegramBindingCode,
  TelegramChannel,
} from "../../api/notifications";
import { cooldownSecondsLeft } from "./notificationsMeta";

interface TelegramChannelCardProps {
  channel: TelegramChannel | null;
  code: TelegramBindingCode | null;
  busy: boolean;
  error: string;
  notice: string;
  copied: boolean;
  onIssueCode: () => void;
  onRefresh: () => void;
  onToggle: (enabled: boolean) => void;
  onTest: () => void;
  onCopy: (text: string) => void;
  onCancelCode: () => void;
  onRequestDisconnect: () => void;
}

export function TelegramChannelCard({
  channel,
  code,
  busy,
  error,
  notice,
  copied,
  onIssueCode,
  onRefresh,
  onToggle,
  onTest,
  onCopy,
  onCancelCode,
  onRequestDisconnect,
}: TelegramChannelCardProps) {
  const isBlocked = Boolean(
    channel?.bound && channel.last_error === "telegram_blocked",
  );
  const cooldownSec = cooldownSecondsLeft(channel?.cooldown_until);
  const hasCooldown = Boolean(channel?.bound && !isBlocked && cooldownSec > 0);
  const isBinding = Boolean(code && !channel?.bound);

  const badge = !channel
    ? { label: "Checking…", cls: "paused" }
    : isBinding
      ? { label: "Awaiting /start", cls: "warn" }
      : isBlocked
        ? { label: "Action needed", cls: "danger" }
        : hasCooldown
          ? { label: `Cooldown · ${cooldownSec}s`, cls: "warn" }
          : channel.bound
            ? { label: "Connected", cls: "ready" }
            : { label: "Not connected", cls: "paused" };

  const command = code ? `/start ${code.code}` : "";
  const deepLink =
    code && code.bot_username
      ? `https://t.me/${encodeURIComponent(code.bot_username)}?start=${encodeURIComponent(code.code)}`
      : "";
  const botHandle = code?.bot_username
    ? `@${code.bot_username}`
    : "@TaskFlowReminderBot";

  return (
    <section aria-labelledby="telegram-channel-heading" aria-busy={busy}>
      <div className={`group settings${isBlocked ? " danger-border" : ""}`}>
        <div className="row no-hover">
          <div className="row-inner">
            <span className="ws-ch-badge telegram" aria-hidden="true">
              TG
            </span>
            <span className="folder-main">
              <h3 id="telegram-channel-heading" className="row-name">
                Telegram
              </h3>
              <span className="folder-sub">
                {channel?.bound && channel.username
                  ? `@${channel.username}`
                  : botHandle}
              </span>
            </span>
            <div className="ws-ch-controls">
              <span className={`pill ${badge.cls}`}>{badge.label}</span>
              {channel?.bound && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={channel.channel_enabled}
                  aria-label="Enable Telegram reminders"
                  className={`ws-switch${channel.channel_enabled ? " on" : ""}`}
                  disabled={busy}
                  onClick={() => onToggle(!channel.channel_enabled)}
                >
                  <span className="ws-switch-knob" />
                </button>
              )}
            </div>
          </div>
        </div>

        {error && (
          <div className="row no-hover">
            <div className="ws-settings-stack">
              <p className="ws-alert error" role="alert" style={{ margin: 0 }}>
                {error}
              </p>
            </div>
          </div>
        )}

        {notice && (
          <div className="row no-hover">
            <div className="ws-settings-stack">
              <p className="ws-alert ok" role="status" style={{ margin: 0 }}>
                {notice}
              </p>
            </div>
          </div>
        )}

        {isBlocked && (
          <div className="row no-hover">
            <div className="ws-settings-stack">
              <div className="ws-alert error" role="alert" style={{ margin: 0 }}>
                <div>
                  <strong>Bot blocked</strong>
                  <div>Unblock {botHandle} in Telegram, then reconnect.</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {hasCooldown && (
          <div className="row no-hover">
            <div className="ws-settings-stack">
              <p className="ws-alert warn" role="status" style={{ margin: 0 }}>
                Telegram rate limit. Retrying in {cooldownSec}s.
              </p>
            </div>
          </div>
        )}

        {channel && !channel.enabled && !channel.bound && (
          <div className="row no-hover">
            <div className="ws-settings-stack">
              <p className="ws-settings-hint">Not set up yet</p>
            </div>
          </div>
        )}

        {channel?.bound && (
          <dl className="ws-kv-list">
            <div className="ws-kv-row">
              <dt>Account</dt>
              <dd>
                <span>
                  {channel.username
                    ? `@${channel.username}`
                    : channel.first_name || "Telegram user"}
                </span>
              </dd>
            </div>
            {channel.chat_id && (
              <div className="ws-kv-row">
                <dt>Chat ID</dt>
                <dd>
                  <code className="ws-inline-code">{channel.chat_id}</code>
                </dd>
              </div>
            )}
          </dl>
        )}

        {code && (
          <div className="row no-hover">
            <div
              className="ws-settings-stack"
              role="region"
              aria-label="Telegram one-time connection code"
            >
              <p className="ws-settings-hint" style={{ margin: 0 }}>
                Open {botHandle} and tap Start, or send:
              </p>
              <div className="secret">
                <code>{command}</code>
              </div>
              <div className="ws-code-meta">
                <span className="ws-settings-hint">
                  Expires {new Date(code.expires_at).toLocaleTimeString()}
                </span>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => onCopy(command)}
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? "Copied" : "Copy command"}
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="row no-hover">
          <div className="ws-settings-stack">
            <div className="ws-row-actions">
              {!channel?.bound && !code && (
                <button
                  type="button"
                  className="filled-btn"
                  disabled={busy || !channel?.enabled}
                  onClick={onIssueCode}
                >
                  Connect Telegram
                </button>
              )}
              {code && (
                <>
                  {deepLink && (
                    <a
                      href={deepLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="filled-btn"
                    >
                      Open in Telegram
                      <ExternalLink size={14} />
                    </a>
                  )}
                  <button
                    type="button"
                    className="tonal-btn"
                    disabled={busy}
                    onClick={onRefresh}
                  >
                    <RefreshCw size={14} />
                    Refresh status
                  </button>
                  <button
                    type="button"
                    className="text-btn danger-text"
                    disabled={busy}
                    onClick={onCancelCode}
                  >
                    Cancel
                  </button>
                </>
              )}
              {channel?.bound && !code && (
                <>
                  {isBlocked ? (
                    <button
                      type="button"
                      className="filled-btn"
                      disabled={busy || !channel.enabled}
                      onClick={onIssueCode}
                    >
                      Reconnect Telegram
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="tonal-btn"
                      disabled={busy || !channel.channel_enabled}
                      onClick={onTest}
                    >
                      Send test
                    </button>
                  )}
                  <button
                    type="button"
                    className="text-btn"
                    disabled={busy}
                    onClick={onRefresh}
                  >
                    <RefreshCw size={14} />
                    Refresh
                  </button>
                  <button
                    type="button"
                    className="text-btn danger-text"
                    disabled={busy}
                    onClick={onRequestDisconnect}
                  >
                    Disconnect
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
