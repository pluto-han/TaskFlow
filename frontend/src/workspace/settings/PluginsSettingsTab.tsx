import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  MessageSquare,
  RefreshCw,
} from "lucide-react";
import { errorMessage } from "../../api/client";
import { discordApi } from "../../api/discord";
import type { components } from "../../api/schema";
import { useAuth } from "../../auth/AuthProvider";
import { SettingsDialog } from "./SettingsDialog";

type Binding = components["schemas"]["DiscordBinding"];
type Code = components["schemas"]["DiscordBindingCode"];
type Notification = components["schemas"]["NotificationEvent"];

const STATUS_LABELS = {
  pending: "Waiting to send",
  retrying: "Waiting to retry",
  leased: "Sending",
  sent: "Sent",
  failed: "Delivery failed",
  expired: "Expired",
  canceled: "Canceled",
} as const;

const ERROR_LABELS: Record<string, string> = {
  network: "Network error",
  rate_limited: "Discord is limiting requests",
  discord_unavailable: "Discord is temporarily unavailable",
  discord_token_invalid:
    "The bot credentials are invalid. Please check the configuration.",
  discord_permission: "The bot does not have access to this channel",
  discord_channel_missing: "Channel unavailable",
  discord_rejected: "Discord declined the request",
  attempts_exhausted: "No retry attempts left",
};

