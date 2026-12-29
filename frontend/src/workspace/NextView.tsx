import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  ChevronDown,
  FolderTree,
  GitBranch,
  Sparkles,
} from "lucide-react";
import { dagApi } from "../api/dag";
import { useAuth } from "../auth/AuthProvider";
import { useWorkspace } from "./store";
import type { WorkspaceBoard, WorkspaceTask } from "./dag";
import { FolderIcon } from "./folderIcons";
import { plusDays } from "./shortSyntax";
import { Fold, RowFold } from "./Fold";
import { TaskCheck } from "./TaskCheck";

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
      timeZone: timezone || "UTC",
      weekday: "long",
      month: "short",
      day: "numeric",
    }).format(new Date());
  } catch {
    return "";
  }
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
  onSelect: (id: string) => void;
  selectedId?: string;
  query?: string;
  quickAdd?: ReactNode;
}

export function NextView({
  onSelect,
  selectedId = "",
  query = "",
  quickAdd,
}: NextProps) {
  const { authorize } = useAuth();
  const {
    board,
    view,
    seq,
    unlockedIds,
    taskActors,
    completedAt,
    mutate,
    loadExamplePlan,
    syncState,
  } = useWorkspace();
  const [expanded, setExpanded] = useState(readChains);
  const [folded, setFolded] = useState(new Set<string>());
  const [byFolder, setByFolder] = useState(false);
  const [loading, setLoading] = useState(false);
  const [doneTodayOpen, setDoneTodayOpen] = useState(false);
  const [historyCompletedAt, setHistoryCompletedAt] = useState<
    Record<string, number>
  >({});
  const hydratedSeq = useRef<number | null>(null);

  const todayFormat = new Intl.DateTimeFormat("sv-SE", {
    timeZone: board.timezone || "UTC",
  });
  const today = todayFormat.format(new Date());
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
    Promise.resolve(authorize(() => dagApi.history(100)))
      .then((res) => {
        if (!active || !Array.isArray(res?.batches)) return;
        const sorted = [...res.batches].sort((a, b) => a.seq - b.seq);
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
  }, [authorize, needsHistory, seq, storeReady]);

  const doneToday = Object.values(board.tasks)
    .filter((task) => {
      if (task.status !== "done" || task.archived) return false;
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

  const filteredIds = view.next_tasks.filter((id) => {
    const task = board.tasks[id];
    if (!filter) return true;
    return [task.title, task.description, folderPath(board, task.folder_id)].some(
      (text) => text.toLowerCase().includes(filter),
    );
  });

  const sections: Array<{
    key: string;
    label: string;
    tone?: "overdue" | "today";
    ids: string[];
  }> = [];

  if (byFolder) {
    const map = new Map<string, { label: string; ids: string[] }>();
    for (const id of filteredIds) {
      const fid = board.tasks[id].folder_id;
      const label = fid ? folderPath(board, fid) || "Unfiled" : "Unfiled";
      if (!map.has(fid)) map.set(fid, { label, ids: [] });
      map.get(fid)!.ids.push(id);
    }
    for (const [key, entry] of map) {
      sections.push({ key: key || "__root", label: entry.label, ids: entry.ids });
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
      const date = view.summary[id].effective_deadline.slice(0, 10);
      const bucket = !date
        ? "No due date"
        : date < today
          ? "Overdue"
          : date === today
            ? "Today"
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
        ids,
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
    void mutate(
      [
        {
          type: "update_task",
          expected_version: task.version,
          task: { ...task, status: "done" },
        },
      ],
      `Completed "${task.title}"`,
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

  function renderDoneRow(task: WorkspaceTask) {
    const path = folderPath(board, task.folder_id);
    const folder = board.folders[task.folder_id];
    const rowCls = [
      "row",
      "task",
      "ws-task",
      "done",
      selectedId === task.id && "selected",
    ]
      .filter(Boolean)
      .join(" ");
    return (
      <div key={task.id} className={rowCls}>
        <div className="row-inner">
          <TaskCheck
            status="done"
            label={`Reopen ${task.title}`}
            onClick={() => reopen(task)}
          />
          <button
            type="button"
            className="task-main"
            onClick={() => onSelect(task.id)}
          >
            <div className="task-head">
              <span className="task-title">{task.title}</span>
            </div>
            {(path || taskActors[task.id]) && (
              <div className="task-meta">
                {path && (
                  <span className="m-path">
                    <span
                      style={folder?.color ? { color: folder.color } : undefined}
                      aria-hidden="true"
                    >
                      <FolderIcon name={folder?.icon} size={12} />
                    </span>
                    <span>{path}</span>
                  </span>
                )}
                {taskActors[task.id] && (
                  <span className="m-actor">by {taskActors[task.id]}</span>
                )}
              </div>
            )}
          </button>
        </div>
      </div>
    );
  }

  function renderRow(id: string) {
    const task = board.tasks[id];
    const { status, effective_deadline: deadline, unlocks } = view.summary[id];
    const own = task.due_from || task.due;
    const inherited =
      deadline !==
      (own.length === 10 ? own + (task.due_from ? "T00:00" : "T24:00") : own);
    const path = folderPath(board, task.folder_id);
    const folder = board.folders[task.folder_id];
    const dueDate = deadline.slice(0, 10);
    const dueTone =
      dueDate && dueDate < today
        ? "overdue"
        : dueDate === today
          ? "today"
          : "";
    const hasChain = childrenById.has(id);
    const chainOpen = hasChain && expanded.has(id);
    const rowCls = [
      "row",
      "task",
      "ws-task",
      status,
      selectedId === id && "selected",
      unlockedIds.has(id) && "unlocked",
      chainOpen && "chain-open",
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <div key={id} className={rowCls}>
        <div className="row-inner">
          <TaskCheck
            status={status}
            label={`Complete ${task.title}`}
            onClick={() => complete(task)}
          />
          <button
            type="button"
            className="task-main"
            onClick={() => onSelect(id)}
          >
            <div className="task-head">
              <span className="task-title">{task.title}</span>
            </div>
            {(path || deadline || unlocks > 0 || taskActors[id]) && (
              <div className="task-meta">
                {deadline && (
                  <time
                    dateTime={dueDate}
                    className={dueTone || undefined}
                  >
                    {formatDueDisplay(deadline)}
                    {inherited && " · inherited"}
                  </time>
                )}
                {!byFolder && path && (
                  <span className="m-path">
                    <span
                      style={folder?.color ? { color: folder.color } : undefined}
                      aria-hidden="true"
                    >
                      <FolderIcon name={folder?.icon} size={12} />
                    </span>
                    <span>{path}</span>
                  </span>
                )}
                {unlocks > 0 && (
                  <span className="m-unlock">
                    <GitBranch size={12} />
                    <span>Unlocks {unlocks}</span>
                  </span>
                )}
                {taskActors[id] && (
                  <span className="m-actor">by {taskActors[id]}</span>
                )}
              </div>
            )}
          </button>
          {hasChain && (
            <button
              type="button"
              className="icon-btn sm chain-btn"
              aria-expanded={chainOpen}
              aria-label={`Downstream tasks for ${task.title}`}
              onClick={() => toggleChain(id)}
            >
              <ChevronDown size={16} />
            </button>
          )}
        </div>
        {chainOpen && (
          <Chain
            root={id}
            childrenById={childrenById}
            selectedId={selectedId}
            onSelect={onSelect}
          />
        )}
      </div>
    );
  }

  return (
    <>
      <header className="main-head">
        <div className="head-left">
          <div className="crumbs">
            <span>{formatTodayHeader(board.timezone)}</span>
          </div>
          <h1 className="main-title">Next</h1>
        </div>
        <div className="head-actions">
          <button
            type="button"
            className={`chip${byFolder ? " on" : ""}`}
            aria-pressed={byFolder}
            onClick={() => setByFolder((v) => !v)}
          >
            <FolderTree size={15} />
            <span>By folder</span>
          </button>
        </div>
      </header>
      {quickAdd}
      <div className="main-scroll">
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
                  <span>{section.label}</span>
                  <span className="fold-count">{section.ids.length}</span>
                  <span className="chev" aria-hidden="true">
                    <ChevronDown size={15} />
                  </span>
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
                  No tasks yet. Load a sample dependency graph to see how Next
                  surfaces what is ready to act on now.
                </p>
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
