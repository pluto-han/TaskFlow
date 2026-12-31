/* global document, window */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

const require = createRequire(import.meta.url);
const { chromium } = require("@playwright/test");

const SCOPE_ARG = process.argv.find((a) => a.startsWith("--scope="));
const SCOPE = SCOPE_ARG ? SCOPE_ARG.slice("--scope=".length) : "default";

const PENCIL_DIR =
  process.env.PENCIL_EXPORT_DIR ||
  (SCOPE === "ui-10"
    ? "/home/pluto/.t3/userdata/providers/antigravity/ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/antigravity-acp/brain/3f22a037-00b7-4a9e-a0c6-3ac58a6eac82/scratch/pencil-ui10-1x"
    : "/home/pluto/.t3/userdata/providers/antigravity/ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/antigravity-acp/brain/8200abf5-b794-4aa7-8c80-551c7538ea53/pencil-1x");
const OUT_DIR =
  process.env.AUDIT_OUT_DIR ||
  (SCOPE === "ui-10"
    ? "/home/pluto/.t3/userdata/providers/antigravity/ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/antigravity-acp/brain/3f22a037-00b7-4a9e-a0c6-3ac58a6eac82/scratch/pixelmatch-ui10"
    : "/home/pluto/.t3/userdata/providers/antigravity/ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/antigravity-acp/brain/8200abf5-b794-4aa7-8c80-551c7538ea53/pixelmatch-audit");
const BASE_URL = process.env.AUDIT_BASE_URL || "http://127.0.0.1:4173";

fs.mkdirSync(OUT_DIR, { recursive: true });

const FIXED_NOW = "2026-12-29T11:20:00+01:00";
const TODAY = "2026-12-29";
const TOMORROW = "2026-12-30";
const DAY2 = "2026-12-31";

const FOLDER_LAUNCH = "11111111-1111-4111-8111-111111111101";
const FOLDER_BACKEND = "11111111-1111-4111-8111-111111111102";
const FOLDER_FRONTEND = "11111111-1111-4111-8111-111111111103";
const FOLDER_STRIPE = "11111111-1111-4111-8111-111111111104";

