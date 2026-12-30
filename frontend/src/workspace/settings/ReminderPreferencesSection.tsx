import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "../../api/client";
import {
  notificationsApi,
  type NotificationPreferences,
  type NotificationRules,
} from "../../api/notifications";
import { useAuth } from "../../auth/AuthProvider";

interface ReminderPreferencesSectionProps {
  timezone?: string;
}

const LEAD_OPTIONS = [
  { value: 5, label: "5 min before" },
  { value: 15, label: "15 min before" },
  { value: 30, label: "30 min before" },
  { value: 60, label: "1 hour before" },
  { value: 1440, label: "1 day before" },
];

const PRIORITY_OPTIONS: Array<{
  value: NotificationRules["priority_filter"];
  label: string;
}> = [
  { value: "all", label: "All tasks" },
  { value: "p1_p2", label: "P1 & P2" },
  { value: "p1", label: "P1 only" },
];

export function ReminderPreferencesSection({
  timezone,
}: ReminderPreferencesSectionProps) {
  const { authorize } = useAuth();
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(true);
  const req = useRef<AbortController | null>(null);

  const displayTz =
    timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

  const load = useCallback(async () => {
    req.current?.abort();
    const controller = new AbortController();
    req.current = controller;
    try {
      const data = await authorize((c) =>
        notificationsApi.getPreferences(c, controller.signal),
      );
      if (!active.current || controller.signal.aborted) return;
      setPrefs(data);
      setError("");
    } catch (err) {
      if (active.current && !controller.signal.aborted) {
        setError(errorMessage(err));
      }
    }
  }, [authorize]);

  useEffect(() => {
    active.current = true;
    // Load user notification preferences on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    return () => {
      active.current = false;
      req.current?.abort();
    };
  }, [load]);

  async function save(nextRules: NotificationRules) {
    if (!prefs || busy) return;
    setBusy(true);
    setError("");
    try {
      const updated = await authorize((c) =>
        notificationsApi.updatePreferences(c, {
          prefs_version: prefs.prefs_version,
          notifications: nextRules,
        }),
      );
      if (active.current) setPrefs(updated);
    } catch (err) {
      if (active.current) setError(errorMessage(err));
    } finally {
      if (active.current) setBusy(false);
    }
  }

  if (!prefs && !error) return null;

  const rules = prefs?.notifications;

  function toggleDigestChannel(ch: "discord" | "telegram") {
    if (!rules) return;
    const current = rules.morning_digest.channels;
    const next = current.includes(ch)
      ? current.filter((c) => c !== ch)
      : [...current, ch];
    void save({
      ...rules,
      morning_digest: { ...rules.morning_digest, channels: next },
    });
  }

  return (
    <div className="ws-notifications-stack">
      {error && (
        <p className="ws-alert error" role="alert" style={{ margin: 0 }}>
          {error}
        </p>
      )}

      {rules && (
        <>
          <section aria-labelledby="reminder-rules-heading" aria-busy={busy}>
            <div className="group settings">
              <div className="row no-hover">
                <div className="row-inner">
                  <h3 id="reminder-rules-heading" className="row-name">
                    Reminder Rules
                  </h3>
                </div>
              </div>

              <div className="ws-pref-row">
                <label htmlFor="pref-lead-time" className="row-name">
                  Default lead time
                </label>
                <select
                  id="pref-lead-time"
                  className="ws-pref-select"
                  value={rules.default_lead_minutes}
                  disabled={busy}
                  onChange={(e) =>
                    void save({
                      ...rules,
                      default_lead_minutes: Number(e.target.value),
                    })
                  }
                >
                  {LEAD_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="ws-pref-row">
                <span className="row-name">Priority</span>
                <div
                  className="ws-seg-control"
                  role="group"
                  aria-label="Priority"
                >
                  {PRIORITY_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`ws-seg-btn${rules.priority_filter === opt.value ? " active" : ""}`}
                      aria-pressed={rules.priority_filter === opt.value}
                      disabled={busy}
                      onClick={() =>
                        void save({ ...rules, priority_filter: opt.value })
                      }
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="ws-pref-row">
                <span className="folder-main">
                  <span className="row-name">Skip blocked tasks</span>
                  <span className="folder-sub">
                    Mute until prerequisites are done
                  </span>
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={rules.skip_blocked}
                  aria-label="Skip blocked tasks"
                  className={`ws-switch${rules.skip_blocked ? " on" : ""}`}
                  disabled={busy}
                  onClick={() =>
                    void save({ ...rules, skip_blocked: !rules.skip_blocked })
                  }
                >
                  <span className="ws-switch-knob" />
                </button>
              </div>
            </div>
          </section>

          <section aria-labelledby="quiet-hours-heading" aria-busy={busy}>
            <div className="group settings">
              <div className="row no-hover">
                <div className="row-inner">
                  <span className="folder-main">
                    <h3 id="quiet-hours-heading" className="row-name">
                      Quiet Hours
                    </h3>
                    <span className="folder-sub">{displayTz}</span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={rules.quiet_hours.enabled}
                    aria-label="Enable quiet hours"
                    className={`ws-switch${rules.quiet_hours.enabled ? " on" : ""}`}
                    disabled={busy}
                    onClick={() =>
                      void save({
                        ...rules,
                        quiet_hours: {
                          ...rules.quiet_hours,
                          enabled: !rules.quiet_hours.enabled,
                        },
                      })
                    }
                  >
                    <span className="ws-switch-knob" />
                  </button>
                </div>
              </div>

              {rules.quiet_hours.enabled && (
                <div className="row no-hover">
                  <div className="ws-settings-stack">
                    <div className="ws-pref-strip">
                      <div className="ws-pref-time-group">
                        <span>From</span>
                        <input
                          type="time"
                          aria-label="Quiet hours start"
                          className="ws-pref-time-input"
                          value={rules.quiet_hours.start}
                          disabled={busy}
                          onChange={(e) =>
                            void save({
                              ...rules,
                              quiet_hours: {
                                ...rules.quiet_hours,
                                start: e.target.value,
                              },
                            })
                          }
                        />
                        <span>to</span>
                        <input
                          type="time"
                          aria-label="Quiet hours end"
                          className="ws-pref-time-input"
                          value={rules.quiet_hours.end}
                          disabled={busy}
                          onChange={(e) =>
                            void save({
                              ...rules,
                              quiet_hours: {
                                ...rules.quiet_hours,
                                end: e.target.value,
                              },
                            })
                          }
                        />
                      </div>

                      <div
                        className="ws-seg-control"
                        role="group"
                        aria-label="Quiet hours policy"
                      >
                        <button
                          type="button"
                          className={`ws-seg-btn${rules.quiet_hours.policy === "defer" ? " active" : ""}`}
                          aria-pressed={rules.quiet_hours.policy === "defer"}
                          disabled={busy}
                          onClick={() =>
                            void save({
                              ...rules,
                              quiet_hours: {
                                ...rules.quiet_hours,
                                policy: "defer",
                              },
                            })
                          }
                        >
                          Defer to {rules.quiet_hours.end}
                        </button>
                        <button
                          type="button"
                          className={`ws-seg-btn${rules.quiet_hours.policy === "mute" ? " active" : ""}`}
                          aria-pressed={rules.quiet_hours.policy === "mute"}
                          disabled={busy}
                          onClick={() =>
                            void save({
                              ...rules,
                              quiet_hours: {
                                ...rules.quiet_hours,
                                policy: "mute",
                              },
                            })
                          }
                        >
                          Mute
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>

          <section aria-labelledby="morning-digest-heading" aria-busy={busy}>
            <div className="group settings">
              <div className="row no-hover">
                <div className="row-inner">
                  <span className="folder-main">
                    <h3 id="morning-digest-heading" className="row-name">
                      Morning Digest
                    </h3>
                    <span className="folder-sub">
                      Today&apos;s ready and overdue tasks
                    </span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={rules.morning_digest.enabled}
                    aria-label="Enable morning digest"
                    className={`ws-switch${rules.morning_digest.enabled ? " on" : ""}`}
                    disabled={busy}
                    onClick={() =>
                      void save({
                        ...rules,
                        morning_digest: {
                          ...rules.morning_digest,
                          enabled: !rules.morning_digest.enabled,
                        },
                      })
                    }
                  >
                    <span className="ws-switch-knob" />
                  </button>
                </div>
              </div>

              {rules.morning_digest.enabled && (
                <>
                  <div className="ws-pref-row">
                    <label htmlFor="pref-digest-time" className="row-name">
                      Send time
                    </label>
                    <input
                      id="pref-digest-time"
                      type="time"
                      className="ws-pref-time-input"
                      value={rules.morning_digest.time}
                      disabled={busy}
                      onChange={(e) =>
                        void save({
                          ...rules,
                          morning_digest: {
                            ...rules.morning_digest,
                            time: e.target.value,
                          },
                        })
                      }
                    />
                  </div>

                  <div className="ws-pref-row">
                    <span className="row-name">Channels</span>
                    <div
                      className="ws-row-actions"
                      role="group"
                      aria-label="Digest channels"
                    >
                      {(["discord", "telegram"] as const).map((ch) => {
                        const on = rules.morning_digest.channels.includes(ch);
                        return (
                          <button
                            key={ch}
                            type="button"
                            className={`ws-channel-chip-btn ${ch}${on ? " active" : ""}`}
                            aria-pressed={on}
                            disabled={busy}
                            onClick={() => toggleDigestChannel(ch)}
                          >
                            {on ? "✓ " : ""}
                            {ch === "discord" ? "Discord" : "Telegram"}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
