import { generateKeyBetween } from "fractional-indexing";
import { generateUUID } from "../lib/uuid";
import type { RepeatRule } from "./repeat";

export type ShareRole = "owner" | "editor" | "viewer";

export interface FolderMember {
  user_id: string;
  handle: string;
  role: ShareRole;
  assigned_count: number;
}

export interface FolderInvitation {
  role: "editor" | "viewer";
  expires_at: number;
  max_uses: number | null;
  use_count: number;
}

export interface WorkspaceFolder {
  id: string;
  parent_id: string;
  name: string;
  color: string;
  icon: string;
  description: string;
  sort_mode: "manual" | "due" | "start" | "created";
  sort_key: string;
  archived: boolean;
  hidden_from_next: boolean;
  pinned?: boolean;
  version: number;
  owner_id?: string;
  owner_handle?: string;
  share_root_id?: string;
  role?: ShareRole;
  members?: FolderMember[];
}

export type TaskPriority = "" | "low" | "medium" | "high";

export interface TaskReminder {
  lead_minutes?: number;
}

export interface WorkspaceTask {
  id: string;
  folder_id: string;
  title: string;
  description: string;
  sort_key: string;
  status: "open" | "done" | "dropped";
  priority?: TaskPriority;
  estimate_min?: number | null;
  scheduled_date?: string;
  scheduled_start_min?: number | null;
  scheduled_duration_min?: number | null;
  start_date: string;
  due_from: string;
  due: string;
  repeat?: RepeatRule;
  reminder?: TaskReminder | null;
  paused: boolean;
  block_note?: string;
  blocked_at?: number;
  archived: boolean;
  number: number;
  created_at: number;
  completed_at?: number;
  version: number;
  owner_id?: string;
  owner_handle?: string;
  share_root_id?: string;
  role?: ShareRole;
  assignees?: string[];
}

export function isSharedWithMeFolder(
  folder?: WorkspaceFolder | null,
): boolean {
  return Boolean(
    folder && (folder.role === "editor" || folder.role === "viewer"),
  );
}

export function isFolderViewer(folder?: WorkspaceFolder | null): boolean {
  return folder?.role === "viewer";
}

export function isTaskViewer(
  board: WorkspaceBoard,
  task?: WorkspaceTask | null,
): boolean {
  if (!task) return false;
  if (task.role === "viewer") return true;
  if (task.folder_id && board.folders[task.folder_id]?.role === "viewer") {
    return true;
  }
  return false;
}

export function resolveShareRootFolder(
  board: WorkspaceBoard,
  folderId: string,
): WorkspaceFolder | null {
  const folder = board.folders[folderId];
  if (!folder) return null;
  if (folder.share_root_id && board.folders[folder.share_root_id]) {
    return board.folders[folder.share_root_id];
  }
  let cur: WorkspaceFolder | undefined = folder;
  while (cur) {
    if (cur.members && cur.members.length > 0) return cur;
    if (!cur.parent_id) break;
    cur = board.folders[cur.parent_id];
  }
  return folder.share_root_id ? folder : null;
}

export function resolveFolderMembers(
  board: WorkspaceBoard,
  folderId: string,
): FolderMember[] {
  const folder = board.folders[folderId];
  if (!folder) return [];
  if (folder.members && folder.members.length > 0) return folder.members;
  const root = resolveShareRootFolder(board, folderId);
  return root?.members ?? [];
}

export interface WorkspaceEdge {
  before_id: string;
  after_id: string;
}

export interface WorkspacePrefs {
  week_start: "monday" | "sunday";
  time_format: "24h" | "12h";
  work_start_min: number;
  work_end_min: number;
  snap_minutes: 15 | 30;
  default_duration_min: number;
  list_density: "comfortable" | "compact";
  right_panel_default: "schedule" | "collapsed";
}

export const DEFAULT_WORKSPACE_PREFS: WorkspacePrefs = {
  week_start: "monday",
  time_format: "24h",
  work_start_min: 540,
  work_end_min: 1080,
  snap_minutes: 15,
  default_duration_min: 60,
  list_density: "comfortable",
  right_panel_default: "schedule",
};