const SNAPSHOT = {
  seq: 12,
  timezone: "Europe/Amsterdam",
  prefs_version: 1,
  prefs: {
    week_start: "monday",
    time_format: "24h",
    work_start_min: 540,
    work_end_min: 1080,
    snap_minutes: 15,
    default_duration_min: 60,
    list_density: "comfortable",
    right_panel_default: "schedule",
  },
  folders: {
    [FOLDER_LAUNCH]: {
      id: FOLDER_LAUNCH,
      parent_id: "",
      name: "TaskFlow v1.0",
      color: "#1B7A52",
      icon: "rocket",
      description: "",
      sort_mode: "manual",
      sort_key: "a0",
      archived: false,
      hidden_from_next: false,
      pinned: true,
      version: 1,
    },
    [FOLDER_BACKEND]: {
      id: FOLDER_BACKEND,
      parent_id: FOLDER_LAUNCH,
      name: "Backend & Sync",
      color: "#1B7A52",
      icon: "server",
      description: "",
      sort_mode: "manual",
      sort_key: "a0",
      archived: false,
      hidden_from_next: false,
      pinned: false,
      version: 1,
    },
    [FOLDER_FRONTEND]: {
      id: FOLDER_FRONTEND,
      parent_id: FOLDER_LAUNCH,
      name: "Frontend & DAG",
      color: "#2563EB",
      icon: "layout-grid",
      description: "",
      sort_mode: "manual",
      sort_key: "a1",
      archived: false,
      hidden_from_next: false,
      pinned: false,
      version: 1,
    },
    [FOLDER_STRIPE]: {
      id: FOLDER_STRIPE,
      parent_id: "",
      name: "Stripe Checkout SDK",
      color: "#525866",
      icon: "credit-card",
      description: "",
      sort_mode: "manual",
      sort_key: "a1",
      archived: false,
      hidden_from_next: false,
      pinned: false,
      version: 1,
    },
  },
  next_order: {},
  edges: [
    { before_id: "t-sse", after_id: "t-smoke" },
    { before_id: "t-smoke", after_id: "t-notes" },
  ],
  tasks: {
    "t-pg": {
      id: "t-pg",
      folder_id: FOLDER_BACKEND,
      title: "Verify PostgreSQL migration 000021 rollback",
      description: "",
      sort_key: "a0",
      status: "done",
      priority: "",
      estimate_min: 45,
      scheduled_date: TODAY,
      scheduled_start_min: 570,
      scheduled_duration_min: 45,
      start_date: "",
      due_from: "",
      due: TODAY,
      paused: false,
      archived: false,
      number: 1,
      created_at: Date.parse("2026-12-28T08:00:00Z"),
      completed_at: Date.parse("2026-12-29T08:30:00Z"),
      version: 2,
    },
    "t-sse": {
      id: "t-sse",
      folder_id: FOLDER_BACKEND,
      title: "Finalize SSE reconnect backoff & 410 resync",
      description: "",
      sort_key: "a1",
      status: "open",
      priority: "high",
      estimate_min: 90,
      scheduled_date: TODAY,
      scheduled_start_min: 630,
      scheduled_duration_min: 90,
      start_date: "",
      due_from: "",
      due: `${TODAY}T18:00`,
      paused: false,
      archived: false,
      number: 2,
      created_at: Date.parse("2026-12-28T09:00:00Z"),
      version: 1,
    },
    "t-smoke": {
      id: "t-smoke",
      folder_id: FOLDER_BACKEND,
      title: "Run staging smoke suite & cut v1.0.0-rc1",
      description: "",
      sort_key: "a2",
      status: "open",
      priority: "",
      estimate_min: 60,
      scheduled_date: TODAY,
      scheduled_start_min: 960,
      scheduled_duration_min: 60,
      start_date: "",
      due_from: "",
      due: `${TODAY}T18:00`,
      paused: false,
      archived: false,
      number: 3,
      created_at: Date.parse("2026-12-28T09:30:00Z"),
      version: 1,
    },
    "t-notes": {
      id: "t-notes",
      folder_id: FOLDER_BACKEND,
      title: "Publish v1.0 release notes & MCP guide",
      description: "",
      sort_key: "a3",
      status: "open",
      priority: "",
      estimate_min: 45,
      start_date: "",
      due_from: "",
      due: DAY2,
      paused: false,
      archived: false,
      number: 4,
      created_at: Date.parse("2026-12-28T10:00:00Z"),
      version: 1,
    },
    "t-stripe": {
      id: "t-stripe",
      folder_id: FOLDER_STRIPE,
      title: "Review Stripe webhook idempotency PR #412",
      description: "",
      sort_key: "a4",
      status: "open",
      priority: "",
      estimate_min: 30,
      scheduled_date: TODAY,
      scheduled_start_min: 780,
      scheduled_duration_min: 30,
      start_date: "",
      due_from: "",
      due: `${TODAY}T17:00`,
      paused: false,
      archived: false,
      number: 5,
      created_at: Date.parse("2026-12-28T10:30:00Z"),
      version: 1,
    },
    "t-elk": {
      id: "t-elk",
      folder_id: FOLDER_FRONTEND,
      title: "Benchmark ELK worker layout with 200+ nodes",
      description: "",
      sort_key: "a5",
      status: "open",
      priority: "",
      estimate_min: 60,
      scheduled_date: TODAY,
      scheduled_start_min: 810,
      scheduled_duration_min: 60,
      start_date: "",
      due_from: "",
      due: TODAY,
      paused: false,
      archived: false,
      number: 6,
      created_at: Date.parse("2026-12-28T11:00:00Z"),
      version: 1,
    },
    "t-inbox": {
      id: "t-inbox",
      folder_id: "",
      title: "Renew municipal bike parking permit",
      description: "",
      sort_key: "a6",
      status: "open",
      priority: "",
      estimate_min: 15,
      start_date: "",
      due_from: "",
      due: TOMORROW,
      paused: false,
      archived: false,
      number: 7,
      created_at: Date.parse("2026-12-28T11:30:00Z"),
      version: 1,
    },
  },
};

