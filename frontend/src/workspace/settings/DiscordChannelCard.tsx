import { Check, Copy, RefreshCw } from "lucide-react";
import type {
  DiscordBindingCode,
  DiscordChannel,
} from "../../api/notifications";
import { cooldownSecondsLeft } from "./notificationsMeta";

interface DiscordChannelCardProps {
  channel: DiscordChannel | null;
  code: DiscordBindingCode | null;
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

export function DiscordChannelCard({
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
}: DiscordChannelCardProps) {
  const cooldownSec = cooldownSecondsLeft(channel?.cooldown_until);
  const hasCooldown = Boolean(channel?.bound && cooldownSec > 0);
  const isBinding = Boolean(code && !channel?.bound);

  const badge = !channel
    ? { label: "Checking…", cls: "paused" }
    : isBinding
      ? { label: "Awaiting /taskflow bind", cls: "warn" }
      : hasCooldown
        ? { label: `Cooldown · ${cooldownSec}s`, cls: "warn" }
        : channel.bound
          ? { label: "Connected", cls: "ready" }
          : { label: "Not connected", cls: "paused" };

  const command = code ? `/taskflow bind code:${code.code}` : "";

  return (
    <section aria-labelledby="discord-channel-heading" aria-busy={busy}>
      <div className="group settings">
        <div className="row no-hover">
          <div className="row-inner">
            <span className="ws-ch-badge discord" aria-hidden="true">
              DC
            </span>
            <span className="folder-main">
              <h3 id="discord-channel-heading" className="row-name">
                Discord
              </h3>
              <span className="folder-sub">
                {channel?.bound && channel.channel_name
                  ? `#${channel.channel_name}`
                  : "Channel reminders"}
              </span>
            </span>
            <div className="ws-ch-controls">
              <span className={`pill ${badge.cls}`}>{badge.label}</span>
              {channel?.bound && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={channel.channel_enabled}
                  aria-label="Enable Discord reminders"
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

        {hasCooldown && (
          <div className="row no-hover">
            <div className="ws-settings-stack">
              <p className="ws-alert warn" role="status" style={{ margin: 0 }}>
                Discord rate limit. Retrying in {cooldownSec}s.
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
              <dt>Channel</dt>
              <dd>
                <span>#{channel.channel_name}</span>
                {channel.channel_id && (
                  <code className="ws-inline-code">{channel.channel_id}</code>
                )}
              </dd>
            </div>
            {channel.guild_id && (
              <div className="ws-kv-row">
                <dt>Server ID</dt>
                <dd>
                  <code className="ws-inline-code">{channel.guild_id}</code>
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
              aria-label="Discord one-time connection code"
            >
              <p className="ws-settings-hint" style={{ margin: 0 }}>
                Run this command in the target Discord channel:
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
                  Connect Discord
                </button>
              )}
              {code && (
                <>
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
                  <button
                    type="button"
                    className="tonal-btn"
                    disabled={busy || !channel.channel_enabled}
                    onClick={onTest}
                  >
                    Send test
                  </button>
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
