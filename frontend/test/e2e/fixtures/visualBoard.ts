import type { Page } from "@playwright/test";

export const VISUAL_FIXED_NOW = "2026-12-29T11:20:00+01:00";
export const VISUAL_TODAY = "2026-12-29";
export const VISUAL_TOMORROW = "2026-12-30";
export const VISUAL_DAY2 = "2026-12-31";
export const VISUAL_DAY3 = "2027-01-01";

export const VISUAL_FOLDER_IDS = {
  launch: "11111111-1111-4111-8111-111111111101",
  engineering: "11111111-1111-4111-8111-111111111102",
  subQa: "11111111-1111-4111-8111-111111111103",
};

export const VISUAL_TASK_IDS = {
  doneMorning: "22222222-2222-4222-8222-222222222201",
  overlap1: "22222222-2222-4222-8222-222222222202",
  overlap2: "22222222-2222-4222-8222-222222222203",
  overlap3: "22222222-2222-4222-8222-222222222204",
  upstream: "22222222-2222-4222-8222-222222222205",
  downstream: "22222222-2222-4222-8222-222222222206",
  tomorrow: "22222222-2222-4222-8222-222222222207",
  backlog1: "22222222-2222-4222-8222-222222222208",
  inbox1: "22222222-2222-4222-8222-222222222209",
};

export const visualSnapshot = {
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
    [VISUAL_FOLDER_IDS.launch]: {
      id: VISUAL_FOLDER_IDS.launch,
      parent_id: "",
      name: "Product Launch",
      color: "#1B7A52",
      icon: "rocket",
      description: "Q3 release milestones",
      sort_mode: "manual",
      sort_key: "a0",
      archived: false,
      hidden_from_next: false,
      pinned: true,
      version: 1,
    },
    [VISUAL_FOLDER_IDS.subQa]: {
      id: VISUAL_FOLDER_IDS.subQa,
      parent_id: VISUAL_FOLDER_IDS.launch,
      name: "QA Sign-off",
      color: "#1B7A52",
      icon: "check-circle",
      description: "",
      sort_mode: "manual",
      sort_key: "a0",
      archived: false,
      hidden_from_next: false,
      pinned: false,
      version: 1,
    },
    [VISUAL_FOLDER_IDS.engineering]: {
      id: VISUAL_FOLDER_IDS.engineering,
      parent_id: "",
      name: "Engineering",
      color: "#2563EB",
      icon: "code",
      description: "Core infrastructure",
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
    {
      before_id: VISUAL_TASK_IDS.upstream,
      after_id: VISUAL_TASK_IDS.downstream,
    },
  ],
  tasks: {
    [VISUAL_TASK_IDS.doneMorning]: {
      id: VISUAL_TASK_IDS.doneMorning,
      folder_id: VISUAL_FOLDER_IDS.launch,
      title: "Morning release triage",
      description: "",
      sort_key: "a0",
      status: "done",
      priority: "",
      estimate_min: 45,
      scheduled_date: VISUAL_TODAY,
      scheduled_start_min: 540,
      scheduled_duration_min: 45,
      start_date: "",
      due_from: "",
      due: VISUAL_TODAY,
      paused: false,
      archived: false,
      number: 1,
      created_at: Date.parse("2026-12-28T08:00:00Z"),
      completed_at: Date.parse("2026-12-29T08:45:00Z"),
      version: 2,
    },
    [VISUAL_TASK_IDS.overlap1]: {
      id: VISUAL_TASK_IDS.overlap1,
      folder_id: VISUAL_FOLDER_IDS.launch,
      title: "Finalize Q3 roadmap brief",
      description: "Align launch scope with design and infra.",
      sort_key: "a1",
      status: "open",
      priority: "high",
      estimate_min: 90,
      scheduled_date: VISUAL_TODAY,
      scheduled_start_min: 600,
      scheduled_duration_min: 90,
      start_date: "",
      due_from: "",
      due: VISUAL_TODAY,
      paused: false,
      archived: false,
      number: 2,
      created_at: Date.parse("2026-12-28T09:00:00Z"),
      version: 1,
    },
    [VISUAL_TASK_IDS.overlap2]: {
      id: VISUAL_TASK_IDS.overlap2,
      folder_id: VISUAL_FOLDER_IDS.engineering,
      title: "API rate-limit sync",
      description: "",
      sort_key: "a2",
      status: "open",
      priority: "",
      estimate_min: 45,
      scheduled_date: VISUAL_TODAY,
      scheduled_start_min: 615,
      scheduled_duration_min: 45,
      start_date: "",
      due_from: "",
      due: VISUAL_TODAY,
      paused: false,
      archived: false,
      number: 3,
      created_at: Date.parse("2026-12-28T09:15:00Z"),
      version: 1,
    },
    [VISUAL_TASK_IDS.overlap3]: {
      id: VISUAL_TASK_IDS.overlap3,
      folder_id: VISUAL_FOLDER_IDS.launch,
      title: "Design QA walkthrough",
      description: "",
      sort_key: "a3",
      status: "open",
      priority: "medium",
      estimate_min: 75,
      scheduled_date: VISUAL_TODAY,
      scheduled_start_min: 630,
      scheduled_duration_min: 75,
      start_date: "",
      due_from: "",
      due: VISUAL_TODAY,
      paused: false,
      archived: false,
      number: 4,
      created_at: Date.parse("2026-12-28T09:30:00Z"),
      version: 1,
    },
    [VISUAL_TASK_IDS.upstream]: {
      id: VISUAL_TASK_IDS.upstream,
      folder_id: VISUAL_FOLDER_IDS.engineering,
      title: "Sign off database migration",
      description: "",
      sort_key: "a4",
      status: "open",
      priority: "high",
      estimate_min: 60,
      scheduled_date: VISUAL_TODAY,
      scheduled_start_min: 900,
      scheduled_duration_min: 60,
      start_date: "",
      due_from: "",
      due: VISUAL_TODAY,
      paused: false,
      archived: false,
      number: 5,
      created_at: Date.parse("2026-12-28T10:00:00Z"),
      version: 1,
    },
    [VISUAL_TASK_IDS.downstream]: {
      id: VISUAL_TASK_IDS.downstream,
      folder_id: VISUAL_FOLDER_IDS.engineering,
      title: "Deploy staging cluster",
      description: "",
      sort_key: "a5",
      status: "open",
      priority: "",
      estimate_min: 90,
      scheduled_date: VISUAL_TODAY,
      scheduled_start_min: 810,
      scheduled_duration_min: 90,
      start_date: "",
      due_from: "",
      due: VISUAL_TODAY,
      paused: false,
      archived: false,
      number: 6,
      created_at: Date.parse("2026-12-28T10:30:00Z"),
      version: 1,
    },
    [VISUAL_TASK_IDS.tomorrow]: {
      id: VISUAL_TASK_IDS.tomorrow,
      folder_id: VISUAL_FOLDER_IDS.launch,
      title: "Customer beta onboarding",
      description: "",
      sort_key: "a6",
      status: "open",
      priority: "",
      estimate_min: 90,
      scheduled_date: VISUAL_TOMORROW,
      scheduled_start_min: 600,
      scheduled_duration_min: 90,
      start_date: "",
      due_from: "",
      due: VISUAL_TOMORROW,
      paused: false,
      archived: false,
      number: 7,
      created_at: Date.parse("2026-12-28T11:00:00Z"),
      version: 1,
    },
    [VISUAL_TASK_IDS.backlog1]: {
      id: VISUAL_TASK_IDS.backlog1,
      folder_id: VISUAL_FOLDER_IDS.subQa,
      title: "Draft changelog notes",
      description: "",
      sort_key: "a7",
      status: "open",
      priority: "low",
      estimate_min: 45,
      start_date: "",
      due_from: "",
      due: VISUAL_DAY3,
      paused: false,
      archived: false,
      number: 8,
      created_at: Date.parse("2026-12-28T11:30:00Z"),
      version: 1,
    },
    [VISUAL_TASK_IDS.inbox1]: {
      id: VISUAL_TASK_IDS.inbox1,
      folder_id: "",
      title: "Triage incoming beta feedback",
      description: "",
      sort_key: "a8",
      status: "open",
      priority: "",
      estimate_min: 30,
      start_date: "",
      due_from: "",
      due: VISUAL_DAY2,
      paused: false,
      archived: false,
      number: 9,
      created_at: Date.parse("2026-12-28T12:00:00Z"),
      version: 1,
    },
  },
};