const FRAMES = [
  {
    code: "C01",
    pencilId: "s6VGkx",
    route: "/next",
    viewport: { width: 1440, height: 900 },
    waitFor: ".sched-grid",
  },
  {
    code: "C02",
    pencilId: "NGPh7",
    route: "/next",
    viewport: { width: 1440, height: 900 },
    waitFor: ".sched-grid",
    accent: "nordic",
    scheme: "light",
  },
  {
    code: "C02b",
    pencilId: "c0kPV",
    route: "/next",
    viewport: { width: 1440, height: 900 },
    waitFor: ".sched-grid",
    accent: "graphite",
    scheme: "dark",
  },
  {
    code: "C05b",
    pencilId: "e5qnP9",
    route: `/folders/${FOLDER_LAUNCH}?view=split`,
    viewport: { width: 1440, height: 900 },
    waitFor: ".split-list",
  },
  {
    code: "C06",
    pencilId: "CPPHe",
    route: "/calendar",
    viewport: { width: 1440, height: 900 },
    waitFor: ".cal-workweek-shell",
    beforeShot: async (page) => {
      await page.click('.seg button:has-text("Week")');
    },
  },
  {
    code: "C07",
    pencilId: "GLosb",
    route: "/history",
    viewport: { width: 1440, height: 900 },
    waitFor: ".main-head",
  },
  {
    code: "C09",
    pencilId: "JXnQc",
    route: "/workspace/settings",
    viewport: { width: 1440, height: 900 },
    waitFor: ".ws-settings-nav",
  },
  {
    code: "C18",
    pencilId: "JyHEx",
    route: "/today",
    viewport: { width: 1440, height: 900 },
    waitFor: ".main-head",
  },
  {
    code: "A01",
    pencilId: "W5OfFO",
    route: "/login",
    viewport: { width: 1440, height: 900 },
    waitFor: ".auth-card",
    unauthenticated: true,
  },
  {
    code: "M01",
    pencilId: "p4mPJ3",
    route: "/next",
    viewport: { width: 390, height: 844 },
    waitFor: ".tabbar",
  },
];

