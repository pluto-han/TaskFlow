import { accountApi } from "../../src/api/account";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../../src/App";
import { dagApi } from "../../src/api/dag";
import { discordApi } from "../../src/api/discord";
import { api, ApiError } from "../../src/api/client";
import { deriveView, type WorkspaceBoard } from "../../src/workspace/dag";

const emptyBoard: WorkspaceBoard = {
  folders: {},
  tasks: {},
  edges: [],
  next_order: {},
  timezone: "UTC",
};

const account = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "learner@example.com",
  created_at: "2026-01-01T00:00:00Z",
};
const session = () => ({
  user: account,
  csrf_token: "C".repeat(43),
  expires_at: new Date(Date.now() + 3_600_000).toISOString(),
});
function mount(path = "/login") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}
async function fillLogin() {
  const user = userEvent.setup();
  await screen.findByLabelText("Email address");
  await user.type(screen.getByLabelText("Email address"), account.email);
  await user.type(
    screen.getByLabelText("Password", { exact: true }),
    "a long test passphrase",
  );
  await user.click(screen.getByRole("button", { name: /Sign in/ }));
  return user;
}
beforeEach(() => {
  vi.stubGlobal("EventSource", undefined);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(dagApi, "snapshot").mockResolvedValue({
    ...emptyBoard,
    ...deriveView(emptyBoard),
    seq: 1,
  });
  vi.spyOn(accountApi, "status").mockResolvedValue({
    enabled: false,
    verified_at: null,
  });
  vi.spyOn(accountApi, "sessions").mockResolvedValue({
    items: [],
    next_cursor: "",
  });
  vi.spyOn(discordApi, "notifications").mockResolvedValue([]);
  vi.spyOn(discordApi, "status").mockResolvedValue({
    enabled: false,
    bound: false,
    version: 1,
    guild_id: null,
    channel_id: null,
    channel_name: null,
    bound_at: null,
  });
  vi.spyOn(api, "login").mockResolvedValue(session());
  vi.spyOn(api, "session").mockRejectedValue(new ApiError("UNAUTHORIZED", 401));
  vi.spyOn(api, "logout").mockResolvedValue(undefined);
  vi.spyOn(api, "register").mockResolvedValue(account);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});
