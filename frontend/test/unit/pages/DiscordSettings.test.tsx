import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { PluginsSettingsTab } from "../../../src/workspace/settings/PluginsSettingsTab";
import {
  notificationsApi,
  type DiscordChannel,
  type TelegramChannel,
} from "../../../src/api/notifications";
import { ApiError } from "../../../src/api/client";

const authorize = <T,>(
  action: (credentials: { csrfToken: string }) => Promise<T>,
) => action({ csrfToken: "test" });

vi.mock("../../../src/auth/AuthProvider", () => ({
  useAuth: () => ({ authorize }),
}));

const emptyDiscord: DiscordChannel = {
  enabled: true,
  bound: false,
  version: 1,
  guild_id: null,
  channel_id: null,
  channel_name: null,
  bound_at: null,
  channel_enabled: true,
  pending_count: 0,
  cooldown_until: null,
  last_error: "",
};

const emptyTelegram: TelegramChannel = {
  enabled: true,
  bound: false,
  version: 1,
  chat_id: null,
  username: null,
  first_name: null,
  bound_at: null,
  channel_enabled: true,
  pending_count: 0,
  cooldown_until: null,
  last_error: "",
};

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(notificationsApi.discord, "status").mockResolvedValue(emptyDiscord);
  vi.spyOn(notificationsApi.telegram, "status").mockResolvedValue(
    emptyTelegram,
  );
  vi.spyOn(notificationsApi, "history").mockResolvedValue([]);
  vi.spyOn(notificationsApi, "getPreferences").mockResolvedValue({
    prefs_version: 1,
    notifications: {
      default_lead_minutes: 15,
      priority_filter: "all",
      skip_blocked: true,
      quiet_hours: {
        enabled: false,
        start: "23:00",
        end: "08:00",
        policy: "defer",
      },
      morning_digest: {
        enabled: false,
        time: "08:30",
        channels: ["discord"],
      },
    },
  });
});

it("issues a Discord code, refreshes binding, and disconnects with impact dialog", async () => {
  const status = vi
    .spyOn(notificationsApi.discord, "status")
    .mockResolvedValue(emptyDiscord);
  vi.spyOn(notificationsApi.discord, "issue").mockResolvedValue({
    code: "A".repeat(43),
    expires_at: new Date(Date.now() + 600000).toISOString(),
  });
  const disconnect = vi
    .spyOn(notificationsApi.discord, "disconnect")
    .mockResolvedValue(undefined);

  render(<PluginsSettingsTab />);
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Connect Discord" })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Connect Discord" }));

  expect(
    await screen.findByRole("region", {
      name: "Discord one-time connection code",
    }),
  ).toHaveTextContent("A".repeat(43));
  expect(Object.values(localStorage).join("")).not.toContain("A".repeat(43));

  status.mockResolvedValue({
    ...emptyDiscord,
    bound: true,
    version: 2,
    guild_id: "111",
    channel_id: "222",
    channel_name: "alerts",
    bound_at: "2026-12-30T12:00:00Z",
    pending_count: 2,
  });
  fireEvent.click(screen.getByRole("button", { name: "Refresh status" }));
  await screen.findAllByText("#alerts");

  fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByText(/2 pending Discord reminders/)).toBeVisible();
  expect(disconnect).not.toHaveBeenCalled();

  status.mockResolvedValue({ ...emptyDiscord, version: 3 });
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Disconnect Discord" }),
  );
  await waitFor(() =>
    expect(disconnect).toHaveBeenCalledWith({ csrfToken: "test" }, 2),
  );
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
});