const UI10_FRAMES = [
  {
    code: "C01",
    pencilId: "s6VGkx",
    route: "/today",
    viewport: { width: 1440, height: 900 },
    waitFor: ".sched-grid",
  },
  {
    code: "C10",
    pencilId: "bB7Y1",
    route: "/today?task=t-sse",
    viewport: { width: 1440, height: 900 },
    waitFor: ".defer-menu",
    beforeShot: async (page) => {
      await page.waitForSelector('button:has-text("Defer")');
      await page.click('button:has-text("Defer")');
    },
  },
  {
    code: "C12",
    pencilId: "JjIot",
    route: "/today",
    viewport: { width: 1440, height: 900 },
    waitFor: ".quick-add-modal",
    beforeShot: async (page) => {
      await page.waitForSelector('button[aria-label="New task"]');
      await page.click('button[aria-label="New task"]');
      await page.fill(
        'input[aria-label="Task title"]',
        "Profile ELK worker memory spikes tomorrow 3pm-4pm !high @Frontend",
      );
    },
  },
  {
    code: "C13a",
    pencilId: "s8NgSJ",
    route: "/today",
    viewport: { width: 1440, height: 900 },
    waitFor: 'button[role="menuitem"]:has-text("Save as template")',
    beforeShot: async (page) => {
      await page.waitForSelector('button[aria-label="Folder actions for TaskFlow v1.0"]');
      await page.click('button[aria-label="Folder actions for TaskFlow v1.0"]');
    },
  },
  {
    code: "C21b",
    pencilId: "HCNvX",
    route: "/today",
    viewport: { width: 1440, height: 900 },
    waitFor: ".date-repeat-dlg",
    beforeShot: async (page) => {
      await page.waitForSelector('button[aria-label="New task"]');
      await page.click('button[aria-label="New task"]');
      await page.click('button:has-text("Repeat")');
      await page.click('button:has-text("Within period")');
    },
  },
  {
    code: "C24",
    pencilId: "Gg7wd",
    route: "/today?task=t-sse",
    viewport: { width: 1440, height: 900 },
    waitFor: ".main-head",
    beforeShot: async (page) => {
      await page.waitForSelector('button:has-text("More")');
      await page.click('button:has-text("More")');
      await page.click('button[role="menuitem"]:has-text("Skip task")');
    },
  },
  {
    code: "C25",
    pencilId: "m6I0J",
    route: "/today?task=t-sse",
    viewport: { width: 1440, height: 900 },
    waitFor: 'section[aria-label="Blocked"]',
    beforeShot: async (page) => {
      await page.waitForSelector('button:has-text("Defer")');
      await page.click('button:has-text("Defer")');
      await page.click('button[role="menuitem"]:has-text("Custom")');
      await page.click('button[role="radio"]:has-text("Block")');
      await page.fill('textarea[aria-label="Block note"]', "Mentor reviewing PR #412");
      await page.click('button:has-text("Block task")');
    },
  },
  {
    code: "C25b",
    pencilId: "u9KWkz",
    route: "/today?task=t-sse",
    viewport: { width: 1440, height: 900 },
    waitFor: ".custom-defer-pop",
    beforeShot: async (page) => {
      await page.waitForSelector('button:has-text("Defer")');
      await page.click('button:has-text("Defer")');
      await page.click('button[role="menuitem"]:has-text("Custom")');
      await page.click('button[role="radio"]:has-text("Block")');
    },
  },
  {
    code: "C25c",
    pencilId: "Qlzz8",
    route: "/today?task=t-sse",
    viewport: { width: 1440, height: 900 },
    waitFor: ".custom-defer-pop",
    beforeShot: async (page) => {
      await page.waitForSelector('button:has-text("Defer")');
      await page.click('button:has-text("Defer")');
      await page.click('button[role="menuitem"]:has-text("Custom")');
    },
  },
  {
    code: "C26a",
    pencilId: "t3Jp9p",
    route: "/today",
    viewport: { width: 1440, height: 900 },
    waitFor: ".rollover-banner",
    snapshotPatch: (snap) => {
      snap.tasks["t-sse"].scheduled_date = "2026-12-28";
    },
  },
  {
    code: "C26b",
    pencilId: "m2bP5y",
    route: "/today",
    viewport: { width: 1440, height: 900 },
    waitFor: ".rollover-conflict-banner",
    snapshotPatch: (snap) => {
      snap.tasks["t-sse"].scheduled_date = "2026-12-28";
      snap.tasks["t-smoke"].scheduled_date = "2026-12-29";
    },
    beforeShot: async (page) => {
      await page.waitForSelector('button:has-text("Move all to Today")');
      await page.click('button:has-text("Move all to Today")');
    },
  },
  {
    code: "C27a",
    pencilId: "K3Wdxe",
    route: "/calendar",
    viewport: { width: 1440, height: 900 },
    waitFor: ".sched-drag-create-pop",
    beforeShot: async (page) => {
      await page.waitForSelector('.sched-day-col[data-day="2026-12-31"]');
      const box = await page
        .locator('.sched-day-col[data-day="2026-12-31"]')
        .boundingBox();
      if (box) {
        await page.mouse.move(box.x + 40, box.y + 444);
        await page.mouse.down();
        await page.mouse.move(box.x + 40, box.y + 555);
        await page.mouse.up();
      }
    },
  },
  {
    code: "C27b",
    pencilId: "eaHqx",
    route: "/calendar",
    viewport: { width: 1440, height: 900 },
    waitFor: ".cal-week-board",
    beforeShot: async (page) => {
      await page.waitForSelector('button[aria-label="Board"]');
      await page.click('button[aria-label="Board"]');
    },
  },
  {
    code: "T01",
    pencilId: "pMnp5",
    route: "/today",
    viewport: { width: 1440, height: 900 },
    waitFor: ".tpl-save-dlg",
    beforeShot: async (page) => {
      await page.waitForSelector('button[aria-label="Folder actions for TaskFlow v1.0"]');
      await page.click('button[aria-label="Folder actions for TaskFlow v1.0"]');
      await page.click('button[role="menuitem"]:has-text("Save as template")');
    },
  },
  {
    code: "T02",
    pencilId: "bXx5N",
    route: "/today",
    viewport: { width: 1440, height: 900 },
    waitFor: ".tpl-gallery-dlg",
    beforeShot: async (page) => {
      await page.waitForSelector('button[aria-label="New from template…"]');
      await page.click('button[aria-label="New from template…"]');
    },
  },
  {
    code: "T03",
    pencilId: "DNhTm",
    route: "/today",
    viewport: { width: 1440, height: 900 },
    waitFor: ".split-list",
    beforeShot: async (page) => {
      await page.waitForSelector('button[aria-label="New from template…"]');
      await page.click('button[aria-label="New from template…"]');
      await page.click('button:has-text("Create 4 tasks")');
    },
  },
  {
    code: "M04",
    pencilId: "c7lQs",
    route: "/calendar",
    viewport: { width: 390, height: 844 },
    waitFor: ".cal-week-board",
    beforeShot: async (page) => {
      await page.waitForSelector('.seg button:has-text("Week")');
      await page.click('.seg button:has-text("Week")');
      await page.waitForSelector('button[aria-label="Board"]');
      await page.click('button[aria-label="Board"]');
    },
  },
];

