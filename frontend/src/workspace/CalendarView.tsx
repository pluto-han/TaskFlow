import { useMemo, useState, type CSSProperties, type FormEvent } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  Folder,
  LayoutGrid,
  Plus,
} from "lucide-react";
import {
  nextTaskSortKey,
  resolveWorkspacePrefs,
  type WorkspaceBoard,
  type WorkspaceTask,
} from "./dag";
import { buildCompleteTaskPatch } from "./repeat";
import { generateUUID } from "../lib/uuid";
import { QuickAddBar } from "./QuickAddBar";
import { SchedulePanel } from "./SchedulePanel";
import { plusDays, resolveTimezone, workspaceDate } from "./shortSyntax";
import { useWorkspace } from "./store";
import { TaskCheck } from "./TaskCheck";
import { TASK_DRAG_MIME, TaskRow } from "./TaskRow";
import { formatDurationClock, getActiveDraggedTaskId, isScheduled, setActiveDraggedTaskId } from "./timeGrid";

type CalendarMode = "week" | "month" | "year";
type WeekLayout = "timeline" | "board";

const WEEKDAYS_MON = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const WEEKDAYS_SUN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS_SHORT = [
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
];

function parseIso(iso: string): [number, number, number] {
  const [y, m, d] = iso.split("-").map(Number);
  return [y, m, d];
}

function toIso(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function utcDate(iso: string): Date {
  const [y, m, d] = parseIso(iso);
  return new Date(Date.UTC(y, m - 1, d));
}

function weekDayIndex(date: Date, sundayStart: boolean): number {
  return sundayStart ? date.getUTCDay() : (date.getUTCDay() + 6) % 7;
}

function addMonths(year: number, month: number, delta: number): [number, number] {
  const total = year * 12 + (month - 1) + delta;
  return [Math.floor(total / 12), ((total % 12) + 12) % 12 + 1];
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function monthMatrix(
  year: number,
  month: number,
  sundayStart = false,
): string[][] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const lead = weekDayIndex(first, sundayStart);
  const startIso = plusDays(toIso(year, month, 1), -lead);
  const count = daysInMonth(year, month);
  const weeks = Math.ceil((lead + count) / 7);
  const rows: string[][] = [];
  for (let w = 0; w < weeks; w++) {
    const row: string[] = [];
    for (let d = 0; d < 7; d++) {
      row.push(plusDays(startIso, w * 7 + d));
    }
    rows.push(row);
  }
  return rows;
}

function weekDays(anchorIso: string, sundayStart = false): string[] {
  const offset = weekDayIndex(utcDate(anchorIso), sundayStart);
  const monday = plusDays(anchorIso, -offset);
  return Array.from({ length: 7 }, (_, i) => plusDays(monday, i));
}

function formatDayHeading(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(utcDate(iso));
}

function formatMonthTitle(year: number, month: number): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

function formatWeekRange(days: string[]): string {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  });
  const first = utcDate(days[0]);
  const last = utcDate(days[days.length - 1]);
  return `${fmt.format(first)} – ${fmt.format(last)}, ${last.getUTCFullYear()}`;
}