it("handles Telegram one-time binding, blocked state, and dual-channel disconnect impact", async () => {
  vi.spyOn(notificationsApi.discord, "status").mockResolvedValue({
    ...emptyDiscord,
    bound: true,
    version: 2,
    guild_id: "111",
    channel_id: "222",
    channel_name: "taskflow-alerts",
    bound_at: "2026-12-30T12:00:00Z",
  });
  const tgStatus = vi
    .spyOn(notificationsApi.telegram, "status")
    .mockResolvedValue(emptyTelegram);
  vi.spyOn(notificationsApi.telegram, "issue").mockResolvedValue({
    code: "tf_bind_9k4m2p",
    bot_username: "TaskFlowReminderBot",
    expires_at: new Date(Date.now() + 600000).toISOString(),
  });
  const tgDisconnect = vi
    .spyOn(notificationsApi.telegram, "disconnect")
    .mockResolvedValue(undefined);

  render(<PluginsSettingsTab />);
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Connect Telegram" }),
    ).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Connect Telegram" }));

  expect(
    await screen.findByRole("region", {
      name: "Telegram one-time connection code",
    }),
  ).toHaveTextContent("/start tf_bind_9k4m2p");
  expect(
    screen.getByRole("link", { name: /Open in Telegram/ }),
  ).toHaveAttribute(
    "href",
    "https://t.me/TaskFlowReminderBot?start=tf_bind_9k4m2p",
  );

  tgStatus.mockResolvedValue({
    ...emptyTelegram,
    bound: true,
    version: 4,
    chat_id: "682910442",
    username: "pluto_dev",
    bound_at: "2026-12-30T12:05:00Z",
    pending_count: 3,
    last_error: "telegram_blocked",
  });
  fireEvent.click(screen.getByRole("button", { name: "Refresh status" }));
  await screen.findByText("Bot blocked");
  expect(
    screen.getByRole("button", { name: "Reconnect Telegram" }),
  ).toBeVisible();

  const tgCard = screen
    .getByRole("heading", { name: "Telegram" })
    .closest("section")!;
  fireEvent.click(within(tgCard).getByRole("button", { name: "Disconnect" }));
  const dialog = screen.getByRole("dialog");
  expect(
    within(dialog).getByText(/3 pending Telegram reminders will be canceled/),
  ).toBeVisible();
  expect(
    within(dialog).getByText(/Discord \(#taskflow-alerts\) stays connected/),
  ).toBeVisible();

  tgStatus.mockResolvedValue({ ...emptyTelegram, version: 5 });
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Disconnect Telegram" }),
  );
  await waitFor(() =>
    expect(tgDisconnect).toHaveBeenCalledWith({ csrfToken: "test" }, 4),
  );
});

it("removes an expired binding code and renders dual-channel delivery history", async () => {
  vi.spyOn(notificationsApi, "history").mockResolvedValue([
    {
      id: "ev-1",
      channel: "telegram",
      task_title: "Finalize SSE backoff",
      status: "sent",
      attempts: 1,
      last_error: "",
      created_at: "2026-12-30T09:00:00Z",
      updated_at: "2026-12-30T09:00:01Z",
    },
    {
      id: "ev-2",
      channel: "discord",
      task_title: "Review webhook retries",
      status: "retrying",
      attempts: 2,
      last_error: "rate_limited",
      created_at: "2026-12-30T08:45:00Z",
      updated_at: "2026-12-30T08:45:05Z",
    },
  ]);
  vi.spyOn(notificationsApi.discord, "issue").mockResolvedValue({
    code: "B".repeat(43),
    expires_at: new Date(Date.now() + 10000).toISOString(),
  });
  vi.spyOn(notificationsApi.discord, "disconnect").mockRejectedValue(
    new ApiError("CONFLICT", 409),
  );

  vi.useFakeTimers();
  try {
    await act(async () => {
      render(<PluginsSettingsTab />);
    });
    expect(screen.getByText("Finalize SSE backoff")).toBeVisible();
    expect(screen.getByText("Retrying · 2/8")).toBeVisible();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Connect Discord" }));
    });
    expect(
      screen.getByRole("region", { name: "Discord one-time connection code" }),
    ).toBeVisible();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10001);
    });
    expect(
      screen.queryByRole("region", {
        name: "Discord one-time connection code",
      }),
    ).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});
