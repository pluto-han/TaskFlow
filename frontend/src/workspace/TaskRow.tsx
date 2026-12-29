import type { CSSProperties, ReactNode } from "react";
import { ChevronDown, Clock, CornerDownRight } from "lucide-react";
import type { TaskSummary, WorkspaceTask } from "./dag";
import { formatSmartDate } from "./dateFormat";
import { FolderIcon } from "./folderIcons";
import { TaskCheck } from "./TaskCheck";

export const TASK_DRAG_MIME = "application/x-taskflow-task-id";

export interface TaskRowFolder {
  name: string;
  color?: string;
  icon?: string;
}

export interface TaskRowProps {
  task: WorkspaceTask;
  status: TaskSummary["status"];
  today: string;
  deadline?: string;
  inherited?: boolean;
  folder?: TaskRowFolder;
  showFolder?: boolean;
  showTimeSpine?: boolean;
  scheduledTime?: string;
  estimateLabel?: string;
  unlocks?: number;
  waitingOn?: number;
  selected?: boolean;
  focused?: boolean;
  unlocked?: boolean;
  hasChain?: boolean;
  chainOpen?: boolean;
  onToggleChain?: () => void;
  onToggleDone: () => void;
  onSelect: () => void;
  railStyle?: { x: number; gutter: number };
  draggable?: boolean;
  children?: ReactNode;
}

export function TaskRow({
  task,
  status,
  today,
  deadline = "",
  inherited = false,
  folder,
  showFolder = false,
  showTimeSpine = false,
  scheduledTime = "",
  estimateLabel = "",
  unlocks = 0,
  waitingOn = 0,
  selected = false,
  focused = false,
  unlocked = false,
  hasChain = false,
  chainOpen = false,
  onToggleChain,
  onToggleDone,
  onSelect,
  railStyle,
  draggable = true,
  children,
}: TaskRowProps) {
  const isOpen = task.status === "open";
  const action = isOpen ? "Complete" : "Reopen";
  const smartDue = formatSmartDate(deadline, today, { isOpen });
  const dueDate = deadline.slice(0, 10);

  const hasMeta = Boolean(
    (showFolder && folder) ||
      smartDue ||
      waitingOn > 0 ||
      (!isOpen ? false : status !== "ready" && status !== "done") ||
      unlocks > 0,
  );

  const rowCls = [
    "row",
    "task",
    "ws-task",
    status,
    selected && "selected",
    focused && "focused",
    unlocked && "unlocked",
    chainOpen && "chain-open",
  ]
    .filter(Boolean)
    .join(" ");

  const style = railStyle
    ? ({
        "--gutter": `${railStyle.gutter}px`,
        "--sep-left": `${railStyle.gutter}px`,
      } as CSSProperties)
    : undefined;

  return (
    <div
      className={rowCls}
      style={style}
      data-task-id={task.id}
      draggable={draggable}
      onDragStart={
        draggable
          ? (e) => {
              e.dataTransfer.setData(TASK_DRAG_MIME, task.id);
              e.dataTransfer.setData("text/plain", task.title);
              e.dataTransfer.effectAllowed = "move";
            }
          : undefined
      }
    >
      <div className="row-inner">
        {showTimeSpine && (
          <span
            className={`task-spine${scheduledTime ? " scheduled" : ""}`}
            aria-hidden="true"
          >
            {scheduledTime || "·"}
          </span>
        )}
        <TaskCheck
          status={status}
          label={`${action} ${task.title}`}
          style={railStyle ? { left: railStyle.x - 12 } : undefined}
          onClick={onToggleDone}
        />
        <button type="button" className="task-main" onClick={onSelect}>
          <div className="task-head">
            <span className="task-title">{task.title}</span>
          </div>
          {hasMeta && (
            <div className="task-meta">
              {showFolder && folder && (
                <span className="m-path">
                  <span
                    className="m-folder-ic"
                    style={folder.color ? { color: folder.color } : undefined}
                    aria-hidden="true"
                  >
                    <FolderIcon name={folder.icon} size={11} />
                  </span>
                  <span>{folder.name}</span>
                </span>
              )}
              {smartDue && (
                <time dateTime={dueDate} className={smartDue.tone || undefined}>
                  {smartDue.clock && <Clock size={11} aria-hidden="true" />}
                  <span>
                    {smartDue.label}
                    {inherited ? " · inherited" : ""}
                  </span>
                </time>
              )}
              {waitingOn > 0 ? (
                <span>
                  {waitingOn === 1
                    ? "1 prerequisite not done"
                    : `${waitingOn} prerequisites not done`}
                </span>
              ) : isOpen && status !== "ready" && status !== "done" ? (
                <span style={{ textTransform: "capitalize" }}>{status}</span>
              ) : null}
              {unlocks > 0 && (
                <span className="m-unlock">
                  <CornerDownRight size={11} aria-hidden="true" />
                  <span>Unlocks {unlocks}</span>
                </span>
              )}
            </div>
          )}
        </button>
        {estimateLabel && <span className="task-est">{estimateLabel}</span>}
        {hasChain && onToggleChain && (
          <button
            type="button"
            className="icon-btn sm chain-btn"
            aria-expanded={chainOpen}
            aria-label={`Downstream tasks for ${task.title}`}
            onClick={onToggleChain}
          >
            <ChevronDown size={15} />
          </button>
        )}
      </div>
      {children}
    </div>
  );
}
