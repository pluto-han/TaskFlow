import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  Check,
  ChevronDown,
  Copy,
  Folder,
  History,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { dagApi, type Batch } from "../api/dag";
import { useAuth } from "../auth/AuthProvider";
import { Fold, RowFold } from "./Fold";
import { FolderIcon } from "./folderIcons";
import {
  bucketTimeline,
  buildMatrixWeeks,
  buildStripDays,
  dateInZone,
  deriveHistoryMeta,
  folderPath,
  formatDayLabel,
  formatDoneMarkdown,
  formatTimeInZone,
  groupByFolder,
  listFolderOptions,
  summarizeMatrix,
  type DoneGroup,
  type DoneItem,
} from "./doneModel";
import { plusDays, workspaceDate } from "./shortSyntax";
import { resolveTimezone } from "./shortSyntax";
import { useWorkspace } from "./store";
import { TaskCheck } from "./TaskCheck";
import { UndoButton } from "./UndoSnackbar";

type ViewMode = "timeline" | "folder";
type WindowMode = "all" | "7d" | "30d";

const ALL_FOLDERS = "__all__";
const NO_FOLDER = "__none__";

function batchSummary({ before, after }: Batch["effects"]) {
  const changes: string[] = [];
  for (const id of new Set([
    ...Object.keys(before.tasks),
    ...Object.keys(after.tasks),
  ])) {
    const prev = before.tasks[id];
    const next = after.tasks[id];
    const action = !next
      ? "Deleted"
      : !prev
        ? "Created"
        : prev.status === next.status
          ? "Updated"
          : next.status === "done"
            ? "Completed"
            : next.status === "dropped"
              ? "Dropped"
              : "Reopened";
    changes.push(action + ' "' + (next ?? prev).title + '"');
  }
  if (before.edges.length || after.edges.length)
    changes.push("Changed dependencies");
  if (Object.keys(before.folders).length || Object.keys(after.folders).length)
    changes.push("Changed folders");
  if (
    Object.keys(before.next_order).length ||
    Object.keys(after.next_order).length
  )
    changes.push("Reordered tasks");
  if (before.timezone !== after.timezone) changes.push("Changed time zone");
  return changes.join(" · ") || "Workspace updated";
}

function logTone(text: string): "done" | "deleted" | "default" {
  if (text.startsWith("Completed")) return "done";
  if (text.startsWith("Deleted") || text.startsWith("Dropped"))
    return "deleted";
  return "default";
}

