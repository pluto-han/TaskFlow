import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useWorkspace } from "./store";
import type { WorkspaceBoard, WorkspaceTask } from "./dag";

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

function Chain({
  root,
  childrenById,
  onSelect,
}: {
  root: string;
  childrenById: Map<string, string[]>;
  onSelect: (id: string) => void;
}) {
  const { board, view } = useWorkspace();
  // Keep shared descendants once, with a curve for every incoming edge.
  const ids = new Set([root]);
  for (const id of ids)
    for (const child of childrenById.get(id) ?? []) ids.add(child);
  const rows = [...ids]
    .slice(1)
    .sort((a, b) => view.summary[a].steps.step - view.summary[b].steps.step);
  const y = new Map(rows.map((id, i) => [id, i * 44 + 22]));
  y.set(root, 0);
  return (
    <div style={{ display: "flex", paddingLeft: 8 }}>
      <svg
        className="ws-rail"
        aria-hidden="true"
        width="48"
        height={44 * rows.length}
      >
        {[...ids].map((id) =>
          childrenById.get(id)?.map((child) => {
            const from = y.get(id)!,
              to = y.get(child)!;
            return (
              <path
                key={`${id}>${child}`}
                stroke={id === root ? "var(--primary)" : undefined}
                d={`M ${id === root ? 22 : 38} ${from} C 8 ${from + 12}, 8 ${to}, 38 ${to}`}
              />
            );
          }),
        )}
        {rows.map((id) => (
          <circle
            key={id}
            cx="38"
            cy={y.get(id)}
            r="5"
            fill="var(--group-bg)"
          />
        ))}
      </svg>
      <div style={{ minWidth: 0 }}>
        {rows.map((id) => (
          <button
            key={id}
            style={{
              display: "block",
              maxWidth: "100%",
              height: 44,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
            onClick={() => onSelect(id)}
          >
            {board.tasks[id].title}
          </button>
        ))}
      </div>
    </div>
  );
}

interface NextProps {
  onSelect: (id: string) => void;
  query?: string;
}
export function NextView({ onSelect, query = "" }: NextProps) {
  const {
    board,
    view,
    unlockedIds,
    taskActors,
    mutate,
    loadExamplePlan,
    syncState,
  } = useWorkspace();
  const [expanded, setExpanded] = useState(readChains);
  const [loading, setLoading] = useState(false);
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: board.timezone || "UTC",
  }).format(new Date());
  const groups: Record<string, string[]> = {
    Overdue: [],
    Today: [],
    Upcoming: [],
    Anytime: [],
  };
  const filter = query.trim().toLowerCase();
  const childrenById = new Map<string, string[]>();
  for (const { before_id, after_id } of board.edges) {
    if (board.tasks[after_id].status !== "open") continue;
    if (!childrenById.has(before_id)) childrenById.set(before_id, []);
    childrenById.get(before_id)!.push(after_id);
  }
  for (const id of view.next_tasks) {
    const task = board.tasks[id];
    if (
      filter &&
      ![task.title, task.description].some((text) =>
        text.toLowerCase().includes(filter),
      )
    )
      continue;
    const date = view.summary[id].effective_deadline.slice(0, 10);
    const group = !date
      ? "Anytime"
      : date < today
        ? "Overdue"
        : date === today
          ? "Today"
          : "Upcoming";
    groups[group].push(id);
  }
  function toggle(id: string) {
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
  function row(id: string) {
    const task = board.tasks[id];
    const { effective_deadline: deadline, unlocks } = view.summary[id];
    const own = task.due_from || task.due;
    const inherited =
      deadline !==
      (own.length === 10 ? own + (task.due_from ? "T00:00" : "T24:00") : own);
    const path = folderPath(board, task.folder_id);
    return (
      <div key={id}>
        <div className={`ws-task${unlockedIds.has(id) ? " unlocked" : ""}`}>
          <button
            className="ws-circle"
            aria-label={`Complete ${task.title}`}
            onClick={() => complete(task)}
          />
          <div style={{ flex: 1, minWidth: 0 }}>
            <button className="ws-task-title" onClick={() => onSelect(id)}>
              {task.title}
            </button>
            <div className="meta">
              {path && <span className="badge">{path}</span>}
              {deadline && (
                <time
                  dateTime={deadline.slice(0, 10)}
                  style={{
                    color:
                      deadline.slice(0, 10) < today
                        ? "var(--error)"
                        : undefined,
                  }}
                >
                  {deadline.replace(/T24:00$/, "").replace("T", " ")}
                  {inherited && " · inherited"}
                </time>
              )}
              {unlocks > 0 && <span className="badge">Unlocks {unlocks}</span>}
              {taskActors[id] && (
                <span className="badge">by {taskActors[id]}</span>
              )}
            </div>
          </div>
          {childrenById.has(id) && (
            <button
              aria-expanded={expanded.has(id)}
              aria-label={`Downstream tasks for ${task.title}`}
              onClick={() => toggle(id)}
            >
              {expanded.has(id) ? (
                <ChevronDown size={18} />
              ) : (
                <ChevronRight size={18} />
              )}
            </button>
          )}
        </div>
        {expanded.has(id) && childrenById.has(id) && (
          <Chain root={id} childrenById={childrenById} onSelect={onSelect} />
        )}
      </div>
    );
  }
  return (
    <>
      <h1 className="main-title">Next</h1>
      {Object.entries(groups).map(
        ([group, ids]) =>
          ids.length > 0 && (
            <section key={group} aria-label={group}>
              <h2 className="group-title">{group}</h2>
              <div className="ws-card">{ids.map(row)}</div>
            </section>
          ),
      )}
      {Object.values(groups).every((ids) => !ids.length) && (
        <p>
          {syncState === "loading"
            ? "Loading…"
            : filter
              ? "No matching tasks."
              : "No ready tasks."}
        </p>
      )}
      {syncState === "synced" &&
        !filter &&
        !Object.keys(board.tasks).length && (
          <button
            className="ws-primary"
            disabled={loading}
            onClick={async () => {
              setLoading(true);
              await loadExamplePlan();
              setLoading(false);
            }}
          >
            Load "Ship v1.0" example plan
          </button>
        )}
    </>
  );
}
