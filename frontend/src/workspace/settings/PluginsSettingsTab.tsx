import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "../../api/client";
import {
  notificationsApi,
  type ChannelNotificationEvent,
  type DiscordBindingCode,
  type DiscordChannel,
  type TelegramBindingCode,
  type TelegramChannel,
} from "../../api/notifications";
import { useAuth } from "../../auth/AuthProvider";
import { DeliveryHistoryCard } from "./DeliveryHistoryCard";
import { DisconnectChannelDialog } from "./DisconnectChannelDialog";
import { DiscordChannelCard } from "./DiscordChannelCard";
import { ReminderPreferencesSection } from "./ReminderPreferencesSection";
import { TelegramChannelCard } from "./TelegramChannelCard";

export function PluginsSettingsTab() {
  const { authorize } = useAuth();
  const [discord, setDiscord] = useState<DiscordChannel | null>(null);
  const [telegram, setTelegram] = useState<TelegramChannel | null>(null);
  const [discordCode, setDiscordCode] = useState<DiscordBindingCode | null>(
    null,
  );
  const [telegramCode, setTelegramCode] = useState<TelegramBindingCode | null>(
    null,
  );
  const [discordBusy, setDiscordBusy] = useState(false);
  const [telegramBusy, setTelegramBusy] = useState(false);
  const [discordError, setDiscordError] = useState("");
  const [telegramError, setTelegramError] = useState("");
  const [discordNotice, setDiscordNotice] = useState("");
  const [telegramNotice, setTelegramNotice] = useState("");
  const [copiedChannel, setCopiedChannel] = useState<
    "discord" | "telegram" | null
  >(null);
  const [disconnecting, setDisconnecting] = useState<
    "discord" | "telegram" | null
  >(null);
  const [disconnectError, setDisconnectError] = useState("");

  const [history, setHistory] = useState<ChannelNotificationEvent[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");

  const active = useRef(true);
  const discordReq = useRef<AbortController | null>(null);
  const telegramReq = useRef<AbortController | null>(null);
  const historyReq = useRef<AbortController | null>(null);

  const loadDiscord = useCallback(async () => {
    discordReq.current?.abort();
    const controller = new AbortController();
    discordReq.current = controller;
    try {
      const result = await authorize((credentials) =>
        notificationsApi.discord.status(credentials, controller.signal),
      );
      if (!active.current || controller.signal.aborted) return;
      setDiscord(result);
      setDiscordError("");
      if (result.bound) setDiscordCode(null);
    } catch (err) {
      if (active.current && !controller.signal.aborted) {
        setDiscordError(errorMessage(err));
      }
    }
  }, [authorize]);

  const loadTelegram = useCallback(async () => {
    telegramReq.current?.abort();
    const controller = new AbortController();
    telegramReq.current = controller;
    try {
      const result = await authorize((credentials) =>
        notificationsApi.telegram.status(credentials, controller.signal),
      );
      if (!active.current || controller.signal.aborted) return;
      setTelegram(result);
      setTelegramError("");
      if (result.bound) setTelegramCode(null);
    } catch (err) {
      if (active.current && !controller.signal.aborted) {
        setTelegramError(errorMessage(err));
      }
    }
  }, [authorize]);

  const loadHistory = useCallback(async () => {
    historyReq.current?.abort();
    const controller = new AbortController();
    historyReq.current = controller;
    setHistoryLoading(true);
    try {
      const events = await authorize((credentials) =>
        notificationsApi.history(credentials, controller.signal),
      );
      if (!active.current || controller.signal.aborted) return;
      setHistory(events);
      setHistoryError("");
    } catch {
      if (active.current && !controller.signal.aborted) {
        setHistoryError("Could not load delivery history.");
      }
    } finally {
      if (active.current && !controller.signal.aborted) {
        setHistoryLoading(false);
      }
    }
  }, [authorize]);

  useEffect(() => {
    active.current = true;
    // Synchronize notification channels and history on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void Promise.all([loadDiscord(), loadTelegram(), loadHistory()]);
    return () => {
      active.current = false;
      discordReq.current?.abort();
      telegramReq.current?.abort();
      historyReq.current?.abort();
    };
  }, [loadDiscord, loadTelegram, loadHistory]);

  useEffect(() => {
    if (!discordCode) return;
    const timer = window.setTimeout(
      () => setDiscordCode(null),
      Math.max(0, Date.parse(discordCode.expires_at) - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [discordCode]);

  useEffect(() => {
    if (!telegramCode) return;
    const timer = window.setTimeout(
      () => setTelegramCode(null),
      Math.max(0, Date.parse(telegramCode.expires_at) - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [telegramCode]);

  async function issueDiscord() {
    if (discordBusy) return;
    setDiscordBusy(true);
    setDiscordError("");
    setDiscordNotice("");
    setDiscordCode(null);
    try {
      const result = await authorize((c) => notificationsApi.discord.issue(c));
      if (active.current) setDiscordCode(result);
    } catch (err) {
      if (active.current) setDiscordError(errorMessage(err));
    } finally {
      if (active.current) setDiscordBusy(false);
    }
  }

  async function issueTelegram() {
    if (telegramBusy) return;
    setTelegramBusy(true);
    setTelegramError("");
    setTelegramNotice("");
    setTelegramCode(null);
    try {
      const result = await authorize((c) => notificationsApi.telegram.issue(c));
      if (active.current) setTelegramCode(result);
    } catch (err) {
      if (active.current) setTelegramError(errorMessage(err));
    } finally {
      if (active.current) setTelegramBusy(false);
    }
  }

  async function toggleDiscord(enabled: boolean) {
    if (!discord || discordBusy) return;
    setDiscordBusy(true);
    setDiscordError("");
    setDiscordNotice("");
    try {
      await authorize((c) =>
        notificationsApi.discord.toggle(c, discord.version, enabled),
      );
      if (active.current) await loadDiscord();
    } catch (err) {
      if (active.current) setDiscordError(errorMessage(err));
    } finally {
      if (active.current) setDiscordBusy(false);
    }
  }

  async function toggleTelegram(enabled: boolean) {
    if (!telegram || telegramBusy) return;
    setTelegramBusy(true);
    setTelegramError("");
    setTelegramNotice("");
    try {
      await authorize((c) =>
        notificationsApi.telegram.toggle(c, telegram.version, enabled),
      );
      if (active.current) await loadTelegram();
    } catch (err) {
      if (active.current) setTelegramError(errorMessage(err));
    } finally {
      if (active.current) setTelegramBusy(false);
    }
  }

  async function testDiscord() {
    if (discordBusy) return;
    setDiscordBusy(true);
    setDiscordError("");
    setDiscordNotice("");
    try {
      await authorize((c) => notificationsApi.discord.test(c));
      if (active.current) {
        setDiscordNotice("Test reminder sent.");
        void loadHistory();
      }
    } catch (err) {
      if (active.current) setDiscordError(errorMessage(err));
    } finally {
      if (active.current) setDiscordBusy(false);
    }
  }

  async function testTelegram() {
    if (telegramBusy) return;
    setTelegramBusy(true);
    setTelegramError("");
    setTelegramNotice("");
    try {
      await authorize((c) => notificationsApi.telegram.test(c));
      if (active.current) {
        setTelegramNotice("Test reminder sent.");
        void loadHistory();
      }
    } catch (err) {
      if (active.current) setTelegramError(errorMessage(err));
    } finally {
      if (active.current) setTelegramBusy(false);
    }
  }

  async function confirmDisconnect() {
    if (disconnecting === "discord" && discord) {
      setDiscordBusy(true);
      setDisconnectError("");
      try {
        await authorize((c) =>
          notificationsApi.discord.disconnect(c, discord.version),
        );
        if (!active.current) return;
        setDiscordCode(null);
        setDisconnecting(null);
        await Promise.all([loadDiscord(), loadHistory()]);
      } catch (err) {
        if (active.current) setDisconnectError(errorMessage(err));
      } finally {
        if (active.current) setDiscordBusy(false);
      }
    } else if (disconnecting === "telegram" && telegram) {
      setTelegramBusy(true);
      setDisconnectError("");
      try {
        await authorize((c) =>
          notificationsApi.telegram.disconnect(c, telegram.version),
        );
        if (!active.current) return;
        setTelegramCode(null);
        setDisconnecting(null);
        await Promise.all([loadTelegram(), loadHistory()]);
      } catch (err) {
        if (active.current) setDisconnectError(errorMessage(err));
      } finally {
        if (active.current) setTelegramBusy(false);
      }
    }
  }

  function handleCopy(channel: "discord" | "telegram", text: string) {
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        if (!active.current) return;
        setCopiedChannel(channel);
        window.setTimeout(() => {
          if (active.current) setCopiedChannel(null);
        }, 2000);
      })
      .catch(() => {});
  }

  return (
    <div className="ws-notifications-stack">
      <DiscordChannelCard
        channel={discord}
        code={discordCode}
        busy={discordBusy}
        error={discordError}
        notice={discordNotice}
        copied={copiedChannel === "discord"}
        onIssueCode={() => void issueDiscord()}
        onRefresh={() => void loadDiscord()}
        onToggle={(enabled) => void toggleDiscord(enabled)}
        onTest={() => void testDiscord()}
        onCopy={(text) => handleCopy("discord", text)}
        onCancelCode={() => setDiscordCode(null)}
        onRequestDisconnect={() => {
          setDisconnectError("");
          setDisconnecting("discord");
        }}
      />

      <TelegramChannelCard
        channel={telegram}
        code={telegramCode}
        busy={telegramBusy}
        error={telegramError}
        notice={telegramNotice}
        copied={copiedChannel === "telegram"}
        onIssueCode={() => void issueTelegram()}
        onRefresh={() => void loadTelegram()}
        onToggle={(enabled) => void toggleTelegram(enabled)}
        onTest={() => void testTelegram()}
        onCopy={(text) => handleCopy("telegram", text)}
        onCancelCode={() => setTelegramCode(null)}
        onRequestDisconnect={() => {
          setDisconnectError("");
          setDisconnecting("telegram");
        }}
      />

      <ReminderPreferencesSection />

      <DeliveryHistoryCard
        events={history}
        loading={historyLoading}
        error={historyError}
        onRefresh={() => void loadHistory()}
      />

      {disconnecting === "discord" && discord && (
        <DisconnectChannelDialog
          channel="discord"
          targetLabel={
            discord.channel_name ? `#${discord.channel_name}` : "Discord"
          }
          pendingCount={discord.pending_count}
          otherChannelConnected={Boolean(telegram?.bound)}
          otherChannelSummary={
            telegram?.username
              ? `Telegram (@${telegram.username})`
              : "Telegram"
          }
          busy={discordBusy}
          error={disconnectError}
          onConfirm={() => void confirmDisconnect()}
          onClose={() => {
            setDisconnecting(null);
            setDisconnectError("");
          }}
        />
      )}

      {disconnecting === "telegram" && telegram && (
        <DisconnectChannelDialog
          channel="telegram"
          targetLabel={
            telegram.username ? `@${telegram.username}` : "Telegram"
          }
          pendingCount={telegram.pending_count}
          otherChannelConnected={Boolean(discord?.bound)}
          otherChannelSummary={
            discord?.channel_name
              ? `Discord (#${discord.channel_name})`
              : "Discord"
          }
          busy={telegramBusy}
          error={disconnectError}
          onConfirm={() => void confirmDisconnect()}
          onClose={() => {
            setDisconnecting(null);
            setDisconnectError("");
          }}
        />
      )}
    </div>
  );
}
