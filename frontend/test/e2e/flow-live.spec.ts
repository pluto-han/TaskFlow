import { expect, test } from "@playwright/test";

test("browser to API, scheduler, outbox and stubbed Discord", async ({
  page,
}) => {
  test.skip(
    !process.env.TASKFLOW_FLOW_BASE_URL,
    "requires the isolated Go browser fixture",
  );
  // Exercise React's pending route render on slower machines, including CI.
  const browserSession = await page.context().newCDPSession(page);
  await browserSession.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const email = "browser-flow@example.com";
  const password = "a long browser integration passphrase";
  await page.goto("/");
  await expect(page).toHaveURL(/\/login(?:\?|$)/);
  await page.getByRole("link", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/register$/);
  // The URL can change before React replaces the login form. Both forms have
  // an email input, so wait for a register-only control before filling it.
  await expect(page.getByLabel("Confirm password")).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await expect(page.getByLabel("Email address")).toHaveValue(email);
  const registration = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/auth/register" &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Create account" }).click();
  expect((await registration).status()).toBe(201);
  await expect(page.getByRole("status")).toContainText("Account created");
  await page.getByRole("link", { name: "Continue to sign in" }).click();
  await expect(
    page.getByRole("heading", { name: "Sign in", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/next$/);
  await expect(
    page.getByRole("heading", { name: "Next", exact: true }),
  ).toBeVisible();

  // Exercise the real Go + PostgreSQL DAG workspace flow: load plan, complete, unlock, undo.
  await page
    .getByRole("button", { name: 'Load "Ship v1.0" example plan' })
    .click();
  await expect(
    page.locator(".task-main", { hasText: "Plan release" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Complete Plan release" }).click();
  await expect(
    page.locator(".ws-task.unlocked").getByText("Reserve domain"),
  ).toBeVisible();
  await expect(
    page.locator(".ws-task.unlocked").getByText("Write docs"),
  ).toBeVisible();
  await page
    .locator(".ws-snackbar")
    .getByRole("button", { name: "Undo" })
    .click();
  await expect(
    page.locator(".task-main", { hasText: "Plan release" }),
  ).toBeVisible();

  // Open unified Settings from bottom-left account row.
  await page.getByRole("link", { name: new RegExp(email) }).click();
  await expect(page).toHaveURL(/\/workspace\/settings$/);
  const settingsNav = page.getByRole("navigation", {
    name: "Settings sections",
  });
  await settingsNav.getByRole("button", { name: "Account" }).click();
  await expect(
    page.getByRole("heading", { name: "Account", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Account", exact: true }),
  ).toBeVisible();
  const cookies = await page.context().cookies();
  const cookie = cookies.find((c) => c.name === "taskflow_session_dev");
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe("Lax");
  expect(await page.evaluate(() => document.cookie)).not.toContain(
    "taskflow_session",
  );
  expect(
    await page.evaluate(() => localStorage.length + sessionStorage.length),
  ).toBe(0);

  const tab = await page.context().newPage();
  await tab.goto("/workspace/settings?tab=account");
  await expect(
    tab.getByRole("heading", { name: "Account", exact: true }),
  ).toBeVisible();
  await tab.close();

  await settingsNav.getByRole("button", { name: "Plugins" }).click();
  await page
    .getByRole("button", { name: "Generate connection code", exact: true })
    .click();
  const text = await page
    .getByRole("region", { name: "One-time connection code" })
    .locator("code")
    .innerText();
  const code = text.match(/code:([A-Za-z0-9_-]{43})/)?.[1];
  expect(code).toBeTruthy();
  const bound = await page.request.post("/__fixture/bind", { data: { code } });
  expect(bound.status()).toBe(200);
  await page.getByRole("button", { name: "Refresh connection" }).click();
  await expect(page.getByText("#test-channel")).toBeVisible();

  // Trigger recurrence scheduler -> notification outbox -> stubbed Discord via fixture endpoint.
  const rec = await page.request.post("/__fixture/recurrence", {
    data: {
      title: "Browser flow reminder",
      interval_days: 3,
      reminder_enabled: true,
    },
  });
  expect(rec.status()).toBe(201);
  expect((await page.request.post("/__fixture/pump")).status()).toBe(204);
  const messages = await (await page.request.get("/__fixture/messages")).json();
  expect(messages).toHaveLength(1);
  expect(messages[0].content).toContain("<@333>");
  expect(messages[0].content).toContain("Browser flow reminder");
  expect(messages[0].allowed_mentions).toEqual({ parse: [], users: ["333"] });

  await page.getByRole("button", { name: /Recent reminders/ }).click();
  await expect(page.getByText("Browser flow reminder")).toBeVisible();
  await expect(page.getByText("Sent", { exact: true })).toBeVisible();

  const peer = await page.context().newPage();
  await peer.goto("/workspace/settings?tab=account");
  await expect(peer.getByRole("button", { name: "Sign out" })).toBeVisible();
  await peer.getByRole("button", { name: "Sign out" }).click();
  await expect(peer).toHaveURL(/\/login(?:\?|$)/);
  // BroadcastChannel tells this tab to recheck; it carries no credentials.
  await expect(page).toHaveURL(/\/login(?:\?|$)/);
  await peer.close();
  await page.reload();
  await expect(page).toHaveURL(/\/login(?:\?|$)/);
  async function signInAgain() {
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Plugins", exact: true }),
    ).toBeVisible();
  }
  for (const fault of ["expire", "revoke"]) {
    await signInAgain();
    expect(
      (await page.request.post(`/__fixture/session/${fault}`)).status(),
    ).toBe(204);
    await page.reload();
    await expect(page).toHaveURL(/\/login(?:\?|$)/);
  }
});
