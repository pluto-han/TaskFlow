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

export function snapMinutes(rawMin: number, step: 5 | 15 | 30 = 15): number {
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

export function formatHourLabel(hour: number, use12h = true): string {
  const h = ((hour % 24) + 24) % 24;
  if (!use12h) return `${String(h).padStart(2, "0")}:00`;
  if (h === 0) return "12 AM";
  if (h === 12) return "12 PM";
  return h < 12 ? `${h} AM` : `${h - 12} PM`;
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

let activeDraggedTaskId: string | null = null;

export function setActiveDraggedTaskId(id: string | null) {
  activeDraggedTaskId = id;
}

export function getActiveDraggedTaskId(): string | null {
  return activeDraggedTaskId;
}

function isoDayToNumber(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

function dayNumberToIso(dayNum: number): string {
  const dt = new Date(dayNum * 86400000);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Adaptive equal-width overlap layout for a single day's events.
 * Connected overlap clusters share columns equally (`leftPct`, `widthPct`).
 * Adjacent short blocks whose minimum rendered height (24px) would otherwise
 * occlude each other are also separated into columns.
 */
export function layoutDayEvents(
  events: TimeGridEvent[],
  startHour = DEFAULT_START_HOUR,
  pxPerHour = PX_PER_HOUR,
): PlacedTimeGridEvent[] {
  if (!events.length) return [];

  const minVisualDurMin = (MIN_BLOCK_HEIGHT_PX / pxPerHour) * 60;
  const visualEndOf = (ev: TimeGridEvent) =>
    ev.startMin + Math.max(1, ev.durationMin, minVisualDurMin);

  const sorted = [...events].sort(
    (a, b) =>
      a.startMin - b.startMin ||
      b.durationMin - a.durationMin ||
      a.id.localeCompare(b.id),
  );

  // Partition into connected overlap clusters using visual end so adjacent
  // short blocks never occlude each other's bottom resize handles.
  const clusters: TimeGridEvent[][] = [];
  let current: TimeGridEvent[] = [];
  let clusterEnd = -1;

  for (const ev of sorted) {
    const end = visualEndOf(ev);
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
      const end = visualEndOf(ev);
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

export function hasPlannedDate(task: WorkspaceTask): boolean {
  return Boolean(task.scheduled_date);
}

export function isScheduled(task: WorkspaceTask): boolean {
  return (
    Boolean(task.scheduled_date) &&
    typeof task.scheduled_start_min === "number" &&
    typeof task.scheduled_duration_min === "number" &&
    task.scheduled_duration_min > 0
  );
}

function slotAbsMin(date: string, minuteOfDay: number): number {
  return isoDayToNumber(date) * 1440 + minuteOfDay;
}

/**
 * Returns a map of taskId -> prerequisite taskIds that are scheduled to finish
 * AFTER taskId is scheduled to start (DAG soft-constraint inversion),
 * including cross-midnight spans.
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
    const predEndAbs = slotAbsMin(
      pred.scheduled_date!,
      pred.scheduled_start_min! + pred.scheduled_duration_min!,
    );
    const succStartAbs = slotAbsMin(
      succ.scheduled_date!,
      succ.scheduled_start_min!,
    );
    if (predEndAbs > succStartAbs) {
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
 * propagates non-overlapping shifts across the downstream DAG (A -> B -> C).
 * If a shifted task would overflow past midnight (24:00), rolls it cleanly
 * to 09:00 on the following day so no shifted task remains inverted.
 */
export function computeDownstreamShifts(
  board: WorkspaceBoard,
  movedTaskId: string,
  newDate: string,
  newStartMin: number,
  newDurationMin: number,
): DownstreamShift[] {
  const effective = new Map<
    string,
    { date: string; startMin: number; durationMin: number }
  >();
  for (const task of Object.values(board.tasks)) {
    if (task.archived || task.status !== "open" || !isScheduled(task)) continue;
    effective.set(task.id, {
      date: task.scheduled_date!,
      startMin: task.scheduled_start_min!,
      durationMin: task.scheduled_duration_min!,
    });
  }
  effective.set(movedTaskId, {
    date: newDate,
    startMin: newStartMin,
    durationMin: newDurationMin,
  });

  const childrenOf = new Map<string, string[]>();
  for (const edge of board.edges) {
    const list = childrenOf.get(edge.before_id) ?? [];
    list.push(edge.after_id);
    childrenOf.set(edge.before_id, list);
  }

  const shiftedById = new Map<string, DownstreamShift>();
  const queue: string[] = [movedTaskId];
  let safety = 0;
  const maxIterations = Math.max(16, Object.keys(board.tasks).length * 4);

  while (queue.length > 0 && safety < maxIterations) {
    safety++;
    const currId = queue.shift()!;
    const currSlot = effective.get(currId);
    if (!currSlot) continue;
    const currEndAbs = slotAbsMin(
      currSlot.date,
      currSlot.startMin + currSlot.durationMin,
    );

    for (const childId of childrenOf.get(currId) ?? []) {
      if (childId === movedTaskId) continue;
      const childTask = board.tasks[childId];
      const childSlot = effective.get(childId);
      if (!childTask || !childSlot) continue;
      const childStartAbs = slotAbsMin(childSlot.date, childSlot.startMin);
      if (currEndAbs <= childStartAbs) continue;

      let targetDayNum = Math.floor(currEndAbs / 1440);
      let targetStartMin = currEndAbs - targetDayNum * 1440;
      if (targetStartMin + childSlot.durationMin > 1440) {
        targetDayNum += 1;
        targetStartMin = DEFAULT_START_HOUR * 60;
      }
      const nextDate = dayNumberToIso(targetDayNum);
      effective.set(childId, {
        date: nextDate,
        startMin: targetStartMin,
        durationMin: childSlot.durationMin,
      });
      shiftedById.set(childId, {
        task: childTask,
        nextDate,
        nextStartMin: targetStartMin,
      });
      queue.push(childId);
    }
  }

  return Array.from(shiftedById.values());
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
  const workStartMin = workStartHour * 60;
  const workEndMin = workEndHour * 60;
  const occupiedIntervals: Array<[number, number]> = [];

  for (const task of Object.values(board.tasks)) {
    if (task.archived) continue;
    const isScheduledToday = isScheduled(task) && task.scheduled_date === today;

    if (isScheduledToday) {
      const start = task.scheduled_start_min!;
      const dur = task.scheduled_duration_min!;
      scheduledMin += dur;
      const clippedStart = Math.max(workStartMin, start);
      const clippedEnd = Math.min(workEndMin, start + dur);
      if (clippedEnd > clippedStart) {
        occupiedIntervals.push([clippedStart, clippedEnd]);
      }
    }

    if (task.status === "done") {
      const doneDay = task.completed_at
        ? fmt.format(new Date(task.completed_at))
        : isScheduledToday
          ? today
          : "";
      if (doneDay === today) {
        completedCount++;
        const doneWeight = task.estimate_min ?? task.scheduled_duration_min ?? 30;
        completedMin += doneWeight;
      }
    } else if (task.status === "open") {
      const dueToday = task.due.slice(0, 10) === today;
      if (isScheduledToday || dueToday) {
        remainingCount++;
        const remWeight =
          task.estimate_min ??
          (isScheduledToday ? task.scheduled_duration_min! : 0) ??
          0;
        remainingMin += remWeight || 30;
      }
    }
  }

  // Merge overlapping work-window intervals so overlapping blocks do not double-subtract Free time
  occupiedIntervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let occupiedWorkMin = 0;
  let curStart = -1;
  let curEnd = -1;
  for (const [s, e] of occupiedIntervals) {
    if (curStart === -1) {
      curStart = s;
      curEnd = e;
    } else if (s <= curEnd) {
      curEnd = Math.max(curEnd, e);
    } else {
      occupiedWorkMin += curEnd - curStart;
      curStart = s;
      curEnd = e;
    }
  }
  if (curStart !== -1) occupiedWorkMin += curEnd - curStart;

  const workTotalMin = Math.max(0, workEndMin - workStartMin);
  const freeMin = Math.max(0, workTotalMin - occupiedWorkMin);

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
