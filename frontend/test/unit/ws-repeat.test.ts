import { describe, expect, it } from "vitest";
import repeatFixture from "../../../fixtures/repeat.json";
import {
  advanceWithinPeriod,
  computePeriodWindow,
  describeRepeatRule,
  formatWindowRange,
  isWithinPeriodOverdue,
  nextPeriodWindows,
  type RepeatPeriodUnit,
  type WeekStart,
} from "../../src/workspace/repeat";

describe("within_period flexible recurrence", () => {
  it("computes Mon–Sun and Sun–Sat weekly windows across year boundary", () => {
    const monWin = computePeriodWindow("2025-12-31", "week", "monday");
    expect(monWin).toEqual({
      window_start: "2025-12-29",
      window_end: "2026-01-04",
    });
    expect(formatWindowRange(monWin)).toBe("Dec 29 – Jan 4");

    const sunWin = computePeriodWindow("2025-12-31", "week", "sunday");
    expect(sunWin).toEqual({
      window_start: "2025-12-28",
      window_end: "2026-01-03",
    });
  });

  it("computes month and quarter windows accurately (including leap year)", () => {
    expect(computePeriodWindow("2024-02-14", "month")).toEqual({
      window_start: "2024-02-01",
      window_end: "2024-02-29",
    });
    expect(computePeriodWindow("2026-05-10", "quarter")).toEqual({
      window_start: "2026-04-01",
      window_end: "2026-06-30",
    });
  });

  it("previews current and next 2 weekly windows", () => {
    const cur = computePeriodWindow("2025-12-31", "week", "monday");
    const next2 = nextPeriodWindows(cur, "week", "monday", 2);
    expect(next2).toEqual([
      { window_start: "2026-01-05", window_end: "2026-01-11" },
      { window_start: "2026-01-12", window_end: "2026-01-18" },
    ]);
  });

  it("never marks overdue mid-period and advances to next window on target completion", () => {
    // Wednesday inside Dec 29 – Jan 4 window
    expect(isWithinPeriodOverdue("2026-01-04", "2025-12-31")).toBe(false);
    expect(isWithinPeriodOverdue("2026-01-04", "2026-01-04")).toBe(false);
    expect(isWithinPeriodOverdue("2026-01-04", "2026-01-05")).toBe(true);

    const single = advanceWithinPeriod(
      { kind: "within_period", period: "week", target_count: 1, progress: 0 },
      "2026-01-01",
      "monday",
    );
    expect(single).toMatchObject({
      due: "2026-01-11",
      progress: 0,
      advancedPeriod: true,
    });
  });

  it("tracks multi-target progress within the same window before advancing", () => {
    const step1 = advanceWithinPeriod(
      { kind: "within_period", period: "week", target_count: 3, progress: 0 },
      "2025-12-30",
      "monday",
    );
    expect(step1).toMatchObject({
      due: "2026-01-04",
      progress: 1,
      advancedPeriod: false,
    });

    const step2 = advanceWithinPeriod(
      { kind: "within_period", period: "week", target_count: 3, progress: 1 },
      "2025-12-31",
      "monday",
    );
    expect(step2).toMatchObject({
      due: "2026-01-04",
      progress: 2,
      advancedPeriod: false,
    });

    const step3 = advanceWithinPeriod(
      { kind: "within_period", period: "week", target_count: 3, progress: 2 },
      "2026-01-02",
      "monday",
    );
    expect(step3).toMatchObject({
      due: "2026-01-11",
      progress: 0,
      advancedPeriod: true,
    });
  });

  it("formats human-readable labels for repeat rules", () => {
    expect(
      describeRepeatRule(
        { kind: "within_period", period: "week", target_count: 1 },
        "monday",
      ),
    ).toBe("Within week (Mon – Sun) · 1 time");
    expect(
      describeRepeatRule({
        kind: "within_period",
        period: "month",
        target_count: 3,
      }),
    ).toBe("Within month · 3 times");
  });

  it("matches every shared Go/TS contract case in fixtures/repeat.json", () => {
    for (const tc of repeatFixture.within_period) {
      const period = tc.period as RepeatPeriodUnit;
      const weekStart = tc.week_start as WeekStart;
      const cur = computePeriodWindow(tc.date, period, weekStart);
      expect(cur).toEqual({
        window_start: tc.window_start,
        window_end: tc.window_end,
      });
      const next = nextPeriodWindows(cur, period, weekStart, tc.next_windows.length);
      expect(next).toEqual(tc.next_windows);
      const advanced = advanceWithinPeriod(
        {
          kind: "within_period",
          period,
          target_count: tc.target_count,
          progress: tc.progress,
        },
        tc.date,
        weekStart,
      );
      expect({ due: advanced.due, progress: advanced.progress }).toEqual(
        tc.after_completion,
      );
    }
  });
});