export function resolveWorkspacePrefs(
  prefs?: Partial<WorkspacePrefs> | null,
): WorkspacePrefs {
  return {
    ...DEFAULT_WORKSPACE_PREFS,
    ...(prefs ?? {}),
  };
}

export interface WorkspaceBoard {
  folders: Record<string, WorkspaceFolder>;
  tasks: Record<string, WorkspaceTask>;
  edges: WorkspaceEdge[];
  next_order: Record<string, string>;
  timezone: string;
  prefs?: WorkspacePrefs;
  prefs_version?: number;
}

export interface TaskSummary {
  status: "done" | "dropped" | "archived" | "paused" | "waiting" | "ready";
  not_started: boolean;
  waiting_on: number;
  unlocks: number;
  steps: { step: number; total: number };
  effective_deadline: string;
}

export interface BoardView {
  summary: Record<string, TaskSummary>;
  next_tasks: string[];
}

interface Node {
  parents: string[];
  children: string[];
}

function index(edges: WorkspaceEdge[], ids: string[] = []) {
  const graph = new Map<string, Node>();
  function node(id: string) {
    if (!graph.has(id)) graph.set(id, { parents: [], children: [] });
    return graph.get(id)!;
  }
  ids.forEach(node);
  const seen = new Set<string>();
  for (const { before_id, after_id } of edges) {
    const key = JSON.stringify([before_id, after_id]);
    if (seen.has(key)) continue;
    seen.add(key);
    node(before_id).children.push(after_id);
    node(after_id).parents.push(before_id);
  }
  for (const n of graph.values()) n.children.sort();
  return graph;
}

function topo(graph: Map<string, Node>) {
  const degree = new Map<string, number>();
  const order: string[] = [];
  for (const [id, node] of graph) {
    degree.set(id, node.parents.length);
    if (!node.parents.length) order.push(id);
  }
  order.sort();
  for (const id of order) {
    for (const child of graph.get(id)!.children) {
      const remaining = degree.get(child)! - 1;
      degree.set(child, remaining);
      if (!remaining) order.push(child);
    }
  }
  return order;
}

export function acyclic(edges: WorkspaceEdge[]) {
  const graph = index(edges);
  return topo(graph).length === graph.size;
}

function path(
  graph: Map<string, Node>,
  from: string,
  to: string,
  skipDirect: boolean,
) {
  const queue = [from];
  const prev = new Map([[from, from]]);
  for (const id of queue) {
    if (id === to) {
      const result = [id];
      for (let u = id; u !== from;) {
        u = prev.get(u)!;
        result.push(u);
      }
      return result.reverse();
    }
    for (const child of graph.get(id)?.children ?? []) {
      if (prev.has(child) || (skipDirect && id === from && child === to))
        continue;
      prev.set(child, id);
      queue.push(child);
    }
  }
  return null;
}

export function findPath(edges: WorkspaceEdge[], from: string, to: string) {
  return path(index(edges), from, to, false);
}

export function transitiveReduction(edges: WorkspaceEdge[]) {
  const graph = index(edges);
  const result: WorkspaceEdge[] = [];
  for (const before_id of topo(graph)) {
    for (const after_id of graph.get(before_id)!.children) {
      if (!path(graph, before_id, after_id, true))
        result.push({ before_id, after_id });
    }
  }
  return result;
}

// IDs and fractional keys use binary order, independent of the UI locale.
function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function optional(value: string) {
  return value || "~";
}

function deadline(t: WorkspaceTask) {
  const date = t.due_from || t.due;
  return date.length === 10 ? date + (t.due_from ? "T00:00" : "T24:00") : date;
}

function folderOrder(folders: WorkspaceBoard["folders"]) {
  const children = new Map<string, string[]>();
  const info = new Map<
    string,
    { rank: number; archived: boolean; hidden: boolean }
  >();
  for (const [id, f] of Object.entries(folders)) {
    if (!children.has(f.parent_id)) children.set(f.parent_id, []);
    children.get(f.parent_id)!.push(id);
  }
  function visit(parent: string) {
    const ids = children.get(parent) ?? [];
    ids.sort(
      (a, b) =>
        compare(folders[a].sort_key, folders[b].sort_key) || compare(a, b),
    );
    for (const id of ids) {
      if (!id) continue;
      info.set(id, {
        rank: info.size + 1,
        archived: !!info.get(parent)?.archived || folders[id].archived,
        hidden: !!info.get(parent)?.hidden || folders[id].hidden_from_next,
      });
      visit(id);
    }
  }
  visit("");
  return info;
}

