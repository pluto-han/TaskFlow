import { addDaysIso, type WorkspaceTask } from "./dag";

export type RepeatPeriodUnit = "week" | "month" | "quarter";
export type WeekStart = "monday" | "sunday";
export type RepeatFrom = "due" | "done";

export type FixedRepeatRule =
  | { kind: "daily"; interval?: number; from?: RepeatFrom; until?: string }
  | { kind: "weekdays"; from?: RepeatFrom; until?: string }
  | { kind: "weekly"; interval?: number; from?: RepeatFrom; until?: string }
  | { kind: "biweekly"; from?: RepeatFrom; until?: string }
  | { kind: "monthly"; interval?: number; from?: RepeatFrom; until?: string }
  | { kind: "end_of_month"; from?: RepeatFrom; until?: string };

export type RepeatRule =
  | { kind: "none" }
  | FixedRepeatRule
  | {
      kind: "within_period";
      period: RepeatPeriodUnit;
      target_count: number;
      progress?: number;
      reminder_time?: string; // e.g. "09:00" on last day of period
      from?: "due";
      until?: string;
    };

export function isFixedRepeatRule(
  rule: RepeatRule | undefined,
): rule is FixedRepeatRule {
  return Boolean(rule && rule.kind !== "none" && rule.kind !== "within_period");
}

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

export function daysBetweenIso(fromIso: string, toIso: string): number {
  if (!fromIso || !toIso) return 0;
  const a = toUtcDate(fromIso).getTime();
  const b = toUtcDate(toIso).getTime();
  return Math.round((b - a) / 86_400_000);
}

export function nextMondayIso(todayIso: string): string {
  const d = toUtcDate(todayIso);
  const dow = d.getUTCDay(); // 0=Sun..6=Sat
  const delta = dow === 0 ? 1 : 8 - dow;
  return addDaysIso(todayIso.slice(0, 10), delta);
}

function addMonthsClamped(iso: string, months: number): string {
  const d = toUtcDate(iso);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const day = d.getUTCDate();
  const targetFirst = new Date(Date.UTC(year, month + months, 1));
  const lastDay = new Date(
    Date.UTC(
      targetFirst.getUTCFullYear(),
      targetFirst.getUTCMonth() + 1,
      0,
    ),
  ).getUTCDate();
  const clamped = Math.min(day, lastDay);
  return formatUtcIso(
    new Date(
      Date.UTC(
        targetFirst.getUTCFullYear(),
        targetFirst.getUTCMonth(),
        clamped,
      ),
    ),
  );
}

function endOfMonthOffset(iso: string, months: number): string {
  const d = toUtcDate(iso);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  return formatUtcIso(new Date(Date.UTC(year, month + months + 1, 0)));
}

function addWeekdays(iso: string, steps: number): string {
  let cursor = iso.slice(0, 10);
  let remaining = Math.max(0, steps);
  while (remaining > 0) {
    cursor = addDaysIso(cursor, 1);
    const dow = toUtcDate(cursor).getUTCDay();
    if (dow !== 0 && dow !== 6) remaining -= 1;
  }
  return cursor;
}

export function stepFixedDate(
  anchorIso: string,
  rule: FixedRepeatRule,
  stepIndex = 1,
): string {
  const base = anchorIso.slice(0, 10);
  switch (rule.kind) {
    case "daily":
      return addDaysIso(base, (rule.interval || 1) * stepIndex);
    case "weekdays":
      return addWeekdays(base, stepIndex);
    case "weekly":
      return addDaysIso(base, 7 * (rule.interval || 1) * stepIndex);
    case "biweekly":
      return addDaysIso(base, 14 * stepIndex);
    case "monthly":
      return addMonthsClamped(base, (rule.interval || 1) * stepIndex);
    case "end_of_month":
      return endOfMonthOffset(base, stepIndex);
  }
}

/**
 * Advances a fixed calendar repeat rule on completion (Strategy A):
 * - `from: "done"` schedules 1 cycle after `completedOnIso`.
 * - `from: "due"` (default) schedules from `currentDueIso` (or `completedOnIso`
 *   if no due date) and skips any past overdue occurrences so the next due date
 *   is strictly after `completedOnIso`.
 * - If `rule.until` is set and the next date exceeds `rule.until`, returns
 *   `{ nextDue: null, finished: true }`.
 */
export function advanceFixedRepeat(
  rule: FixedRepeatRule,
  currentDueIso: string,
  completedOnIso: string,
): { nextDue: string | null; finished: boolean } {
  const doneDay = completedOnIso.slice(0, 10);
  const dueDay = currentDueIso ? currentDueIso.slice(0, 10) : "";
  const untilDay = rule.until ? rule.until.slice(0, 10) : "";

  let next: string;
  if (rule.from === "done") {
    next = stepFixedDate(doneDay, rule, 1);
  } else {
    const anchor = dueDay || doneDay;
    let step = 1;
    next = stepFixedDate(anchor, rule, step);
    while (next <= doneDay && step < 5000) {
      step += 1;
      next = stepFixedDate(anchor, rule, step);
    }
  }

  if (untilDay && next > untilDay) {
    return { nextDue: null, finished: true };
  }
  return { nextDue: next, finished: false };
}

