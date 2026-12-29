import type { WorkspaceBoard, WorkspaceTask } from "./dag";

export const PX_PER_HOUR = 74;
export const DEFAULT_START_HOUR = 9;
export const DEFAULT_END_HOUR = 21;
export const MIN_BLOCK_HEIGHT_PX = 24;

export interface TimeGridEvent {
  id: string;
  startMin: number;
  durationMin: number;
}

export interface PlacedTimeGridEvent extends TimeGridEvent {
  col: number;
  colCount: number;
  leftPct: number;
  widthPct: number;
  topPx: number;
  heightPx: number;
  clipped: boolean;
}

export function snapMinutes(rawMin: number, step: 5 | 15 = 15): number {
  const clamped = Math.max(0, Math.min(1440 - step, rawMin));
  return Math.round(clamped / step) * step;
}

export function formatMinuteOfDay(min: number, compact = false): string {
  const clamped = Math.max(0, Math.min(1439, Math.floor(min)));
  const h24 = Math.floor(clamped / 60);
  const m = clamped % 60;
  if (!compact) {
    return `${String(h24).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }
  const suffix = h24 >= 12 ? "p" : "a";
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(m).padStart(2, "0")}${suffix}`;
}

export function formatHourLabel(hour: number): string {
  if (hour === 0 || hour === 24) return "12 AM";
  if (hour === 12) return "12 PM";
  return hour < 12 ? `${hour} AM` : `${hour - 12} PM`;
}

export function formatDurationShort(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem}m`;
  if (rem === 0) return `${h}h`;
  return `${h}h ${rem}m`;
}

export function formatDurationClock(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return `${h}:${String(rem).padStart(2, "0")}`;
}

/**
 * Adaptive equal-width overlap layout for a single day's events.
 * Connected overlap clusters share columns equally (`leftPct`, `widthPct`).
 */
export function layoutDayEvents(
  events: TimeGridEvent[],
  startHour = DEFAULT_START_HOUR,
  pxPerHour = PX_PER_HOUR,
): PlacedTimeGridEvent[] {
  if (!events.length) return [];

  const sorted = [...events].sort(
    (a, b) =>
      a.startMin - b.startMin ||
      b.durationMin - a.durationMin ||
      a.id.localeCompare(b.id),
  );

  // Partition into connected overlap clusters
  const clusters: TimeGridEvent[][] = [];
  let current: TimeGridEvent[] = [];
  let clusterEnd = -1;

  for (const ev of sorted) {
    const end = ev.startMin + Math.max(1, ev.durationMin);
    if (!current.length || ev.startMin < clusterEnd) {
      current.push(ev);
      clusterEnd = Math.max(clusterEnd, end);
    } else {
      clusters.push(current);
      current = [ev];
      clusterEnd = end;
    }
  }
  if (current.length) clusters.push(current);

  const placed: PlacedTimeGridEvent[] = [];
  const startOffsetMin = startHour * 60;

  for (const cluster of clusters) {
    const colEnds: number[] = [];
    const assignments: Array<{ ev: TimeGridEvent; col: number }> = [];

    for (const ev of cluster) {
      const end = ev.startMin + Math.max(1, ev.durationMin);
      let assigned = -1;
      for (let c = 0; c < colEnds.length; c++) {
        if (colEnds[c] <= ev.startMin) {
          assigned = c;
          colEnds[c] = end;
          break;
        }
      }
      if (assigned === -1) {
        assigned = colEnds.length;
        colEnds.push(end);
      }
      assignments.push({ ev, col: assigned });
    }

    const colCount = Math.max(1, colEnds.length);
    const widthPct = 100 / colCount;

    for (const { ev, col } of assignments) {
      const clipped = ev.startMin + ev.durationMin > 1440;
      const effectiveDur = clipped
        ? Math.max(1, 1440 - ev.startMin)
        : Math.max(1, ev.durationMin);
      const topPx = ((ev.startMin - startOffsetMin) / 60) * pxPerHour;
      const heightPx = Math.max(
        MIN_BLOCK_HEIGHT_PX,
        (effectiveDur / 60) * pxPerHour,
      );
      placed.push({
        ...ev,
        col,
        colCount,
        leftPct: col * widthPct,
        widthPct,
        topPx,
        heightPx,
        clipped,
      });
    }
  }

  return placed;
}

export function isScheduled(task: WorkspaceTask): boolean {
  return (
    Boolean(task.scheduled_date) &&
    typeof task.scheduled_start_min === "number" &&
    typeof task.scheduled_duration_min === "number" &&
    task.scheduled_duration_min > 0
  );
}

function compareScheduleSlots(
  dateA: string,
  minA: number,
  dateB: string,
  minB: number,
): number {
  if (dateA !== dateB) return dateA < dateB ? -1 : 1;
  return minA - minB;
}

/**
 * Returns a map of taskId -> prerequisite taskIds that are scheduled to finish
 * AFTER taskId is scheduled to start (DAG soft-constraint inversion).
 */
export function detectScheduleInversions(
  board: WorkspaceBoard,
): Map<string, string[]> {
  const inversions = new Map<string, string[]>();
  for (const edge of board.edges) {
    const pred = board.tasks[edge.before_id];
    const succ = board.tasks[edge.after_id];
    if (
      !pred ||
      !succ ||
      pred.archived ||
      succ.archived ||
      pred.status !== "open" ||
      succ.status !== "open"
    ) {
      continue;
    }
    if (!isScheduled(pred) || !isScheduled(succ)) continue;
    const predEnd = pred.scheduled_start_min! + pred.scheduled_duration_min!;
    if (
      compareScheduleSlots(
        pred.scheduled_date!,
        predEnd,
        succ.scheduled_date!,
        succ.scheduled_start_min!,
      ) > 0
    ) {
      const list = inversions.get(succ.id) ?? [];
      list.push(pred.id);
      inversions.set(succ.id, list);
    }
  }
  return inversions;
}

export interface DownstreamShift {
  task: WorkspaceTask;
  nextDate: string;
  nextStartMin: number;
}

/**
 * When a prerequisite is moved to finish after scheduled downstream tasks,
 * computes non-overlapping shifted slots on the same day (clamped before 24:00).
 */
export function computeDownstreamShifts(
  board: WorkspaceBoard,
  movedTaskId: string,
  newDate: string,
  newStartMin: number,
  newDurationMin: number,
): DownstreamShift[] {
  const newEndMin = newStartMin + newDurationMin;
  const shifts: DownstreamShift[] = [];
  for (const edge of board.edges) {
    if (edge.before_id !== movedTaskId) continue;
    const succ = board.tasks[edge.after_id];
    if (!succ || succ.archived || succ.status !== "open" || !isScheduled(succ))
      continue;
    if (
      compareScheduleSlots(
        newDate,
        newEndMin,
        succ.scheduled_date!,
        succ.scheduled_start_min!,
      ) > 0
    ) {
      const dur = succ.scheduled_duration_min!;
      const shiftedStart = Math.min(1440 - dur, newEndMin);
      shifts.push({
        task: succ,
        nextDate: newDate,
        nextStartMin: Math.max(0, shiftedStart),
      });
    }
  }
  return shifts;
}

export interface DailyStatsSummary {
  remainingMin: number;
  completedMin: number;
  scheduledMin: number;
  freeMin: number;
  completedCount: number;
  remainingCount: number;
  workEndLabel: string;
}

export function summarizeDailyStats(
  board: WorkspaceBoard,
  today: string,
  workStartHour = DEFAULT_START_HOUR,
  workEndHour = 18,
): DailyStatsSummary {
  let remainingMin = 0;
  let completedMin = 0;
  let scheduledMin = 0;
  let completedCount = 0;
  let remainingCount = 0;

  const tz = board.timezone || "UTC";
  const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: tz });

  for (const task of Object.values(board.tasks)) {
    if (task.archived) continue;
    const isScheduledToday = isScheduled(task) && task.scheduled_date === today;
    const weight =
      task.estimate_min ??
      (isScheduledToday ? task.scheduled_duration_min! : 0) ??
      0;

    if (isScheduledToday) {
      scheduledMin += task.scheduled_duration_min!;
    }

    if (task.status === "done") {
      const doneDay = task.completed_at
        ? fmt.format(new Date(task.completed_at))
        : isScheduledToday
          ? today
          : "";
      if (doneDay === today) {
        completedCount++;
        completedMin += weight || 30;
      }
    } else if (task.status === "open") {
      const dueToday = task.due.slice(0, 10) === today;
      if (isScheduledToday || dueToday) {
        remainingCount++;
        remainingMin += weight || 30;
      }
    }
  }

  const workTotalMin = Math.max(0, (workEndHour - workStartHour) * 60);
  const freeMin = Math.max(0, workTotalMin - scheduledMin);

  return {
    remainingMin,
    completedMin,
    scheduledMin,
    freeMin,
    completedCount,
    remainingCount,
    workEndLabel: formatHourLabel(workEndHour),
  };
}
