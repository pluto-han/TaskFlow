import { ApiError } from "../../api/client";
import type { Batch, Operation } from "../../api/dag";
import {
  DEFAULT_WORKSPACE_PREFS,
  resolveWorkspacePrefs,
  type WorkspaceBoard,
  type WorkspaceEdge,
  type WorkspaceFolder,
  type WorkspacePrefs,
  type WorkspaceTask,
} from "../dag";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SORT_KEY_DIGITS =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const MIN_SORT_KEY = "A00000000000000000000000000";
const MAX_SORT_KEY_LENGTH = 64;
const VALID_SORT_MODES = new Set(["manual", "due", "start", "created"]);
const VALID_TASK_STATUSES = new Set(["open", "done", "dropped"]);
const VALID_PRIORITIES = new Set(["", "low", "medium", "high"]);

export function isValidUuid(id: string): boolean {
  return typeof id === "string" && UUID_RE.test(id);
}

function sortKeyIntegerSize(code: number): number {
  if (code >= 97 && code <= 122) return code - 97 + 2; // 'a'..'z'
  if (code >= 65 && code <= 90) return 90 - code + 2; // 'A'..'Z'
  return 0;
}

export function isValidSortKey(key: string): boolean {
  if (
    typeof key !== "string" ||
    key === "" ||
    key.length > MAX_SORT_KEY_LENGTH ||
    key === MIN_SORT_KEY
  ) {
    return false;
  }
  const n = sortKeyIntegerSize(key.charCodeAt(0));
  if (n === 0 || key.length < n || (key.length > n && key.endsWith("0"))) {
    return false;
  }
  for (let i = 1; i < key.length; i++) {
    if (!SORT_KEY_DIGITS.includes(key[i])) return false;
  }
  return true;
}

export function isValidDate(value: string, withTime: boolean): boolean {
  if (value === "") return true;
  if (typeof value !== "string") return false;
  const match = withTime
    ? /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(value)
    : /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(probe.getTime()) ||
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return false;
  }
  if (match[4] !== undefined) {
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return false;
  }
  return true;
}

export function isValidTimezone(tz: string): boolean {
  if (typeof tz !== "string" || tz === "" || tz === "Local") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function isValidPriority(priority: unknown): boolean {
  return (
    priority === undefined ||
    (typeof priority === "string" && VALID_PRIORITIES.has(priority))
  );
}

export function isValidTimeboxing(
  task: Pick<
    Partial<WorkspaceTask>,
    | "estimate_min"
    | "scheduled_date"
    | "scheduled_start_min"
    | "scheduled_duration_min"
  >,
): boolean {
  if (task.estimate_min !== undefined && task.estimate_min !== null) {
    if (
      !Number.isInteger(task.estimate_min) ||
      task.estimate_min < 1 ||
      task.estimate_min > 1440
    ) {
      return false;
    }
  }
  if (task.scheduled_date !== undefined && typeof task.scheduled_date !== "string") {
    return false;
  }
  const date = task.scheduled_date ?? "";
  const start = task.scheduled_start_min ?? null;
  const duration = task.scheduled_duration_min ?? null;
  if (date === "") {
    return start === null && duration === null;
  }
  if (!isValidDate(date, false)) return false;
  if (start === null && duration === null) return true;
  return (
    start !== null &&
    Number.isInteger(start) &&
    start >= 0 &&
    start < 1440 &&
    duration !== null &&
    Number.isInteger(duration) &&
    duration >= 1 &&
    duration <= 1440
  );
}

export function isValidPrefs(prefs: WorkspacePrefs): boolean {
  return (
    (prefs.week_start === "monday" || prefs.week_start === "sunday") &&
    (prefs.time_format === "24h" || prefs.time_format === "12h") &&
    Number.isInteger(prefs.work_start_min) &&
    Number.isInteger(prefs.work_end_min) &&
    prefs.work_start_min >= 0 &&
    prefs.work_start_min < prefs.work_end_min &&
    prefs.work_end_min <= 1440 &&
    (prefs.snap_minutes === 15 || prefs.snap_minutes === 30) &&
    Number.isInteger(prefs.default_duration_min) &&
    prefs.default_duration_min >= 15 &&
    prefs.default_duration_min <= 480 &&
    (prefs.list_density === "comfortable" || prefs.list_density === "compact") &&
    (prefs.right_panel_default === "schedule" ||
      prefs.right_panel_default === "collapsed")
  );
}

/**
 * Finds the deterministic shortest directed path from `from` to `to` in `edges`,
 * matching Go's `domaingraph.FindPath`.
 */
export function findDependencyPath(
  edges: WorkspaceEdge[],
  from: string,
  to: string,
): string[] | null {
  const out = new Map<string, string[]>();
  const seenEdge = new Set<string>();
  for (const e of edges) {
    const key = `${e.before_id}\0${e.after_id}`;
    if (seenEdge.has(key)) continue;
    seenEdge.add(key);
    let children = out.get(e.before_id);
    if (!children) {
      children = [];
      out.set(e.before_id, children);
    }
    children.push(e.after_id);
  }
  for (const children of out.values()) children.sort();

  const queue: string[] = [from];
  const prev = new Map<string, string>([[from, from]]);
  while (queue.length > 0) {
    const u = queue.shift()!;
    if (u === to) {
      const path: string[] = [u];
      let cur = u;
      while (cur !== from) {
        cur = prev.get(cur)!;
        path.push(cur);
      }
      path.reverse();
      return path;
    }
    for (const v of out.get(u) ?? []) {
      if (prev.has(v)) continue;
      prev.set(v, u);
      queue.push(v);
    }
  }
  return null;
}

function edgeEquals(a: WorkspaceEdge, b: WorkspaceEdge): boolean {
  return a.before_id === b.before_id && a.after_id === b.after_id;
}

function shallowEqualRecord(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const oa = a as Record<string, unknown>;
  const ob = b as Record<string, unknown>;
  const keysA = Object.keys(oa);
  const keysB = Object.keys(ob);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.prototype.hasOwnProperty.call(ob, k) || oa[k] !== ob[k]) {
      return false;
    }
  }
  return true;
}

