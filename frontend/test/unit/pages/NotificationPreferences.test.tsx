import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import {
  notificationsApi,
  type NotificationPreferences,
} from "../../../src/api/notifications";
import { ReminderPreferencesSection } from "../../../src/workspace/settings/ReminderPreferencesSection";
import { DateRepeatDialog } from "../../../src/workspace/DateRepeatDialog";

const authorize = <T,>(
  action: (credentials: { csrfToken: string }) => Promise<T>,
) => action({ csrfToken: "test" });

vi.mock("../../../src/auth/AuthProvider", () => ({
  useAuth: () => ({ authorize }),
}));

const basePrefs: NotificationPreferences = {
  prefs_version: 3,
  notifications: {
    default_lead_minutes: 15,
    priority_filter: "all",
    skip_blocked: true,
    quiet_hours: {
      enabled: true,
      start: "23:00",
      end: "08:00",
      policy: "defer",
    },
    morning_digest: {
      enabled: true,
      time: "08:30",
      channels: ["discord", "telegram"],
    },
  },
};

beforeEach(() => {
  vi.restoreAllMocks();
});

it("loads and updates reminder rules, quiet hours, and morning digest preferences", async () => {
  vi.spyOn(notificationsApi, "getPreferences").mockResolvedValue(basePrefs);
  const update = vi
    .spyOn(notificationsApi, "updatePreferences")
    .mockImplementation(async (_c, payload) => ({
      prefs_version: payload.prefs_version + 1,
      notifications: payload.notifications,
    }));

  render(<ReminderPreferencesSection timezone="Europe/Berlin" />);
  await screen.findByRole("heading", { name: "Reminder Rules" });
  expect(screen.getByText("Europe/Berlin")).toBeVisible();
  expect(screen.queryByLabelText("Default lead time")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("group", { name: "Priority" }),
  ).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("switch", { name: "Skip blocked tasks" }));
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith(
      { csrfToken: "test" },
      expect.objectContaining({
        prefs_version: 3,
        notifications: expect.objectContaining({ skip_blocked: false }),
      }),
    ),
  );

  fireEvent.click(screen.getByRole("button", { name: "Mute" }));
  await waitFor(() =>
    expect(update).toHaveBeenLastCalledWith(
      { csrfToken: "test" },
      expect.objectContaining({
        prefs_version: 4,
        notifications: expect.objectContaining({
          quiet_hours: expect.objectContaining({ policy: "mute" }),
        }),
      }),
    ),
  );

  fireEvent.click(screen.getByRole("button", { name: /Telegram/ }));
  await waitFor(() =>
    expect(update).toHaveBeenLastCalledWith(
      { csrfToken: "test" },
      expect.objectContaining({
        prefs_version: 5,
        notifications: expect.objectContaining({
          morning_digest: expect.objectContaining({ channels: ["discord"] }),
        }),
      }),
    ),
  );
});

it("shows active delivery channels and Configure action in DateRepeatDialog", () => {
  const onConfigure = vi.fn();
  render(
    <DateRepeatDialog
      open
      initialDate="2026-12-31"
      todayIso="2026-12-30"
      activeChannels={["discord", "telegram"]}
      onConfigureChannels={onConfigure}
      onSave={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  const bar = screen.getByRole("region", { name: "Reminder channels" });
  expect(bar).toHaveTextContent("Delivering via");
  expect(bar).toHaveTextContent("Discord");
  expect(bar).toHaveTextContent("Telegram");
  fireEvent.click(screen.getByRole("button", { name: "Configure →" }));
  expect(onConfigure).toHaveBeenCalledTimes(1);
});