function dateInZone(ms: number, timezone: string): string {
  try {
    return new Intl.DateTimeFormat("sv-SE", {
      timeZone: timezone || "UTC",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

function folderPath(board: WorkspaceBoard, id: string): string {
  const names: string[] = [];
  for (let f = board.folders[id]; f; f = board.folders[f.parent_id])
    names.unshift(f.name);
  return names.join(" / ");
}

function heatClass(doneCount: number): string {
  if (doneCount <= 0) return "";
  if (doneCount === 1) return "heat-1";
  if (doneCount === 2) return "heat-2";
  if (doneCount <= 4) return "heat-3";
  return "heat-4";
}

interface CalendarViewProps {
  selectedId?: string;
  onSelect: (id: string) => void;
}

export function CalendarView({ selectedId = "", onSelect }: CalendarViewProps) {
  const { board, view, mutate } = useWorkspace();
  const prefs = resolveWorkspacePrefs(board.prefs);
  const sundayStart = prefs.week_start === "sunday";
  const weekdays = sundayStart ? WEEKDAYS_SUN : WEEKDAYS_MON;
  const timezone = resolveTimezone(board.timezone);
  const today = workspaceDate(timezone);
  const [todayY, todayM] = parseIso(today);

  const [mode, setMode] = useState<CalendarMode>(() =>
    typeof window !== "undefined" && window.innerWidth < 768 ? "month" : "week",
  );
  const [weekLayout, setWeekLayout] = useState<WeekLayout>(() => {
    try {
      const stored = localStorage.getItem("tf-cal-week-layout");
      return stored === "board" ? "board" : "timeline";
    } catch {
      return "timeline";
    }
  });
  const [boardAddKey, setBoardAddKey] = useState<string | null>(null);
  const [boardAddText, setBoardAddText] = useState("");
  const [boardDropKey, setBoardDropKey] = useState<string | null>(null);
  const [backlogOpen, setBacklogOpen] = useState(true);
  const [selectedDate, setSelectedDate] = useState(today);
  const [cursor, setCursor] = useState<{ year: number; month: number }>({
    year: todayY,
    month: todayM,
  });

  const { dueByDay, doneByDay, tasksByDay } = useMemo(() => {
    const dueMap = new Map<string, { open: number; overdue: number }>();
    const doneMap = new Map<string, number>();
    const dayTasks = new Map<string, WorkspaceTask[]>();

    function pushTask(day: string, task: WorkspaceTask) {
      if (!day) return;
      if (!dayTasks.has(day)) dayTasks.set(day, []);
      const list = dayTasks.get(day)!;
      if (!list.some((existing) => existing.id === task.id)) list.push(task);
    }

    for (const task of Object.values(board.tasks)) {
      if (task.archived) continue;
      if (task.status === "open") {
        const eff = view.summary[task.id]?.effective_deadline.slice(0, 10) ?? "";
        const own = (task.due || task.due_from).slice(0, 10);
        const primaryDay = own || eff;
        if (primaryDay) {
          const entry = dueMap.get(primaryDay) ?? { open: 0, overdue: 0 };
          entry.open++;
          if (primaryDay < today) entry.overdue++;
          dueMap.set(primaryDay, entry);
          pushTask(primaryDay, task);
        }
        if (task.start_date && task.start_date !== primaryDay) {
          pushTask(task.start_date.slice(0, 10), task);
        }
      } else if (task.status === "done") {
        const doneDay =
          (task.completed_at ? dateInZone(task.completed_at, timezone) : "") ||
          (task.due || task.due_from).slice(0, 10) ||
          (task.created_at ? dateInZone(task.created_at, timezone) : "");
        if (doneDay) {
          doneMap.set(doneDay, (doneMap.get(doneDay) ?? 0) + 1);
          pushTask(doneDay, task);
        }
      }
    }

    for (const list of dayTasks.values()) {
      list.sort((a, b) => {
        if (a.status !== b.status) return a.status === "open" ? -1 : 1;
        return a.sort_key < b.sort_key ? -1 : a.sort_key > b.sort_key ? 1 : 0;
      });
    }

    return { dueByDay: dueMap, doneByDay: doneMap, tasksByDay: dayTasks };
  }, [board.tasks, view.summary, today, timezone]);

  const currentWeek = useMemo(
    () => weekDays(selectedDate, false),
    [selectedDate],
  );
  const rows = monthMatrix(cursor.year, cursor.month, sundayStart);
  const monthPrefix = `${String(cursor.year).padStart(4, "0")}-${String(cursor.month).padStart(2, "0")}`;

  const title =
    mode === "month"
      ? formatMonthTitle(cursor.year, cursor.month)
      : mode === "week"
        ? formatWeekRange(currentWeek.slice(0, 5))
        : String(cursor.year);

  const isOnTodayPeriod =
    mode === "month"
      ? cursor.year === todayY && cursor.month === todayM && selectedDate === today
      : mode === "week"
        ? currentWeek.includes(today) && selectedDate === today
        : cursor.year === todayY;

  function step(delta: -1 | 1) {
    if (mode === "month") {
      const [y, m] = addMonths(cursor.year, cursor.month, delta);
      setCursor({ year: y, month: m });
    } else if (mode === "week") {
      const next = plusDays(selectedDate, delta * 7);
      const [y, m] = parseIso(next);
      setSelectedDate(next);
      setCursor({ year: y, month: m });
    } else {
      setCursor((c) => ({ ...c, year: c.year + delta }));
    }
  }

  function goToday() {
    setSelectedDate(today);
    setCursor({ year: todayY, month: todayM });
  }

  function pickDay(iso: string) {
    setSelectedDate(iso);
    const [y, m] = parseIso(iso);
    setCursor({ year: y, month: m });
  }

  function toggleTask(task: WorkspaceTask) {
    const open = task.status === "open";
    if (open) {
      const { patch, label } = buildCompleteTaskPatch(
        task,
        today,
        board.prefs?.week_start ?? "monday",
      );
      void mutate(
        [
          {
            type: "update_task",
            expected_version: task.version,
            task: { ...task, ...patch },
          },
        ],
        label,
      );
      return;
    }
    void mutate(
      [
        {
          type: "update_task",
          expected_version: task.version,
          task: { ...task, status: "open" },
        },
      ],
      `Reopened "${task.title}"`,
    );
  }

  function renderDayCell(iso: string, inMonth = true) {
    const [, , dayNum] = parseIso(iso);
    const dueInfo = dueByDay.get(iso);
    const doneCount = doneByDay.get(iso) ?? 0;
    const heat = heatClass(doneCount);
    const dotCount = dueInfo ? Math.min(dueInfo.open, 3) : 0;
    const overdueDots = dueInfo ? Math.min(dueInfo.overdue, dotCount) : 0;

    return (
      <button
        type="button"
        key={iso}
        className={inMonth ? undefined : "out"}
        aria-label={formatDayHeading(iso)}
        aria-current={iso === today ? "date" : undefined}
        aria-pressed={selectedDate === iso}
        onClick={() => pickDay(iso)}
      >
        <span className={heat || undefined}>
          <span className="cal-num">{dayNum}</span>
          <span className="cal-dots" aria-hidden="true">
            {Array.from({ length: dotCount }, (_, i) => (
              <i key={i} className={i < overdueDots ? "overdue" : undefined} />
            ))}
          </span>
        </span>
      </button>
    );
  }

  function renderTaskList(tasks: WorkspaceTask[]) {
    return (
      <div className="group">
        {tasks.map((task) => {
          const status = view.summary[task.id]?.status ?? "ready";
          const path = folderPath(board, task.folder_id);
          const open = task.status === "open";
          const dueDay = (task.due || task.due_from).slice(0, 10);
          const overdue = open && !!dueDay && dueDay < today;
          return (
            <div
              key={task.id}
              className={`row task ${status}${selectedId === task.id ? " selected" : ""}`}
            >
              <div className="row-inner">
                <TaskCheck
                  status={status}
                  label={`${open ? "Complete" : "Reopen"} ${task.title}`}
                  onClick={() => toggleTask(task)}
                />
                <button
                  type="button"
                  className="task-main"
                  onClick={() => onSelect(task.id)}
                >
                  <div className="task-head">
                    <span className="task-title">{task.title}</span>
                  </div>
                  {(path || task.due || overdue) && (
                    <div className="task-meta">
                      {task.due && (
                        <time
                          dateTime={dueDay}
                          className={
                            overdue
                              ? "overdue"
                              : dueDay === today
                                ? "today"
                                : undefined
                          }
                        >
                          {task.due.replace("T", " ")}
                        </time>
                      )}
                      {path && (
                        <span className="m-path">
                          <Folder size={12} />
                          <span>{path}</span>
                        </span>
                      )}
                    </div>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  const selectedTasks = tasksByDay.get(selectedDate) ?? [];
  const unscheduledTasks = useMemo(
    () =>
      Object.values(board.tasks)
        .filter((t) => !t.archived && t.status === "open" && !isScheduled(t))
        .sort((a, b) =>
          a.sort_key < b.sort_key ? -1 : a.sort_key > b.sort_key ? 1 : 0,
        ),
    [board.tasks],
  );
  const workweekDays = currentWeek.slice(0, 5);
  const modeIndex = mode === "week" ? 0 : mode === "month" ? 1 : 2;

  function switchWeekLayout(next: WeekLayout) {
    setWeekLayout(next);
    try {
      localStorage.setItem("tf-cal-week-layout", next);
    } catch {
      /* ignore */
    }
  }

  async function assignBoardDay(taskId: string, dayIso: string) {
    const task = board.tasks[taskId];
    if (!task) return;
    if (!dayIso) {
      await mutate(
        [
          {
            type: "update_task",
            expected_version: task.version,
            task: {
              ...task,
              scheduled_date: "",
              scheduled_start_min: null,
              scheduled_duration_min: null,
              due: "",
            },
          },
        ],
        `Cleared date for "${task.title}"`,
      );
      return;
    }
    await mutate(
      [
        {
          type: "update_task",
          expected_version: task.version,
          task: {
            ...task,
            scheduled_date: dayIso,
          },
        },
      ],
      `Moved "${task.title}" to ${dayIso}`,
    );
  }

  async function submitBoardInlineAdd(e: FormEvent, dayIso: string) {
    e.preventDefault();
    const title = boardAddText.trim();
    if (!title) return;
    const id = generateUUID();
    const ok = await mutate(
      [
        {
          type: "create_task",
          task: {
            id,
            folder_id: "",
            title,
            sort_key: nextTaskSortKey(board.tasks, ""),
            status: "open",
            scheduled_date: dayIso || undefined,
          },
        },
      ],
      `Added "${title}"`,
    );
    if (ok) {
      setBoardAddText("");
      setBoardAddKey(null);
    }
  }

  const boardColumns = useMemo(() => {
    const noDateTasks = Object.values(board.tasks).filter(
      (t) =>
        t.status === "open" &&
        !t.archived &&
        !t.paused &&
        !t.scheduled_date &&
        !t.due,
    );
    const cols: Array<{
      key: string;
      dayIso: string;
      label: string;
      isToday: boolean;
      tasks: WorkspaceTask[];
    }> = [
      {
        key: "no-date",
        dayIso: "",
        label: "No Date",
        isToday: false,
        tasks: noDateTasks,
      },
    ];
    for (const iso of currentWeek) {
      const dt = utcDate(iso);
      const label = new Intl.DateTimeFormat("en-US", {
        timeZone: "UTC",
        weekday: "short",
        day: "numeric",
      }).format(dt);
      const dayItems = Object.values(board.tasks).filter(
        (t) =>
          t.status === "open" &&
          !t.archived &&
          !t.paused &&
          (t.scheduled_date === iso ||
            (!t.scheduled_date && t.due?.slice(0, 10) === iso)),
      );
      cols.push({
        key: iso,
        dayIso: iso,
        label,
        isToday: iso === today,
        tasks: dayItems,
      });
    }
    return cols;
  }, [board.tasks, currentWeek, today]);

  return (
    <>
      <header className={`main-head${mode === "week" ? "" : " cal-narrow"}`}>
        <div className="head-left">
          <div className="cal-bar">
            <h1 className="main-title">{title}</h1>
          </div>
        </div>
        <div className="head-actions">
          {mode === "week" && (
            <div
              className="seg cal-layout-seg"
              role="group"
              aria-label="Week layout"
              style={
                { "--n": 2, "--i": weekLayout === "board" ? 1 : 0 } as CSSProperties
              }
            >
              <button
                type="button"
                aria-label="Timeline"
                aria-pressed={weekLayout === "timeline"}
                onClick={() => switchWeekLayout("timeline")}
              >
                <Clock size={14} />
                <span>Timeline</span>
              </button>
              <button
                type="button"
                aria-label="Board"
                aria-pressed={weekLayout === "board"}
                onClick={() => switchWeekLayout("board")}
              >
                <LayoutGrid size={14} />
                <span>Board</span>
              </button>
            </div>
          )}
          <div
            className="seg"
            style={{ "--n": 3, "--i": modeIndex } as CSSProperties}
          >
            {(
              [
                ["week", "Week"],
                ["month", "Month"],
                ["year", "Year"],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="cal-tools">
            <button
              type="button"
              className="icon-btn sm"
              aria-label="Previous"
              onClick={() => step(-1)}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              className="text-btn"
              disabled={isOnTodayPeriod}
              onClick={goToday}
            >
              Today
            </button>
            <button
              type="button"
              className="icon-btn sm"
              aria-label="Next"
              onClick={() => step(1)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </header>

      {mode === "week" ? (
        weekLayout === "board" ? (
          <div className="main-scroll">
            <div
              className="cal-week-board"
              role="region"
              aria-label="Week board"
            >
              {boardColumns.map((col) => (
                <section
                  key={col.key}
                  aria-label={col.label}
                  className={[
                    "cal-board-card",
                    col.isToday && "today",
                    boardDropKey === col.key && "drop-target",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onDragOver={(e) => {
                    if (
                      e.dataTransfer.types.includes(TASK_DRAG_MIME) ||
                      getActiveDraggedTaskId()
                    ) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      if (boardDropKey !== col.key) setBoardDropKey(col.key);
                    }
                  }}
                  onDragLeave={() => {
                    if (boardDropKey === col.key) setBoardDropKey(null);
                  }}
                  onDrop={(e) => {
                    const taskId =
                      e.dataTransfer.getData(TASK_DRAG_MIME) ||
                      getActiveDraggedTaskId() ||
                      "";
                    setActiveDraggedTaskId(null);
                    setBoardDropKey(null);
                    if (taskId) {
                      e.preventDefault();
                      void assignBoardDay(taskId, col.dayIso);
                    }
                  }}
                >
                  <div className="cal-board-head">
                    <span className="cal-board-title">
                      {col.label}
                      <span className="cal-board-count">{col.tasks.length}</span>
                    </span>
                    <button
                      type="button"
                      className="icon-btn sm"
                      aria-label={`Add task to ${col.label}`}
                      onClick={() => {
                        setBoardAddKey(col.key);
                        setBoardAddText("");
                      }}
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                  <div className="cal-board-items">
                    {col.tasks.map((task) => {
                      const summary = view.summary[task.id];
                      const folder = board.folders[task.folder_id];
                      return (
                        <TaskRow
                          key={task.id}
                          task={task}
                          status={summary?.status ?? "ready"}
                          today={today}
                          deadline={task.due}
                          folder={folder}
                          showFolder={Boolean(folder)}
                          selected={selectedId === task.id}
                          onToggleDone={() => toggleTask(task)}
                          onSelect={() => onSelect(task.id)}
                        />
                      );
                    })}
                    {boardAddKey === col.key && (
                      <form
                        className="cal-board-inline-add"
                        onSubmit={(e) => void submitBoardInlineAdd(e, col.dayIso)}
                      >
                        <input
                          autoFocus
                          type="text"
                          aria-label={`New task for ${col.label}`}
                          placeholder="Task title…"
                          value={boardAddText}
                          onChange={(e) => setBoardAddText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") {
                              setBoardAddKey(null);
                              setBoardAddText("");
                            }
                          }}
                        />
                      </form>
                    )}
                  </div>
                </section>
              ))}
            </div>
          </div>
        ) : (
        <div className="cal-workweek-shell">
          <div className="cal-workweek-grid">
            <SchedulePanel
              days={workweekDays}
              selectedId={selectedId}
              onSelect={onSelect}
              showColumnHeaders
            />
          </div>
          {backlogOpen ? (
            <aside className="cal-backlog" aria-label="Unscheduled backlog">
              <div className="cal-backlog-head">
                <span>Unscheduled Tasks</span>
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-label="Collapse unscheduled tasks"
                  title="Collapse unscheduled tasks"
                  onClick={() => setBacklogOpen(false)}
                >
                  <ChevronsRight size={15} />
                </button>
              </div>
              <div className="cal-backlog-list">
                {unscheduledTasks.length > 0 ? (
                  <div className="group">
                    {unscheduledTasks.map((task) => {
                      const summary = view.summary[task.id];
                      const folder = board.folders[task.folder_id];
                      return (
                        <TaskRow
                          key={task.id}
                          task={task}
                          status={summary?.status ?? "ready"}
                          today={today}
                          deadline={task.due}
                          folder={folder}
                          showFolder={Boolean(folder)}
                          estimateLabel={
                            task.estimate_min
                              ? formatDurationClock(task.estimate_min)
                              : ""
                          }
                          selected={selectedId === task.id}
                          onToggleDone={() => toggleTask(task)}
                          onSelect={() => onSelect(task.id)}
                        />
                      );
                    })}
                  </div>
                ) : (
                  <p className="empty">All open tasks are scheduled.</p>
                )}
              </div>
            </aside>
          ) : (
            <div className="cal-backlog-collapsed">
              <button
                type="button"
                className="icon-btn sm"
                aria-label="Expand unscheduled tasks"
                title="Expand unscheduled tasks"
                onClick={() => setBacklogOpen(true)}
              >
                <ChevronsLeft size={15} />
              </button>
            </div>
          )}
        </div>
        )
      ) : (
        <div className="main-scroll">
          <div className="cal-page">
            {mode === "month" && (
              <>
                <div className="cal-week" aria-hidden="true">
                  {weekdays.map((day) => (
                    <span key={day}>{day}</span>
                  ))}
                </div>
                <div className="cal-grid" role="grid" aria-label={title}>
                  {rows.map((week) => (
                    <div className="cal-row" role="row" key={week[0]}>
                      {week.map((iso) =>
                        renderDayCell(iso, iso.startsWith(monthPrefix)),
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}

            {mode === "year" && (
              <div className="cal-year">
                {Array.from({ length: 12 }, (_, idx) => {
                  const m = idx + 1;
                  const totalDays = daysInMonth(cursor.year, m);
                  const skip = weekDayIndex(
                    new Date(Date.UTC(cursor.year, idx, 1)),
                    sundayStart,
                  );
                  return (
                    <button
                      type="button"
                      key={m}
                      className="cal-mini"
                      onClick={() => {
                        setCursor({ year: cursor.year, month: m });
                        setMode("month");
                      }}
                    >
                      <h3>{MONTHS_SHORT[idx]}</h3>
                      <div className="cal-mini-grid" aria-hidden="true">
                        {Array.from({ length: totalDays }, (_, dIdx) => {
                          const iso = toIso(cursor.year, m, dIdx + 1);
                          const heat = heatClass(doneByDay.get(iso) ?? 0);
                          const hasDue = (dueByDay.get(iso)?.open ?? 0) > 0;
                          return (
                            <span
                              key={iso}
                              className={[
                                "cal-mini-cell",
                                heat || (hasDue ? "heat-1" : ""),
                                iso === today && "today",
                              ]
                                .filter(Boolean)
                                .join(" ")}
                              style={
                                dIdx === 0
                                  ? { gridColumnStart: skip + 1 }
                                  : undefined
                              }
                            />
                          );
                        })}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {mode !== "year" && (
              <section
                className="cal-day"
                aria-label={`Tasks for ${formatDayHeading(selectedDate)}`}
              >
                <div className="cal-day-head">
                  <h2 className="cal-date">{formatDayHeading(selectedDate)}</h2>
                  <span
                    className="fold-count"
                    style={{ fontSize: 13, color: "var(--on-surface-variant)" }}
                  >
                    {selectedTasks.length}{" "}
                    {selectedTasks.length === 1 ? "task" : "tasks"}
                  </span>
                </div>
                <QuickAddBar
                  defaultDue={selectedDate}
                  narrow
                  placeholder={`Add a task for ${formatDayHeading(selectedDate)}…`}
                />
                {selectedTasks.length > 0 ? (
                  renderTaskList(selectedTasks)
                ) : (
                  <p className="empty">No tasks scheduled for this day.</p>
                )}
              </section>
            )}
          </div>
        </div>
      )}
    </>
  );
}