function normalizeFolder(
  input: Partial<WorkspaceFolder> & Pick<WorkspaceFolder, "id" | "name">,
  prev?: WorkspaceFolder,
): WorkspaceFolder {
  return {
    id: input.id,
    parent_id: input.parent_id ?? "",
    name: input.name,
    color: input.color ?? "",
    icon: input.icon ?? "",
    description: input.description ?? "",
    sort_mode: input.sort_mode || prev?.sort_mode || "manual",
    sort_key: input.sort_key || prev?.sort_key || "a0",
    archived: Boolean(input.archived),
    hidden_from_next: Boolean(input.hidden_from_next),
    pinned: Boolean(input.pinned),
    version: (prev?.version ?? 0) + 1,
  };
}

function normalizeTask(
  input: Partial<WorkspaceTask> & Pick<WorkspaceTask, "id" | "title">,
  prev: WorkspaceTask | undefined,
  now: number,
  allocateNumber: () => number,
): WorkspaceTask {
  const status = input.status || "open";
  const isClosed = status === "done" || status === "dropped";
  const completed_at = !isClosed
    ? 0
    : !prev || prev.status !== status
      ? now
      : prev.completed_at ?? 0;

  const paused = Boolean(input.paused);
  const block_note = paused ? (input.block_note ?? "").trim() : "";
  const blocked_at = !paused
    ? undefined
    : input.blocked_at !== undefined && input.blocked_at > 0
      ? input.blocked_at
      : prev?.paused && prev.blocked_at
        ? prev.blocked_at
        : now;

  const task: WorkspaceTask = {
    id: input.id,
    folder_id: input.folder_id ?? "",
    title: input.title,
    description: input.description ?? "",
    sort_key: input.sort_key || prev?.sort_key || "a0",
    status,
    priority: input.priority ?? "",
    start_date: input.start_date ?? "",
    due_from: input.due_from ?? "",
    due: input.due ?? "",
    paused,
    archived: Boolean(input.archived),
    number: prev ? prev.number : allocateNumber(),
    created_at: prev ? prev.created_at : now,
    completed_at,
    version: (prev?.version ?? 0) + 1,
  };

  if (input.repeat && input.repeat.kind !== "none") {
    task.repeat = structuredClone(input.repeat);
  }
  if (block_note) {
    task.block_note = block_note;
  }
  if (blocked_at !== undefined) {
    task.blocked_at = blocked_at;
  }

  if (input.estimate_min !== undefined && input.estimate_min !== null) {
    task.estimate_min = input.estimate_min;
  }
  if (input.scheduled_date) {
    task.scheduled_date = input.scheduled_date;
  }
  if (
    input.scheduled_start_min !== undefined &&
    input.scheduled_start_min !== null
  ) {
    task.scheduled_start_min = input.scheduled_start_min;
  }
  if (
    input.scheduled_duration_min !== undefined &&
    input.scheduled_duration_min !== null
  ) {
    task.scheduled_duration_min = input.scheduled_duration_min;
  }

  return task;
}