it("restores a valid session on remount without persisting credentials", async () => {
  const view = mount("/workspace/settings?tab=account");
  expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible();
  await fillLogin();
  expect(await screen.findByRole("heading", { name: "Profile" })).toBeVisible();
  expect(api.login).toHaveBeenCalledWith(
    { email: account.email, password: "a long test passphrase" },
    expect.any(AbortSignal),
  );
  expect(localStorage.length).toBe(0);
  expect(sessionStorage.length).toBe(0);
  view.unmount();
  vi.mocked(api.session).mockResolvedValue(session());
  mount("/workspace/settings?tab=account");
  expect(await screen.findByRole("heading", { name: "Profile" })).toBeVisible();
});
it("shows incorrect credentials without rendering a profile", async () => {
  vi.mocked(api.login).mockRejectedValue(new ApiError("UNAUTHORIZED", 401));
  mount();
  await fillLogin();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The email or password is incorrect",
  );
  expect(api.session).toHaveBeenCalledTimes(1);
});
it("validates register, prevents duplicates while loading and does not auto-login", async () => {
  let finish!: (value: typeof account) => void;
  vi.mocked(api.register).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const user = userEvent.setup();
  mount("/register");
  await screen.findByLabelText("Email address");
  await user.click(screen.getByRole("button", { name: /Create account/ }));
  expect(screen.getByLabelText("Email address")).toHaveFocus();
  expect(api.register).not.toHaveBeenCalled();
  await user.type(screen.getByLabelText("Email address"), account.email);
  await user.type(
    screen.getByLabelText("Password", { exact: true }),
    "a long test passphrase",
  );
  await user.type(
    screen.getByLabelText("Confirm password"),
    "a long test passphrase",
  );
  await user.dblClick(screen.getByRole("button", { name: /Create account/ }));
  expect(api.register).toHaveBeenCalledTimes(1);
  expect(
    screen.getByRole("button", { name: /Creating account/ }),
  ).toBeDisabled();
  await act(async () => finish(account));
  expect(await screen.findByRole("status")).toHaveTextContent(
    "Account created",
  );
  expect(api.login).not.toHaveBeenCalled();
  await user.click(screen.getByRole("link", { name: "Continue to sign in" }));
  expect(screen.getByLabelText("Password", { exact: true })).toHaveValue("");
});
it("clears the session after a protected endpoint returns 401", async () => {
  mount("/workspace/settings?tab=account");
  const user = await fillLogin();
  await screen.findByRole("heading", { name: "Profile" });
  vi.mocked(api.session).mockRejectedValue(new ApiError("UNAUTHORIZED", 401));
  await user.click(screen.getByRole("button", { name: "Refresh profile" }));
  expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent(
    "Your session has ended",
  );
});
it("retains a retry path when logout fails, then clears on successful revocation", async () => {
  mount("/workspace/settings?tab=account");
  const user = await fillLogin();
  await screen.findByRole("heading", { name: "Profile" });
  vi.mocked(api.logout).mockRejectedValueOnce(new ApiError("NETWORK_ERROR"));
  await user.click(screen.getByRole("button", { name: "Sign out" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "We could not sign you out",
  );
  expect(screen.getByRole("heading", { name: "Profile" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Sign out" }));
  expect(await screen.findByRole("status")).toHaveTextContent(
    "You have signed out safely",
  );
});
it("does not restore a session from a late login response after navigation", async () => {
  let finish!: (value: ReturnType<typeof session>) => void;
  vi.mocked(api.login).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  mount();
  const user = await fillLogin();
  await user.click(screen.getByRole("link", { name: "Create account" }));
  await act(async () => finish(session()));
  expect(screen.getByRole("heading", { name: "Create account" })).toBeVisible();
  expect(api.logout).not.toHaveBeenCalled();
});
it("shows a duplicate-email error on register", async () => {
  vi.mocked(api.register).mockRejectedValue(
    new ApiError("EMAIL_ALREADY_EXISTS", 409),
  );
  mount("/register");
  await screen.findByLabelText("Email address");
  const user = userEvent.setup();
  await screen.findByLabelText("Email address");
  await user.type(screen.getByLabelText("Email address"), account.email);
  await user.type(
    screen.getByLabelText("Password", { exact: true }),
    "a long test passphrase",
  );
  await user.type(
    screen.getByLabelText("Confirm password"),
    "a long test passphrase",
  );
  await user.click(screen.getByRole("button", { name: /Create account/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "An account already uses this email",
  );
});

it("expires the session locally without waiting for another API call", async () => {
  vi.useFakeTimers();
  try {
    vi.mocked(api.login).mockResolvedValue({
      ...session(),
      expires_at: new Date(Date.now() + 10_000).toISOString(),
    });
    mount("/workspace/settings?tab=account");
    await act(async () => {});
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: account.email },
    });
    fireEvent.change(screen.getByLabelText("Password", { exact: true }), {
      target: { value: "a long test passphrase" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Sign in/ }));
    });
    expect(screen.getByRole("heading", { name: "Profile" })).toBeVisible();
    await act(async () => {
      vi.advanceTimersByTime(10_001);
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      "Your session has expired",
    );
  } finally {
    vi.useRealTimers();
  }
});

it("clears authentication when a workspace request returns 401", async () => {
  vi.mocked(dagApi.snapshot).mockRejectedValue(
    new ApiError("UNAUTHORIZED", 401),
  );
  mount("/login");
  await fillLogin();
  expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent(
    "Your session has ended",
  );
});
