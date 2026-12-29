import { expect, test } from "@playwright/test";
import {
  setupVisualHarness,
  stabilizeVisualPage,
  VISUAL_FOLDER_IDS,
  VISUAL_TASK_IDS,
} from "./fixtures/visualBoard";

test.use({
  deviceScaleFactor: 1,
  timezoneId: "Europe/Amsterdam",
  locale: "en-US",
});

test.describe("UI-07 Deterministic Geometry, Tokens, A11y & Responsive Verification", () => {
  test("1440×900 C01 Next + Schedule geometry, 74px/hr grid, 3-column overlap & self-hosted fonts", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setupVisualHarness(page);
    await page.goto("/next");
    await page.waitForSelector(".sched-grid");
    await stabilizeVisualPage(page);

    // Self-hosted fonts loaded
    const loadedFonts = await page.evaluate(() =>
      Array.from(document.fonts)
        .filter((f) => f.status === "loaded")
        .map((f) => f.family.replace(/['"]/g, "")),
    );
    expect(loadedFonts).toContain("Inter Variable");

    // Fixed panel dimensions within <= 1px tolerance
    const dims = await page.evaluate(() => {
      const box = (sel: string) =>
        document.querySelector(sel)?.getBoundingClientRect() ?? null;
      return {
        rail: box(".launch-bar")?.width ?? 0,
        sidebar: box("aside.sidebar")?.width ?? 0,
        mainHead: box(".main-head")?.height ?? 0,
        rightPane: box("aside.detail-pane")?.width ?? 0,
        schedGridH: box(".sched-grid")?.height ?? 0,
        nowLine: box(".sched-now-line"),
        nowBg: getComputedStyle(
          document.querySelector(".sched-now-line")!,
        ).backgroundColor,
      };
    });

    expect(Math.abs(dims.rail - 44)).toBeLessThanOrEqual(1);
    expect(Math.abs(dims.sidebar - 232)).toBeLessThanOrEqual(1);
    expect(Math.abs(dims.mainHead - 52)).toBeLessThanOrEqual(1);
    expect(Math.abs(dims.rightPane - 380)).toBeLessThanOrEqual(1);
    expect(Math.abs(dims.schedGridH - 888)).toBeLessThanOrEqual(1); // 12h * 74px
    expect(dims.nowBg).toBe("rgb(239, 68, 68)"); // #EF4444

    // 3 overlapping blocks share equal widths with ~5px gap
    const overlapBoxes = await page.evaluate(() => {
      const titles = [
        "Finalize Q3 roadmap brief",
        "API rate-limit sync",
        "Design QA walkthrough",
      ];
      return Array.from(document.querySelectorAll(".sched-block"))
        .filter((el) => titles.some((t) => el.textContent?.includes(t)))
        .map((el) => el.getBoundingClientRect())
        .sort((a, b) => a.left - b.left);
    });
    expect(overlapBoxes).toHaveLength(3);
    expect(
      Math.abs(overlapBoxes[0].width - overlapBoxes[1].width),
    ).toBeLessThanOrEqual(1.5);
    expect(
      Math.abs(overlapBoxes[1].width - overlapBoxes[2].width),
    ).toBeLessThanOrEqual(1.5);
    const gap1 = overlapBoxes[1].left - overlapBoxes[0].right;
    const gap2 = overlapBoxes[2].left - overlapBoxes[1].right;
    expect(Math.abs(gap1 - 5)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(gap2 - 5)).toBeLessThanOrEqual(1.5);
  });

  test("1440×900 C05b Split, C06 Calendar Workweek & C09 Settings geometry", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setupVisualHarness(page);

    // C05b Folder Split
    await page.goto(`/folders/${VISUAL_FOLDER_IDS.launch}?view=split`);
    await page.waitForSelector(".split-list");
    await stabilizeVisualPage(page);
    const splitListW = await page.evaluate(
      () => document.querySelector(".split-list")!.getBoundingClientRect().width,
    );
    expect(Math.abs(splitListW - 416)).toBeLessThanOrEqual(1);

    // C06 Calendar 5-Day Workweek + 320px Backlog Drawer
    await page.goto("/calendar");
    await page.click('.seg button:has-text("Week")');
    await page.waitForSelector(".cal-workweek-shell");
    await stabilizeVisualPage(page);
    const calDims = await page.evaluate(() => ({
      days: document.querySelectorAll(".sched-day-col").length,
      backlogW:
        document.querySelector(".cal-backlog")?.getBoundingClientRect().width ??
        0,
    }));
    expect(calDims.days).toBe(5);
    expect(Math.abs(calDims.backlogW - 320)).toBeLessThanOrEqual(1);

    // C09 Settings single-column 232px nav + 52px topbar + <= 760px body (no project tree)
    await page.goto("/workspace/settings");
    await page.waitForSelector(".ws-settings-nav");
    await stabilizeVisualPage(page);
    const setDims = await page.evaluate(() => ({
      hasProjectTree: Boolean(document.querySelector("aside.sidebar")),
      railW:
        document.querySelector(".launch-bar")?.getBoundingClientRect().width ??
        0,
      navW:
        document.querySelector(".ws-settings-nav")?.getBoundingClientRect()
          .width ?? 0,
      navHeadH:
        document.querySelector(".ws-settings-nav-head")?.getBoundingClientRect()
          .height ?? 0,
      topbarH:
        document.querySelector(".ws-settings-topbar")?.getBoundingClientRect()
          .height ?? 0,
      bodyW:
        document.querySelector(".ws-settings-body")?.getBoundingClientRect()
          .width ?? 0,
    }));
    expect(setDims.hasProjectTree).toBe(false);
    expect(Math.abs(setDims.railW - 44)).toBeLessThanOrEqual(1);
    expect(Math.abs(setDims.navW - 232)).toBeLessThanOrEqual(1);
    expect(Math.abs(setDims.navHeadH - 52)).toBeLessThanOrEqual(1);
    expect(Math.abs(setDims.topbarH - 52)).toBeLessThanOrEqual(1);
    expect(setDims.bodyW).toBeLessThanOrEqual(760.5);
  });

  test("1920×1080 C03 Dual Right Panes & 3440×1440 C04 Ultrawide 3-Day Schedule", async ({
    page,
  }) => {
    await setupVisualHarness(page);

    // 1920×1080 C03
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(`/next?task=${VISUAL_TASK_IDS.overlap1}`);
    await page.waitForSelector(".detail-pane");
    await page.waitForSelector(".sched-grid");
    await stabilizeVisualPage(page);
    const dual = await page.evaluate(() => {
      const panes = Array.from(document.querySelectorAll("aside.dual-pane")).map(
        (el) => el.getBoundingClientRect().width,
      );
      return panes;
    });
    expect(dual).toHaveLength(2);
    expect(Math.abs(dual[0] - 380)).toBeLessThanOrEqual(1);
    expect(Math.abs(dual[1] - 380)).toBeLessThanOrEqual(1);

    // 3440×1440 C04
    await page.setViewportSize({ width: 3440, height: 1440 });
    await page.waitForSelector(".sched-root.multi-day");
    await stabilizeVisualPage(page);
    const ultra = await page.evaluate(() => ({
      railW:
        document.querySelector(".launch-bar")?.getBoundingClientRect().width ??
        0,
      panes: Array.from(document.querySelectorAll("aside.dual-pane")).map(
        (el) => el.getBoundingClientRect().width,
      ),
      days: document.querySelectorAll(".sched-day-col").length,
    }));
    expect(Math.abs(ultra.railW - 48)).toBeLessThanOrEqual(1);
    expect(ultra.panes).toHaveLength(2);
    expect(Math.abs(ultra.panes[0] - 440)).toBeLessThanOrEqual(1);
    expect(Math.abs(ultra.panes[1] - 860)).toBeLessThanOrEqual(1);
    expect(ultra.days).toBe(3);
  });

  test("Graphite, Nordic & Graphite Dark computed tokens match design/main.pen", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setupVisualHarness(page);
    await page.goto("/next");
    await page.waitForSelector(".tf-ws");
    await stabilizeVisualPage(page);

    const readTokens = () =>
      page.evaluate(() => {
        const ws = document.querySelector(".tf-ws")!;
        const cs = getComputedStyle(ws);
        return {
          bgCanvas: cs.getPropertyValue("--bg-canvas").trim().toLowerCase(),
          bgSidebar: cs.getPropertyValue("--bg-sidebar").trim().toLowerCase(),
          textPrimary: cs
            .getPropertyValue("--text-primary")
            .trim()
            .toLowerCase(),
          accentPrimary: cs
            .getPropertyValue("--accent-primary")
            .trim()
            .toLowerCase(),
        };
      });

    // Default: Graphite Light
    expect(await readTokens()).toEqual({
      bgCanvas: "#ffffff",
      bgSidebar: "#f6f6f7",
      textPrimary: "#141517",
      accentPrimary: "#1b7a52",
    });

    // Switch to Nordic Paper
    await page.evaluate(() => {
      document.documentElement.dataset.accent = "nordic";
      document.documentElement.dataset.scheme = "light";
    });
    expect(await readTokens()).toEqual({
      bgCanvas: "#faf8f3",
      bgSidebar: "#f2ede4",
      textPrimary: "#1f1b16",
      accentPrimary: "#b84321",
    });

    // Switch to Graphite Dark
    await page.evaluate(() => {
      document.documentElement.dataset.accent = "graphite";
      document.documentElement.dataset.scheme = "dark";
    });
    expect(await readTokens()).toEqual({
      bgCanvas: "#141517",
      bgSidebar: "#101113",
      textPrimary: "#eceef2",
      accentPrimary: "#3fb984",
    });
  });

  test("390×844 Mobile geometry (56px header, 62px tabbar, >=44px touch targets) & keyboard focus ring", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setupVisualHarness(page);
    await page.goto("/next");
    await page.waitForSelector(".tabbar");
    await stabilizeVisualPage(page);

    const mobileDims = await page.evaluate(() => ({
      headerH:
        document.querySelector(".main-head")?.getBoundingClientRect().height ??
        0,
      tabbarH:
        document.querySelector(".tabbar")?.getBoundingClientRect().height ?? 0,
      tabCount: document.querySelectorAll(".tabbar .tab").length,
      overflow:
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
      minTabH: Math.min(
        ...Array.from(document.querySelectorAll(".tabbar .tab")).map(
          (el) => el.getBoundingClientRect().height,
        ),
      ),
      openBtn: document
        .querySelector("button.mobile-open")
        ?.getBoundingClientRect(),
    }));

    expect(Math.abs(mobileDims.headerH - 56)).toBeLessThanOrEqual(1);
    expect(Math.abs(mobileDims.tabbarH - 62)).toBeLessThanOrEqual(1);
    expect(mobileDims.tabCount).toBe(5);
    expect(mobileDims.overflow).toBe(false);
    expect(mobileDims.minTabH).toBeGreaterThanOrEqual(44);
    expect(mobileDims.openBtn?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(mobileDims.openBtn?.height ?? 0).toBeGreaterThanOrEqual(44);

    // Keyboard focus indicator check on desktop
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForSelector(".launch-bar");
    await page.keyboard.press("Tab");
    const focusStyle = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el) return null;
      const cs = getComputedStyle(el);
      return { outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth };
    });
    expect(focusStyle).not.toBeNull();
    expect(focusStyle?.outlineStyle).not.toBe("none");
  });

  test("All 7 responsive breakpoints have zero horizontal overflow on /next", async ({
    page,
  }) => {
    await setupVisualHarness(page);
    await page.goto("/next");
    await page.waitForSelector(".tf-ws");

    const breakpoints = [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1280, height: 800 },
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
      { width: 2560, height: 1440 },
      { width: 3440, height: 1440 },
    ];

    for (const vp of breakpoints) {
      await page.setViewportSize(vp);
      await stabilizeVisualPage(page);
      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      );
      expect(overflow, `horizontal overflow at ${vp.width}×${vp.height}`).toBe(
        false,
      );
    }
  });

  test("Locked Playwright visual regression baselines (C01, C02, C02b, C05b, C06, C07, C09, C18, M01)", async ({
    page,
  }) => {
    await setupVisualHarness(page);

    const shotOpts = { animations: "disabled" as const, maxDiffPixelRatio: 0.01 };

    // C01 Graphite Light
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/next");
    await page.waitForSelector(".sched-grid");
    await stabilizeVisualPage(page);
    await expect(page).toHaveScreenshot("c01-next-graphite.png", shotOpts);

    // C02 Nordic Paper
    await page.evaluate(() => {
      document.documentElement.dataset.accent = "nordic";
      document.documentElement.dataset.scheme = "light";
    });
    await stabilizeVisualPage(page);
    await expect(page).toHaveScreenshot("c02-next-nordic.png", shotOpts);

    // C02b Graphite Dark
    await page.evaluate(() => {
      document.documentElement.dataset.accent = "graphite";
      document.documentElement.dataset.scheme = "dark";
    });
    await stabilizeVisualPage(page);
    await expect(page).toHaveScreenshot("c02b-next-dark.png", shotOpts);

    // Reset to Graphite Light for remaining desktop frames
    await page.evaluate(() => {
      document.documentElement.dataset.accent = "graphite";
      document.documentElement.dataset.scheme = "light";
    });

    // C05b Folder Split
    await page.goto(`/folders/${VISUAL_FOLDER_IDS.launch}?view=split`);
    await page.waitForSelector(".split-list");
    await stabilizeVisualPage(page);
    await expect(page).toHaveScreenshot("c05b-folder-split.png", shotOpts);

    // C06 Calendar Workweek
    await page.goto("/calendar");
    await page.click('.seg button:has-text("Week")');
    await page.waitForSelector(".cal-workweek-shell");
    await stabilizeVisualPage(page);
    await expect(page).toHaveScreenshot("c06-calendar-week.png", shotOpts);

    // C07 Done Logbook
    await page.goto("/done");
    await page.waitForSelector(".done-page");
    await stabilizeVisualPage(page);
    await expect(page).toHaveScreenshot("c07-done-logbook.png", shotOpts);

    // C09 Settings Appearance
    await page.goto("/workspace/settings");
    await page.waitForSelector(".ws-settings-nav");
    await stabilizeVisualPage(page);
    await expect(page).toHaveScreenshot("c09-settings-appearance.png", shotOpts);

    // C18 Inbox
    await page.goto("/inbox");
    await page.waitForSelector(".main-head");
    await stabilizeVisualPage(page);
    await expect(page).toHaveScreenshot("c18-inbox.png", shotOpts);

    // M01 Mobile Next (390×844)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/next");
    await page.waitForSelector(".tabbar");
    await stabilizeVisualPage(page);
    await expect(page).toHaveScreenshot("m01-mobile-next.png", shotOpts);
  });
});