function removeTask(board: WorkspaceBoard, id: string): void {
  delete board.tasks[id];
  delete board.next_order[id];
  board.edges = board.edges.filter(
    (e) => e.before_id !== id && e.after_id !== id,
  );
}

function removeFolder(board: WorkspaceBoard, id: string): void {
  delete board.folders[id];
  for (const f of Object.values(board.folders)) {
    if (f.parent_id === id) removeFolder(board, f.id);
  }
  for (const t of Object.values(board.tasks)) {
    if (t.folder_id === id) removeTask(board, t.id);
  }
}

export function validateBoard(board: WorkspaceBoard): void {
  const folderNames = new Set<string>();
  for (const f of Object.values(board.folders)) {
    const key = `${f.parent_id}\0${f.name}`;
    if (folderNames.has(key)) {
      throw new ApiError("CONFLICT", 409);
    }
    folderNames.add(key);
    if (
      f.name.trim() === "" ||
      f.name.includes("/") ||
      !isValidSortKey(f.sort_key) ||
      !VALID_SORT_MODES.has(f.sort_mode)
    ) {
      throw new ApiError("INVALID_REQUEST", 400);
    }
  }

  for (const t of Object.values(board.tasks)) {
    if (
      t.title.trim() === "" ||
      !isValidSortKey(t.sort_key) ||
      !VALID_TASK_STATUSES.has(t.status) ||
      !isValidDate(t.start_date, false) ||
      !isValidDate(t.due_from, true) ||
      !isValidDate(t.due, true)
    ) {
      throw new ApiError("INVALID_REQUEST", 400);
    }
    if (!isValidPriority(t.priority)) {
      throw new ApiError("INVALID_INPUT", 400);
    }
    if (!isValidTimeboxing(t)) {
      throw new ApiError("INVALID_INPUT", 400);
    }
    if (
      t.block_note !== undefined &&
      (typeof t.block_note !== "string" || t.block_note.length > 500)
    ) {
      throw new ApiError("INVALID_INPUT", 400);
    }
    if (
      t.blocked_at !== undefined &&
      (!Number.isInteger(t.blocked_at) || t.blocked_at < 0)
    ) {
      throw new ApiError("INVALID_INPUT", 400);
    }
    if (t.folder_id !== "" && !board.folders[t.folder_id]) {
      throw new ApiError("INVALID_REQUEST", 400);
    }
  }

  for (const [id, sortKey] of Object.entries(board.next_order)) {
    if (!board.tasks[id] || !isValidSortKey(sortKey)) {
      throw new ApiError("INVALID_REQUEST", 400);
    }
  }

  if (board.timezone && !isValidTimezone(board.timezone)) {
    throw new ApiError("INVALID_REQUEST", 400);
  }
}

function diffRecord<T>(
  a: Record<string, T>,
  b: Record<string, T>,
): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(a)) {
    if (
      !Object.prototype.hasOwnProperty.call(b, k) ||
      !shallowEqualRecord(v, b[k])
    ) {
      out[k] = v;
    }
  }
  return out;
}

function boardDifference(a: WorkspaceBoard, b: WorkspaceBoard): WorkspaceBoard {
  const d: WorkspaceBoard = {
    folders: diffRecord(a.folders, b.folders),
    tasks: diffRecord(a.tasks, b.tasks),
    next_order: diffRecord(a.next_order, b.next_order),
    edges: a.edges.filter((e) => !b.edges.some((o) => edgeEquals(e, o))),
    timezone: a.timezone !== b.timezone ? a.timezone : "",
  };
  if ((a.prefs_version ?? 0) !== (b.prefs_version ?? 0)) {
    d.prefs = a.prefs;
    d.prefs_version = a.prefs_version ?? 0;
  }
  return d;
}

