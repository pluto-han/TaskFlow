import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link, useInRouterContext } from "react-router";
import {
  AlertTriangle,
  ChevronDown,
  FolderTree,
  Plus,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { useWorkspace } from "./store";
import {
  isTaskViewer,
  isTodayFocusTask,
  resolveFolderMembers,
  resolveWorkspacePrefs,
  type WorkspaceBoard,
  type WorkspaceTask,
} from "./dag";
import { plusDays, resolveTimezone } from "./shortSyntax";
import { Fold, RowFold } from "./Fold";
import { buildCompleteTaskPatch } from "./repeat";
import { TaskRow, useListKeyboardNav } from "./TaskRow";
import {
  formatDurationClock,
  formatMinuteOfDay,
  hasPlannedDate,
  isScheduled,
} from "./timeGrid";

const chainKey = "taskflow.workspace.chains";
function readChains() {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(chainKey) ?? "[]");
    if (Array.isArray(ids) && ids.every((id) => typeof id === "string"))
      return new Set<string>(ids);
  } catch {
    /* Ignore unavailable or malformed preferences. */
  }
  return new Set<string>();
}

function folderPath(board: WorkspaceBoard, id: string) {
  const names = [];
  for (let f = board.folders[id]; f; f = board.folders[f.parent_id])
    names.unshift(f.name);
  return names.join(" / ");
}

function formatTodayHeader(timezone: string) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone: resolveTimezone(timezone),
      weekday: "short",
      month: "short",
      day: "numeric",
    }).format(new Date());
  } catch {
    return "";
  }
}