export function deriveView(board: WorkspaceBoard, now = new Date()): BoardView {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: board.timezone || "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  // Compare ISO dates independently of the browser's locale separators and order.
  const part = (type: "year" | "month" | "day") =>
    parts.find((p) => p.type === type)!.value;
  const today = [part("year"), part("month"), part("day")].join("-");
  const { tasks, next_order } = board;
  const ids = Object.keys(tasks);
  const graph = index(board.edges, ids);
  const order = topo(graph);
  const folders = folderOrder(board.folders);
  if (
    order.length !== graph.size ||
    graph.size !== ids.length ||
    folders.size !== Object.keys(board.folders).length
  ) {
    throw new Error("invalid board");
  }

  const summary: BoardView["summary"] = Object.create(null);
  for (const id of order) {
    const t = tasks[id];
    const { parents, children } = graph.get(id)!;
    let step = 0;
    let waiting_on = 0;
    for (const p of parents) {
      if (tasks[p].status === "open") waiting_on++;
      step = Math.max(step, summary[p].steps.step);
    }
    if (parents.length || children.length) step++;
    const not_started = t.start_date > today;
    let status: TaskSummary["status"];
    if (t.status !== "open") status = t.status;
    else if (t.archived || folders.get(t.folder_id)?.archived)
      status = "archived";
    else if (t.paused) status = "paused";
    else status = not_started || waiting_on ? "waiting" : "ready";
    summary[id] = {
      status,
      not_started,
      waiting_on,
      unlocks: 0,
      steps: { step, total: step },
      effective_deadline: deadline(t),
    };
  }

  const next_tasks: string[] = [];
  for (const id of order.reverse()) {
    const s = summary[id];
    for (const child of graph.get(id)!.children) {
      const c = summary[child];
      s.steps.total = Math.max(
        s.steps.total,
        s.steps.step + 1 + c.steps.total - c.steps.step,
      );
      if (tasks[child].status !== "open") continue;
      if (
        tasks[id].status === "open" &&
        c.status === "waiting" &&
        !c.not_started &&
        c.waiting_on === 1
      )
        s.unlocks++;
      if (optional(c.effective_deadline) < optional(s.effective_deadline))
        s.effective_deadline = c.effective_deadline;
    }
    if (s.status === "ready" && !folders.get(tasks[id].folder_id)?.hidden)
      next_tasks.push(id);
  }
  const rank = (id: string) => folders.get(tasks[id].folder_id)?.rank ?? 0;
  next_tasks.sort(
    (a, b) =>
      compare(
        optional(summary[a].effective_deadline),
        optional(summary[b].effective_deadline),
      ) ||
      compare(optional(next_order[a]), optional(next_order[b])) ||
      rank(a) - rank(b) ||
      compare(tasks[a].sort_key, tasks[b].sort_key) ||
      compare(a, b),
  );
  return { summary, next_tasks };
}

export function folderOpenTasks(board: WorkspaceBoard, folderId: string) {
  const { tasks } = board;
  const open = (id: string) => tasks[id].status === "open";
  const edges = board.edges.filter(
    (e) => open(e.before_id) && open(e.after_id),
  );
  const graph = index(edges, Object.keys(tasks).filter(open));
  function primary(t: WorkspaceTask) {
    switch (board.folders[folderId]?.sort_mode) {
      case "due":
        return optional(deadline(t));
      case "start":
        return optional(t.start_date);
      case "created":
        return t.created_at;
      default:
        return t.sort_key;
    }
  }
  function earlier(a: string, b: string) {
    const x = primary(tasks[a]),
      y = primary(tasks[b]);
    return x === y ? a < b : x < y;
  }
  const external: string[] = [],
    ready: string[] = [],
    result: string[] = [];
  const degree = new Map<string, number>();
  function enqueue(id: string) {
    if (tasks[id].folder_id === folderId) ready.push(id);
    else external.push(id);
  }
  for (const [id, node] of graph) {
    degree.set(id, node.parents.length);
    if (!node.parents.length) enqueue(id);
  }
  // Drain external nodes before choosing the next local task, including after each unlock.
  while (external.length || ready.length) {
    let id: string;
    if (external.length) id = external.pop()!;
    else {
      const best = ready.reduce(
        (best, item, i) => (earlier(item, ready[best]) ? i : best),
        0,
      );
      id = ready.splice(best, 1)[0];
      result.push(id);
    }
    for (const child of graph.get(id)!.children) {
      const remaining = degree.get(child)! - 1;
      degree.set(child, remaining);
      if (!remaining) enqueue(child);
    }
  }
  return result;
}

