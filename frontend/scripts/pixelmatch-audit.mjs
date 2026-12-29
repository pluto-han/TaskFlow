/* global document, window, EventTarget, Event, setTimeout */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

const require = createRequire(import.meta.url);
const { chromium } = require("@playwright/test");

const PENCIL_DIR =
  process.env.PENCIL_EXPORT_DIR ||
  "/home/pluto/.t3/userdata/providers/antigravity/ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/antigravity-acp/brain/8200abf5-b794-4aa7-8c80-551c7538ea53/pencil-1x";
const OUT_DIR =
  process.env.AUDIT_OUT_DIR ||
  "/home/pluto/.t3/userdata/providers/antigravity/ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/antigravity-acp/brain/8200abf5-b794-4aa7-8c80-551c7538ea53/pixelmatch-audit";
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
    route: "/done",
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
    route: "/inbox",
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

async function attachMocks(page, unauthenticated = false) {
  await page.addInitScript(() => {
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
        await route.fulfill({ json: SNAPSHOT });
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
  for (const frame of FRAMES) {
    const pencilPath = path.join(PENCIL_DIR, `${frame.pencilId}.png`);
    if (!fs.existsSync(pencilPath)) {
      results.push({ ...frame, error: `Missing Pencil export: ${pencilPath}` });
      continue;
    }

    const context = await browser.newContext({
      viewport: frame.viewport,
      deviceScaleFactor: 1,
      timezoneId: "Europe/Amsterdam",
      locale: "en-US",
      reducedMotion: "reduce",
      bypassCSP: true,
    });
    const page = await context.newPage();
    await attachMocks(page, Boolean(frame.unauthenticated));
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