const DISABLE_ANIMATIONS_CSS = `
  *, *::before, *::after {
    transition: none !important;
    animation: none !important;
    caret-color: transparent !important;
  }
`;

/**
 * Installs deterministic clock, mocks all workspace/auth APIs with read-only
 * fixtures, disables animations, and waits for self-hosted fonts to be ready.
 */
export async function setupVisualHarness(page: Page) {
  await page.clock.setFixedTime(new Date(VISUAL_FIXED_NOW));
  await page.addInitScript(() => {
    window.localStorage.clear();
    class MockEventSource extends EventTarget {
      url: string;
      readyState = 1;
      onopen: ((ev: Event) => void) | null = null;
      constructor(url: string | URL) {
        super();
        this.url = String(url);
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
    (window as unknown as { EventSource: typeof MockEventSource }).EventSource =
      MockEventSource;
  });

  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      const path = new URL(route.request().url()).pathname;

      if (path === "/api/auth/browser/session") {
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

      if (path === "/api/v1/snapshot") {
        await route.fulfill({ json: visualSnapshot });
        return;
      }

      if (path === "/api/v1/changes") {
        await route.fulfill({
          json: {
            seq: visualSnapshot.seq,
            latest_seq: visualSnapshot.seq,
            batches: [],
            has_more: false,
          },
        });
        return;
      }

      if (path === "/api/v1/history") {
        await route.fulfill({ json: { batches: [] } });
        return;
      }

      if (path === "/api/v1/sync") {
        await route.abort().catch(() => {});
        return;
      }

      await route.fulfill({ status: 200, json: {} });
    },
  );
}

export async function stabilizeVisualPage(page: Page) {
  await page.addStyleTag({ content: DISABLE_ANIMATIONS_CSS });
  await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo(0, 0);
  });
}
