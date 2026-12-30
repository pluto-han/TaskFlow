import type { Operation } from "../api/dag";
import { sortKeyAfter, type WorkspaceBoard, type WorkspaceTask } from "./dag";

export class ImportError extends Error {}

/** Portable workspace snapshot. Server-owned fields are ignored on import. */
export function exportWorkspaceJSON(board: WorkspaceBoard, now = new Date()) {
  const { timezone, folders, tasks, edges, next_order } = board;
  return JSON.stringify(
    {
      version: 1,
      exported_at: now.toISOString(),
      timezone,
      folders,
      tasks,
      edges,
      next_order,
    },
    null,
    2,
  );
}

const validId = (id: unknown): id is string =>
  typeof id === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);

function fnv(text: string, seed: number) {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

// Same file, same IDs: importing a file twice skips rows created the first time.
function idFactory(rawText: string) {
  const base = [1, 2].map((s) => fnv(rawText, 2166136261 ^ s).toString(16));
  return (key: string) => {
    const hex = [3, 4, 5, 6]
      .map((s) =>
        fnv(`${base.join("")}:${key}`, 2166136261 ^ s)
          .toString(16)
          .padStart(8, "0"),
      )
      .join("");
    const variant = ((parseInt(hex[16], 16) & 3) | 8).toString(16);
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  };
}

/** Accumulates create ops while keeping sibling names unique and keys ordered. */
function builder(board: WorkspaceBoard) {
  const ops: Operation[] = [];
  const names = new Set(
    Object.values(board.folders).map((f) => `${f.parent_id}/${f.name}`),
  );
  const last = new Map<string, string>();
  function after(scope: string, key: string) {
    if (key > (last.get(scope) ?? "")) last.set(scope, key);
  }
  for (const f of Object.values(board.folders))
    after("f:" + f.parent_id, f.sort_key);
  for (const t of Object.values(board.tasks))
    after("t:" + t.folder_id, t.sort_key);
  function next(scope: string) {
    const key = sortKeyAfter(last.get(scope) ?? "");
    last.set(scope, key);
    return key;
  }
  return {
    ops,
    folder(id: string, name: string, parent_id = "") {
      if (board.folders[id]) return id;
      const clean = name.replaceAll("/", "-").trim() || "Untitled";
      let unique = clean;
      for (let n = 2; names.has(`${parent_id}/${unique}`); n++)
        unique = `${clean} (${n})`;
      names.add(`${parent_id}/${unique}`);
      ops.push({
        type: "create_folder",
        folder: {
          id,
          name: unique,
          parent_id,
          sort_key: next("f:" + parent_id),
        },
      });
      return id;
    },
    task(task: Pick<WorkspaceTask, "id" | "title"> & Partial<WorkspaceTask>) {
      if (board.tasks[task.id] || !task.title.trim()) return;
      const folder_id = task.folder_id ?? "";
      ops.push({
        type: "create_task",
        task: { ...task, folder_id, sort_key: next("t:" + folder_id) },
      });
    },
    done() {
      if (!ops.length) throw new ImportError("Nothing new to import.");
      return ops;
    },
  };
}

function isoDate(value: unknown) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/.exec(
    typeof value === "string" ? value.trim() : "",
  );
  if (!m) return "";
  const day = new Date(m[1] + "T00:00:00Z");
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== m[1])
    return "";
  return m[2] ? `${m[1]}T${m[2]}` : m[1];
}

export function parseCSV(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') field += text[i++];
      else quoted = false;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (quoted) throw new ImportError("The CSV file has an unclosed quote.");
  if (field || row.length) rows.push([...row, field]);
  return rows.filter((r) => r.some((cell) => cell.trim()));
}

function todoistCSV(rawText: string, board: WorkspaceBoard) {
  const [header, ...rows] = parseCSV(rawText);
  const columns = header.map((h) => h.trim().toUpperCase());
  const col = (name: string) => columns.indexOf(name);
  const [type, content, description, date] = [
    "TYPE",
    "CONTENT",
    "DESCRIPTION",
    "DATE",
  ].map(col);
  if (type < 0 || content < 0)
    throw new ImportError(
      "Expected a Todoist CSV with TYPE and CONTENT columns.",
    );
  const id = idFactory(rawText);
  const b = builder(board);
  const root = b.folder(id("root"), "Todoist import");
  let folder = root;
  rows.forEach((row, i) => {
    const kind = row[type]?.trim().toLowerCase();
    const title = row[content]?.trim() ?? "";
    if (kind === "section" && title)
      folder = b.folder(id(`section:${i}`), title, root);
    else if (kind === "task")
      b.task({
        id: id(`task:${i}`),
        title,
        description: description < 0 ? "" : (row[description] ?? ""),
        folder_id: folder,
        due: date < 0 ? "" : isoDate(row[date]),
      });
  });
  return b.done();
}