export interface FixedOccurrencePreview {
  iso: string;
  overdue?: boolean;
}

/**
 * Previews up to `count` occurrences for a fixed repeat rule in DateRepeatDialog.
 * - First item is the current due date (or `todayIso` if empty), marked `overdue`
 *   when `< todayIso`.
 * - Subsequent items follow `from: "due"` (Strategy A catch-up when overdue) or
 *   `from: "done"` (advancing from `todayIso`), stopping at `rule.until` if set.
 */
export function previewFixedOccurrences(
  rule: FixedRepeatRule,
  dueIso: string,
  todayIso: string,
  count = 3,
): FixedOccurrencePreview[] {
  const today = todayIso.slice(0, 10);
  const firstIso = (dueIso || today).slice(0, 10);
  const untilDay = rule.until ? rule.until.slice(0, 10) : "";
  const overdue = Boolean(dueIso && firstIso < today);

  const out: FixedOccurrencePreview[] = [{ iso: firstIso, overdue }];
  if (count <= 1) return out;

  if (rule.from === "done") {
    const anchor = overdue ? today : firstIso;
    for (let step = 1; out.length < count; step += 1) {
      const next = stepFixedDate(anchor, rule, step);
      if (untilDay && next > untilDay) break;
      out.push({ iso: next });
    }
    return out;
  }

  // from: "due" (Strategy A: skip past occurrences if overdue)
  let step = 1;
  while (out.length < count && step < 5000) {
    const next = stepFixedDate(firstIso, rule, step);
    step += 1;
    if (overdue && next <= today) continue;
    if (untilDay && next > untilDay) break;
    out.push({ iso: next });
  }
  return out;
}

function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

export function fixedRepeatHelperText(
  rule: FixedRepeatRule,
  dueIso: string,
  todayIso: string,
): string {
  const today = todayIso.slice(0, 10);
  const anchor = (dueIso || today).slice(0, 10);
  const fromDone = rule.from === "done";

  if (fromDone) {
    const unit =
      rule.kind === "daily"
        ? "1 day"
        : rule.kind === "weekdays"
          ? "the next weekday"
          : rule.kind === "weekly"
            ? "1 week"
            : rule.kind === "biweekly"
              ? "2 weeks"
              : "1 month";
    const next = stepFixedDate(today, rule, 1);
    return `Schedules the next cycle ${unit} after the day you check it off (${formatShortDate(today)} → ${formatShortDate(next)}).`;
  }

  if (rule.kind === "monthly") {
    const day = toUtcDate(anchor).getUTCDate();
    if (day >= 29) {
      return `Keeps the ${ordinal(day)} cadence (clamped on shorter months like Feb 28).`;
    }
    return `Keeps the ${ordinal(day)} of each month cadence regardless of when you check it off.`;
  }
  if (rule.kind === "end_of_month") {
    return "Always lands on the last day of each month.";
  }
  if (rule.kind === "weekdays") {
    return "Repeats Monday through Friday, skipping weekends.";
  }
  return "Keeps the original due-date cadence (skips missed cycles if overdue).";
}

/**
 * Computes the `update_task` patch and Undo snackbar label when completing an
 * open task across any view (Today/Next, Inbox, Folder, Calendar, DetailPane).
 * - `within_period`: increments progress or advances to next period window.
 * - Fixed calendar repeat: advances `due` under Strategy A (skips missed
 *   overdue cycles when `from !== "done"`), clears `scheduled_date` so the next
 *   cycle does not stay pinned to today, or marks `done` if `until` is passed.
 * - Non-repeating task: marks `status: "done"`.
 */
export function buildCompleteTaskPatch(
  task: Pick<WorkspaceTask, "title" | "due" | "scheduled_date" | "repeat">,
  todayIso: string,
  weekStart: WeekStart = "monday",
): { patch: Partial<WorkspaceTask>; label: string } {
  if (task.repeat?.kind === "within_period") {
    const next = advanceWithinPeriod(task.repeat, todayIso, weekStart);
    return {
      patch: {
        due: next.due,
        repeat: { ...task.repeat, progress: next.progress },
      },
      label: next.advancedPeriod
        ? `Completed period · next window ends ${next.due}`
        : `Progress ${next.progress}/${task.repeat.target_count}`,
    };
  }

  if (isFixedRepeatRule(task.repeat)) {
    const res = advanceFixedRepeat(task.repeat, task.due, todayIso);
    if (!res.finished && res.nextDue) {
      const timeSuffix = task.due.length > 10 ? task.due.slice(10) : "";
      return {
        patch: {
          due: res.nextDue + timeSuffix,
          ...(task.scheduled_date ? { scheduled_date: "" } : {}),
        },
        label: `Completed "${task.title}" · Next due ${formatShortDate(res.nextDue)}`,
      };
    }
  }

  return {
    patch: { status: "done" },
    label: `Completed "${task.title}"`,
  };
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
      if (rule.interval === 12) return "Yearly";
      return rule.interval && rule.interval > 1
        ? `Every ${rule.interval} months`
        : "Monthly";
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