const AI_FRAMES = [
  {
    code: "AI01",
    pencilId: "IvELa",
    route: "/workspace/settings?tab=ai",
    viewport: { width: 1440, height: 900 },
    waitFor: ".ws-ai-stack",
    aiConfig: {
      configured: true,
      provider: "deepseek",
      base_url: "https://api.deepseek.com/v1",
      has_api_key: true,
      api_key_hint: "sk-••••7a2f",
      text_model: "deepseek-chat",
      vision_model: "qwen-vl-max",
      detect_dependencies: true,
      suggest_dates_estimates: true,
      context_scope: "current_folder",
      private_network_allowed: false,
    },
  },
  {
    code: "AI02",
    pencilId: "AbMHB",
    route: "/workspace/settings?tab=ai",
    viewport: { width: 1440, height: 900 },
    waitFor: ".ws-ai-warn-box",
    aiConfig: {
      configured: true,
      provider: "ollama",
      base_url: "http://127.0.0.1:11434/v1",
      has_api_key: false,
      api_key_hint: "",
      text_model: "qwen2.5:14b",
      vision_model: "qwen2.5vl:7b",
      detect_dependencies: true,
      suggest_dates_estimates: true,
      context_scope: "current_folder",
      private_network_allowed: false,
    },
  },
  {
    code: "AI03",
    pencilId: "M7kzu",
    route: "/today",
    viewport: { width: 1440, height: 900 },
    waitFor: ".quick-add-modal",
    beforeShot: async (page) => {
      await page.waitForSelector('button[aria-label="New task"]');
      await page.click('button[aria-label="New task"]');
      await page.waitForSelector(".qam-title-input");
      await page.fill(
        ".qam-title-input",
        "Profile ELK worker memory spikes tomorrow 3pm-4pm !high @Frontend",
      );
    },
  },
  {
    code: "AI04",
    pencilId: "WRGJC",
    route: `/folders/${FOLDER_LAUNCH}`,
    viewport: { width: 1440, height: 900 },
    waitFor: ".ws-ai-modal",
    beforeShot: async (page) => {
      await page.waitForSelector('button[aria-label="New task"]');
      await page.click('button[aria-label="New task"]');
      await page.waitForSelector(".ws-qam-ai-btn");
      await page.click(".ws-qam-ai-btn");
      await page.waitForSelector(".ws-ai-textarea");
      await page.fill(
        ".ws-ai-textarea",
        "From today's sync:\n- Finish OAuth PKCE migration before Friday (High, ~45m)\n- Update nginx timeout to 90s after #14 API PR merges\n- Draft release notes once nginx update is verified, then tag v1.3",
      );
    },
  },
  {
    code: "AI05",
    pencilId: "JxCcE",
    route: `/folders/${FOLDER_LAUNCH}`,
    viewport: { width: 1440, height: 900 },
    waitFor: ".ws-ai-modal.preview",
    beforeShot: async (page) => {
      await page.waitForSelector('button[aria-label="New task"]');
      await page.click('button[aria-label="New task"]');
      await page.waitForSelector(".ws-qam-ai-btn");
      await page.click(".ws-qam-ai-btn");
      await page.waitForSelector(".ws-ai-textarea");
      await page.fill(".ws-ai-textarea", "Plan v1.3 release");
      await page.click('.ws-ai-modal button:has-text("Organize")');
      await page.waitForSelector(".ws-ai-plan-row");
      await page.click(
        'button[role="checkbox"][aria-label="Select Tag and push v1.3 release build"]',
      );
    },
  },
  {
    code: "AI06",
    pencilId: "i3zC1",
    route: `/folders/${FOLDER_LAUNCH}`,
    viewport: { width: 1440, height: 900 },
    waitFor: ".ws-ai-toast",
    beforeShot: async (page) => {
      await page.waitForSelector('button[aria-label="New task"]');
      await page.click('button[aria-label="New task"]');
      await page.waitForSelector(".ws-qam-ai-btn");
      await page.click(".ws-qam-ai-btn");
      await page.waitForSelector(".ws-ai-textarea");
      await page.fill(".ws-ai-textarea", "Plan v1.3 release");
      await page.click('.ws-ai-modal button:has-text("Organize")');
      await page.waitForSelector(".ws-ai-plan-row");
      await page.click(
        'button[role="checkbox"][aria-label="Select Tag and push v1.3 release build"]',
      );
      await page.click('.ws-ai-modal button:has-text("Apply 3 tasks")');
    },
  },
];