function formatDayLabel(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  if (!Number.isFinite(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(d);
}

function formatDueDisplay(deadline: string) {
  return deadline.replace(/T24:00$/, "").replace("T", " ");
}

function Chain({
  root,
  childrenById,
  selectedId,
  onSelect,
}: {
  root: string;
  childrenById: Map<string, string[]>;
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const { board, view } = useWorkspace();
  const ids = new Set([root]);
  for (const id of ids)
    for (const child of childrenById.get(id) ?? []) ids.add(child);
  const rows = [...ids]
    .slice(1)
    .sort((a, b) => view.summary[a].steps.step - view.summary[b].steps.step);
  const rowH = 40;
  const y = new Map(rows.map((id, i) => [id, i * rowH + rowH / 2]));
  y.set(root, 0);
  const gutter = 62;

  return (
    <div
      className="chain"
      style={{ "--gutter": `${gutter}px` } as CSSProperties}
    >
      <svg
        className="rail"
        aria-hidden="true"
        width={gutter}
        height={rowH * rows.length}
      >
        {[...ids].map((id) =>
          childrenById.get(id)?.map((child) => {
            const from = y.get(id)!;
            const to = y.get(child)!;
            const xFrom = id === root ? 28 : 44;
            const live = id === root;
            return (
              <path
                key={`${id}>${child}`}
                className={live ? "live" : undefined}
                d={`M ${xFrom} ${from} C 28 ${from + 14}, 28 ${to}, 44 ${to}`}
              />
            );
          }),
        )}
        {rows.map((id) => {
          const status = view.summary[id]?.status ?? "waiting";
          return (
            <circle
              key={id}
              cx={44}
              cy={y.get(id)}
              r={5}
              className={status === "ready" ? "ready" : "waiting"}
            />
          );
        })}
      </svg>
      {rows.map((id) => {
        const task = board.tasks[id];
        const summary = view.summary[id];
        const note =
          summary.waiting_on > 0
            ? summary.waiting_on === 1
              ? "1 prerequisite not done"
              : `${summary.waiting_on} prerequisites not done`
            : task.due
              ? formatDueDisplay(task.due)
              : "";
        return (
          <button
            type="button"
            key={id}
            className={`chain-item${summary.status === "ready" ? " ready" : ""}${selectedId === id ? " selected" : ""}`}
            onClick={() => onSelect(id)}
          >
            <span className="chain-title">{task.title}</span>
            {note && <span className="chain-note">{note}</span>}
          </button>
        );
      })}
    </div>
  );
}

interface NextProps {
  mode?: "today" | "next";
  title?: string;
  onSelect: (id: string) => void;
  selectedId?: string;
  query?: string;
  quickAdd?: ReactNode;
  onQuickAdd?: () => void;
}

export function NextView({
  mode = "next",
  title,
  onSelect,
  selectedId = "",
  query = "",
  quickAdd,
  onQuickAdd,
}: NextProps) {
  const inRouter = useInRouterContext();
  const {
    board,
    view,
    seq,
    unlockedIds,
    completedAt,
    mutate,
    loadHistory,
    loadExamplePlan,
    syncState,
    currentUser,
  } = useWorkspace();
  const [expanded, setExpanded] = useState(readChains);
  const [folded, setFolded] = useState(new Set<string>());
  const [byFolder, setByFolder] = useState(false);
  const [assignedOnly, setAssignedOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [doneTodayOpen, setDoneTodayOpen] = useState(false);
  const [rolloverDismissed, setRolloverDismissed] = useState(false);
  const [rolloverMovedIds, setRolloverMovedIds] = useState<string[]>([]);
  const [conflictDismissed, setConflictDismissed] = useState(false);
  const [historyCompletedAt, setHistoryCompletedAt] = useState<
    Record<string, number>
  >({});
  const hydratedSeq = useRef<number | null>(null);

  const todayFormat = new Intl.DateTimeFormat("sv-SE", {
    timeZone: resolveTimezone(board.timezone),
  });
  const today = todayFormat.format(new Date());
  const yesterday = plusDays(today, -1);
  const tomorrow = plusDays(today, 1);
  const nextWeek = plusDays(today, 7);
  const filter = query.trim().toLowerCase();

  function folderHiddenOrArchived(folderId: string) {
    for (
      let f = board.folders[folderId];
      f;
      f = board.folders[f.parent_id]
    ) {
      if (f.archived || f.hidden_from_next) return true;
    }
    return false;
  }

  const needsHistory = Object.values(board.tasks).some(
    (t) =>
      t.status === "done" &&
      !t.archived &&
      !folderHiddenOrArchived(t.folder_id) &&
      !t.completed_at &&
      !completedAt[t.id],
  );

  const storeReady = syncState !== "loading";
  useEffect(() => {
    if (!storeReady || !needsHistory) return;
    if (hydratedSeq.current === seq) return;
    hydratedSeq.current = seq;
    let active = true;
    Promise.resolve(loadHistory(100))
      .then((batches) => {
        if (!active || !Array.isArray(batches)) return;
        const sorted = [...batches].sort((a, b) => a.seq - b.seq);
        const derived: Record<string, number> = {};
        for (const batch of sorted) {
          for (const id of Object.keys(batch.effects?.before?.tasks ?? {})) {
            if (!batch.effects?.after?.tasks?.[id]) delete derived[id];
          }
          for (const [id, t] of Object.entries(
            batch.effects?.after?.tasks ?? {},
          )) {
            const prev = batch.effects?.before?.tasks?.[id];
            if (t.status === "done") {
              if (prev?.status !== "done" || !derived[id]) {
                derived[id] = batch.created_at;
              }
            } else {
              delete derived[id];
            }
          }
        }
        setHistoryCompletedAt(derived);
      })
      .catch(() => {
        if (active) hydratedSeq.current = null;
      });
    return () => {
      active = false;
    };
  }, [loadHistory, needsHistory, seq, storeReady]);

  const doneToday = Object.values(board.tasks)
    .filter((task) => {
      if (
        (task.status !== "done" && task.status !== "dropped") ||
        task.archived
      ) {
        return false;
      }
      if (folderHiddenOrArchived(task.folder_id)) return false;
      const ms =
        task.completed_at || completedAt[task.id] || historyCompletedAt[task.id];
      if (!ms) return false;
      if (todayFormat.format(new Date(ms)) !== today) return false;
      if (!filter) return true;
      return [
        task.title,
        task.description,
        folderPath(board, task.folder_id),
      ].some((text) => text.toLowerCase().includes(filter));
    })
    .sort(
      (a, b) =>
        (b.completed_at || completedAt[b.id] || historyCompletedAt[b.id] || 0) -
        (a.completed_at || completedAt[a.id] || historyCompletedAt[a.id] || 0),
    );

  const childrenById = new Map<string, string[]>();
  for (const { before_id, after_id } of board.edges) {
    if (board.tasks[after_id]?.status !== "open") continue;
    if (!childrenById.has(before_id)) childrenById.set(before_id, []);
    childrenById.get(before_id)!.push(after_id);
  }

  const yesterdayIdSet = new Set(
    !rolloverDismissed
      ? Object.values(board.tasks)
          .filter(
            (t) =>
              t.status === "open" &&
              !t.paused &&
              !t.archived &&
              !folderHiddenOrArchived(t.folder_id) &&
              t.scheduled_date === yesterday &&
              (!filter || t.title.toLowerCase().includes(filter)),
          )
          .map((t) => t.id)
      : [],
  );

  const baseFilteredIds = view.next_tasks.filter((id) => {
    if (yesterdayIdSet.has(id)) return false;
    if (mode === "today" && !isTodayFocusTask(board, view, id, today)) {
      return false;
    }
    const task = board.tasks[id];
    if (!filter) return true;
    return [task.title, task.description, folderPath(board, task.folder_id)].some(
      (text) => text.toLowerCase().includes(filter),
    );
  });

  const assignedToMeCount = currentUser?.id
    ? baseFilteredIds.filter((id) =>
        board.tasks[id]?.assignees?.includes(currentUser.id),
      ).length
    : 0;

  const filteredIds =
    assignedOnly && currentUser?.id
      ? baseFilteredIds.filter((id) =>
          board.tasks[id]?.assignees?.includes(currentUser.id),
        )
      : baseFilteredIds;

  const sections: Array<{
    key: string;
    label: string;
    tone?: "overdue" | "today";
    ids: string[];
  }> = [];

  const sortBucketNewestFirst = (ids: string[]) =>
    [...ids].sort((a, b) => {
      const da = view.summary[a].effective_deadline || "~";
      const db = view.summary[b].effective_deadline || "~";
      if (da !== db) return da < db ? -1 : 1;
      const oa = board.next_order[a] || "~";
      const ob = board.next_order[b] || "~";
      if (oa !== ob) return oa < ob ? -1 : 1;
      const ta = board.tasks[a];
      const tb = board.tasks[b];
      return (
        (tb.created_at ?? 0) - (ta.created_at ?? 0) ||
        (tb.number ?? 0) - (ta.number ?? 0) ||
        (ta.sort_key < tb.sort_key ? -1 : ta.sort_key > tb.sort_key ? 1 : 0)
      );
    });

  if (byFolder) {
    const map = new Map<string, { label: string; ids: string[] }>();
    for (const id of filteredIds) {
      const fid = board.tasks[id].folder_id;
      const label = fid ? folderPath(board, fid) || "Unfiled" : "Unfiled";
      if (!map.has(fid)) map.set(fid, { label, ids: [] });
      map.get(fid)!.ids.push(id);
    }
    for (const [key, entry] of map) {
      sections.push({
        key: key || "__root",
        label: entry.label,
        ids: sortBucketNewestFirst(entry.ids),
      });
    }
  } else {
    const buckets: Record<string, string[]> = {
      Overdue: [],
      Today: [],
      "Next 7 days": [],
      Later: [],
      "No due date": [],
    };
    for (const id of filteredIds) {
      const task = board.tasks[id];
      const date = view.summary[id].effective_deadline.slice(0, 10);
      const plannedForToday =
        Boolean(task.scheduled_date) && task.scheduled_date! <= today;
      const bucket =
        date && date < today
          ? "Overdue"
          : date === today || plannedForToday
            ? "Today"
            : !date
              ? "No due date"
              : date <= nextWeek
                ? "Next 7 days"
                : "Later";
      buckets[bucket].push(id);
    }
    for (const [label, ids] of Object.entries(buckets)) {
      if (!ids.length) continue;
      sections.push({
        key: label,
        label,
        tone:
          label === "Overdue"
            ? "overdue"
            : label === "Today"
              ? "today"
              : undefined,
        ids: sortBucketNewestFirst(ids),
      });
    }
  }

  function toggleChain(id: string) {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpanded(next);
    try {
      localStorage.setItem(chainKey, JSON.stringify([...next]));
    } catch {
      /* In-memory only. */
    }
  }

  function toggleFold(key: string) {
    setFolded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function complete(task: WorkspaceTask) {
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
  }

  function reopen(task: WorkspaceTask) {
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

  function skipTask(task: WorkspaceTask) {
    const unlockCount = view.summary[task.id]?.unlocks ?? 0;
    const shortTitle =
      task.title.length > 26 ? `${task.title.slice(0, 26)}…` : task.title;
    const label =
      unlockCount > 0
        ? `Skipped "${shortTitle}" · Unlocked ${unlockCount} ${unlockCount === 1 ? "task" : "tasks"}`
        : `Skipped "${shortTitle}"`;
    void mutate(
      [
        {
          type: "update_task",
          expected_version: task.version,
          task: { ...task, status: "dropped" },
        },
      ],
      label,
    );
  }

  const blockedIds = Object.values(board.tasks)
    .filter(
      (t) =>
        t.status === "open" &&
        t.paused &&
        !t.archived &&
        !folderHiddenOrArchived(t.folder_id) &&
        (!filter ||
          t.title.toLowerCase().includes(filter) ||
          (t.block_note ?? "").toLowerCase().includes(filter)),
    )
    .sort((a, b) => (b.blocked_at ?? 0) - (a.blocked_at ?? 0))
    .map((t) => t.id);

  const yesterdayTasks = Object.values(board.tasks).filter(
    (t) =>
      t.status === "open" &&
      !t.paused &&
      !t.archived &&
      !folderHiddenOrArchived(t.folder_id) &&
      t.scheduled_date === yesterday &&
      (!filter || t.title.toLowerCase().includes(filter)),
  );

  const activeConflictIds = (() => {
    if (conflictDismissed || !rolloverMovedIds.length) return [];
    const movedSet = new Set(
      rolloverMovedIds.filter((id) => {
        const t = board.tasks[id];
        return t && t.status === "open" && !t.archived && t.scheduled_date === today;
      }),
    );
    if (!movedSet.size) return [];
    const conflicts = new Set<string>();
    for (const edge of board.edges) {
      if (!movedSet.has(edge.before_id)) continue;
      const child = board.tasks[edge.after_id];
      if (
        child &&
        child.status === "open" &&
        !child.archived &&
        child.scheduled_date &&
        child.scheduled_date <= today
      ) {
        conflicts.add(child.id);
      }
    }
    return Array.from(conflicts);
  })();

  async function moveAllYesterdayToToday() {
    if (!yesterdayTasks.length) return;
    const ops = yesterdayTasks.map((t) => ({
      type: "update_task" as const,
      expected_version: t.version,
      task: { ...t, scheduled_date: today },
    }));
    const ok = await mutate(
      ops,
      `Moved ${yesterdayTasks.length} ${yesterdayTasks.length === 1 ? "task" : "tasks"} to Today`,
    );
    if (!ok) return;
    setConflictDismissed(false);
    setRolloverMovedIds(yesterdayTasks.map((t) => t.id));
  }

  async function shiftConflictingDownstream() {
    const targets = activeConflictIds
      .map((id) => board.tasks[id])
      .filter(
        (t): t is WorkspaceTask =>
          Boolean(
            t &&
              t.status === "open" &&
              !t.archived &&
              t.scheduled_date &&
              t.scheduled_date <= today,
          ),
      );
    if (!targets.length) {
      setConflictDismissed(true);
      return;
    }
    const ok = await mutate(
      targets.map((t) => ({
        type: "update_task" as const,
        expected_version: t.version,
        task: { ...t, scheduled_date: tomorrow },
      })),
      `Shifted ${targets.length} downstream ${targets.length === 1 ? "task" : "tasks"} to ${formatDayLabel(tomorrow)}`,
    );
    if (ok) {
      setConflictDismissed(true);
      setRolloverMovedIds([]);
    }
  }

  const visibleIds = sections.flatMap((s) => (folded.has(s.key) ? [] : s.ids));
  const [cursorId, setCursorId] = useListKeyboardNav(
    visibleIds,
    onSelect,
    (id) => {
      const task = board.tasks[id];
      if (task) complete(task);
    },
  );

  function renderDoneRow(task: WorkspaceTask) {
    const folder = board.folders[task.folder_id];
    return (
      <TaskRow
        key={task.id}
        task={task}
        status={task.status === "dropped" ? "dropped" : "done"}
        today={today}
        folder={folder}
        showFolder={Boolean(folder)}
        showTimeSpine
        selected={selectedId === task.id}
        onToggleDone={() => reopen(task)}
        onSelect={() => onSelect(task.id)}
      />
    );
  }

  function renderRow(id: string) {
    const task = board.tasks[id];
    const { status, effective_deadline: deadline, unlocks } = view.summary[id];
    const own = task.due_from || task.due;
    const inherited =
      Boolean(deadline) &&
      deadline !==
        (own.length === 10 ? own + (task.due_from ? "T00:00" : "T24:00") : own);
    const folder = board.folders[task.folder_id];
    const hasChain = childrenById.has(id);
    const chainOpen = hasChain && expanded.has(id);

    let scheduledTime = "";
    const use12h = resolveWorkspacePrefs(board.prefs).time_format === "12h";
    if (isScheduled(task)) {
      if (task.scheduled_date === today) {
        scheduledTime = formatMinuteOfDay(task.scheduled_start_min!, use12h);
      } else {
        const [sy, sm, sd] = task.scheduled_date!.split("-").map(Number);
        const dt = new Date(Date.UTC(sy, sm - 1, sd));
        scheduledTime = new Intl.DateTimeFormat("en-US", {
          timeZone: "UTC",
          weekday: "short",
        }).format(dt);
      }
    } else if (hasPlannedDate(task) && task.scheduled_date !== today) {
      const [sy, sm, sd] = task.scheduled_date!.split("-").map(Number);
      const dt = new Date(Date.UTC(sy, sm - 1, sd));
      scheduledTime = new Intl.DateTimeFormat("en-US", {
        timeZone: "UTC",
        month: "short",
        day: "numeric",
      }).format(dt);
    }
    const estimateLabel = task.estimate_min
      ? formatDurationClock(task.estimate_min)
      : isScheduled(task)
        ? formatDurationClock(task.scheduled_duration_min!)
        : "";
    const readOnly = isTaskViewer(board, task);
    const members = task.folder_id
      ? resolveFolderMembers(board, task.folder_id)
      : [];
    const memberMap = new Map(members.map((m) => [m.user_id, m]));
    const assigneeHandles = (task.assignees ?? [])
      .map((uid) => memberMap.get(uid))
      .filter((m): m is NonNullable<typeof m> => Boolean(m));
    const ownerRef =
      task.owner_handle &&
      task.owner_id &&
      currentUser?.id &&
      task.owner_id !== currentUser.id &&
      task.number > 0
        ? `@${task.owner_handle}#${task.number}`
        : "";

    return (
      <TaskRow
        key={id}
        task={task}
        status={status}
        today={today}
        deadline={deadline}
        inherited={inherited}
        folder={folder}
        showFolder={!byFolder && Boolean(folder)}
        showTimeSpine
        scheduledTime={scheduledTime}
        estimateLabel={estimateLabel}
        unlocks={unlocks}
        selected={selectedId === id}
        focused={cursorId === id}
        unlocked={unlockedIds.has(id)}
        hasChain={hasChain}
        chainOpen={chainOpen}
        readOnly={readOnly}
        ownerRef={ownerRef}
        assigneeHandles={assigneeHandles}
        onToggleChain={() => toggleChain(id)}
        onToggleDone={() => {
          if (!readOnly) complete(task);
        }}
        onSkip={readOnly ? undefined : () => skipTask(task)}
        onSelect={() => {
          setCursorId(id);
          onSelect(id);
        }}
      >
        {chainOpen && (
          <Chain
            root={id}
            childrenById={childrenById}
            selectedId={selectedId}
            onSelect={onSelect}
          />
        )}
      </TaskRow>
    );
  }

  return (
    <>
      <header className="main-head">
        <div className="head-left">
          <h1 className="main-title">
            {title ?? (mode === "today" ? "Today" : "Next")}
          </h1>
          <div className="crumbs">
            <span>{formatTodayHeader(board.timezone)}</span>
          </div>
        </div>
        <div className="head-actions">
          {(assignedToMeCount > 0 || assignedOnly) && (
            <button
              type="button"
              className={`ws-assigned-pill${assignedOnly ? " active" : ""}`}
              aria-pressed={assignedOnly}
              onClick={() => setAssignedOnly((v) => !v)}
            >
              <span>{assignedToMeCount} assigned to me</span>
            </button>
          )}
          {onQuickAdd && (
            <button
              type="button"
              className="icon-btn sm header-add-btn"
              aria-label="New task"
              title="New task (N)"
              onClick={onQuickAdd}
            >
              <Plus size={16} />
            </button>
          )}
          <button
            type="button"
            className={`chip${byFolder ? " on" : ""}`}
            aria-pressed={byFolder}
            onClick={() => setByFolder((v) => !v)}
          >
            <FolderTree size={14} />
            <span>Group</span>
          </button>
        </div>
      </header>
      {quickAdd}
      <div className="main-scroll">
        {yesterdayTasks.length > 0 && !rolloverDismissed && (
          <div className="rollover-banner" role="region" aria-label="Unfinished tasks from yesterday">
            <div className="rollover-banner-main">
              <RotateCcw size={14} aria-hidden="true" />
              <span>
                {yesterdayTasks.length} unfinished{" "}
                {yesterdayTasks.length === 1 ? "task" : "tasks"} from{" "}
                {formatDayLabel(yesterday)}
              </span>
            </div>
            <div className="rollover-banner-actions">
              <button
                type="button"
                className="chip on"
                onClick={() => void moveAllYesterdayToToday()}
              >
                Move all to Today
              </button>
              <button
                type="button"
                className="icon-btn sm"
                aria-label="Dismiss rollover banner"
                onClick={() => setRolloverDismissed(true)}
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {activeConflictIds.length > 0 && (
          <div className="rollover-conflict-banner" role="status">
            <div className="rollover-banner-main">
              <AlertTriangle size={14} aria-hidden="true" />
              <span>
                Downstream schedule conflict detected
                {board.tasks[activeConflictIds[0]]
                  ? ` · "${board.tasks[activeConflictIds[0]].title}"`
                  : ""}
              </span>
            </div>
            <div className="rollover-banner-actions">
              <button
                type="button"
                className="chip on"
                onClick={() => void shiftConflictingDownstream()}
              >
                Shift to {formatDayLabel(tomorrow)}
              </button>
              <button
                type="button"
                className="text-btn"
                onClick={() => setConflictDismissed(true)}
              >
                Keep
              </button>
            </div>
          </div>
        )}

        {yesterdayTasks.length > 0 && !rolloverDismissed && (
          <section aria-label="From yesterday">
            <h2 className="group-title muted">
              <button
                type="button"
                className="fold-title"
                aria-expanded={!folded.has("from-yesterday")}
                onClick={() => toggleFold("from-yesterday")}
              >
                <span className="chev" aria-hidden="true">
                  <ChevronDown size={14} />
                </span>
                <span>From yesterday</span>
                <span className="fold-count">{yesterdayTasks.length}</span>
              </button>
            </h2>
            <Fold open={!folded.has("from-yesterday")}>
              <div className="group">
                {yesterdayTasks.map((t) => renderRow(t.id))}
              </div>
            </Fold>
          </section>
        )}

        {sections.map((section) => {
          const isFolded = folded.has(section.key);
          return (
            <section key={section.key} aria-label={section.label}>
              <h2
                className={`group-title${section.tone ? ` ${section.tone}` : ""}`}
              >
                <button
                  type="button"
                  className="fold-title"
                  aria-expanded={!isFolded}
                  onClick={() => toggleFold(section.key)}
                >
                  <span className="chev" aria-hidden="true">
                    <ChevronDown size={14} />
                  </span>
                  <span>{section.label}</span>
                  <span className="fold-count">{section.ids.length}</span>
                </button>
              </h2>
              <Fold open={!isFolded}>
                <div className="group">{section.ids.map(renderRow)}</div>
              </Fold>
            </section>
          );
        })}

        {!sections.length && (
          <>
            {syncState === "synced" &&
            !filter &&
            !Object.keys(board.tasks).length ? (
              <div className="first-plan">
                <h2>Start with an example plan</h2>
                <p>
                  No tasks yet. Load a sample dependency graph to see how Today
                  surfaces what is ready to act on now.
                </p>
                <div className="first-plan-actions">
                  <button
                    type="button"
                    className="filled-btn"
                    disabled={loading}
                    onClick={async () => {
                      setLoading(true);
                      await loadExamplePlan();
                      setLoading(false);
                    }}
                  >
                    <Sparkles size={16} />
                    Load &quot;Ship v1.0&quot; example plan
                  </button>
                  {inRouter && (
                    <Link to="/workspace/settings" className="tonal-btn">
                      Import JSON / Todoist
                    </Link>
                  )}
                </div>
              </div>
            ) : (
              <p className="empty">
                {syncState === "loading"
                  ? "Loading…"
                  : filter
                    ? "No matching tasks."
                    : "No ready tasks."}
              </p>
            )}
          </>
        )}

        {blockedIds.length > 0 && (
          <section aria-label="Blocked">
            <h2 className="group-title muted">
              <button
                type="button"
                className="fold-title"
                aria-expanded={!folded.has("blocked")}
                onClick={() => toggleFold("blocked")}
              >
                <span className="chev" aria-hidden="true">
                  <ChevronDown size={14} />
                </span>
                <span>Blocked</span>
                <span className="fold-count">{blockedIds.length}</span>
              </button>
            </h2>
            <Fold open={!folded.has("blocked")}>
              <div className="group">
                {blockedIds.map((id) => {
                  const task = board.tasks[id];
                  const folder = board.folders[task.folder_id];
                  return (
                    <TaskRow
                      key={id}
                      task={task}
                      status="paused"
                      today={today}
                      deadline={task.due}
                      folder={folder}
                      showFolder={!byFolder && Boolean(folder)}
                      showTimeSpine
                      selected={selectedId === id}
                      onToggleDone={() =>
                        void mutate(
                          [
                            {
                              type: "update_task",
                              task: {
                                ...task,
                                paused: false,
                                block_note: "",
                              },
                              expected_version: task.version,
                            },
                          ],
                          "Task resumed",
                        )
                      }
                      onSelect={() => onSelect(id)}
                    />
                  );
                })}
              </div>
            </Fold>
          </section>
        )}

        {doneToday.length > 0 && (
          <div className="group done-today">
            <RowFold
              label={`${doneToday.length} done today`}
              open={doneTodayOpen}
              onToggle={() => setDoneTodayOpen((v) => !v)}
            >
              {doneToday.map(renderDoneRow)}
            </RowFold>
          </div>
        )}
      </div>
    </>
  );
}
