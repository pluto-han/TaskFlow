import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, Clock, CornerDownRight, XCircle } from "lucide-react";
import type { TaskSummary, WorkspaceTask } from "./dag";
import { formatSmartDate } from "./dateFormat";
import { FolderIcon } from "./folderIcons";
import { AvatarStack } from "./MemberAvatar";
import { TaskCheck } from "./TaskCheck";
import { setActiveDraggedTaskId } from "./timeGrid";

export const TASK_DRAG_MIME = "application/x-taskflow-task-id";

function isInteractiveTarget(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    Boolean(
      target.closest(
        'button, a, input, textarea, select, [role="button"], [role="menuitem"], [role="tab"], [role="option"]',
      ),
    )
  );
}

function isTypingTarget(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

export function useListKeyboardNav(
  visibleIds: string[],
  onOpen: (id: string) => void,
  onToggle: (id: string) => void,
) {
  const [cursorId, setCursorId] = useState("");
  const ref = useRef({ visibleIds, cursorId, onOpen, onToggle });
  useEffect(() => {
    ref.current = { visibleIds, cursorId, onOpen, onToggle };
  });

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.shiftKey ||
        isTypingTarget(e.target) ||
        document.querySelector("dialog[open]")
      ) {
        return;
      }
      const { visibleIds: ids, cursorId: cur } = ref.current;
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
        if (isInteractiveTarget(e.target)) return;
        e.preventDefault();
        ref.current.onOpen(cur);
      } else if (e.key === " " && cur && ids.includes(cur)) {
        if (isInteractiveTarget(e.target)) return;
        e.preventDefault();
        ref.current.onToggle(cur);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return [cursorId, setCursorId] as const;
}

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
  onSkip?: () => void;
  railStyle?: { x: number; gutter: number };
  draggable?: boolean;
  readOnly?: boolean;
  ownerRef?: string;
  assigneeHandles?: Array<{ user_id: string; handle: string }>;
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
  onSkip,
  railStyle,
  draggable = true,
  readOnly = false,
  ownerRef = "",
  assigneeHandles = [],
  children,
}: TaskRowProps) {
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCtxMenu(null);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [ctxMenu]);
  const isOpen = task.status === "open";
  const action = isOpen ? "Complete" : "Reopen";
  const smartDue = formatSmartDate(deadline, today, { isOpen });
  const dueDate = deadline.slice(0, 10);

  const hasMeta = Boolean(
    (showFolder && folder) ||
      ownerRef ||
      smartDue ||
      waitingOn > 0 ||
      (!isOpen ? false : status !== "ready" && status !== "done") ||
      unlocks > 0,
  );
  const canDrag = draggable && !readOnly;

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
      draggable={canDrag}
      onContextMenu={
        isOpen && onSkip && !readOnly
          ? (e) => {
              e.preventDefault();
              setCtxMenu({ x: e.clientX, y: e.clientY });
            }
          : undefined
      }
      onDragStart={
        canDrag
          ? (e) => {
              setActiveDraggedTaskId(task.id);
              e.dataTransfer.setData(TASK_DRAG_MIME, task.id);
              e.dataTransfer.setData("text/plain", task.title);
              e.dataTransfer.effectAllowed = "move";
            }
          : undefined
      }
      onDragEnd={
        canDrag
          ? () => {
              setActiveDraggedTaskId(null);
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
          disabled={readOnly}
          style={railStyle ? { left: railStyle.x - 12 } : undefined}
          onClick={readOnly ? undefined : onToggleDone}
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
              {ownerRef && <span className="m-owner-ref">{ownerRef}</span>}
              {smartDue && (
                <time
                  dateTime={dueDate}
                  className={smartDue.tone || undefined}
                  title={
                    inherited
                      ? `Needed by ${smartDue.label} for a downstream follow-up task`
                      : undefined
                  }
                >
                  {smartDue.clock && <Clock size={11} aria-hidden="true" />}
                  <span>
                    {inherited ? `Follow-up ${smartDue.label}` : smartDue.label}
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
        {assigneeHandles.length > 0 && (
          <span className="task-row-assignees">
            <AvatarStack
              members={assigneeHandles}
              max={3}
              size={20}
              ariaLabel="Task assignees"
            />
          </span>
        )}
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
      {ctxMenu && isOpen && onSkip && (
        <div
          className="menu"
          role="menu"
          style={{
            position: "fixed",
            left: ctxMenu.x,
            top: ctxMenu.y,
            zIndex: 60,
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              setCtxMenu(null);
              onSkip();
            }}
          >
            <XCircle size={14} />
            Skip task
          </button>
        </div>
      )}
    </div>
  );
}