export function PluginsSettingsTab() {
  const { authorize } = useAuth();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [notificationsError, setNotificationsError] = useState("");
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [binding, setBinding] = useState<Binding | null>(null);
  const [code, setCode] = useState<Code | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [copy, setCopy] = useState("");
  const request = useRef<AbortController | null>(null);
  const active = useRef(true);
  const historyRequest = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const result = await authorize((credentials) =>
        discordApi.status(credentials, controller.signal),
      );
      if (controller.signal.aborted) return;
      setBinding(result);
      setError("");
      if (result.bound) setCode(null);
    } catch (err) {
      if (!controller.signal.aborted) setError(errorMessage(err));
    }
  }, [authorize]);

  useEffect(() => {
    active.current = true;
    // Synchronize Discord binding state with the server on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    return () => {
      active.current = false;
      request.current?.abort();
      historyRequest.current?.abort();
    };
  }, [load]);

  const loadNotifications = useCallback(async () => {
    historyRequest.current?.abort();
    const controller = new AbortController();
    historyRequest.current = controller;
    setNotificationsLoading(true);
    try {
      const data = await authorize((credentials) =>
        discordApi.notifications(credentials, controller.signal),
      );
      if (active.current && !controller.signal.aborted) {
        setNotifications(data);
        setNotificationsError("");
      }
    } catch {
      if (active.current && !controller.signal.aborted)
        setNotificationsError("We could not load your reminders just now.");
    } finally {
      if (active.current && !controller.signal.aborted)
        setNotificationsLoading(false);
    }
  }, [authorize]);

  useEffect(() => {
    // Load the signed-in user's notification history when expanded.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (historyOpen) void loadNotifications();
    return () => historyRequest.current?.abort();
  }, [loadNotifications, historyOpen]);

  useEffect(() => {
    if (!code) return;
    const timer = window.setTimeout(
      () => setCode(null),
      Math.max(0, Date.parse(code.expires_at) - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [code]);

  async function issue() {
    if (busy) return;
    setBusy(true);
    setError("");
    setCode(null);
    setCopy("");
    try {
      const result = await authorize((credentials) =>
        discordApi.issue(credentials),
      );
      if (active.current) setCode(result);
    } catch (err) {
      if (active.current) setError(errorMessage(err));
    } finally {
      if (active.current) setBusy(false);
    }
  }

  async function unbind() {
    if (!binding || busy) return;
    setBusy(true);
    setError("");
    try {
      await authorize((credentials) =>
        discordApi.unbind(credentials, binding.version),
      );
      if (!active.current) return;
      setCode(null);
      setConfirm(false);
      await load();
    } catch (err) {
      if (active.current) setError(errorMessage(err));
    } finally {
      if (active.current) setBusy(false);
    }
  }

  const badgeLabel = binding
    ? binding.bound
      ? "Connected"
      : "Not connected"
    : "Checking…";

  return (
    <section aria-labelledby="discord-plugin-heading" aria-busy={busy}>
      <div className="group settings">
        <div className="row no-hover">
          <div className="row-inner">
            <span className="token-ic" aria-hidden="true">
              <MessageSquare size={16} />
            </span>
            <span className="folder-main">
              <h3 id="discord-plugin-heading" className="row-name">
                Discord
              </h3>
              <span className="folder-sub">
                Due-date reminders in a Discord channel
              </span>
            </span>
            <span className={`pill ${binding?.bound ? "ready" : "paused"}`}>
              {badgeLabel}
            </span>
          </div>
        </div>

        {error && !confirm && (
          <div className="row no-hover">
            <div className="ws-settings-stack">
              <p className="ws-alert error" role="alert" style={{ margin: 0 }}>
                {error}
              </p>
            </div>
          </div>
        )}

        {!binding && !error && (
          <div className="row no-hover">
            <div className="ws-settings-stack">
              <p className="ws-settings-hint" role="status">
                Checking your connection…
              </p>
            </div>
          </div>
        )}

        {binding && (
          <dl className="ws-kv-list">
            <div className="ws-kv-row">
              <dt>Status</dt>
              <dd>
                {binding.bound ? "Connected" : "Not connected"}
                {!binding.enabled && " · Not set up yet"}
              </dd>
            </div>
            {binding.bound && (
              <>
                <div className="ws-kv-row">
                  <dt>Channel</dt>
                  <dd>
                    <span>#{binding.channel_name}</span>
                    <code className="ws-inline-code">{binding.channel_id}</code>
                  </dd>
                </div>
                <div className="ws-kv-row">
                  <dt>Server ID</dt>
                  <dd>
                    <code className="ws-inline-code">{binding.guild_id}</code>
                  </dd>
                </div>
              </>
            )}
          </dl>
        )}

        {code && (
          <div className="row no-hover">
            <div
              className="ws-settings-stack"
              role="region"
              aria-label="One-time connection code"
            >
              <div className="secret">
                <code>/taskflow bind code:{code.code}</code>
              </div>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <span className="ws-settings-hint">
                  Expires {new Date(code.expires_at).toLocaleTimeString()}
                </span>
                <span className="ws-row-actions">
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() =>
                      void navigator.clipboard
                        .writeText(`/taskflow bind code:${code.code}`)
                        .then(() => setCopy("Command copied"))
                        .catch(() =>
                          setCopy("Please copy the command manually."),
                        )
                    }
                  >
                    {copy === "Command copied" ? (
                      <Check size={14} />
                    ) : (
                      <Copy size={14} />
                    )}
                    Copy connection command
                  </button>
                  {copy && (
                    <span className="ws-settings-hint" role="status">
                      {copy}
                    </span>
                  )}
                </span>
              </div>
            </div>
          </div>
        )}

        <div className="row no-hover">
          <div className="ws-settings-stack">
            <div className="ws-row-actions">
              <button
                type="button"
                className="tonal-btn"
                disabled={busy}
                onClick={() => void load()}
              >
                <RefreshCw size={14} />
                Refresh connection
              </button>
              <button
                type="button"
                className="filled-btn"
                disabled={busy || !binding?.enabled}
                onClick={() => void issue()}
              >
                {code
                  ? "Generate a new code"
                  : binding?.bound
                    ? "Change channel"
                    : "Generate connection code"}
              </button>
              {binding && (binding.bound || code) && (
                <button
                  type="button"
                  className="text-btn danger-text"
                  disabled={busy}
                  onClick={() => setConfirm(true)}
                >
                  Disconnect and revoke codes
                </button>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          className="row"
          aria-expanded={historyOpen}
          onClick={() => setHistoryOpen((v) => !v)}
        >
          <div className="row-inner">
            <span className="folder-main">
              <span className="row-name">Recent reminders</span>
              <span className="folder-sub">
                Delivery history for Discord due-date alerts
              </span>
            </span>
            {historyOpen ? (
              <ChevronDown size={16} className="chev" />
            ) : (
              <ChevronRight size={16} className="chev" />
            )}
          </div>
        </button>

        {historyOpen && (
          <div className="row no-hover">
            <div className="ws-settings-stack">
              <div className="ws-row-actions">
                <button
                  type="button"
                  className="text-btn"
                  disabled={notificationsLoading}
                  onClick={() => void loadNotifications()}
                >
                  Refresh reminders
                </button>
              </div>
              {notificationsLoading && (
                <p className="ws-settings-hint" role="status">
                  Loading reminders…
                </p>
              )}
              {notificationsError && (
                <p className="ws-alert error" role="alert" style={{ margin: 0 }}>
                  {notificationsError}
                </p>
              )}
              {!notificationsLoading &&
                !notificationsError &&
                notifications.length === 0 && (
                  <p className="ws-settings-hint">No reminders yet.</p>
                )}
              {notifications.length > 0 && (
                <ul className="ws-reminder-list">
                  {notifications.map((item) => (
                    <li key={item.id} className="ws-reminder-item">
                      <div className="ws-reminder-head">
                        <span className="row-name">{item.title}</span>
                        <span
                          className={`pill ${item.status === "sent" ? "ready" : "paused"}`}
                        >
                          {STATUS_LABELS[item.status]}
                        </span>
                      </div>
                      <div className="ws-reminder-meta">
                        <span className="mono">{item.scheduled_date}</span>
                      </div>
                      {item.last_error && (
                        <p className="ws-settings-hint">
                          {ERROR_LABELS[item.last_error] ||
                            "Delivery did not complete"}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>

      {confirm && (
        <SettingsDialog
          title="Disconnect Discord"
          busy={busy}
          onClose={() => setConfirm(false)}
        >
          <p>
            Disconnect this channel and revoke unused connection codes? Your
            tasks and history will stay.
          </p>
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
              onClick={() => setConfirm(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="danger-btn"
              disabled={busy}
              onClick={() => void unbind()}
            >
              Confirm disconnect
            </button>
          </div>
        </SettingsDialog>
      )}
    </section>
  );
}
