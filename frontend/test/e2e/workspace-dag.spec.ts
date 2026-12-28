import { expect, test, type Page } from "@playwright/test";

interface MockFolder {
  id: string;
  parent_id: string;
  name: string;
  description: string;
  color: string;
  icon: string;
  archived: boolean;
  hidden_from_next: boolean;
  sort_mode: string;
  sort_key: string;
  version: number;
}

interface MockTask {
  id: string;
  folder_id: string;
  title: string;
  description: string;
  sort_key: string;
  status: "open" | "done" | "dropped";
  start_date: string;
  due_from: string;
  due: string;
  paused: boolean;
  archived: boolean;
  number: number;
  version: number;
  created_at: number;
}

interface MockEdge {
  before_id: string;
  after_id: string;
}

interface MockBoard {
  folders: Record<string, MockFolder>;
  tasks: Record<string, MockTask>;
  edges: MockEdge[];
  next_order: Record<string, string>;
  timezone: string;
}

interface MockBatch {
  id: string;
  seq: number;
  actor: string;
  created_at: number;
  undo_of_seq: number;
  effects: { before: MockBoard; after: MockBoard };
}

const shipFolderId = "11111111-1111-1111-1111-111111111111";

function emptyBoard(timezone = "UTC"): MockBoard {
  return { folders: {}, tasks: {}, edges: [], next_order: {}, timezone };
}

function shipPlanBoard(): MockBoard {
  return {
    folders: {
      [shipFolderId]: {
        id: shipFolderId,
        parent_id: "",
        name: "Ship v1.0",
        description: "",
        color: "",
        icon: "",
        archived: false,
        hidden_from_next: false,
        sort_mode: "manual",
        sort_key: "a0",
        version: 1,
      },
    },
    tasks: {
      t1: {
        id: "t1",
        folder_id: shipFolderId,
        title: "Cut release candidate",
        description: "Tag the release candidate build.",
        sort_key: "a0",
        status: "open",
        start_date: "",
        due_from: "",
        due: "2026-12-30",
        paused: false,
        archived: false,
        number: 1,
        version: 1,
        created_at: 1767000000000,
      },
      t2: {
        id: "t2",
        folder_id: shipFolderId,
        title: "Run QA smoke checks",
        description: "Verify desktop and mobile flows.",
        sort_key: "a1",
        status: "open",
        start_date: "",
        due_from: "",
        due: "",
        paused: false,
        archived: false,
        number: 2,
        version: 1,
        created_at: 1767000000001,
      },
      t3: {
        id: "t3",
        folder_id: shipFolderId,
        title: "Publish release notes",
        description: "Announce v1.0 availability.",
        sort_key: "a2",
        status: "open",
        start_date: "",
        due_from: "",
        due: "",
        paused: false,
        archived: false,
        number: 3,
        version: 1,
        created_at: 1767000000002,
      },
    },
    edges: [
      { before_id: "t1", after_id: "t2" },
      { before_id: "t2", after_id: "t3" },
    ],
    next_order: {},
    timezone: "UTC",
  };
}

function findCyclePath(edges: MockEdge[], added: MockEdge): string[] | null {
  const next = new Map<string, string[]>();
  for (const { before_id, after_id } of [...edges, added]) {
    if (!next.has(before_id)) next.set(before_id, []);
    next.get(before_id)!.push(after_id);
  }
  const queue: string[][] = [[added.after_id]];
  const seen = new Set([added.after_id]);
  while (queue.length) {
    const path = queue.shift()!;
    const head = path.at(-1)!;
    if (head === added.before_id) return [added.before_id, ...path];
    for (const child of next.get(head) ?? []) {
      if (seen.has(child)) continue;
      seen.add(child);
      queue.push([...path, child]);
    }
  }
  return null;
}

function applyEffects(board: MockBoard, { before, after }: MockBatch["effects"]) {
  for (const key of ["folders", "tasks", "next_order"] as const) {
    for (const id of Object.keys(before[key])) delete board[key][id];
    Object.assign(board[key], structuredClone(after[key]));
  }
  board.edges = board.edges
    .filter(
      (e) =>
        !before.edges.some(
          (b) => b.before_id === e.before_id && b.after_id === e.after_id,
        ),
    )
    .concat(structuredClone(after.edges));
  if (after.timezone) board.timezone = after.timezone;
}

