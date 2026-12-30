import type { TaskPriority, WorkspaceBoard } from "./dag";
import type { RepeatRule } from "./repeat";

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

export type QuickAddLocale = "en" | (string & {});

export interface QuickAddToken {
  id: string;
  raw: string;
  start: number;
  end: number;
  kind: "folder" | "due" | "time" | "priority" | "tag" | "duration" | "repeat";
  value: string;
}

export interface QuickAddParseContext {
  folders: ReturnType<typeof folderOptions>;
  today: string;
  dismissed?: ReadonlySet<string>;
}

export interface QuickAddResult {
  title: string;
  folderId: string;
  due: string;
  scheduledDate: string;
  scheduledStartMin: number | null;
  scheduledDurationMin: number | null;
  priority: TaskPriority;
  estimateMin: number | null;
  repeat?: RepeatRule;
  tokens: QuickAddToken[];
}

export type LocaleParser = (
  input: string,
  ctx: QuickAddParseContext,
) => QuickAddResult;

const weekdays = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function parseClockMinutes(clock: string): number | null {
  const ampm = /^(1[0-2]|[1-9])(?::([0-5]\d))?(am|pm)$/i.exec(clock);
  if (ampm) {
    const h = (Number(ampm[1]) % 12) + (ampm[3].toLowerCase() === "pm" ? 12 : 0);
    const m = ampm[2] ? Number(ampm[2]) : 0;
    return h * 60 + m;
  }
  const h24 = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(clock);
  if (h24) {
    return Number(h24[1]) * 60 + Number(h24[2]);
  }
  return null;
}