export function sortKeyBetween(a: string, b: string) {
  // The library accepts reversed bounds and unlimited lengths, unlike Go.
  if (
    (b && a >= b) ||
    ![a, b].every((key) => /^[A-Za-z0-9]{0,64}$/.test(key))
  ) {
    throw new Error("invalid sort key bounds");
  }
  const key = generateKeyBetween(a || null, b || null);
  if (key.length > 64) throw new Error("exhausted sort key");
  return key;
}

export function sortKeyBefore(b: string) {
  return sortKeyBetween("", b);
}
export function sortKeyAfter(a: string) {
  return sortKeyBetween(a, "");
}

export function nextTaskSortKey(
  tasks: Record<string, WorkspaceTask>,
  folderId: string,
) {
  const last = Object.values(tasks)
    .filter((t) => t.folder_id === folderId)
    .reduce((max, t) => {
      const key = t.sort_key ?? "";
      return key > max ? key : max;
    }, "");
  return sortKeyAfter(last);
}

/**
 * Returns true if a ready task in `view.next_tasks` belongs to the focused
 * Today view (overdue, due today, or scheduled for today).
 */
export function isTodayFocusTask(
  board: WorkspaceBoard,
  view: BoardView,
  id: string,
  today: string,
): boolean {
  const task = board.tasks[id];
  if (!task || task.archived || task.status !== "open") return false;
  const dueDate = view.summary[id]?.effective_deadline?.slice(0, 10) ?? "";
  if (dueDate && dueDate <= today) return true;
  return Boolean(task.scheduled_date) && task.scheduled_date! <= today;
}

export function countTodayReadyTasks(
  board: WorkspaceBoard,
  view: BoardView,
  today: string,
): number {
  let count = 0;
  for (const id of view.next_tasks) {
    if (isTodayFocusTask(board, view, id, today)) count++;
  }
  return count;
}

export type TemplateAnchorMode = "end" | "start" | "none";

export interface WorkspaceTemplateTask {
  key: string;
  title: string;
  description?: string;
  estimate_min?: number | null;
  priority?: TaskPriority;
  offset_days?: number | null;
}

export interface WorkspaceTemplateEdge {
  before_key: string;
  after_key: string;
}