function applyOp(
  board: WorkspaceBoard,
  op: Operation,
  now: number,
  allocateNumber: () => number,
): void {
  switch (op.type) {
    case "create_folder":
    case "update_folder": {
      const f = op.folder;
      if (!isValidUuid(f.id)) throw new ApiError("INVALID_REQUEST", 400);
      const prev = board.folders[f.id];
      const hasFolder = Boolean(prev);
      if (hasFolder !== (op.type === "update_folder")) {
        throw new ApiError("CONFLICT", 409);
      }
      if (
        hasFolder &&
        op.expected_version &&
        op.expected_version > 0 &&
        prev.version !== op.expected_version
      ) {
        throw new ApiError("CONFLICT", 409);
      }
      const nextFolder = normalizeFolder(f, prev);
      board.folders[f.id] = nextFolder;
      for (
        let p = nextFolder.parent_id;
        p !== "";
        p = board.folders[p]?.parent_id ?? ""
      ) {
        if (p === f.id || !board.folders[p]) {
          throw new ApiError("INVALID_REQUEST", 400);
        }
      }
      return;
    }
    case "delete_folder": {
      if (!board.folders[op.folder.id]) {
        throw new ApiError("INVALID_REQUEST", 400);
      }
      removeFolder(board, op.folder.id);
      return;
    }
    case "create_task":
    case "update_task": {
      const t = op.task;
      if (!isValidUuid(t.id)) throw new ApiError("INVALID_REQUEST", 400);
      if (!isValidPriority(t.priority)) {
        throw new ApiError("INVALID_INPUT", 400);
      }
      if (!isValidTimeboxing(t)) {
        throw new ApiError("INVALID_INPUT", 400);
      }
      const prev = board.tasks[t.id];
      const hasTask = Boolean(prev);
      if (hasTask !== (op.type === "update_task")) {
        throw new ApiError("CONFLICT", 409);
      }
      if (
        hasTask &&
        op.expected_version &&
        op.expected_version > 0 &&
        prev.version !== op.expected_version
      ) {
        throw new ApiError("CONFLICT", 409);
      }
      board.tasks[t.id] = normalizeTask(t, prev, now, allocateNumber);
      return;
    }
    case "delete_task": {
      if (!board.tasks[op.task.id]) {
        throw new ApiError("INVALID_REQUEST", 400);
      }
      removeTask(board, op.task.id);
      return;
    }
    case "add_dependency":
    case "remove_dependency": {
      const { before_id, after_id } = op.edge;
      if (!board.tasks[before_id] || !board.tasks[after_id]) {
        throw new ApiError("INVALID_REQUEST", 400);
      }
      const idx = board.edges.findIndex((e) => edgeEquals(e, op.edge));
      if (op.type === "add_dependency" && idx < 0) {
        const cyclePath = findDependencyPath(board.edges, after_id, before_id);
        if (cyclePath) {
          throw new ApiError("CYCLE_DETECTED", 409, undefined, cyclePath);
        }
        board.edges.push({ before_id, after_id });
      } else if (op.type === "remove_dependency" && idx >= 0) {
        board.edges.splice(idx, 1);
      }
      return;
    }
    case "set_next_order": {
      if (!board.tasks[op.task.id]) {
        throw new ApiError("INVALID_REQUEST", 400);
      }
      if (op.sort_key === "") {
        delete board.next_order[op.task.id];
      } else {
        board.next_order[op.task.id] = op.sort_key;
      }
      return;
    }
    case "set_prefs": {
      if (!op.prefs || (op.expected_version !== undefined && op.expected_version < 0)) {
        throw new ApiError("INVALID_INPUT", 400);
      }
      const merged = resolveWorkspacePrefs({ ...DEFAULT_WORKSPACE_PREFS, ...op.prefs });
      if (!isValidPrefs(merged)) {
        throw new ApiError("INVALID_INPUT", 400);
      }
      const currentVersion = board.prefs_version ?? 0;
      if (
        op.expected_version &&
        op.expected_version > 0 &&
        op.expected_version !== currentVersion
      ) {
        throw new ApiError("CONFLICT", 409);
      }
      board.prefs = merged;
      board.prefs_version = currentVersion + 1;
      return;
    }
    case "set_timezone": {
      if (!isValidTimezone(op.timezone)) {
        throw new ApiError("INVALID_REQUEST", 400);
      }
      board.timezone = op.timezone;
      return;
    }
    default:
      throw new ApiError("INVALID_REQUEST", 400);
  }
}