export function DoneView({
  onSelect,
  selectedId = "",
}: {
  onSelect: (id: string) => void;
  selectedId?: string;
}) {
  const { board, seq, mutate, taskActors, completedAt, syncState } =
    useWorkspace();
  const { authorize } = useAuth();
  const timezone = resolveTimezone(board.timezone);
  const today = workspaceDate(timezone);

  const [history, setHistory] = useState<Batch[] | null>();
  const [viewMode, setViewMode] = useState<ViewMode>("timeline");
  const [windowMode, setWindowMode] = useState<WindowMode>("all");
  const [folderFilter, setFolderFilter] = useState<string>(ALL_FOLDERS);
  const [showDropped, setShowDropped] = useState(false);
  const [matrixOpen, setMatrixOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [selectedDay, setSelectedDay] = useState("");
  const [hoveredDay, setHoveredDay] = useState<{
    iso: string;
    count: number;
  } | null>(null);
  const [folderMenuOpen, setFolderMenuOpen] = useState(false);
  const [toggledGroups, setToggledGroups] = useState<Record<string, boolean>>(
    {},
  );
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
    "idle",
  );
  const [copyStatus, setCopyStatus] = useState("");
  const copyTimer = useRef<number | undefined>(undefined);
  const lastCopyMessage = useRef("");
  const folderWrapRef = useRef<HTMLDivElement>(null);

  const loading = syncState === "loading";

  useEffect(() => {
    if (loading) return;
    let active = true;
    authorize(() => dagApi.history(100)).then(
      ({ batches }) => {
        if (active) setHistory(batches);
      },
      () => {
        if (active) setHistory(null);
      },
    );
    return () => {
      active = false;
    };
  }, [authorize, seq, loading]);

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  useEffect(() => {
    if (!folderMenuOpen) return;
    function onPointerDown(e: MouseEvent) {
      if (
        folderWrapRef.current &&
        !folderWrapRef.current.contains(e.target as Node)
      ) {
        setFolderMenuOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        setFolderMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [folderMenuOpen]);

  const historyMeta = useMemo(
    () =>
      Array.isArray(history)
        ? deriveHistoryMeta(history)
        : { completedAt: {}, actors: {} },
    [history],
  );

  const folderOptions = useMemo(() => listFolderOptions(board), [board]);

  const unlockCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const edge of board.edges) {
      if (board.tasks[edge.after_id]) {
        counts.set(edge.before_id, (counts.get(edge.before_id) ?? 0) + 1);
      }
    }
    return counts;
  }, [board.edges, board.tasks]);

  const allItems = useMemo<DoneItem[]>(() => {
    const items: DoneItem[] = [];
    for (const task of Object.values(board.tasks)) {
      if (task.status !== "done" && task.status !== "dropped") continue;
      const ms =
        task.completed_at ||
        completedAt[task.id] ||
        historyMeta.completedAt[task.id] ||
        0;
      items.push({
        task,
        completedAt: ms,
        day: ms > 0 ? dateInZone(ms, timezone) : "",
        folderPath: folderPath(board, task.folder_id),
        actor: taskActors[task.id] || historyMeta.actors[task.id] || "",
        unlockCount: unlockCounts.get(task.id) ?? 0,
      });
    }
    items.sort(
      (a, b) =>
        b.completedAt - a.completedAt ||
        b.task.number - a.task.number ||
        a.task.title.localeCompare(b.task.title),
    );
    return items;
  }, [board, completedAt, historyMeta, taskActors, timezone, unlockCounts]);

  const hasUnfiled = useMemo(
    () => allItems.some((item) => !item.task.folder_id),
    [allItems],
  );

  const folderScoped = useMemo(() => {
    if (folderFilter === ALL_FOLDERS) return allItems;
    if (folderFilter === NO_FOLDER)
      return allItems.filter((item) => !item.task.folder_id);
    const descendants = new Set<string>([folderFilter]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const f of Object.values(board.folders)) {
        if (descendants.has(f.parent_id) && !descendants.has(f.id)) {
          descendants.add(f.id);
          grew = true;
        }
      }
    }
    return allItems.filter((item) => descendants.has(item.task.folder_id));
  }, [allItems, board.folders, folderFilter]);

  const countsByDay = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of folderScoped) {
      if (item.task.status !== "done" || !item.day) continue;
      map.set(item.day, (map.get(item.day) ?? 0) + 1);
    }
    return map;
  }, [folderScoped]);

  const stripDays = useMemo(
    () => buildStripDays(today, countsByDay, 30),
    [today, countsByDay],
  );
  const matrix = useMemo(
    () => buildMatrixWeeks(today, countsByDay, 12),
    [today, countsByDay],
  );
  const matrixSummary = useMemo(
    () => summarizeMatrix(matrix.cells),
    [matrix.cells],
  );

  const todayCount = countsByDay.get(today) ?? 0;
  const weekCutoff = plusDays(today, -6);
  const weekCount = useMemo(() => {
    let total = 0;
    for (const [day, n] of countsByDay) {
      if (day >= weekCutoff && day <= today) total += n;
    }
    return total;
  }, [countsByDay, today, weekCutoff]);

  const droppedCount = useMemo(
    () =>
      folderScoped.filter((item) => {
        if (item.task.status !== "dropped") return false;
        if (selectedDay) return item.day === selectedDay;
        if (windowMode === "7d") return !!item.day && item.day >= weekCutoff;
        if (windowMode === "30d")
          return !!item.day && item.day >= plusDays(today, -29);
        return true;
      }).length,
    [folderScoped, selectedDay, today, weekCutoff, windowMode],
  );

  const filteredItems = useMemo(() => {
    const cutoff30 = plusDays(today, -29);
    return folderScoped.filter((item) => {
      if (!showDropped && item.task.status === "dropped") return false;
      if (selectedDay) return item.day === selectedDay;
      if (windowMode === "7d") return !!item.day && item.day >= weekCutoff;
      if (windowMode === "30d") return !!item.day && item.day >= cutoff30;
      return true;
    });
  }, [folderScoped, selectedDay, showDropped, today, weekCutoff, windowMode]);

  const groups = useMemo<DoneGroup[]>(
    () =>
      viewMode === "timeline"
        ? bucketTimeline(filteredItems, today, selectedDay)
        : groupByFolder(filteredItems),
    [filteredItems, selectedDay, today, viewMode],
  );

  const hasNonArchive = groups.some((g) => !g.archive);
  const firstArchiveKey = groups.find((g) => g.archive)?.key;

  function isGroupOpen(group: DoneGroup) {
    if (group.key in toggledGroups) return toggledGroups[group.key];
    if (!group.archive) return true;
    return !hasNonArchive && group.key === firstArchiveKey;
  }

  function toggleGroup(group: DoneGroup) {
    const next = !isGroupOpen(group);
    setToggledGroups((prev) => ({ ...prev, [group.key]: next }));
  }

  const activeFolderLabel =
    folderFilter === ALL_FOLDERS
      ? "All folders"
      : folderFilter === NO_FOLDER
        ? "No folder"
        : (board.folders[folderFilter]?.name ?? "All folders");

  const filtersActive =
    !!selectedDay || windowMode !== "all" || folderFilter !== ALL_FOLDERS;

  function resetFilters() {
    setSelectedDay("");
    setWindowMode("all");
    setFolderFilter(ALL_FOLDERS);
    setShowDropped(false);
  }

  function reportCopy(ok: boolean) {
    window.clearTimeout(copyTimer.current);
    let message = ok ? "Copied" : "Copy failed";
    if (message === lastCopyMessage.current) message += "\u00A0";
    lastCopyMessage.current = message;
    setCopyState(ok ? "copied" : "failed");
    setCopyStatus("");
    window.requestAnimationFrame(() => setCopyStatus(message));
    copyTimer.current = window.setTimeout(() => {
      setCopyState("idle");
      setCopyStatus("");
    }, 2000);
  }

  async function copySummary() {
    const markdown =
      formatDoneMarkdown(groups, viewMode) || "## Done\n\nNo completed tasks.";
    try {
      await navigator.clipboard.writeText(markdown);
      reportCopy(true);
    } catch {
      reportCopy(false);
    }
  }

  function toggleDay(iso: string) {
    setSelectedDay((cur) => (cur === iso ? "" : iso));
  }

  function reopen(item: DoneItem) {
    void mutate(
      [
        {
          type: "update_task",
          task: { ...item.task, status: "open" },
          expected_version: item.task.version,
        },
      ],
      'Reopened "' + item.task.title + '"',
    );
  }

  function renderTaskRow(item: DoneItem) {
    const { task } = item;
    const isDropped = task.status === "dropped";
    const showFolder = viewMode === "timeline" && !!item.folderPath;
    const showActor = !!item.actor && item.actor !== "You";
    const hasMeta = showFolder || isDropped || item.unlockCount > 0 || showActor;
    const timeLabel = formatTimeInZone(item.completedAt, today, timezone);

    return (
      <div
        key={task.id}
        className={`row task ${task.status}${selectedId === task.id ? " selected" : ""}`}
      >
        <div className="row-inner">
          <TaskCheck
            status={isDropped ? "dropped" : "done"}
            label={`Reopen ${task.title}`}
            onClick={() => reopen(item)}
          />
          <button
            type="button"
            className="task-main"
            onClick={() => onSelect(task.id)}
          >
            <div className="task-head">
              <span className="task-title">{task.title}</span>
            </div>
            {hasMeta && (
              <span className="task-meta">
                {showFolder && (
                  <span className="m-path">
                    <span
                      style={
                        board.folders[task.folder_id]?.color
                          ? { color: board.folders[task.folder_id].color }
                          : undefined
                      }
                      aria-hidden="true"
                    >
                      <FolderIcon
                        name={board.folders[task.folder_id]?.icon}
                        size={12}
                      />
                    </span>
                    <span>{item.folderPath}</span>
                  </span>
                )}
                {isDropped && (
                  <span className="done-badge-dropped">Dropped</span>
                )}
                {item.unlockCount > 0 && (
                  <span className="m-unlock">Unlocked {item.unlockCount}</span>
                )}
                {showActor && <span className="m-actor">by {item.actor}</span>}
              </span>
            )}
          </button>
          {timeLabel && (
            <time
              className="done-row-time"
              dateTime={new Date(item.completedAt).toISOString()}
            >
              {timeLabel}
            </time>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      <header className="main-head">
        <div className="head-left">
          <h1 className="main-title">History</h1>
        </div>
        <div className="head-actions done-head-actions">
          <div
            className="seg"
            role="group"
            aria-label="Done view"
            style={
              {
                "--n": 2,
                "--i": viewMode === "folder" ? 1 : 0,
              } as CSSProperties
            }
          >
            <button
              type="button"
              aria-pressed={viewMode === "timeline"}
              onClick={() => setViewMode("timeline")}
            >
              Timeline
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "folder"}
              onClick={() => setViewMode("folder")}
            >
              By folder
            </button>
          </div>
          <span className="done-copy-wrap">
            <button
              type="button"
              className="done-tool-btn"
              data-copied={copyState === "copied" ? "" : undefined}
              data-failed={copyState === "failed" ? "" : undefined}
              title="Copy summary as Markdown"
              onClick={() => void copySummary()}
            >
              {copyState === "copied" ? (
                <Check size={15} aria-hidden="true" />
              ) : (
                <Copy size={15} aria-hidden="true" />
              )}
              <span>
                {copyState === "copied"
                  ? "Copied"
                  : copyState === "failed"
                    ? "Copy failed"
                    : "Copy Markdown"}
              </span>
            </button>
            <span className="sr-only" role="status">
              {copyStatus}
            </span>
          </span>
          <button
            type="button"
            className={`done-tool-btn${activityOpen ? " on" : ""}`}
            aria-expanded={activityOpen}
            onClick={() => setActivityOpen((open) => !open)}
          >
            <History size={15} aria-hidden="true" />
            <span>Activity &amp; Undo</span>
          </button>
        </div>
      </header>

      <div className="main-scroll">
        <div className="done-page">
          {activityOpen && (
            <section className="done-activity" aria-label="Recent activity">
              <div className="done-activity-head">
                <span>Recent changes</span>
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-label="Close activity"
                  onClick={() => setActivityOpen(false)}
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </div>
              {history === null ? (
                <p className="done-activity-empty" role="alert">
                  Could not load history.
                </p>
              ) : !history ? (
                <p className="done-activity-empty">Loading…</p>
              ) : !history.length ? (
                <p className="done-activity-empty">No recent activity.</p>
              ) : (
                <div className="done-activity-list log-list">
                  {history.map((batch) => {
                    const text = batchSummary(batch.effects);
                    const tone = logTone(text);
                    return (
                      <div className="row log-row no-hover" key={batch.seq}>
                        <div className="row-inner">
                          <span
                            className={`log-icon${tone !== "default" ? ` ${tone}` : ""}`}
                            aria-hidden="true"
                          >
                            {batch.undo_of_seq ? (
                              <RotateCcw size={15} />
                            ) : tone === "done" ? (
                              <Check size={15} />
                            ) : tone === "deleted" ? (
                              <Trash2 size={15} />
                            ) : (
                              <History size={15} />
                            )}
                          </span>
                          <div className="log-main">
                            <span className="log-title">{text}</span>
                            <span className="log-sub">
                              <span className="mono">#{batch.seq}</span>
                              <time
                                dateTime={new Date(
                                  batch.created_at,
                                ).toISOString()}
                              >
                                {new Date(batch.created_at).toLocaleString(
                                  undefined,
                                  { timeZone: timezone },
                                )}
                              </time>
                              <span className="m-actor">
                                by {batch.actor || "You"}
                              </span>
                              {!!batch.undo_of_seq && (
                                <span>Undo of #{batch.undo_of_seq}</span>
                              )}
                            </span>
                          </div>
                          <UndoButton seq={batch.seq} className="text-btn" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          <section className="rhythm-card" aria-label="Completion rhythm">
            <div className="rhythm-top">
              <div className="rhythm-stats">
                {hoveredDay ? (
                  <>
                    <span>{hoveredDay.count} completed</span>
                    <span className="rhythm-sub">
                      {formatDayLabel(hoveredDay.iso, today)}
                    </span>
                  </>
                ) : selectedDay ? (
                  <>
                    <span>
                      {countsByDay.get(selectedDay) ?? 0} completed
                    </span>
                    <span className="rhythm-sub">
                      {formatDayLabel(selectedDay, today)}
                    </span>
                    <button
                      type="button"
                      className="rhythm-clear"
                      onClick={() => setSelectedDay("")}
                    >
                      Clear
                    </button>
                  </>
                ) : (
                  <>
                    <span>
                      {todayCount} today · {weekCount} this week
                    </span>
                    <span className="rhythm-sub">
                      {matrixOpen ? "Last 12 weeks" : "Last 30 days"}
                    </span>
                  </>
                )}
              </div>
              <div className="rhythm-right">
                <div className="rhythm-legend" aria-hidden="true">
                  <span>Less</span>
                  <span className="rhythm-swatch" />
                  <span className="rhythm-swatch h1" />
                  <span className="rhythm-swatch h2" />
                  <span className="rhythm-swatch h3" />
                  <span className="rhythm-swatch h4" />
                  <span>More</span>
                </div>
                <button
                  type="button"
                  className="rhythm-toggle"
                  aria-expanded={matrixOpen}
                  onClick={() => setMatrixOpen((open) => !open)}
                >
                  <span>{matrixOpen ? "30 days" : "12 weeks"}</span>
                  <ChevronDown size={13} aria-hidden="true" />
                </button>
              </div>
            </div>

            {matrixOpen ? (
              <div className="heat-expanded">
                <div
                  className="heat-matrix-wrap"
                  onMouseLeave={() => setHoveredDay(null)}
                >
                  <div className="heat-months" aria-hidden="true">
                    {matrix.monthLabels.map((m) => (
                      <span
                        key={`${m.col}-${m.label}`}
                        style={{ gridColumnStart: m.col + 1 }}
                      >
                        {m.label}
                      </span>
                    ))}
                  </div>
                  <div className="heat-matrix-body">
                    <div className="heat-weekdays" aria-hidden="true">
                      <span>Mon</span>
                      <span />
                      <span>Wed</span>
                      <span />
                      <span>Fri</span>
                      <span />
                      <span />
                    </div>
                    <div
                      className="heat-matrix"
                      role="group"
                      aria-label="Last 12 weeks completion heatmap"
                    >
                      {matrix.cells.map((cell) =>
                        cell.future ? (
                          <span
                            key={cell.iso}
                            className="heat-cell future"
                            aria-hidden="true"
                          />
                        ) : (
                          <button
                            key={cell.iso}
                            type="button"
                            className={`heat-cell${cell.level ? ` h${cell.level}` : ""}${cell.isToday ? " is-today" : ""}${selectedDay === cell.iso ? " sel" : ""}`}
                            aria-label={`${formatDayLabel(cell.iso, today)}: ${cell.count} completed`}
                            aria-pressed={selectedDay === cell.iso}
                            title={`${formatDayLabel(cell.iso, today)} · ${cell.count} completed`}
                            onMouseEnter={() =>
                              setHoveredDay({ iso: cell.iso, count: cell.count })
                            }
                            onFocus={() =>
                              setHoveredDay({ iso: cell.iso, count: cell.count })
                            }
                            onBlur={() => setHoveredDay(null)}
                            onClick={() => toggleDay(cell.iso)}
                          />
                        ),
                      )}
                    </div>
                  </div>
                </div>
                <dl className="heat-summary" aria-label="12-week summary">
                  <div className="heat-stat">
                    <dt>12-week total</dt>
                    <dd>{matrixSummary.total}</dd>
                  </div>
                  <div className="heat-stat">
                    <dt>Active days</dt>
                    <dd>
                      {matrixSummary.activeDays}
                      <span className="heat-stat-sub">
                        {" "}
                        / {matrixSummary.totalDays}
                      </span>
                    </dd>
                  </div>
                  <div className="heat-stat">
                    <dt>Weekly avg</dt>
                    <dd>{matrixSummary.weeklyAvg}</dd>
                  </div>
                  <div className="heat-stat">
                    <dt>Best day</dt>
                    <dd>
                      {matrixSummary.bestDay ? (
                        <>
                          {matrixSummary.bestDay.count}
                          <span className="heat-stat-sub">
                            {" "}
                            · {formatDayLabel(matrixSummary.bestDay.iso, today)}
                          </span>
                        </>
                      ) : (
                        "—"
                      )}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : (
              <div
                className="heat-strip"
                role="group"
                aria-label="Last 30 days completion heatmap"
                onMouseLeave={() => setHoveredDay(null)}
              >
                {stripDays.map((cell) => (
                  <button
                    key={cell.iso}
                    type="button"
                    className={`heat-cell${cell.level ? ` h${cell.level}` : ""}${cell.isToday ? " is-today" : ""}${selectedDay === cell.iso ? " sel" : ""}`}
                    aria-label={`${formatDayLabel(cell.iso, today)}: ${cell.count} completed`}
                    aria-pressed={selectedDay === cell.iso}
                    title={`${formatDayLabel(cell.iso, today)} · ${cell.count} completed`}
                    onMouseEnter={() =>
                      setHoveredDay({ iso: cell.iso, count: cell.count })
                    }
                    onFocus={() =>
                      setHoveredDay({ iso: cell.iso, count: cell.count })
                    }
                    onBlur={() => setHoveredDay(null)}
                    onClick={() => toggleDay(cell.iso)}
                  />
                ))}
              </div>
            )}
          </section>

          <div className="done-filters">
            <div className="done-pills" role="group" aria-label="Time window">
              {(
                [
                  ["all", "All"],
                  ["7d", "7 days"],
                  ["30d", "30 days"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={`done-pill${!selectedDay && windowMode === value ? " on" : ""}`}
                  aria-pressed={!selectedDay && windowMode === value}
                  onClick={() => {
                    setSelectedDay("");
                    setWindowMode(value);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="done-pills">
              <div className="done-folder-wrap" ref={folderWrapRef}>
                <button
                  type="button"
                  className={`done-pill${folderFilter !== ALL_FOLDERS ? " on" : ""}`}
                  aria-haspopup="menu"
                  aria-expanded={folderMenuOpen}
                  onClick={() => setFolderMenuOpen((open) => !open)}
                >
                  <Folder size={13} aria-hidden="true" />
                  <span>{activeFolderLabel}</span>
                  <ChevronDown size={13} aria-hidden="true" />
                </button>
                {folderMenuOpen && (
                  <div className="menu" role="menu" aria-label="Filter folder">
                    <button
                      type="button"
                      className="menu-item"
                      role="menuitemradio"
                      aria-checked={folderFilter === ALL_FOLDERS}
                      onClick={() => {
                        setFolderFilter(ALL_FOLDERS);
                        setFolderMenuOpen(false);
                      }}
                    >
                      <span>All folders</span>
                      {folderFilter === ALL_FOLDERS && (
                        <Check size={14} aria-hidden="true" />
                      )}
                    </button>
                    {hasUnfiled && (
                      <button
                        type="button"
                        className="menu-item"
                        role="menuitemradio"
                        aria-checked={folderFilter === NO_FOLDER}
                        onClick={() => {
                          setFolderFilter(NO_FOLDER);
                          setFolderMenuOpen(false);
                        }}
                      >
                        <span>No folder</span>
                        {folderFilter === NO_FOLDER && (
                          <Check size={14} aria-hidden="true" />
                        )}
                      </button>
                    )}
                    {folderOptions.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className="menu-item"
                        role="menuitemradio"
                        aria-checked={folderFilter === opt.id}
                        style={{ paddingLeft: `${10 + opt.depth * 14}px` }}
                        onClick={() => {
                          setFolderFilter(opt.id);
                          setFolderMenuOpen(false);
                        }}
                      >
                        <span>{opt.name}</span>
                        {folderFilter === opt.id && (
                          <Check size={14} aria-hidden="true" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {droppedCount > 0 && (
                <button
                  type="button"
                  className={`done-pill${showDropped ? " on" : ""}`}
                  aria-pressed={showDropped}
                  onClick={() => setShowDropped((v) => !v)}
                >
                  Dropped ({droppedCount})
                </button>
              )}
            </div>
          </div>

          {groups.length === 0 ? (
            <div className="done-empty">
              <p>
                {filtersActive
                  ? "No completed tasks match the current filters."
                  : droppedCount > 0 && !showDropped
                    ? "No completed tasks yet."
                    : "No completed tasks yet."}
              </p>
              {filtersActive && (
                <button
                  type="button"
                  className="text-btn"
                  onClick={resetFilters}
                >
                  Reset filters
                </button>
              )}
            </div>
          ) : (
            groups.map((group) => {
              const open = isGroupOpen(group);
              if (group.archive) {
                const label = `${group.label} · ${group.items.length} completed`;
                return (
                  <section
                    key={group.key}
                    className="group done-archive"
                    aria-label={group.label}
                  >
                    <RowFold
                      label={label}
                      open={open}
                      onToggle={() => toggleGroup(group)}
                    >
                      {group.items.map(renderTaskRow)}
                    </RowFold>
                  </section>
                );
              }
              return (
                <section
                  key={group.key}
                  className="done-section"
                  aria-label={group.label}
                >
                  <h2 className="group-title">
                    <button
                      type="button"
                      className="fold-title"
                      aria-expanded={open}
                      onClick={() => toggleGroup(group)}
                    >
                      <span>{group.label}</span>
                      <span className="fold-count">{group.items.length}</span>
                      <span className="chev" aria-hidden="true">
                        <ChevronDown size={16} />
                      </span>
                    </button>
                  </h2>
                  <Fold open={open}>
                    <div className="group">
                      {group.items.map(renderTaskRow)}
                    </div>
                  </Fold>
                </section>
              );
            })
          )}
        </div>
      </div>
    </>
  );
}
