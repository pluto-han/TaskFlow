import type { ChannelNotificationEvent } from "../../api/notifications";

export const STATUS_LABELS: Record<ChannelNotificationEvent["status"], string> =
  {
    pending: "Pending",
    retrying: "Retrying",
    leased: "Sending",
    sent: "Sent",
    failed: "Failed",
    expired: "Expired",
    canceled: "Canceled",
  };

export const ERROR_LABELS: Record<string, string> = {
  network: "Network error",
  rate_limited: "Rate limited",
  discord_unavailable: "Discord unavailable",
  discord_token_invalid: "Invalid bot credentials",
  discord_permission: "Bot lacks channel permission",
  discord_channel_missing: "Channel unavailable",
  discord_rejected: "Discord rejected request",
  telegram_unavailable: "Telegram unavailable",
  telegram_token_invalid: "Invalid bot credentials",
  telegram_blocked: "Bot blocked",
  telegram_chat_missing: "Chat unavailable",
  telegram_rejected: "Telegram rejected request",
  attempts_exhausted: "Retries exhausted",
};

export function cooldownSecondsLeft(
  cooldownUntil: string | null | undefined,
): number {
  if (!cooldownUntil) return 0;
  const ms = Date.parse(cooldownUntil) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.ceil(ms / 1000);
}

export function formatTimeShort(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  const d = new Date(ts);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}
