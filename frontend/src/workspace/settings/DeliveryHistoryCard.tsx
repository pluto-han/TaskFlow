import { RefreshCw } from "lucide-react";
import type { ChannelNotificationEvent } from "../../api/notifications";
import {
  ERROR_LABELS,
  STATUS_LABELS,
  formatTimeShort,
} from "./notificationsMeta";

interface DeliveryHistoryCardProps {
  events: ChannelNotificationEvent[];
  loading: boolean;
  error: string;
  onRefresh: () => void;
}

export function DeliveryHistoryCard({
  events,
  loading,
  error,
  onRefresh,
}: DeliveryHistoryCardProps) {
  return (
    <section aria-labelledby="delivery-history-heading">
      <div className="group settings">
        <div className="row no-hover">
          <div className="row-inner">
            <h3 id="delivery-history-heading" className="row-name">
              Delivery History
            </h3>
            <button
              type="button"
              className="text-btn"
              disabled={loading}
              onClick={onRefresh}
            >
              <RefreshCw size={14} />
              Refresh
            </button>
          </div>
        </div>

        <div className="row no-hover">
          <div className="ws-settings-stack">
            {loading && events.length === 0 && (
              <p className="ws-settings-hint" role="status">
                Loading…
              </p>
            )}
            {error && (
              <p className="ws-alert error" role="alert" style={{ margin: 0 }}>
                {error}
              </p>
            )}
            {!loading && !error && events.length === 0 && (
              <div className="ws-empty-history">No reminders sent yet.</div>
            )}
            {events.length > 0 && (
              <ul className="ws-reminder-list">
                {events.map((item) => {
                  const errText = item.last_error
                    ? ERROR_LABELS[item.last_error] || item.last_error
                    : "";
                  const statusLabel =
                    item.status === "retrying"
                      ? `Retrying · ${item.attempts}/8`
                      : item.status === "failed" && errText
                        ? `Failed · ${errText}`
                        : STATUS_LABELS[item.status];
                  const pillCls =
                    item.status === "sent"
                      ? "ready"
                      : item.status === "failed"
                        ? "danger"
                        : item.status === "retrying"
                          ? "warn"
                          : "paused";
                  return (
                    <li key={item.id} className="ws-reminder-item">
                      <div className="ws-reminder-head">
                        <span className="ws-reminder-left">
                          <span className="mono ws-reminder-time">
                            {formatTimeShort(item.created_at)}
                          </span>
                          <span className={`pill ch-${item.channel}`}>
                            {item.channel === "telegram"
                              ? "Telegram"
                              : "Discord"}
                          </span>
                          <span className="row-name">{item.task_title}</span>
                        </span>
                        <span className={`pill ${pillCls}`}>{statusLabel}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
