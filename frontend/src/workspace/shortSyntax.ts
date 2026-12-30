import type { TaskPriority, WorkspaceBoard } from "./dag";

export function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function resolveTimezone(timezone?: string): string {
  return timezone || browserTimezone();
}

export function workspaceDate(timezone: string) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: resolveTimezone(timezone),
  }).format(new Date());
}
export function plusDays(today: string, days: number) {
  const d = new Date(today + "T00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function folderOptions(folders: WorkspaceBoard["folders"]) {
  return Object.values(folders)
    .filter((f) => !f.archived)
    .map(({ id, name, parent_id }) => {
      let path = name;
      for (let f = folders[parent_id]; f; f = folders[f.parent_id])
        path = f.name + "/" + path;
      return { id, name, path };
    });
}
const weekdays = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
function dateValue(text: string, today: string) {
  const value = text.toLowerCase().replace(/^(?:@?due:|next )/, "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(value + "T00:00Z");
    return Number.isFinite(date.getTime()) &&
      date.toISOString().startsWith(value)
      ? value
      : "";
  }
  if (value === "today") return today;
  if (value === "nextweek" || value === "next-week") return plusDays(today, 7);
  const time = /^tomorrow(?: (1[0-2]|[1-9])(am|pm))?$/.exec(value);
  if (time) {
    const hour = (Number(time[1]) % 12) + (time[2] === "pm" ? 12 : 0);
    return (
      plusDays(today, 1) +
      (time[1] ? "T" + String(hour).padStart(2, "0") + ":00" : "")
    );
  }
  if (/^in \d{1,4}d$/.test(value))
    return plusDays(today, parseInt(value.slice(3)));
  const day = weekdays.indexOf(value);
  return day < 0
    ? ""
    : plusDays(today, (day - new Date(today).getUTCDay() + 7) % 7 || 7);
}

type Token = {
  id: string;
  raw: string;
  start: number;
  kind: "folder" | "due" | "priority" | "tag" | "duration";
  value: string;
};

function parseDurationMinutes(raw: string): number | null {
  const m = /^(?:(\d{1,2})h(?:(\d{1,2})m)?|(\d{1,3})m)$/i.exec(raw);
  if (!m) return null;
  const hours = m[1] ? Number(m[1]) : 0;
  const mins = m[2] ? Number(m[2]) : m[3] ? Number(m[3]) : 0;
  const total = hours * 60 + mins;
  return total > 0 && total <= 1440 ? total : null;
}

export function shortSyntax(
  input: string,
  folders: ReturnType<typeof folderOptions>,
  today: string,
  dismissed: ReadonlySet<string> = new Set(),
) {
  // Consume quoted names as one token, including any date-like words inside.
  const matches = [
    ...input.matchAll(
      /(?<!\S)(?:@folder:(?:"[^"]*"|[^"\s]+)|@due:\S*|@priority:(?:high|medium|low)|@"[^"]*"|@[^"\s]+|due:\S*|today|tomorrow(?: (?:1[0-2]|[1-9])(?:am|pm))?|next (?:sun|mon|tue|wed|thu|fri|sat)|in \d{1,4}d|\d{1,2}h(?:\d{1,2}m)?|\d{1,3}m|#[\p{L}\p{N}_-]+)(?=\s|$)/giu,
    ),
  ];
  const explicit = matches.some((m) => /^@?due:/i.test(m[0]));
  const tokens: Token[] = [];
  let folderId = "",
    due = "",
    priority: TaskPriority = "",
    estimateMin: number | null = null,
    title = "",
    cursor = 0;
  for (const match of matches) {
    const raw = match[0],
      start = match.index,
      id = start + ":" + raw;
    if (dismissed.has(id)) continue;
    if (raw.startsWith("#")) {
      tokens.push({ id, start, raw, kind: "tag", value: raw });
      continue;
    }
    if (/^@priority:/i.test(raw)) {
      if (priority) continue;
      const level = raw.slice("@priority:".length).toLowerCase();
      if (level !== "high" && level !== "medium" && level !== "low") continue;
      priority = level;
      tokens.push({
        id,
        start,
        raw,
        kind: "priority",
        value: level[0].toUpperCase() + level.slice(1),
      });
    } else if (/^@due:/i.test(raw)) {
      if (due) continue;
      due = dateValue(raw, today);
      if (!due) continue;
      tokens.push({ id, start, raw, kind: "due", value: due });
    } else if (raw.startsWith("@")) {
      const stripped = /^@folder:/i.test(raw)
        ? raw.slice("@folder:".length)
        : raw.slice(1);
      const name = stripped.replace(/^"|"$/g, "").toLowerCase();
      const found = folders.filter(
        (f) => f.path.toLowerCase() === name || f.name.toLowerCase() === name,
      );
      if (folderId || found.length !== 1) continue;
      folderId = found[0].id;
      tokens.push({ id, start, raw, kind: "folder", value: found[0].path });
    } else if (/^\d/.test(raw)) {
      if (estimateMin !== null) continue;
      const mins = parseDurationMinutes(raw);
      if (mins === null) continue;
      estimateMin = mins;
      tokens.push({ id, start, raw, kind: "duration", value: raw.toLowerCase() });
    } else {
      if (due || explicit !== /^@?due:/i.test(raw)) continue;
      due = dateValue(raw, today);
      if (!due) continue;
      tokens.push({ id, start, raw, kind: "due", value: due });
    }
    title += input.slice(cursor, start);
    cursor = start + raw.length;
    if (input[cursor] === " ") cursor++;
  }
  return {
    title: (title + input.slice(cursor)).trim(),
    folderId,
    due,
    priority,
    estimateMin,
    tokens,
  };
}