function formatClock24(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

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

function parseDurationMinutes(raw: string): number | null {
  const m = /^(?:(\d{1,2})h(?:(\d{1,2})m)?|(\d{1,3})m)$/i.exec(raw);
  if (!m) return null;
  const hours = m[1] ? Number(m[1]) : 0;
  const mins = m[2] ? Number(m[2]) : m[3] ? Number(m[3]) : 0;
  const total = hours * 60 + mins;
  return total > 0 && total <= 1440 ? total : null;
}

function parseTimeRange(
  raw: string,
  today: string,
): { date: string; startMin: number; durationMin: number } | null {
  const m =
    /^(?:(today|tomorrow)\s+)?((?:1[0-2]|[1-9])(?::[0-5]\d)?(?:am|pm)|(?:[01]?\d|2[0-3]):[0-5]\d)\s*[-–]\s*((?:1[0-2]|[1-9])(?::[0-5]\d)?(?:am|pm)|(?:[01]?\d|2[0-3]):[0-5]\d)$/i.exec(
      raw,
    );
  if (!m) return null;
  const startMin = parseClockMinutes(m[2]);
  const endMin = parseClockMinutes(m[3]);
  if (startMin === null || endMin === null || endMin <= startMin) return null;
  const dateWord = m[1]?.toLowerCase();
  const date =
    dateWord === "tomorrow" ? plusDays(today, 1) : dateWord === "today" ? today : "";
  return { date, startMin, durationMin: endMin - startMin };
}

function parseRepeatPhrase(
  raw: string,
): { rule: RepeatRule; label: string } | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, " ");

  // Within-period (flexible): "within week", "within the month", "within this quarter"
  const withinEn = /^within (?:(?:a|the|this) )?(week|month|quarter)$/.exec(s);
  if (withinEn) {
    const period = withinEn[1] as "week" | "month" | "quarter";
    return {
      rule: { kind: "within_period", period, target_count: 1 },
      label: `Within ${period}`,
    };
  }
  const withinZh = /^[本每](周|月|季度?)内$/.exec(s);
  if (withinZh) {
    const period =
      withinZh[1] === "周"
        ? "week"
        : withinZh[1] === "月"
          ? "month"
          : "quarter";
    return {
      rule: { kind: "within_period", period, target_count: 1 },
      label: `Within ${period}`,
    };
  }

  // Frequency targets: "twice a week", "3x/week", "2 times a month", "once a day"
  const freqEn =
    /^(once|twice|(\d{1,2})x|(\d{1,2}) times?)(?: (?:a |per )?|\s*\/\s*)(day|week|month|quarter|year)$/.exec(
      s,
    );
  if (freqEn) {
    const word = freqEn[1];
    const numStr = freqEn[2] || freqEn[3];
    const unit = freqEn[4] as
      | "day"
      | "week"
      | "month"
      | "quarter"
      | "year";
    const count =
      word === "once" ? 1 : word === "twice" ? 2 : Math.max(1, parseInt(numStr, 10));
    if (count === 1) {
      if (unit === "day") return { rule: { kind: "daily" }, label: "Daily" };
      if (unit === "week") return { rule: { kind: "weekly" }, label: "Weekly" };
      if (unit === "month") return { rule: { kind: "monthly" }, label: "Monthly" };
      if (unit === "quarter")
        return { rule: { kind: "monthly", interval: 3 }, label: "Every 3 months" };
      return { rule: { kind: "monthly", interval: 12 }, label: "Yearly" };
    }
    if (unit === "week" || unit === "month" || unit === "quarter") {
      return {
        rule: { kind: "within_period", period: unit, target_count: count },
        label: `Within ${unit} · ${count}x`,
      };
    }
  }
  const freqZh = /^每(周|月|季度?)(\d{1,2})次$/.exec(s);
  if (freqZh) {
    const period =
      freqZh[1] === "周" ? "week" : freqZh[1] === "月" ? "month" : "quarter";
    const count = Math.max(1, parseInt(freqZh[2], 10));
    return {
      rule: { kind: "within_period", period, target_count: count },
      label: count > 1 ? `Within ${period} · ${count}x` : `Within ${period}`,
    };
  }

  // End of month
  if (
    /^(?:end of (?:the )?month|every (?:month end|end of month)|month[- ]end|eom|last day of (?:(?:every|each|the) )?month|每月底|每月最后一天|月底)$/.test(
      s,
    )
  ) {
    return { rule: { kind: "end_of_month" }, label: "End of month" };
  }

  // Weekdays
  if (
    /^(?:(?:on )?weekdays?|(?:every|each) (?:weekday|work ?day)|workdays?|mon(?:\s*[-–]\s*|\s+to\s+)fri|monday(?:\s*[-–]\s*|\s+to\s+)friday|每个?工作日|工作日)$/.test(
      s,
    )
  ) {
    return { rule: { kind: "weekdays" }, label: "Weekdays" };
  }

  // Biweekly
  if (
    /^(?:bi-?weekly|fortnightly|(?:every|each) (?:other week|(?:2|two) weeks)|每(?:两|2)周|隔周|双周)$/.test(
      s,
    )
  ) {
    return { rule: { kind: "biweekly" }, label: "Biweekly" };
  }

  // Every other day / month
  if (/^(?:every other day|每隔一天)$/.test(s)) {
    return { rule: { kind: "daily", interval: 2 }, label: "Every 2 days" };
  }
  if (/^every other month$/.test(s)) {
    return { rule: { kind: "monthly", interval: 2 }, label: "Every 2 months" };
  }

  // Numeric intervals: "every 3 days", "each 2 months", "每3天", "每2个月"
  const intervalEn =
    /^(?:every|each) (\d{1,3}|two) (days?|weeks?|months?)$/.exec(s);
  if (intervalEn) {
    const n = intervalEn[1] === "two" ? 2 : parseInt(intervalEn[1], 10);
    if (n < 1) return null;
    const unit = intervalEn[2];
    if (unit.startsWith("day")) {
      return n === 1
        ? { rule: { kind: "daily" }, label: "Daily" }
        : { rule: { kind: "daily", interval: n }, label: `Every ${n} days` };
    }
    if (unit.startsWith("week")) {
      if (n === 1) return { rule: { kind: "weekly" }, label: "Weekly" };
      if (n === 2) return { rule: { kind: "biweekly" }, label: "Biweekly" };
      return { rule: { kind: "weekly", interval: n }, label: `Every ${n} weeks` };
    }
    if (unit.startsWith("month")) {
      if (n === 1) return { rule: { kind: "monthly" }, label: "Monthly" };
      if (n === 12) return { rule: { kind: "monthly", interval: 12 }, label: "Yearly" };
      return { rule: { kind: "monthly", interval: n }, label: `Every ${n} months` };
    }
  }
  const intervalZh = /^每(\d{1,3})(天|周|个?月)$/.exec(s);
  if (intervalZh) {
    const n = parseInt(intervalZh[1], 10);
    if (n < 1) return null;
    const unit = intervalZh[2];
    if (unit === "天") {
      return n === 1
        ? { rule: { kind: "daily" }, label: "Daily" }
        : { rule: { kind: "daily", interval: n }, label: `Every ${n} days` };
    }
    if (unit === "周") {
      if (n === 1) return { rule: { kind: "weekly" }, label: "Weekly" };
      if (n === 2) return { rule: { kind: "biweekly" }, label: "Biweekly" };
      return { rule: { kind: "weekly", interval: n }, label: `Every ${n} weeks` };
    }
    return n === 1
      ? { rule: { kind: "monthly" }, label: "Monthly" }
      : { rule: { kind: "monthly", interval: n }, label: `Every ${n} months` };
  }

  // Daily
  if (/^(?:daily|everyday|(?:every|each|per) day|每[天日])$/.test(s)) {
    return { rule: { kind: "daily" }, label: "Daily" };
  }
  // Weekly
  if (/^(?:weekly|(?:every|each|per) week|每(?:周|星期|礼拜))$/.test(s)) {
    return { rule: { kind: "weekly" }, label: "Weekly" };
  }
  // Monthly
  if (/^(?:monthly|(?:every|each|per) month|每个?月)$/.test(s)) {
    return { rule: { kind: "monthly" }, label: "Monthly" };
  }
  // Quarterly
  if (/^(?:quarterly|(?:every|each|per) quarter|每季度?)$/.test(s)) {
    return { rule: { kind: "monthly", interval: 3 }, label: "Every 3 months" };
  }
  // Yearly
  if (/^(?:yearly|annually|(?:every|each|per) year|每年)$/.test(s)) {
    return { rule: { kind: "monthly", interval: 12 }, label: "Yearly" };
  }

  return null;
}

