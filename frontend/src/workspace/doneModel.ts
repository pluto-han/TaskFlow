import type { Batch } from "../api/dag";
import type { WorkspaceBoard, WorkspaceTask } from "./dag";
import { plusDays } from "./shortSyntax";

export interface DoneItem {
  task: WorkspaceTask;
  completedAt: number;
  day: string;
  folderPath: string;
  actor: string;
  unlockCount: number;
}

export interface DoneGroup {
  key: string;
  label: string;
  items: DoneItem[];
  archive: boolean;
}

export interface StripDay {
  iso: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
}

export interface MatrixCell {
  iso: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
  future: boolean;
}

export interface MonthLabel {
  col: number;
  label: string;
}

export interface FolderOption {
  id: string;
  name: string;
  path: string;
  depth: number;
}

function parseIso(iso: string): [number, number, number] {
  const [y, m, d] = iso.split("-").map(Number);
  return [y, m, d];
}

function utcDate(iso: string): Date {
  const [y, m, d] = parseIso(iso);
  return new Date(Date.UTC(y, m - 1, d));
}

function mondayIndex(date: Date): number {
  return (date.getUTCDay() + 6) % 7;
}

export function dateInZone(ms: number, timezone: string): string {
  try {
    return new Intl.DateTimeFormat("sv-SE", {
      timeZone: timezone || "UTC",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

export function formatTimeInZone(
  ms: number,
  today: string,
  timezone: string,
): string {
  if (!ms) return "";
  const day = dateInZone(ms, timezone);
  try {
    if (day === today) {
      return new Intl.DateTimeFormat("en-GB", {
        timeZone: timezone || "UTC",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date(ms));
    }
    const sameYear = day.slice(0, 4) === today.slice(0, 4);
    return new Intl.DateTimeFormat("en-US", {
      timeZone: timezone || "UTC",
      month: "short",
      day: "numeric",
      ...(sameYear ? {} : { year: "numeric" }),
    }).format(new Date(ms));
  } catch {
    return day;
  }
}

export function formatDayLabel(iso: string, today: string): string {
  if (!iso) return "Earlier";
  if (iso === today) return "Today";
  if (iso === plusDays(today, -1)) return "Yesterday";
  const sameYear = iso.slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    ...(sameYear
      ? { weekday: "short", month: "short", day: "numeric" }
      : { month: "short", day: "numeric", year: "numeric" }),
  }).format(utcDate(iso));
}

export function formatFullDayHeading(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(utcDate(iso));
}

function formatMonthHeading(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export function heatLevel(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count === 2) return 2;
  if (count <= 4) return 3;
  return 4;
}

export function buildStripDays(
  today: string,
  countsByDay: Map<string, number>,
  count = 30,
): StripDay[] {
  const out: StripDay[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const iso = plusDays(today, -i);
    const n = countsByDay.get(iso) ?? 0;
    out.push({ iso, count: n, level: heatLevel(n), isToday: i === 0 });
  }
  return out;
}

export function buildMatrixWeeks(
  today: string,
  countsByDay: Map<string, number>,
  weeks = 12,
): { cells: MatrixCell[]; monthLabels: MonthLabel[]; totalWeeks: number } {
  const todayOffset = mondayIndex(utcDate(today));
  const currentMonday = plusDays(today, -todayOffset);
  const startIso = plusDays(currentMonday, -(weeks - 1) * 7);
  const cells: MatrixCell[] = [];
  const monthLabels: MonthLabel[] = [];
  let prevMonth = "";

  for (let col = 0; col < weeks; col++) {
    const colStart = plusDays(startIso, col * 7);
    const firstOfMonth = Array.from({ length: 7 }, (_, r) =>
      plusDays(colStart, r),
    ).find((iso) => iso.endsWith("-01") && iso <= today);
    const refIso = firstOfMonth ?? colStart;
    const monthKey = refIso.slice(0, 7);
    if (monthKey !== prevMonth) {
      const label = new Intl.DateTimeFormat("en-US", {
        timeZone: "UTC",
        month: "short",
      }).format(utcDate(`${monthKey}-01`));
      const last = monthLabels.at(-1);
      if (!last || col - last.col >= 2) {
        monthLabels.push({ col, label });
      }
      prevMonth = monthKey;
    }
    for (let row = 0; row < 7; row++) {
      const iso = plusDays(colStart, row);
      const future = iso > today;
      const n = future ? 0 : (countsByDay.get(iso) ?? 0);
      cells.push({
        iso,
        count: n,
        level: heatLevel(n),
        isToday: iso === today,
        future,
      });
    }
  }
  return { cells, monthLabels, totalWeeks: weeks };
}

export interface MatrixSummary {
  total: number;
  activeDays: number;
  totalDays: number;
  weeklyAvg: string;
  bestDay: { iso: string; count: number } | null;
}

export function summarizeMatrix(cells: MatrixCell[]): MatrixSummary {
  let total = 0;
  let activeDays = 0;
  let totalDays = 0;
  let bestDay: { iso: string; count: number } | null = null;
  for (const cell of cells) {
    if (cell.future) continue;
    totalDays++;
    total += cell.count;
    if (cell.count > 0) {
      activeDays++;
      if (!bestDay || cell.count > bestDay.count || (cell.count === bestDay.count && cell.iso > bestDay.iso)) {
        bestDay = { iso: cell.iso, count: cell.count };
      }
    }
  }
  const weeks = totalDays > 0 ? totalDays / 7 : 1;
  const avg = total / weeks;
  const weeklyAvg = Number.isInteger(avg) ? String(avg) : avg.toFixed(1);
  return { total, activeDays, totalDays, weeklyAvg, bestDay };
}

export function deriveHistoryMeta(batches: Batch[]): {
  completedAt: Record<string, number>;
  actors: Record<string, string>;
} {
  const sorted = [...batches].sort((a, b) => a.seq - b.seq);
  const completedAt: Record<string, number> = {};
  const actors: Record<string, string> = {};
  for (const batch of sorted) {
    for (const id of Object.keys(batch.effects?.before?.tasks ?? {})) {
      if (!batch.effects?.after?.tasks?.[id]) {
        delete completedAt[id];
        delete actors[id];
      }
    }
    for (const [id, t] of Object.entries(batch.effects?.after?.tasks ?? {})) {
      if (batch.actor) actors[id] = batch.actor;
      const prev = batch.effects?.before?.tasks?.[id];
      if (t.status === "done" || t.status === "dropped") {
        if (t.completed_at && t.completed_at > 0) {
          completedAt[id] = t.completed_at;
        } else if (prev?.status !== t.status || !completedAt[id]) {
          completedAt[id] = batch.created_at;
        }
      } else {
        delete completedAt[id];
      }
    }
  }
  return { completedAt, actors };
}

export function folderPath(board: WorkspaceBoard, id: string): string {
  const names: string[] = [];
  for (let f = board.folders[id]; f; f = board.folders[f.parent_id]) {
    names.unshift(f.name);
  }
  return names.join(" / ");
}

export function listFolderOptions(board: WorkspaceBoard): FolderOption[] {
  const children = new Map<string, string[]>();
  for (const f of Object.values(board.folders)) {
    const list = children.get(f.parent_id) ?? [];
    list.push(f.id);
    children.set(f.parent_id, list);
  }
  const out: FolderOption[] = [];
  function visit(parent: string, depth: number) {
    const ids = (children.get(parent) ?? []).sort((a, b) => {
      const fa = board.folders[a];
      const fb = board.folders[b];
      return fa.sort_key < fb.sort_key
        ? -1
        : fa.sort_key > fb.sort_key
          ? 1
          : fa.name.localeCompare(fb.name);
    });
    for (const id of ids) {
      const f = board.folders[id];
      out.push({
        id,
        name: f.name,
        path: folderPath(board, id),
        depth,
      });
      visit(id, depth + 1);
    }
  }
  visit("", 0);
  return out;
}

export function bucketTimeline(
  items: DoneItem[],
  today: string,
  selectedDay: string,
): DoneGroup[] {
  if (selectedDay) {
    if (!items.length) return [];
    return [
      {
        key: `day:${selectedDay}`,
        label: formatFullDayHeading(selectedDay),
        items,
        archive: false,
      },
    ];
  }
  const yesterday = plusDays(today, -1);
  const weekCutoff = plusDays(today, -6);
  const thisMonth = today.slice(0, 7);

  const todayItems: DoneItem[] = [];
  const yesterdayItems: DoneItem[] = [];
  const last7Items: DoneItem[] = [];
  const thisMonthItems: DoneItem[] = [];
  const monthBuckets = new Map<string, DoneItem[]>();
  const earlierItems: DoneItem[] = [];

  for (const item of items) {
    if (!item.day) {
      earlierItems.push(item);
    } else if (item.day === today) {
      todayItems.push(item);
    } else if (item.day === yesterday) {
      yesterdayItems.push(item);
    } else if (item.day >= weekCutoff && item.day < yesterday) {
      last7Items.push(item);
    } else if (item.day.slice(0, 7) === thisMonth) {
      thisMonthItems.push(item);
    } else {
      const ym = item.day.slice(0, 7);
      const list = monthBuckets.get(ym) ?? [];
      list.push(item);
      monthBuckets.set(ym, list);
    }
  }

  const groups: DoneGroup[] = [];
  if (todayItems.length)
    groups.push({ key: "today", label: "Today", items: todayItems, archive: false });
  if (yesterdayItems.length)
    groups.push({
      key: "yesterday",
      label: "Yesterday",
      items: yesterdayItems,
      archive: false,
    });
  if (last7Items.length)
    groups.push({
      key: "last7",
      label: "Last 7 days",
      items: last7Items,
      archive: false,
    });
  if (thisMonthItems.length)
    groups.push({
      key: "this-month",
      label: "Earlier this month",
      items: thisMonthItems,
      archive: false,
    });

  const sortedMonths = [...monthBuckets.keys()].sort((a, b) =>
    a < b ? 1 : a > b ? -1 : 0,
  );
  for (const ym of sortedMonths) {
    groups.push({
      key: `month:${ym}`,
      label: formatMonthHeading(ym),
      items: monthBuckets.get(ym)!,
      archive: true,
    });
  }
  if (earlierItems.length) {
    groups.push({
      key: "earlier",
      label: "Earlier",
      items: earlierItems,
      archive: true,
    });
  }
  return groups;
}

export function groupByFolder(items: DoneItem[]): DoneGroup[] {
  const buckets = new Map<string, DoneItem[]>();
  for (const item of items) {
    const key = item.folderPath || "";
    const list = buckets.get(key) ?? [];
    list.push(item);
    buckets.set(key, list);
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => {
      if (!a && b) return 1;
      if (a && !b) return -1;
      return a.localeCompare(b);
    })
    .map(([path, list]) => ({
      key: `folder:${path || "__none__"}`,
      label: path || "No folder",
      items: list,
      archive: false,
    }));
}

export function formatDoneMarkdown(
  groups: DoneGroup[],
  mode: "timeline" | "folder",
): string {
  const lines: string[] = [];
  for (const group of groups) {
    lines.push(`## ${group.label}`);
    for (const item of group.items) {
      const box = item.task.status === "dropped" ? "-" : "x";
      const suffix: string[] = [];
      if (mode === "timeline" && item.folderPath) suffix.push(item.folderPath);
      if (item.task.status === "dropped") suffix.push("dropped");
      lines.push(
        `- [${box}] ${item.task.title}${suffix.length ? ` (${suffix.join(" · ")})` : ""}`,
      );
    }
    lines.push("");
  }
  return lines.join("\n").trim();
}