const ACTIVE_FRAMES =
  SCOPE === "ui-10" ? UI10_FRAMES : SCOPE === "ai-organize" ? AI_FRAMES : FRAMES;

async function attachMocks(
  page,
  unauthenticated = false,
  snapshotPatch,
  aiConfigOverride,
) {
  const boardState = structuredClone(SNAPSHOT);
  if (snapshotPatch) snapshotPatch(boardState);
  let seq = boardState.seq;
  await page.addInitScript(() => {
    window.localStorage.setItem("taskflow:storage-mode", "remote");
    class MockEventSource extends EventTarget {
      constructor(url) {
        super();
        this.url = url;
        this.readyState = 1;
        setTimeout(() => {
          const ev = new Event("open");
          this.dispatchEvent(ev);
          if (typeof this.onopen === "function") this.onopen(ev);
        }, 0);
      }
      close() {
        this.readyState = 2;
      }
    }
    window.EventSource = MockEventSource;
  });
  await page.clock.setFixedTime(new Date(FIXED_NOW));
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === "/api/auth/browser/session") {
        if (unauthenticated) {
          await route.fulfill({ status: 401, json: { error: { code: "UNAUTHORIZED" } } });
          return;
        }
        await route.fulfill({
          json: {
            csrf_token: "C".repeat(43),
            expires_at: "2099-01-01T00:00:00Z",
            user: {
              id: "00000000-0000-4000-8000-000000000001",
              email: "alex@taskflow.app",
              display_name: "Alex Rivera",
              created_at: "2026-01-01T00:00:00Z",
            },
          },
        });
        return;
      }
      if (p === "/api/v1/snapshot") {
        await route.fulfill({ json: boardState });
        return;
      }
      if (p === "/api/v1/templates") {
        await route.fulfill({ json: { templates: [] } });
        return;
      }
      if (p === "/api/v1/mutations") {
        const body = route.request().postDataJSON();
        const before = structuredClone(boardState);
        for (const op of body.ops || []) {
          if (op.type === "create_folder") {
            boardState.folders[op.folder.id] = {
              parent_id: "",
              color: "",
              icon: "",
              description: "",
              sort_mode: "manual",
              sort_key: "a9",
              archived: false,
              hidden_from_next: false,
              pinned: false,
              version: 1,
              ...op.folder,
            };
          } else if (op.type === "create_task" || op.type === "update_task") {
            const prev = boardState.tasks[op.task.id];
            boardState.tasks[op.task.id] = {
              folder_id: "",
              description: "",
              sort_key: "a9",
              status: "open",
              start_date: "",
              due_from: "",
              due: "",
              paused: false,
              archived: false,
              number: Object.keys(boardState.tasks).length + 1,
              created_at: Date.now(),
              ...prev,
              ...op.task,
              version: (prev?.version ?? 0) + 1,
            };
          } else if (op.type === "add_dependency") {
            boardState.edges.push(op.edge);
          }
        }
        seq += 1;
        boardState.seq = seq;
        await route.fulfill({
          json: {
            id: body.id,
            seq,
            actor: "You",
            created_at: Date.now(),
            undo_of_seq: 0,
            effects: { before, after: structuredClone(boardState) },
          },
        });
        return;
      }
      if (p === "/api/v1/changes") {
        await route.fulfill({
          json: { seq: SNAPSHOT.seq, latest_seq: SNAPSHOT.seq, batches: [], has_more: false },
        });
        return;
      }
      if (p === "/api/v1/history") {
        await route.fulfill({ json: { batches: [] } });
        return;
      }
      if (p === "/api/v1/ai/config") {
        await route.fulfill({
          json: aiConfigOverride ?? {
            configured: true,
            provider: "deepseek",
            base_url: "https://api.deepseek.com/v1",
            has_api_key: true,
            api_key_hint: "sk-••••7a2f",
            text_model: "deepseek-chat",
            vision_model: "qwen-vl-max",
            detect_dependencies: true,
            suggest_dates_estimates: true,
            context_scope: "current_folder",
            private_network_allowed: false,
          },
        });
        return;
      }
      if (p === "/api/v1/ai/config/test") {
        await route.fulfill({ json: { ok: true, latency_ms: 142 } });
        return;
      }
      if (p === "/api/v1/ai/organize") {
        await route.fulfill({
          json: {
            folders: [],
            warnings: [],
            tasks: [
              {
                ref: "t1",
                title: "Finish OAuth PKCE migration",
                folder: "/Release v1.3",
                priority: "high",
                due: "2026-01-02",
                estimate_min: 45,
              },
              {
                ref: "t2",
                title: "Update nginx timeout to 90s for AI route",
                folder: "/Release v1.3",
                priority: "medium",
                due: "2026-01-02",
                estimate_min: 20,
                after: ["#14 API PR"],
              },
              {
                ref: "t3",
                title: "Draft v1.3 release notes",
                folder: "/Release v1.3",
                priority: "medium",
                due: "2026-01-03",
                estimate_min: 30,
                after: ["t2"],
              },
              {
                ref: "t4",
                title: "Tag and push v1.3 release build",
                folder: "/Release v1.3",
                priority: "low",
                due: "2026-01-05",
                estimate_min: 15,
                after: ["t3"],
              },
            ],
          },
        });
        return;
      }
      if (p === "/api/v1/ai/organize/apply") {
        const body = route.request().postDataJSON();
        seq += 1;
        boardState.seq = seq;
        await route.fulfill({
          json: {
            seq,
            created_tasks: (body?.tasks ?? []).length,
            created_folders: (body?.folders ?? []).length,
            created_edges: 2,
          },
        });
        return;
      }
      if (p === "/api/v1/sync") {
        await route.abort().catch(() => {});
        return;
      }
      await route.fulfill({ status: 200, json: {} });
    },
  );
}

