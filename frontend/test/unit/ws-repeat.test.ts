import { describe, expect, it } from "vitest";
import repeatFixture from "../../../fixtures/repeat.json";
import {
  advanceFixedRepeat,
  advanceWithinPeriod,
  buildCompleteTaskPatch,
  computePeriodWindow,
  daysBetweenIso,
  describeRepeatRule,
  formatWindowRange,
  isWithinPeriodOverdue,
  nextMondayIso,
  nextPeriodWindows,
  previewFixedOccurrences,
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

describe("fixed calendar recurrence (Strategy A)", () => {
  it("clamps monthly 31st cadence to Feb 28 and restores Mar 31", () => {
    const preview = previewFixedOccurrences(
      { kind: "monthly", from: "due" },
      "2026-12-31",
      "2026-12-28",
      4,
    );
    expect(preview).toEqual([
      { iso: "2026-12-31", overdue: false },
      { iso: "2027-01-31" },
      { iso: "2027-02-28" },
      { iso: "2027-03-31" },
    ]);
  });

  it("skips past overdue cycles under Strategy A when from='due'", () => {
    // Weekly Monday task due Dec 15, completed Dec 28 -> skips Dec 22, lands on Dec 29
    expect(
      advanceFixedRepeat(
        { kind: "weekly", from: "due" },
        "2025-12-15",
        "2025-12-28",
      ),
    ).toEqual({ nextDue: "2025-12-29", finished: false });

    // Preview also skips Dec 22 and shows Dec 15 (overdue) -> Dec 29 -> Jan 5
    expect(
      previewFixedOccurrences(
        { kind: "weekly", from: "due" },
        "2025-12-15",
        "2025-12-28",
        3,
      ),
    ).toEqual([
      { iso: "2025-12-15", overdue: true },
      { iso: "2025-12-29" },
      { iso: "2026-01-05" },
    ]);
  });

  it("advances from completion date when from='done' (C28b scenario)", () => {
    expect(
      advanceFixedRepeat(
        { kind: "monthly", from: "done", until: "2027-06-30" },
        "2026-12-23",
        "2026-12-28",
      ),
    ).toEqual({ nextDue: "2027-01-28", finished: false });

    expect(
      previewFixedOccurrences(
        { kind: "monthly", from: "done", until: "2027-06-30" },
        "2026-12-23",
        "2026-12-28",
        3,
      ),
    ).toEqual([
      { iso: "2026-12-23", overdue: true },
      { iso: "2027-01-28" },
      { iso: "2027-02-28" },
    ]);
  });

  it("stops repeating once next occurrence exceeds until date", () => {
    expect(
      advanceFixedRepeat(
        { kind: "monthly", from: "due", until: "2027-01-15" },
        "2026-12-31",
        "2026-12-31",
      ),
    ).toEqual({ nextDue: null, finished: true });

    expect(
      previewFixedOccurrences(
        { kind: "monthly", from: "due", until: "2027-01-31" },
        "2026-12-31",
        "2026-12-28",
        3,
      ),
    ).toEqual([
      { iso: "2026-12-31", overdue: false },
      { iso: "2027-01-31" },
    ]);
  });

  it("skips weekends for weekdays rule and computes quick-date helpers", () => {
    // 2026-12-25 is Friday -> next weekday is Monday 2026-12-28
    expect(
      advanceFixedRepeat(
        { kind: "weekdays", from: "due" },
        "2026-12-25",
        "2026-12-25",
      ),
    ).toEqual({ nextDue: "2026-12-28", finished: false });

    expect(daysBetweenIso("2026-12-23", "2026-12-28")).toBe(5);
    // 2026-12-28 is Monday -> next Monday is 2027-01-04
    expect(nextMondayIso("2026-12-28")).toBe("2027-01-04");
    // 2026-12-27 is Sunday -> next Monday is 2026-12-28
    expect(nextMondayIso("2026-12-27")).toBe("2026-12-28");
  });

  it("buildCompleteTaskPatch advances fixed repeat due date, preserves time, clears scheduled_date, and formats Undo label", () => {
    const baseTask = {
      id: "t1",
      folder_id: "f1",
      title: "Monthly rent & utilities",
      notes: "",
      status: "open" as const,
      due: "2026-12-31T09:00",
      start_date: "",
      scheduled_date: "2026-12-29",
      priority: 0,
      sort_key: "a",
      version: 1,
      repeat: { kind: "monthly" as const, from: "due" as const },
    };
    expect(buildCompleteTaskPatch(baseTask, "2026-12-29")).toEqual({
      patch: {
        due: "2027-01-31T09:00",
        scheduled_date: "",
      },
      label: 'Completed "Monthly rent & utilities" · Next due Jan 31',
    });

    const finishedTask = {
      ...baseTask,
      repeat: {
        kind: "monthly" as const,
        from: "due" as const,
        until: "2027-01-15",
      },
    };
    expect(buildCompleteTaskPatch(finishedTask, "2026-12-31")).toEqual({
      patch: { status: "done" },
      label: 'Completed "Monthly rent & utilities"',
    });
  });
});