type Row = Record<string, unknown>;
const rows = (value: unknown): Row[] =>
  Array.isArray(value)
    ? value.filter((v): v is Row => !!v && typeof v === "object")
    : [];
const text = (value: unknown) =>
  typeof value === "string" || typeof value === "number" ? String(value) : "";

function todoistJSON(data: unknown, rawText: string, board: WorkspaceBoard) {
  const root = (Array.isArray(data) ? { items: data } : data) as Row;
  const items = rows(root.items ?? root.tasks);
  if (!items.length) throw new ImportError("No Todoist tasks found.");
  const projects = new Map(rows(root.projects).map((p) => [text(p.id), p]));
  const sections = new Map(rows(root.sections).map((s) => [text(s.id), s]));
  const id = idFactory(rawText);
  const b = builder(board);
  const created = new Map<string, string>();
  let fallback = "";
  function project(key: string, seen = new Set<string>()): string {
    const p = projects.get(key);
    if (!p || seen.has(key))
      return (fallback ||= b.folder(id("root"), "Todoist import"));
    if (!created.has("p:" + key)) {
      seen.add(key);
      const parent = text(p.parent_id);
      const parentFolder =
        parent && projects.has(parent) ? project(parent, seen) : "";
      created.set(
        "p:" + key,
        b.folder(id("p:" + key), text(p.name), parentFolder),
      );
    }
    return created.get("p:" + key)!;
  }
  function section(key: string, projectKey: string) {
    const s = sections.get(key);
    const parent = project(text(s?.project_id) || projectKey);
    if (!s) return parent;
    if (!created.has("s:" + key))
      created.set("s:" + key, b.folder(id("s:" + key), text(s.name), parent));
    return created.get("s:" + key)!;
  }
  items.forEach((item, i) => {
    const due = (item.due ?? {}) as Row;
    const projectKey = text(item.project_id);
    const sectionKey = text(item.section_id);
    b.task({
      id: id(`task:${text(item.id) || i}`),
      title: text(item.content).trim(),
      description: text(item.description),
      folder_id: sectionKey
        ? section(sectionKey, projectKey)
        : project(projectKey),
      due: isoDate(due.datetime ?? due.date),
      status:
        item.checked === true || item.is_completed === true ? "done" : "open",
    });
  });
  return b.done();
}

/** Convert a Todoist CSV (single project) or JSON export into create operations. */
export function parseTodoistImport(rawText: string, board: WorkspaceBoard) {
  const raw = rawText.replace(/^\uFEFF/, "").trim();
  if (!raw) throw new ImportError("The import is empty.");
  if (raw.startsWith("{") || raw.startsWith("[")) {
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new ImportError("The JSON file is malformed.");
    }
    return todoistJSON(data, raw, board);
  }
  return todoistCSV(raw, board);
}