async function setupWorkspaceMocks(page: Page, seeded = false) {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  await page.addInitScript(() => {
    const win = window as unknown as { __cspViolations?: string[] };
    win.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      win.__cspViolations!.push(
        `${event.effectiveDirective}: ${event.blockedURI || event.violatedDirective}`,
      );
    });
  });

  const session = {
    user: {
      id: "u-calm",
      email: "calm-e2e@example.com",
      created_at: "2026-01-01T00:00:00Z",
    },
    expires_at: "2099-01-01T00:00:00Z",
    csrf_token: "C".repeat(43),
  };

  let board = seeded ? shipPlanBoard() : emptyBoard();
  let seq = seeded ? 1 : 0;
  const batches = new Map<number, MockBatch>();
  const pendingSyncResolvers: Array<() => void> = [];

  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;

    if (path === "/api/auth/browser/session") {
      return route.fulfill({ json: session });
    }
    if (path === "/api/v1/sync") {
      await new Promise<void>((resolve) => {
        pendingSyncResolvers.push(resolve);
      });
      await route.abort().catch(() => {});
      return;
    }
    if (path === "/api/v1/snapshot") {
      return route.fulfill({ json: { seq, ...board } });
    }
    if (path === "/api/v1/changes") {
      return route.fulfill({
        json: { seq, latest_seq: seq, batches: [], has_more: false },
      });
    }
    if (path === "/api/v1/example-plan" && request.method() === "POST") {
      expect(request.headers()["x-csrf-token"]).toBe(session.csrf_token);
      const before = emptyBoard("");
      const after = shipPlanBoard();
      board = structuredClone(after);
      seq += 1;
      const batch: MockBatch = {
        id: `batch-${seq}`,
        seq,
        actor: "You",
        created_at: Date.now(),
        undo_of_seq: 0,
        effects: { before, after },
      };
      batches.set(seq, batch);
      return route.fulfill({ json: batch });
    }
    if (path === "/api/v1/mutations" && request.method() === "POST") {
      expect(request.headers()["x-csrf-token"]).toBe(session.csrf_token);
      const body = request.postDataJSON() as {
        id: string;
        ops: Array<
          | { type: "update_task"; task: MockTask }
          | { type: "add_dependency"; edge: MockEdge }
          | { type: "set_timezone"; timezone: string }
        >;
      };
      const before = emptyBoard("");
      const after = emptyBoard("");
      for (const op of body.ops) {
        if (op.type === "add_dependency") {
          const cyclePath = findCyclePath(board.edges, op.edge);
          if (cyclePath) {
            return route.fulfill({
              status: 409,
              json: {
                error: {
                  code: "CYCLE_DETECTED",
                  message: "Dependency cycle detected",
                  cycle_path: cyclePath,
                },
              },
            });
          }
          board.edges.push(op.edge);
          after.edges.push(op.edge);
        } else if (op.type === "update_task") {
          const prev = structuredClone(board.tasks[op.task.id]);
          const next = { ...prev, ...op.task, version: prev.version + 1 };
          before.tasks[op.task.id] = prev;
          after.tasks[op.task.id] = next;
          board.tasks[op.task.id] = next;
        } else if (op.type === "set_timezone") {
          before.timezone = board.timezone;
          after.timezone = op.timezone;
          board.timezone = op.timezone;
        }
      }
      seq += 1;
      const batch: MockBatch = {
        id: body.id,
        seq,
        actor: "You",
        created_at: Date.now(),
        undo_of_seq: 0,
        effects: { before, after },
      };
      batches.set(seq, batch);
      return route.fulfill({ json: batch });
    }
    if (path.startsWith("/api/v1/undo/") && request.method() === "POST") {
      expect(request.headers()["x-csrf-token"]).toBe(session.csrf_token);
      const targetSeq = Number(path.split("/").pop());
      const target = batches.get(targetSeq);
      if (!target) {
        return route.fulfill({
          status: 409,
          json: {
            error: { code: "UNDO_CONFLICT", message: "Cannot undo batch" },
          },
        });
      }
      const reversed = {
        before: structuredClone(target.effects.after),
        after: structuredClone(target.effects.before),
      };
      applyEffects(board, reversed);
      seq += 1;
      const batch: MockBatch = {
        id: `undo-${seq}`,
        seq,
        actor: "You",
        created_at: Date.now(),
        undo_of_seq: targetSeq,
        effects: reversed,
      };
      batches.set(seq, batch);
      return route.fulfill({ json: batch });
    }
    if (path === "/api/v1/history") {
      return route.fulfill({
        json: { batches: [...batches.values()].reverse() },
      });
    }
    if (path === "/api/v1/tokens") {
      return route.fulfill({
        json: {
          tokens: [
            {
              id: "tok-1",
              name: "Claude Code",
              scope: "write",
              created_at: 1767000000000,
              last_used_at: null,
              revoked_at: null,
              expires_at: null,
            },
          ],
        },
      });
    }
    if (path === "/api/v1/mcp/config") {
      return route.fulfill({
        json: {
          claude_desktop: {
            mcpServers: {
              taskflow: {
                url: "http://127.0.0.1:8080/mcp",
                headers: { Authorization: "Bearer YOUR_TASKFLOW_TOKEN" },
              },
            },
          },
          cursor: {
            mcpServers: {
              taskflow: {
                url: "http://127.0.0.1:8080/mcp",
                headers: { Authorization: "Bearer YOUR_TASKFLOW_TOKEN" },
              },
            },
          },
          codex: {
            mcp_servers: {
              taskflow: {
                url: "http://127.0.0.1:8080/mcp",
                bearer_token: "YOUR_TASKFLOW_TOKEN",
              },
            },
          },
        },
      });
    }
    if (path === "/api/auth/email/verification") {
      return route.fulfill({
        json: { enabled: true, verified_at: "2026-01-02T00:00:00Z" },
      });
    }
    if (path === "/api/auth/sessions") {
      return route.fulfill({
        json: {
          items: [
            {
              id: "s1",
              credential_kind: "browser",
              current: true,
              created_at: "2026-01-02T00:00:00Z",
              expires_at: "2099-01-01T00:00:00Z",
            },
          ],
          next_cursor: "",
        },
      });
    }
    if (path === "/api/integrations/discord") {
      return route.fulfill({
        json: {
          enabled: true,
          bound: true,
          version: 1,
          guild_id: "1234567890",
          channel_id: "9876543210",
          channel_name: "taskflow",
          bound_at: "2026-01-02T00:00:00Z",
        },
      });
    }
    if (path === "/api/integrations/discord/notifications") {
      return route.fulfill({ json: [] });
    }
    return route.fulfill({
      status: 404,
      json: { error: { code: "ROUTE_NOT_FOUND", message: "Not found" } },
    });
  });

  async function assertCleanRuntime() {
    expect(pageErrors).toEqual([]);
    const violations = await page.evaluate(
      () =>
        (window as unknown as { __cspViolations?: string[] }).__cspViolations ??
        [],
    );
    expect(violations).toEqual([]);
  }

  async function cleanup() {
    for (const resolve of pendingSyncResolvers.splice(0)) resolve();
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }

  return { assertCleanRuntime, cleanup };
}