export interface WorkspaceTemplate {
  id: string;
  name: string;
  icon: string;
  color: string;
  anchor_mode: TemplateAnchorMode;
  tasks: WorkspaceTemplateTask[];
  edges: WorkspaceTemplateEdge[];
  built_in?: boolean;
  created_at: number;
  updated_at: number;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseIsoDateUtc(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addDaysIso(iso: string, deltaDays: number): string {
  if (!ISO_DATE_RE.test(iso)) return "";
  const ms = parseIsoDateUtc(iso) + deltaDays * 86_400_000;
  const d = new Date(ms);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function diffDaysIso(dateA: string, dateB: string): number {
  return Math.round((parseIsoDateUtc(dateA) - parseIsoDateUtc(dateB)) / 86_400_000);
}

export interface ExtractFolderTemplateOptions {
  id?: string;
  name: string;
  anchorMode: TemplateAnchorMode;
  includeDetails: boolean;
  now?: number;
}

export function extractFolderTemplate(
  board: WorkspaceBoard,
  folderId: string,
  options: ExtractFolderTemplateOptions,
): WorkspaceTemplate {
  const folder = board.folders[folderId];
  if (!folder) throw new Error(`folder not found: ${folderId}`);

  const rawTasks = Object.values(board.tasks).filter(
    (t) => t.folder_id === folderId && !t.archived,
  );
  const taskIdSet = new Set(rawTasks.map((t) => t.id));
  const internalEdges = board.edges.filter(
    (e) => taskIdSet.has(e.before_id) && taskIdSet.has(e.after_id),
  );
  const graph = index(
    internalEdges,
    rawTasks.map((t) => t.id),
  );
  const topoIds = topo(graph);
  const orderedIds =
    topoIds.length === rawTasks.length
      ? topoIds
      : rawTasks
          .slice()
          .sort((a, b) => compare(a.sort_key, b.sort_key) || compare(a.id, b.id))
          .map((t) => t.id);

  const taskDates = new Map<string, string>();
  for (const id of orderedIds) {
    const t = board.tasks[id];
    const d = (t.due || t.scheduled_date || "").slice(0, 10);
    if (ISO_DATE_RE.test(d)) taskDates.set(id, d);
  }

  let anchorDate = "";
  if (options.anchorMode !== "none" && taskDates.size > 0) {
    const sortedDates = Array.from(taskDates.values()).sort();
    anchorDate =
      options.anchorMode === "end"
        ? sortedDates[sortedDates.length - 1]
        : sortedDates[0];
  }

  const keyByTaskId = new Map<string, string>();
  const templateTasks: WorkspaceTemplateTask[] = orderedIds.map((id, idx) => {
    const key = `t${idx + 1}`;
    keyByTaskId.set(id, key);
    const t = board.tasks[id];
    const d = taskDates.get(id);
    const offset_days =
      options.anchorMode === "none" || !anchorDate || !d
        ? null
        : diffDaysIso(d, anchorDate);
    const item: WorkspaceTemplateTask = {
      key,
      title: t.title,
      offset_days,
    };
    if (options.includeDetails) {
      if (t.description) item.description = t.description;
      if (t.estimate_min != null) item.estimate_min = t.estimate_min;
      if (t.priority) item.priority = t.priority;
    }
    return item;
  });

  const templateEdges: WorkspaceTemplateEdge[] = internalEdges.map((e) => ({
    before_key: keyByTaskId.get(e.before_id)!,
    after_key: keyByTaskId.get(e.after_id)!,
  }));

  const now = options.now ?? Date.now();
  return {
    id: options.id ?? generateUUID(),
    name: options.name.trim() || folder.name,
    icon: folder.icon || "folder",
    color: folder.color || "#1B7A52",
    anchor_mode: options.anchorMode,
    tasks: templateTasks,
    edges: templateEdges,
    created_at: now,
    updated_at: now,
  };
}

export interface InstantiateTemplateOptions {
  folderName: string;
  targetDate?: string;
  existingFolders?: Record<string, WorkspaceFolder>;
  createId?: () => string;
}

export interface InstantiateTemplateResult {
  folderId: string;
  taskIdsByKey: Record<string, string>;
  ops: Array<
    | {
        type: "create_folder";
        folder: Pick<WorkspaceFolder, "id" | "name"> & Partial<WorkspaceFolder>;
      }
    | {
        type: "create_task";
        task: Pick<WorkspaceTask, "id" | "title"> & Partial<WorkspaceTask>;
      }
    | { type: "add_dependency"; edge: WorkspaceEdge }
  >;
}

export function instantiateTemplateOps(
  template: WorkspaceTemplate,
  options: InstantiateTemplateOptions,
): InstantiateTemplateResult {
  const createId = options.createId ?? (() => generateUUID());
  const folderId = createId();
  const rootLastKey = Object.values(options.existingFolders ?? {})
    .filter((f) => !f.parent_id)
    .reduce((max, f) => (f.sort_key > max ? f.sort_key : max), "");
  const folderSortKey = sortKeyAfter(rootLastKey);

  const ops: InstantiateTemplateResult["ops"] = [
    {
      type: "create_folder",
      folder: {
        id: folderId,
        parent_id: "",
        name: options.folderName.trim() || template.name,
        color: template.color || "#1B7A52",
        icon: template.icon || "folder",
        description: "",
        sort_mode: "manual",
        sort_key: folderSortKey,
        archived: false,
        hidden_from_next: false,
        pinned: false,
      },
    },
  ];

  const validTarget =
    template.anchor_mode !== "none" &&
    Boolean(options.targetDate && ISO_DATE_RE.test(options.targetDate));

  const taskIdsByKey: Record<string, string> = {};
  let prevTaskKey = "";
  for (const item of template.tasks) {
    const taskId = createId();
    taskIdsByKey[item.key] = taskId;
    prevTaskKey = sortKeyAfter(prevTaskKey);
    const computedDate =
      validTarget && item.offset_days != null
        ? addDaysIso(options.targetDate!, item.offset_days)
        : "";
    ops.push({
      type: "create_task",
      task: {
        id: taskId,
        folder_id: folderId,
        title: item.title,
        description: item.description ?? "",
        sort_key: prevTaskKey,
        status: "open",
        priority: item.priority ?? "",
        estimate_min: item.estimate_min ?? null,
        scheduled_date: computedDate || undefined,
        due: computedDate,
        due_from: "",
        start_date: "",
        paused: false,
        archived: false,
      },
    });
  }

  for (const e of template.edges) {
    const before_id = taskIdsByKey[e.before_key];
    const after_id = taskIdsByKey[e.after_key];
    if (before_id && after_id && before_id !== after_id) {
      ops.push({
        type: "add_dependency",
        edge: { before_id, after_id },
      });
    }
  }

  return { folderId, taskIdsByKey, ops };
}

export const BUILT_IN_TEMPLATES: WorkspaceTemplate[] = [
  {
    id: "builtin-software-release",
    name: "Software Release (vX.Y)",
    icon: "rocket",
    color: "#1B7A52",
    anchor_mode: "end",
    built_in: true,
    created_at: 0,
    updated_at: 0,
    tasks: [
      {
        key: "t1",
        title: "Verify DB migration rollback",
        estimate_min: 45,
        priority: "high",
        offset_days: -3,
      },
      {
        key: "t2",
        title: "Finalize SSE reconnect backoff",
        estimate_min: 90,
        priority: "high",
        offset_days: -2,
      },
      {
        key: "t3",
        title: "Run staging smoke suite & cut RC",
        estimate_min: 60,
        priority: "medium",
        offset_days: -1,
      },
      {
        key: "t4",
        title: "Publish release notes & changelog",
        estimate_min: 30,
        priority: "medium",
        offset_days: 0,
      },
    ],
    edges: [
      { before_key: "t1", after_key: "t2" },
      { before_key: "t2", after_key: "t3" },
      { before_key: "t3", after_key: "t4" },
    ],
  },
  {
    id: "builtin-weekly-sprint",
    name: "Weekly Sprint Cycle",
    icon: "layers",
    color: "#2563EB",
    anchor_mode: "start",
    built_in: true,
    created_at: 0,
    updated_at: 0,
    tasks: [
      {
        key: "t1",
        title: "Triage backlog & lock sprint scope",
        estimate_min: 45,
        offset_days: 0,
      },
      {
        key: "t2",
        title: "Implement core milestone PRs",
        estimate_min: 180,
        offset_days: 2,
      },
      {
        key: "t3",
        title: "Run QA pass & demo walkthrough",
        estimate_min: 60,
        offset_days: 4,
      },
    ],
    edges: [
      { before_key: "t1", after_key: "t2" },
      { before_key: "t2", after_key: "t3" },
    ],
  },
  {
    id: "builtin-paper-submission",
    name: "Research Paper Submission",
    icon: "book-open",
    color: "#7C3AED",
    anchor_mode: "end",
    built_in: true,
    created_at: 0,
    updated_at: 0,
    tasks: [
      {
        key: "t1",
        title: "Finalize benchmark experiments & tables",
        estimate_min: 180,
        offset_days: -5,
      },
      {
        key: "t2",
        title: "Draft methodology & evaluation sections",
        estimate_min: 150,
        offset_days: -3,
      },
      {
        key: "t3",
        title: "Advisor review & camera-ready polish",
        estimate_min: 90,
        offset_days: -1,
      },
      {
        key: "t4",
        title: "Upload PDF & artifact bundle",
        estimate_min: 30,
        offset_days: 0,
      },
    ],
    edges: [
      { before_key: "t1", after_key: "t2" },
      { before_key: "t2", after_key: "t3" },
      { before_key: "t3", after_key: "t4" },
    ],
  },
];