function finalizeEffects(
  current: WorkspaceBoard,
  next: WorkspaceBoard,
): Batch["effects"] {
  const before = boardDifference(current, next);
  const after = boardDifference(next, current);
  // Touch tasks affected by edge or next_order changes to invalidate stale undos.
  function touch(id: string) {
    const oldTask = current.tasks[id];
    const curTask = next.tasks[id];
    if (oldTask && curTask && oldTask.version === curTask.version) {
      const bumped = { ...curTask, version: curTask.version + 1 };
      next.tasks[id] = bumped;
      before.tasks[id] = oldTask;
      after.tasks[id] = bumped;
    }
  }
  for (const part of [before, after]) {
    for (const e of part.edges) {
      touch(e.before_id);
      touch(e.after_id);
    }
    for (const id of Object.keys(part.next_order)) {
      touch(id);
    }
  }
  return { before, after };
}

export interface LocalPlanResult {
  board: WorkspaceBoard;
  effects: Batch["effects"];
  nextTaskNumber: number;
}

export function planLocalMutation(
  current: WorkspaceBoard,
  ops: Operation[],
  options: { now?: number; nextTaskNumber?: number } = {},
): LocalPlanResult {
  if (ops.length === 0) {
    throw new ApiError("INVALID_REQUEST", 400);
  }
  const base: WorkspaceBoard = {
    ...current,
    prefs: resolveWorkspacePrefs(current.prefs),
    prefs_version: current.prefs_version ?? 0,
  };
  const next = structuredClone(base);
  const now = options.now ?? Date.now();
  let counter =
    options.nextTaskNumber ??
    Math.max(
      1,
      ...Object.values(base.tasks).map((t) => (t.number || 0) + 1),
    );
  const allocateNumber = () => counter++;

  for (const op of ops) {
    applyOp(next, op, now, allocateNumber);
  }
  validateBoard(next);

  const effects = finalizeEffects(base, next);
  return { board: next, effects, nextTaskNumber: counter };
}

function restoreMap<T>(
  current: Record<string, T>,
  after: Record<string, T>,
  before: Record<string, T>,
): boolean {
  for (const [id, v] of Object.entries(after)) {
    if (
      !Object.prototype.hasOwnProperty.call(current, id) ||
      !shallowEqualRecord(current[id], v)
    ) {
      return false;
    }
    delete current[id];
  }
  for (const [id, v] of Object.entries(before)) {
    if (Object.prototype.hasOwnProperty.call(current, id)) {
      return false;
    }
    current[id] = structuredClone(v);
  }
  return true;
}

export function planLocalUndo(
  current: WorkspaceBoard,
  targetEffects: Batch["effects"],
): { board: WorkspaceBoard; effects: Batch["effects"] } {
  const base: WorkspaceBoard = {
    ...current,
    prefs: resolveWorkspacePrefs(current.prefs),
    prefs_version: current.prefs_version ?? 0,
  };
  const next = structuredClone(base);
  const { before: p, after: a } = targetEffects;

  if (
    !restoreMap(next.tasks, a.tasks, p.tasks) ||
    !restoreMap(next.folders, a.folders, p.folders) ||
    !restoreMap(next.next_order, a.next_order, p.next_order)
  ) {
    throw new ApiError("UNDO_CONFLICT", 409);
  }

  for (const [id, f] of Object.entries(p.folders)) {
    next.folders[id] = {
      ...structuredClone(f),
      version: Math.max(f.version, a.folders[id]?.version ?? 0) + 1,
    };
  }
  for (const [id, t] of Object.entries(p.tasks)) {
    next.tasks[id] = {
      ...structuredClone(t),
      version: Math.max(t.version, a.tasks[id]?.version ?? 0) + 1,
    };
  }

  if (a.prefs) {
    if (
      (next.prefs_version ?? 0) !== (a.prefs_version ?? 0) ||
      !shallowEqualRecord(next.prefs, a.prefs) ||
      !p.prefs
    ) {
      throw new ApiError("UNDO_CONFLICT", 409);
    }
    next.prefs = structuredClone(p.prefs);
    next.prefs_version = (next.prefs_version ?? 0) + 1;
  }

  if (a.timezone) {
    if (next.timezone !== a.timezone) {
      throw new ApiError("UNDO_CONFLICT", 409);
    }
    next.timezone = p.timezone;
  }

  for (const edge of a.edges) {
    const idx = next.edges.findIndex((e) => edgeEquals(e, edge));
    if (idx < 0) throw new ApiError("UNDO_CONFLICT", 409);
    next.edges.splice(idx, 1);
  }
  for (const edge of p.edges) {
    next.edges.push({ ...edge });
  }

  try {
    validateBoard(next);
  } catch {
    throw new ApiError("UNDO_CONFLICT", 409);
  }

  const effects = finalizeEffects(base, next);
  return { board: next, effects };
}