test("desktop calm DAG workspace smoke flow with zero CSP or storage pollution", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const env = await setupWorkspaceMocks(page, false);
  try {
    await page.goto("/");
    await expect(page).toHaveURL(/\/next$/);
    await expect(page.getByRole("heading", { name: "Next" })).toBeVisible();

    // Zero localStorage entries on initial mount and zero runtime/CSP errors.
    expect(await page.evaluate(() => localStorage.length)).toBe(0);
    await env.assertCleanRuntime();

    // Load Ship v1.0 example plan, complete ready task, verify downstream unlock + Undo.
    await page
      .getByRole("button", { name: 'Load "Ship v1.0" example plan' })
      .click();
    await expect(
      page.locator(".task-main", { hasText: "Cut release candidate" }),
    ).toBeVisible();
    await expect(
      page.locator(".task-main", { hasText: "Run QA smoke checks" }),
    ).toHaveCount(0);

    await page
      .getByRole("button", { name: "Complete Cut release candidate" })
      .click();
    await expect(
      page.locator(".ws-task.unlocked").getByText("Run QA smoke checks"),
    ).toBeVisible();
    await expect(
      page.locator(".ws-snackbar").getByText(/Completed "Cut release candidate"/),
    ).toBeVisible();

    await page
      .locator(".ws-snackbar")
      .getByRole("button", { name: "Undo" })
      .click();
    await expect(
      page.locator(".task-main", { hasText: "Cut release candidate" }),
    ).toBeVisible();
    await expect(
      page.locator(".task-main", { hasText: "Run QA smoke checks" }),
    ).toHaveCount(0);

    // Open Ship v1.0 folder and verify SVG dependency rail in List view.
    await page.getByRole("link", { name: /Ship v1\.0/ }).click();
    await expect(page).toHaveURL(new RegExp(`/folders/${shipFolderId}$`));
    await expect(page.locator(".ws-folder-list svg.ws-rail")).toBeVisible();
    await expect(page.locator(".ws-folder-list svg.ws-rail path")).toHaveCount(
      2,
    );

    // Switch to Graph, enter Link mode, and trigger mocked CYCLE_DETECTED dialog.
    await page.getByRole("button", { name: "Graph", exact: true }).click();
    await expect(page).toHaveURL(/view=graph/);
    await expect(page.locator(".ws-node")).toHaveCount(3);

    await page.getByRole("button", { name: "Link", exact: true }).click();
    await page
      .locator(".ws-node", { hasText: "Publish release notes" })
      .click();
    await expect(
      page.getByText('Select next task after "Publish release notes"'),
    ).toBeVisible();
    await page
      .locator(".ws-node", { hasText: "Cut release candidate" })
      .click();

    const cycleDialog = page.getByRole("dialog", { name: "Dependency cycle" });
    await expect(cycleDialog).toBeVisible();
    await expect(cycleDialog).toContainText(
      "#3 Publish release notes → #1 Cut release candidate → #2 Run QA smoke checks → #3 Publish release notes",
    );
    await cycleDialog.getByRole("button", { name: "Close" }).click();
    await expect(cycleDialog).toBeHidden();

    // Open Calendar from sidebar and verify Month/Week/Year modes.
    await page.getByRole("link", { name: "Calendar" }).click();
    await expect(page).toHaveURL(/\/calendar$/);
    await expect(page.getByRole("button", { name: "Month" })).toBeVisible();

    // Open Done calm logbook, toggle 12-week heatmap matrix, and open Activity drawer.
    await page.getByRole("link", { name: "Done" }).click();
    await expect(page).toHaveURL(/\/done$/);
    await expect(page.getByRole("heading", { name: "Done" })).toBeVisible();
    await expect(
      page.getByRole("group", { name: "Last 30 days completion heatmap" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "12 weeks" }).click();
    await expect(
      page.getByRole("group", { name: "Last 12 weeks completion heatmap" }),
    ).toBeVisible();
    await page
      .getByRole("region", { name: "Completion rhythm" })
      .getByRole("button", { name: "30 days" })
      .click();
    await page.getByRole("button", { name: "Activity" }).click();
    await expect(
      page.getByRole("region", { name: "Recent activity" }),
    ).toBeVisible();

    // Sidebar has no Synced/seq # chrome and bottom-left user row opens unified tabbed Settings.
    await expect(page.locator("aside.sidebar")).not.toContainText(/Synced|seq #/i);
    await page.getByRole("link", { name: /calm-e2e@example\.com/ }).click();
    await expect(page).toHaveURL(/\/workspace\/settings$/);
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    const settingsNav = page.getByRole("navigation", {
      name: "Settings sections",
    });
    for (const label of [
      "Appearance",
      "Timezone",
      "Data",
      "Plugins",
      "Agent & MCP",
      "Account",
      "Security & sessions",
    ]) {
      await expect(settingsNav.getByRole("button", { name: label })).toBeVisible();
    }
    await expect(page.locator('a[href="/settings/account"]')).toHaveCount(0);

    await settingsNav.getByRole("button", { name: "Timezone" }).click();
    await expect(page).toHaveURL(/\/workspace\/settings\?tab=timezone$/);
    await expect(
      page.getByRole("combobox", { name: "Timezone" }),
    ).toBeVisible();

    await settingsNav.getByRole("button", { name: "Data" }).click();
    await expect(page).toHaveURL(/\/workspace\/settings\?tab=data$/);
    await expect(
      page.getByRole("button", { name: 'Load "Ship v1.0" example plan' }),
    ).toHaveCount(0);

    await settingsNav.getByRole("button", { name: "Account" }).click();
    await expect(page).toHaveURL(/\/workspace\/settings\?tab=account$/);
    await expect(
      page.locator(".ws-settings-panel").getByText("calm-e2e@example.com"),
    ).toBeVisible();
    await expect(
      page.locator(".ws-settings-panel").getByText("Verified"),
    ).toBeVisible();

    await settingsNav
      .getByRole("button", { name: "Security & sessions" })
      .click();
    await expect(page).toHaveURL(/\/workspace\/settings\?tab=sessions$/);
    await expect(
      page.getByRole("button", { name: "Change password" }),
    ).toBeVisible();
    await expect(page.getByText("This browser")).toBeVisible();

    await settingsNav.getByRole("button", { name: "Plugins" }).click();
    await expect(page).toHaveURL(/\/workspace\/settings\?tab=plugins$/);
    await expect(page.getByRole("heading", { name: "Discord" })).toBeVisible();

    await settingsNav.getByRole("button", { name: "Agent & MCP" }).click();
    await expect(page).toHaveURL(/\/workspace\/settings\?tab=developer$/);
    for (const clientName of ["Claude Desktop", "Cursor", "Codex"]) {
      await page.getByRole("tab", { name: clientName }).click();
      const pre = page
        .getByRole("tabpanel", { name: clientName })
        .locator("pre");
      await expect(pre).toContainText("YOUR_TASKFLOW_TOKEN");
      await expect(pre).not.toContainText("tf_");
    }

    await env.assertCleanRuntime();
  } finally {
    await env.cleanup();
  }
});

test("mobile calm DAG workspace tabs, drawer, bottom sheet, and live theme switching", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const env = await setupWorkspaceMocks(page, true);
  try {
    await page.goto("/next");
    await expect(page.getByRole("heading", { name: "Next" })).toBeVisible();
    expect(await page.evaluate(() => localStorage.length)).toBe(0);
    await env.assertCleanRuntime();

    // Bottom Tab Bar with 5 destinations.
    const tabBar = page.getByRole("navigation", { name: "Workspace tabs" });
    await expect(tabBar).toBeVisible();
    for (const label of ["Next", "Calendar", "Folders", "Done", "Settings"]) {
      await expect(tabBar.getByRole("link", { name: label })).toBeVisible();
    }

    // Left Drawer open & close.
    await page.getByRole("button", { name: "Open sidebar" }).click();
    const drawer = page.getByRole("dialog", { name: "Navigation" });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole("link", { name: /Ship v1\.0/ })).toBeVisible();
    await drawer.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(drawer).toBeHidden();

    // Tapping a task opens Bottom Sheet detail.
    await page
      .locator(".task-main", { hasText: "Cut release candidate" })
      .click();
    const sheet = page.getByRole("dialog", { name: "Task details" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel("Title")).toHaveValue("Cut release candidate");
    await sheet.getByRole("button", { name: "Close details" }).click();
    await expect(sheet).toBeHidden();

    // Switching Dark + Accent updates document root data-scheme/data-accent live.
    await tabBar.getByRole("link", { name: "Settings" }).click();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await page.getByRole("radio", { name: "Dark" }).click();
    await page.getByRole("radio", { name: "Cobalt Ink" }).click();

    await expect
      .poll(() =>
        page.evaluate(() => ({
          scheme: document.documentElement.dataset.scheme,
          accent: document.documentElement.dataset.accent,
        })),
      )
      .toEqual({ scheme: "dark", accent: "cobalt" });

    await env.assertCleanRuntime();
  } finally {
    await env.cleanup();
  }
});