const REPEAT_PHRASE_ATOM = [
  "last day of (?:(?:every|each|the) )?month",
  "end of (?:the )?month",
  "every (?:month end|end of month)",
  "month[- ]end",
  "eom",
  "within (?:(?:a|the|this) )?(?:week|month|quarter)",
  "(?:once|twice|\\d{1,2}x|\\d{1,2} times?) (?:a |per )?(?:day|week|month|quarter|year)",
  "(?:once|twice|\\d{1,2}x)\\s*\\/\\s*(?:day|week|month|quarter|year)",
  "(?:every|each) (?:other (?:day|week|month)|(?:\\d{1,3}|two) (?:days?|weeks?|months?)|weekday|work ?day|day|week|month|quarter|year)",
  "per (?:day|week|month|quarter|year)",
  "(?:on )?weekdays?",
  "workdays?",
  "monday(?:\\s*[-–]\\s*|\\s+to\\s+)friday",
  "mon(?:\\s*[-–]\\s*|\\s+to\\s+)fri",
  "bi-?weekly",
  "fortnightly",
  "everyday",
  "daily",
  "weekly",
  "monthly",
  "quarterly",
  "yearly",
  "annually",
  "[本每](?:周|月|季度?)内",
  "每(?:周|月|季度?)\\d{1,2}次",
  "每隔一天",
  "每(?:两|2)周",
  "每\\d{1,3}(?:天|周|个?月)",
  "每月底",
  "每月最后一天",
  "月底",
  "每个?工作日",
  "工作日",
  "隔周",
  "双周",
  "每(?:天|日|周|星期|礼拜|个?月|季度?|年)",
].join("|");

const TIME_ATOM =
  "(?:(?:1[0-2]|[1-9])(?::[0-5]\\d)?(?:am|pm)|(?:[01]?\\d|2[0-3]):[0-5]\\d)";

const EN_TOKEN_RE = new RegExp(
  `(?<!\\S)(?:@folder:(?:"[^"]*"|[^"\\s]+)|@due:\\S*|@priority:(?:high|medium|low)|!(?:high|med|medium|low)|@"[^"]*"|@[^"\\s]+|due:\\S*|(?:(?:today|tomorrow)\\s+)?${TIME_ATOM}\\s*[-–]\\s*${TIME_ATOM}|${REPEAT_PHRASE_ATOM}|today|tomorrow(?: (?:1[0-2]|[1-9])(?:am|pm))?|next (?:sun|mon|tue|wed|thu|fri|sat)|in \\d{1,4}d|\\d{1,2}h(?:\\d{1,2}m)?|\\d{1,3}m|#[\\p{L}\\p{N}_-]+)(?=\\s|$)`,
  "giu",
);