const browser = await chromium.launch({ headless: true });
const results = [];

try {
  for (const frame of ACTIVE_FRAMES) {
    const pencilPath = path.join(PENCIL_DIR, `${frame.pencilId}.png`);
    const hasPencil = fs.existsSync(pencilPath);

    const context = await browser.newContext({
      viewport: frame.viewport,
      deviceScaleFactor: 1,
      timezoneId: "Europe/Amsterdam",
      locale: "en-US",
      reducedMotion: "reduce",
      bypassCSP: true,
    });
    const page = await context.newPage();
    await attachMocks(
      page,
      Boolean(frame.unauthenticated),
      frame.snapshotPatch,
      frame.aiConfig,
    );
    await page.goto(`${BASE_URL}${frame.route}`, { waitUntil: "networkidle" });
    if (frame.beforeShot) await frame.beforeShot(page);
    await page.waitForSelector(frame.waitFor, { timeout: 10000 });
    await page.addStyleTag({
      content:
        "*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; }",
    });
    if (frame.accent || frame.scheme) {
      await page.evaluate(
        ({ accent, scheme }) => {
          if (accent) document.documentElement.dataset.accent = accent;
          if (scheme) document.documentElement.dataset.scheme = scheme;
        },
        { accent: frame.accent, scheme: frame.scheme },
      );
    }
    await page.evaluate(async () => {
      await document.fonts.ready;
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(150);

    const actualPath = path.join(OUT_DIR, `actual-${frame.code}.png`);
    await page.screenshot({ path: actualPath });
    await context.close();

    if (!hasPencil) {
      results.push({
        code: frame.code,
        pencilId: frame.pencilId,
        dimensionsMatch: false,
        actualPath,
        error: `Missing Pencil export: ${pencilPath}`,
      });
      continue;
    }

    const pencilPng = PNG.sync.read(fs.readFileSync(pencilPath));
    const actualPng = PNG.sync.read(fs.readFileSync(actualPath));
    const dimensionsMatch =
      pencilPng.width === actualPng.width && pencilPng.height === actualPng.height;

    if (!dimensionsMatch) {
      results.push({
        code: frame.code,
        pencilId: frame.pencilId,
        dimensionsMatch: false,
        pencilDims: `${pencilPng.width}x${pencilPng.height}`,
        actualDims: `${actualPng.width}x${actualPng.height}`,
      });
      continue;
    }

    const diff = new PNG({ width: pencilPng.width, height: pencilPng.height });
    const diffPixels = pixelmatch(
      pencilPng.data,
      actualPng.data,
      diff.data,
      pencilPng.width,
      pencilPng.height,
      { threshold: 0.1, includeAA: false },
    );
    const totalPixels = pencilPng.width * pencilPng.height;
    const diffRatio = Number(((diffPixels / totalPixels) * 100).toFixed(2));
    const diffPath = path.join(OUT_DIR, `diff-${frame.code}.png`);
    fs.writeFileSync(diffPath, PNG.sync.write(diff));

    results.push({
      code: frame.code,
      pencilId: frame.pencilId,
      dimensionsMatch: true,
      dimensions: `${pencilPng.width}x${pencilPng.height}`,
      diffPixels,
      diffRatioPct: diffRatio,
      diffPath,
      actualPath,
    });
  }
} finally {
  await browser.close();
}

fs.writeFileSync(
  path.join(OUT_DIR, "report.json"),
  JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2),
);

const lines = [
  "# Pixelmatch 1:1 Audit Report (Playwright vs Pencil 1x)",
  "",
  "| Frame | Pencil ID | Size | Match | Diff Pixels | Diff % |",
  "|---|---|---|---|---:|---:|",
  ...results.map((r) =>
    r.dimensionsMatch
      ? `| ${r.code} | \`${r.pencilId}\` | ${r.dimensions} | ✅ | ${r.diffPixels.toLocaleString()} | ${r.diffRatioPct}% |`
      : `| ${r.code} | \`${r.pencilId}\` | ${r.pencilDims ?? "?"} vs ${r.actualDims ?? "?"} | ❌ | - | - |`,
  ),
];
const md = lines.join("\n") + "\n";
fs.writeFileSync(path.join(OUT_DIR, "report.md"), md);
console.log(md);
