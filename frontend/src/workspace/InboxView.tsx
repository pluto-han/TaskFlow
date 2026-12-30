import { useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { folderOpenTasks, type WorkspaceTask } from "./dag";
import { RowFold } from "./Fold";
import { useWorkspace } from "./store";
import { buildCompleteTaskPatch } from "./repeat";
import { TaskRow, useListKeyboardNav } from "./TaskRow";

interface InboxViewProps {
  selectedId?: string;
  onSelect: (id: string) => void;
  quickAdd?: ReactNode;
  onQuickAdd?: () => void;
}

export function InboxView({
  selectedId = "",
  onSelect,
  quickAdd,
  onQuickAdd,
}: InboxViewProps) {
  const { board, view, mutate, unlockedIds } = useWorkspace();
  const [completed, setCompleted] = useState(false);
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: board.timezone || "UTC",
  }).format(new Date());

  const tasks = folderOpenTasks(board, "")
    .map((id) => board.tasks[id])
    .filter((t) => !t.archived);
  const done = Object.values(board.tasks).filter(
    (t) => t.folder_id === "" && t.status === "done" && !t.archived,
  );
  const visibleIds = tasks.map((t) => t.id);

  function toggleTask(task: WorkspaceTask) {
    const isOpen = task.status === "open";
    if (isOpen) {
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

  const [cursorId, setCursorId] = useListKeyboardNav(
    visibleIds,
    onSelect,
    (id) => {
      const task = board.tasks[id];
      if (task) toggleTask(task);
    },
  );

  return (
    <>
      <header className="main-head">
        <div className="head-left">
          <h1 className="main-title">Inbox</h1>
          <span className="main-count">
            {tasks.length} {tasks.length === 1 ? "item" : "items"}
          </span>
        </div>
        {onQuickAdd && (
          <div className="head-actions">
            <button
              type="button"
              className="icon-btn sm header-add-btn"
              aria-label="New task"
              title="New task (N)"
              onClick={onQuickAdd}
            >
              <Plus size={16} />
            </button>
          </div>
        )}
      </header>
      {quickAdd}
      <div className="main-scroll">
        {tasks.length > 0 ? (
          <div className="group">
            {tasks.map((task) => {
              const summary = view.summary[task.id];
              return (
                <TaskRow
                  key={task.id}
                  task={task}
                  status={summary.status}
                  today={today}
                  deadline={task.due}
                  waitingOn={summary.waiting_on}
                  unlocks={summary.unlocks}
                  selected={selectedId === task.id}
                  focused={cursorId === task.id}
                  unlocked={unlockedIds.has(task.id)}
                  onToggleDone={() => toggleTask(task)}
                  onSelect={() => {
                    setCursorId(task.id);
                    onSelect(task.id);
                  }}
                />
              );
            })}
          </div>
        ) : (
          <p className="empty">Inbox is clear. Capture quick tasks above.</p>
        )}

        {done.length > 0 && (
          <div className="group done-today">
            <RowFold
              label={`${completed ? "Hide" : "Show"} completed (${done.length})`}
              open={completed}
              onToggle={() => setCompleted((v) => !v)}
            >
              {done.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  status="done"
                  today={today}
                  selected={selectedId === task.id}
                  onToggleDone={() => toggleTask(task)}
                  onSelect={() => onSelect(task.id)}
                />
              ))}
            </RowFold>
          </div>
        )}
      </div>
    </>
  );
}
