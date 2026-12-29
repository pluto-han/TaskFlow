import { useEffect, useRef, useState, type ReactNode } from "react";
import { folderOpenTasks, type WorkspaceTask } from "./dag";
import { RowFold } from "./Fold";
import { useWorkspace } from "./store";
import { TaskRow } from "./TaskRow";

interface InboxViewProps {
  selectedId?: string;
  onSelect: (id: string) => void;
  quickAdd?: ReactNode;
}

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

export function InboxView({
  selectedId = "",
  onSelect,
  quickAdd,
}: InboxViewProps) {
  const { board, view, mutate, unlockedIds } = useWorkspace();
  const [completed, setCompleted] = useState(false);
  const [cursorId, setCursorId] = useState("");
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
    void mutate(
      [
        {
          type: "update_task",
          expected_version: task.version,
          task: { ...task, status: isOpen ? "done" : "open" },
        },
      ],
      `${isOpen ? "Completed" : "Reopened"} "${task.title}"`,
    );
  }

  const navRef = useRef({ visibleIds, cursorId, board, onSelect, toggleTask });
  useEffect(() => {
    navRef.current = { visibleIds, cursorId, board, onSelect, toggleTask };
  });

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.shiftKey ||
        isTyping(e.target) ||
        document.querySelector("dialog[open]")
      ) {
        return;
      }
      const { visibleIds: ids, cursorId: cur } = navRef.current;
      if (!ids.length) return;
      const key = e.key.toLowerCase();
      if (key === "j" || key === "k") {
        e.preventDefault();
        const idx = ids.indexOf(cur);
        const nextIdx =
          key === "j"
            ? idx < 0
              ? 0
              : (idx + 1) % ids.length
            : idx <= 0
              ? ids.length - 1
              : idx - 1;
        setCursorId(ids[nextIdx]);
      } else if (e.key === "Enter" && cur && ids.includes(cur)) {
        e.preventDefault();
        navRef.current.onSelect(cur);
      } else if (e.key === " " && cur && ids.includes(cur)) {
        const task = navRef.current.board.tasks[cur];
        if (!task) return;
        e.preventDefault();
        navRef.current.toggleTask(task);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <header className="main-head">
        <div className="head-left">
          <h1 className="main-title">Inbox</h1>
          <span className="main-count">
            · {tasks.length} {tasks.length === 1 ? "item" : "items"}
          </span>
        </div>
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
