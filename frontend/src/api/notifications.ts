import type { BrowserAuth } from "./types";
import { request } from "./client";
import type { components } from "./schema";

type Schemas = components["schemas"];

export type DiscordChannel = Schemas["DiscordChannel"];
export type TelegramChannel = Schemas["TelegramChannel"];
export type DiscordBindingCode = Schemas["DiscordBindingCode"];
export type TelegramBindingCode = Schemas["TelegramBindingCode"];
export type ChannelNotificationEvent = Schemas["ChannelNotificationEvent"];
export type NotificationPreferences = Schemas["NotificationPreferences"];
export type NotificationRules = Schemas["NotificationRules"];
export type QuietHours = Schemas["QuietHours"];
export type MorningDigest = Schemas["MorningDigest"];

export const notificationsApi = {
  discord: {
    status: (credentials: BrowserAuth, signal?: AbortSignal) =>
      request<DiscordChannel>(
        "/v1/integrations/discord",
        "GET",
        undefined,
        credentials,
        signal,
      ),
    issue: (credentials: BrowserAuth) =>
      request<DiscordBindingCode>(
        "/v1/integrations/discord/code",
        "POST",
        undefined,
        credentials,
      ),
    toggle: (credentials: BrowserAuth, version: number, enabled: boolean) =>
      request<void>(
        "/v1/integrations/discord",
        "PATCH",
        { version, enabled },
        credentials,
      ),
    disconnect: (credentials: BrowserAuth, version: number) =>
      request<void>(
        "/v1/integrations/discord",
        "DELETE",
        { version },
        credentials,
      ),
    test: (credentials: BrowserAuth) =>
      request<void>(
        "/v1/integrations/discord/test",
        "POST",
        undefined,
        credentials,
      ),
  },
  telegram: {
    status: (credentials: BrowserAuth, signal?: AbortSignal) =>
      request<TelegramChannel>(
        "/v1/integrations/telegram",
        "GET",
        undefined,
        credentials,
        signal,
      ),
    issue: (credentials: BrowserAuth) =>
      request<TelegramBindingCode>(
        "/v1/integrations/telegram/code",
        "POST",
        undefined,
        credentials,
      ),
    toggle: (credentials: BrowserAuth, version: number, enabled: boolean) =>
      request<void>(
        "/v1/integrations/telegram",
        "PATCH",
        { version, enabled },
        credentials,
      ),
    disconnect: (credentials: BrowserAuth, version: number) =>
      request<void>(
        "/v1/integrations/telegram",
        "DELETE",
        { version },
        credentials,
      ),
    test: (credentials: BrowserAuth) =>
      request<void>(
        "/v1/integrations/telegram/test",
        "POST",
        undefined,
        credentials,
      ),
  },
  history: (credentials: BrowserAuth, signal?: AbortSignal) =>
    request<ChannelNotificationEvent[]>(
      "/v1/notifications",
      "GET",
      undefined,
      credentials,
      signal,
    ),
  getPreferences: (credentials: BrowserAuth, signal?: AbortSignal) =>
    request<NotificationPreferences>(
      "/v1/notifications/preferences",
      "GET",
      undefined,
      credentials,
      signal,
    ),
  updatePreferences: (
    credentials: BrowserAuth,
    payload: NotificationPreferences,
  ) =>
    request<NotificationPreferences>(
      "/v1/notifications/preferences",
      "PATCH",
      payload,
      credentials,
    ),
};
