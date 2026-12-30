import { addDaysIso } from "./dag";

export type RepeatPeriodUnit = "week" | "month" | "quarter";
export type WeekStart = "monday" | "sunday";

export type RepeatRule =
  | { kind: "none" }
  | { kind: "daily"; interval?: number }
  | { kind: "weekdays" }
  | { kind: "weekly"; interval?: number }
  | { kind: "biweekly" }
  | { kind: "monthly"; interval?: number }
  | { kind: "end_of_month" }
  | {
      kind: "within_period";
      period: RepeatPeriodUnit;
      target_count: number;
      progress?: number;
      reminder_time?: string; // e.g. "09:00" on last day of period
      from?: "due";
      until?: string;
    };

export interface PeriodWindow {
  window_start: string;
  window_end: string;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function toUtcDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function formatUtcIso(d: Date): string {
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function formatShortDate(iso: string): string {
  const d = toUtcDate(iso);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function formatWindowRange(win: PeriodWindow): string {
  return `${formatShortDate(win.window_start)} – ${formatShortDate(win.window_end)}`;
}

/**
 * Computes the inclusive [window_start, window_end] containing `dateIso` for
 * `week`, `month`, or `quarter`, respecting `weekStart` for weekly periods.
 */
export function computePeriodWindow(
  dateIso: string,
  period: RepeatPeriodUnit,
  weekStart: WeekStart = "monday",
): PeriodWindow {
  const d = toUtcDate(dateIso);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();

  if (period === "week") {
    const dow = d.getUTCDay(); // 0=Sun..6=Sat
    const offset = weekStart === "sunday" ? dow : (dow + 6) % 7;
    const start = addDaysIso(formatUtcIso(d), -offset);
    const end = addDaysIso(start, 6);
    return { window_start: start, window_end: end };
  }

  if (period === "month") {
    const start = new Date(Date.UTC(year, month, 1));
    const end = new Date(Date.UTC(year, month + 1, 0));
    return {
      window_start: formatUtcIso(start),
      window_end: formatUtcIso(end),
    };
  }

  // quarter
  const qStartMonth = Math.floor(month / 3) * 3;
  const start = new Date(Date.UTC(year, qStartMonth, 1));
  const end = new Date(Date.UTC(year, qStartMonth + 3, 0));
  return {
    window_start: formatUtcIso(start),
    window_end: formatUtcIso(end),
  };
}

/**
 * Returns the next `count` consecutive period windows following `current`.
 */
export function nextPeriodWindows(
  current: PeriodWindow,
  period: RepeatPeriodUnit,
  weekStart: WeekStart = "monday",
  count = 2,
): PeriodWindow[] {
  const out: PeriodWindow[] = [];
  let cursor = current;
  for (let i = 0; i < count; i++) {
    const nextDay = addDaysIso(cursor.window_end, 1);
    cursor = computePeriodWindow(nextDay, period, weekStart);
    out.push(cursor);
  }
  return out;
}

/**
 * Advances a `within_period` task upon completion on `completedOnIso`.
 * - If `progress + 1 < target_count`, stays in the current period window with
 *   incremented progress and `due = currentWindow.window_end`.
 * - Once `progress + 1 >= target_count`, advances to the next period window
 *   with `progress = 0` and `due = nextWindow.window_end`.
 */
export function advanceWithinPeriod(
  rule: Extract<RepeatRule, { kind: "within_period" }>,
  completedOnIso: string,
  weekStart: WeekStart = "monday",
): { due: string; progress: number; advancedPeriod: boolean; window: PeriodWindow } {
  const target = Math.max(1, Math.min(31, Math.floor(rule.target_count || 1)));
  const currentProgress = Math.max(0, Math.floor(rule.progress ?? 0));
  const currentWin = computePeriodWindow(completedOnIso, rule.period, weekStart);

  if (currentProgress + 1 < target) {
    return {
      due: currentWin.window_end,
      progress: currentProgress + 1,
      advancedPeriod: false,
      window: currentWin,
    };
  }

  const [nextWin] = nextPeriodWindows(currentWin, rule.period, weekStart, 1);
  return {
    due: nextWin.window_end,
    progress: 0,
    advancedPeriod: true,
    window: nextWin,
  };
}

/**
 * A `within_period` task is never overdue before the last day of its current window.
 */
export function isWithinPeriodOverdue(
  dueIso: string,
  todayIso: string,
): boolean {
  if (!dueIso || !todayIso) return false;
  return todayIso.slice(0, 10) > dueIso.slice(0, 10);
}

export function describeRepeatRule(
  rule: RepeatRule | undefined,
  weekStart: WeekStart = "monday",
): string {
  if (!rule || rule.kind === "none") return "No repeat";
  switch (rule.kind) {
    case "daily":
      return rule.interval && rule.interval > 1
        ? `Every ${rule.interval} days`
        : "Daily";
    case "weekdays":
      return "Weekdays";
    case "weekly":
      return rule.interval && rule.interval > 1
        ? `Every ${rule.interval} weeks`
        : "Weekly";
    case "biweekly":
      return "Biweekly";
    case "monthly":
      return "Monthly";
    case "end_of_month":
      return "End of month";
    case "within_period": {
      const target = Math.max(1, rule.target_count || 1);
      const times = target === 1 ? "1 time" : `${target} times`;
      if (rule.period === "week") {
        const span = weekStart === "sunday" ? "Sun – Sat" : "Mon – Sun";
        return `Within week (${span}) · ${times}`;
      }
      if (rule.period === "month") return `Within month · ${times}`;
      return `Within quarter · ${times}`;
    }
  }
}