export const enLocaleParser: LocaleParser = (input, ctx) => {
  const { folders, today } = ctx;
  const dismissed = ctx.dismissed ?? new Set<string>();
  const matches = [...input.matchAll(EN_TOKEN_RE)];
  const explicit = matches.some((m) => /^@?due:/i.test(m[0]));
  const tokens: QuickAddToken[] = [];
  let folderId = "",
    due = "",
    scheduledDate = "",
    scheduledStartMin: number | null = null,
    scheduledDurationMin: number | null = null,
    priority: TaskPriority = "",
    estimateMin: number | null = null,
    repeat: RepeatRule | undefined = undefined,
    title = "",
    cursor = 0;

  for (const match of matches) {
    const raw = match[0],
      start = match.index!,
      end = start + raw.length,
      id = start + ":" + raw;
    if (dismissed.has(id)) continue;

    if (raw.startsWith("#")) {
      tokens.push({ id, start, end, raw, kind: "tag", value: raw });
      continue;
    }

    if (/^(?:@priority:|!)/i.test(raw)) {
      if (priority) continue;
      const rawLevel = raw.replace(/^(?:@priority:|!)/i, "").toLowerCase();
      const level = rawLevel === "med" ? "medium" : rawLevel;
      if (level !== "high" && level !== "medium" && level !== "low") continue;
      priority = level;
      tokens.push({
        id,
        start,
        end,
        raw,
        kind: "priority",
        value: level[0].toUpperCase() + level.slice(1),
      });
    } else if (/^@due:/i.test(raw)) {
      if (due) continue;
      due = dateValue(raw, today);
      if (!due) continue;
      tokens.push({ id, start, end, raw, kind: "due", value: due });
    } else if (raw.startsWith("@")) {
      const stripped = /^@folder:/i.test(raw)
        ? raw.slice("@folder:".length)
        : raw.slice(1);
      const name = stripped.replace(/^"|"$/g, "").toLowerCase();
      let found = folders.filter(
        (f) => f.path.toLowerCase() === name || f.name.toLowerCase() === name,
      );
      if (found.length === 0 && name.length >= 2) {
        found = folders.filter(
          (f) =>
            f.name.toLowerCase().startsWith(name) ||
            f.path.toLowerCase().startsWith(name),
        );
      }
      if (folderId || found.length !== 1) continue;
      folderId = found[0].id;
      tokens.push({ id, start, end, raw, kind: "folder", value: found[0].path });
    } else if (parseRepeatPhrase(raw)) {
      if (repeat) continue;
      const parsed = parseRepeatPhrase(raw)!;
      repeat = parsed.rule;
      tokens.push({ id, start, end, raw, kind: "repeat", value: parsed.label });
    } else if (parseTimeRange(raw, today)) {
      if (scheduledStartMin !== null) continue;
      const range = parseTimeRange(raw, today)!;
      scheduledStartMin = range.startMin;
      scheduledDurationMin = range.durationMin;
      if (range.date) {
        scheduledDate = range.date;
        if (!due) due = range.date;
      }
      const rangeLabel = `${formatClock24(range.startMin)}–${formatClock24(range.startMin + range.durationMin)}`;
      tokens.push({
        id,
        start,
        end,
        raw,
        kind: "time",
        value: range.date ? `${range.date} ${rangeLabel}` : rangeLabel,
      });
    } else if (/^\d/.test(raw)) {
      if (estimateMin !== null) continue;
      const mins = parseDurationMinutes(raw);
      if (mins === null) continue;
      estimateMin = mins;
      tokens.push({
        id,
        start,
        end,
        raw,
        kind: "duration",
        value: raw.toLowerCase(),
      });
    } else {
      if (due || explicit !== /^@?due:/i.test(raw)) continue;
      due = dateValue(raw, today);
      if (!due) continue;
      tokens.push({ id, start, end, raw, kind: "due", value: due });
    }

    title += input.slice(cursor, start);
    cursor = end;
    if (input[cursor] === " ") cursor++;
  }

  if (scheduledStartMin !== null && !scheduledDate) {
    scheduledDate = due ? due.slice(0, 10) : today;
  }

  return {
    title: (title + input.slice(cursor)).trim(),
    folderId,
    due,
    scheduledDate,
    scheduledStartMin,
    scheduledDurationMin,
    priority,
    estimateMin,
    repeat,
    tokens,
  };
};

const localeParsers = new Map<string, LocaleParser>([["en", enLocaleParser]]);

export function registerLocaleParser(
  locale: QuickAddLocale,
  parser: LocaleParser,
): void {
  localeParsers.set(locale.toLowerCase(), parser);
}

export function parseQuickAdd(
  input: string,
  ctx: QuickAddParseContext,
  locale: QuickAddLocale = "en",
): QuickAddResult {
  const parser =
    localeParsers.get(locale.toLowerCase()) ??
    localeParsers.get(locale.split("-")[0].toLowerCase()) ??
    enLocaleParser;
  return parser(input, ctx);
}

export function shortSyntax(
  input: string,
  folders: ReturnType<typeof folderOptions>,
  today: string,
  dismissed: ReadonlySet<string> = new Set(),
) {
  const { title, folderId, due, priority, estimateMin, tokens } = parseQuickAdd(
    input,
    { folders, today, dismissed },
    "en",
  );
  return { title, folderId, due, priority, estimateMin, tokens };
}