/** Restore a TaskFlow export, skipping rows that already exist on the board. */
export function parseTaskFlowImport(rawText: string, board: WorkspaceBoard) {
  let data: Row;
  try {
    data = JSON.parse(rawText.replace(/^\uFEFF/, ""));
  } catch {
    throw new ImportError("The JSON file is malformed.");
  }
  if (
    !data ||
    data.version !== 1 ||
    typeof data.tasks !== "object" ||
    !data.tasks
  )
    throw new ImportError("Expected a TaskFlow export (version 1).");
  const folders = Object.values((data.folders ?? {}) as Row) as Row[];
  const tasks = Object.values(data.tasks as Row) as Row[];
  const edges = rows(data.edges);
  const order = (data.next_order ?? {}) as Row;
  const folderIds = new Set(folders.map((f) => f.id));
  const taskIds = new Set(tasks.map((t) => t.id));
  if (
    ![...folderIds, ...taskIds].every(validId) ||
    folders.some((f) => f.parent_id && !folderIds.has(f.parent_id)) ||
    tasks.some((t) => t.folder_id && !folderIds.has(t.folder_id)) ||
    edges.some((e) => !taskIds.has(e.before_id) || !taskIds.has(e.after_id))
  )
    throw new ImportError("The TaskFlow export has invalid references.");
  const ops: Operation[] = [];
  const names = new Set(
    Object.values(board.folders).map((f) => `${f.parent_id}/${f.name}`),
  );
  const added = new Set<unknown>();
  function folder(f: Row, seen = new Set<unknown>()) {
    if (added.has(f.id) || board.folders[f.id as string]) return;
    if (seen.has(f.id)) throw new ImportError("The folder tree has a cycle.");
    seen.add(f.id);
    const parent = folders.find((p) => p.id === f.parent_id);
    if (parent) folder(parent, seen);
    added.add(f.id);
    const parent_id = text(f.parent_id);
    const clean = text(f.name).replaceAll("/", "-").trim() || "Untitled";
    let name = clean;
    for (let n = 2; names.has(`${parent_id}/${name}`); n++)
      name = `${clean} (${n})`;
    names.add(`${parent_id}/${name}`);
    ops.push({
      type: "create_folder",
      folder: {
        id: f.id as string,
        name,
        parent_id,
        description: text(f.description),
        color: text(f.color),
        icon: text(f.icon),
        sort_key: text(f.sort_key) || "a0",
        sort_mode:
          (["manual", "due", "start", "created"] as const).find(
            (m) => m === f.sort_mode,
          ) ?? "manual",
        archived: f.archived === true,
        hidden_from_next: f.hidden_from_next === true,
        pinned: f.pinned === true,
      },
    });
  }
  folders.forEach((f) => folder(f));
  for (const t of tasks) {
    if (board.tasks[t.id as string]) continue;
    const title = text(t.title).trim();
    if (!title) throw new ImportError("Every task needs a title.");
    const priority = (["low", "medium", "high"] as const).find(
      (p) => p === t.priority,
    );
    const estimateMin =
      typeof t.estimate_min === "number" &&
      Number.isInteger(t.estimate_min) &&
      t.estimate_min > 0 &&
      t.estimate_min <= 1440
        ? t.estimate_min
        : null;
    const schedDate = isoDate(t.scheduled_date).slice(0, 10);
    const schedStart =
      typeof t.scheduled_start_min === "number" &&
      Number.isInteger(t.scheduled_start_min) &&
      t.scheduled_start_min >= 0 &&
      t.scheduled_start_min < 1440
        ? t.scheduled_start_min
        : null;
    const schedDur =
      typeof t.scheduled_duration_min === "number" &&
      Number.isInteger(t.scheduled_duration_min) &&
      t.scheduled_duration_min > 0 &&
      t.scheduled_duration_min <= 1440
        ? t.scheduled_duration_min
        : null;
    const hasSchedule =
      Boolean(schedDate) && schedStart !== null && schedDur !== null;
    ops.push({
      type: "create_task",
      task: {
        id: t.id as string,
        title,
        folder_id: text(t.folder_id),
        description: text(t.description),
        sort_key: text(t.sort_key) || "a0",
        status:
          (["open", "done", "dropped"] as const).find((s) => s === t.status) ??
          "open",
        ...(priority ? { priority } : {}),
        ...(estimateMin !== null ? { estimate_min: estimateMin } : {}),
        ...(hasSchedule
          ? {
              scheduled_date: schedDate,
              scheduled_start_min: schedStart,
              scheduled_duration_min: schedDur,
            }
          : {}),
        start_date: isoDate(t.start_date).slice(0, 10),
        due_from: isoDate(t.due_from),
        due: isoDate(t.due),
        paused: t.paused === true,
        archived: t.archived === true,
      },
    });
  }
  for (const e of edges) {
    const edge = {
      before_id: e.before_id as string,
      after_id: e.after_id as string,
    };
    if (
      !board.edges.some(
        (x) => x.before_id === edge.before_id && x.after_id === edge.after_id,
      )
    )
      ops.push({ type: "add_dependency", edge });
  }
  for (const [id, key] of Object.entries(order))
    if (
      taskIds.has(id) &&
      !board.next_order[id] &&
      typeof key === "string" &&
      key
    )
      ops.push({ type: "set_next_order", task: { id }, sort_key: key });
  if (!ops.length) throw new ImportError("Nothing new to import.");
  return ops;
}

/** Route pasted or uploaded text to the matching importer. */
export function parseImport(rawText: string, board: WorkspaceBoard) {
  const raw = rawText.replace(/^\uFEFF/, "").trim();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    /* CSV, or malformed JSON reported by the Todoist parser. */
  }
  const obj = data as Row | undefined;
  if (obj?.version === 1) return parseTaskFlowImport(raw, board);
  if (
    obj?.schema_version === 1 &&
    obj.board &&
    typeof obj.board === "object"
  ) {
    return parseTaskFlowImport(
      JSON.stringify({ version: 1, ...(obj.board as Row) }),
      board,
    );
  }
  return parseTodoistImport(raw, board);
}
