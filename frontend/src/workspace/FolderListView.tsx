import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Folder } from "lucide-react";
import { useWindowWidth } from "./columns";
import { folderOpenTasks, type WorkspaceTask } from "./dag";
import { plainRail, railLayout } from "./rail";
import { useWorkspace } from "./store";

export interface FolderProps {
  folderId: string;
  onSelect: (id: string) => void;
  onViewChange: (mode: "list" | "graph") => void;
}

export function FolderHeader({
  folderId,
  mode,
  onViewChange,
}: Pick<FolderProps, "folderId" | "onViewChange"> & {
  mode: "list" | "graph";
}) {
  const {
    board: { folders },
  } = useWorkspace();
  const folder = folders[folderId];
  const parents = [];
  for (let f = folders[folder?.parent_id]; f; f = folders[f.parent_id])
    parents.unshift(f);
  return (
    <header>
      {folder && (
        <nav aria-label="Breadcrumb">
          <Link to="/folders">Folders</Link>
          {parents.map((f) => (
            <Link key={f.id} to={"/folders/" + f.id}>
              / {f.name}
            </Link>
          ))}
        </nav>
      )}
      <div className="ws-line ws-wrap">
        <h1 className="main-title">{folder?.name ?? "Folders"}</h1>
        <div className="segment">
          {(["list", "graph"] as const).map((v) => (
            <button
              key={v}
              aria-pressed={mode === v}
              onClick={() => onViewChange(v)}
            >
              {v === "list" ? "List" : "Graph"}
            </button>
          ))}
        </div>
      </div>
    </header>
  );
}

const height = 64;
export function FolderListView({
  folderId,
  onSelect,
  onViewChange,
  children,
}: FolderProps & { children?: ReactNode }) {
  const { board, view, taskActors, mutate, unlockedIds } = useWorkspace();
  const [completed, setCompleted] = useState(false);
  const tasks = folderOpenTasks(board, folderId)
    .map((id) => board.tasks[id])
    .filter((t) => !t.archived);
  const done = Object.values(board.tasks).filter(
    (t) => t.folder_id === folderId && t.status === "done" && !t.archived,
  );
  const rail = railLayout(tasks, board, view, useWindowWidth() < 768 ? 2 : 4);
  const paths = rail?.paths((i) => ({
    top: i * height,
    mid: (i + 0.5) * height,
    bottom: (i + 1) * height,
    clear: 12,
  }));
  function row(task: WorkspaceTask) {
    const { id, title } = task;
    const open = task.status === "open";
    const x = open && rail ? rail.x(task) : plainRail.x;
    const { status, waiting_on } = view.summary[id];
    const action = open ? "Complete" : "Reopen";
    return (
      <div
        key={id}
        className={
          "ws-task ws-folder-row" + (unlockedIds.has(id) ? " unlocked" : "")
        }
        style={{
          height,
          paddingLeft: open && rail ? rail.gutter : plainRail.gutter,
        }}
      >
        <button
          className="ws-circle"
          data-status={status}
          style={{ left: x - 22 }}
          aria-label={action + " " + title}
          onClick={() =>
            void mutate(
              [
                {
                  type: "update_task",
                  expected_version: task.version,
                  task: { ...task, status: open ? "done" : "open" },
                },
              ],
              (open ? "Completed" : "Reopened") + ' "' + title + '"',
            )
          }
        />
        <button className="ws-task-title" onClick={() => onSelect(id)}>
          <span>{title}</span>
          <span className="meta">
            {waiting_on > 0
              ? "Waiting on " + waiting_on
              : status !== "ready"
                ? status
                : ""}{" "}
            {task.due}{" "}
            {taskActors[id] && (
              <span className="badge">by {taskActors[id]}</span>
            )}
          </span>
        </button>
      </div>
    );
  }
  return (
    <>
      <FolderHeader
        folderId={folderId}
        mode="list"
        onViewChange={onViewChange}
      />
      {children}
      <div className="ws-folders">
        {Object.values(board.folders)
          .filter((f) => f.parent_id === folderId && !f.archived)
          .sort((a, b) =>
            a.sort_key < b.sort_key ? -1 : a.sort_key > b.sort_key ? 1 : 0,
          )
          .map((f) => (
            <Link className="ws-card" key={f.id} to={"/folders/" + f.id}>
              <Folder size={18} />
              {f.name}
            </Link>
          ))}
      </div>
      {!rail && (
        <button onClick={() => onViewChange("graph")}>
          View dependencies in Graph
        </button>
      )}
      <div className="ws-card ws-folder-list">
        {paths?.length ? (
          <svg
            aria-hidden="true"
            className="ws-rail"
            width={rail?.gutter}
            height={height * tasks.length}
          >
            {paths.map(({ key, d, live }) => (
              <path
                key={key}
                d={d}
                stroke={live ? "var(--primary)" : undefined}
              />
            ))}
          </svg>
        ) : null}
        {tasks.map(row)}
      </div>
      {!!done.length && (
        <>
          <button
            aria-expanded={completed}
            onClick={() => setCompleted(!completed)}
          >
            {completed ? "Hide" : "Show"} completed ({done.length})
          </button>
          {completed && <div className="ws-card">{done.map(row)}</div>}
        </>
      )}
    </>
  );
}
