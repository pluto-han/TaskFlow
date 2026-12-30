import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Calendar,
  Check,
  Clock,
  Flag,
  Folder,
  Hash,
  Repeat,
  X,
} from "lucide-react";
import { nextTaskSortKey, type TaskPriority } from "./dag";
import { DateRepeatDialog } from "./DateRepeatDialog";
import { FolderIcon } from "./folderIcons";
import { describeRepeatRule, formatShortDate, type RepeatRule } from "./repeat";
import {
  folderOptions,
  parseQuickAdd,
  workspaceDate,
  type QuickAddToken,
} from "./shortSyntax";
import { useWorkspace } from "./store";

export interface QuickAddModalProps {
  open: boolean;
  defaultFolderId?: string;
  defaultDate?: string;
  onClose: () => void;
  onCreated?: (taskId: string) => void;
}

const PRIORITY_OPTIONS: Array<{ value: TaskPriority; label: string }> = [
  { value: "", label: "No priority" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

function chipIcon(kind: QuickAddToken["kind"]) {
  switch (kind) {
    case "folder":
      return <Folder size={11} aria-hidden="true" />;
    case "due":
    case "time":
      return <Calendar size={11} aria-hidden="true" />;
    case "priority":
      return <Flag size={11} aria-hidden="true" />;
    case "repeat":
      return <Repeat size={11} aria-hidden="true" />;
    case "duration":
      return <Clock size={11} aria-hidden="true" />;
    case "tag":
      return <Hash size={11} aria-hidden="true" />;
  }
}

function priorityLabel(priority: TaskPriority): string {
  if (priority === "high") return "High";
  if (priority === "medium") return "Medium";
  if (priority === "low") return "Low";
  return "Priority";
}

export function QuickAddModal({
  open,
  defaultFolderId = "",
  defaultDate = "",
  onClose,
  onCreated,
}: QuickAddModalProps) {
  const { board, mutate } = useWorkspace();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const marksRef = useRef<HTMLDivElement>(null);

  const [input, setInput] = useState("");
  const [description, setDescription] = useState("");
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  const [manualFolderId, setManualFolderId] = useState(defaultFolderId);
  const [manualDue, setManualDue] = useState(defaultDate);
  const [manualPriority, setManualPriority] = useState<TaskPriority>("");
  const [manualRepeat, setManualRepeat] = useState<RepeatRule | undefined>(
    undefined,
  );
  const [openMenu, setOpenMenu] = useState<"folder" | "priority" | null>(null);
  const [repeatOpen, setRepeatOpen] = useState(false);
  const [createMore, setCreateMore] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const today = workspaceDate(board.timezone);
  const folders = folderOptions(board.folders);

  useEffect(() => {
    if (open) {
      setInput("");
      setDescription("");
      setDismissed(new Set());
      setManualFolderId(defaultFolderId);
      setManualDue(defaultDate);
      setManualPriority("");
      setManualRepeat(undefined);
      setOpenMenu(null);
      setCreateMore(false);
      if (dialogRef.current && !dialogRef.current.open) {
        if (typeof dialogRef.current.showModal === "function") {
          dialogRef.current.showModal();
        } else {
          dialogRef.current.setAttribute("open", "");
        }
      }
      queueMicrotask(() => inputRef.current?.focus());
    } else if (dialogRef.current?.open) {
      dialogRef.current.close();
    }
  }, [open, defaultFolderId, defaultDate]);

  useEffect(() => {
    if (!openMenu) return;
    function onDocDown(e: MouseEvent) {
      if (!(e.target as Element | null)?.closest("[data-qam-menu]")) {
        setOpenMenu(null);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpenMenu(null);
      }
    }
    document.addEventListener("mousedown", onDocDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [openMenu]);

  if (!open) return null;

  const parsed = parseQuickAdd(input, { folders, today, dismissed }, "en");
  const effectiveFolderId = parsed.folderId || manualFolderId;
  const effectiveDue = parsed.due || manualDue;
  const effectivePriority = parsed.priority || manualPriority;
  const effectiveRepeat = parsed.repeat ?? manualRepeat;
  const effectiveTitle = parsed.title.trim();
  const activeFolder = folders.find((f) => f.id === effectiveFolderId);
  const hasRepeat = Boolean(effectiveRepeat && effectiveRepeat.kind !== "none");

  function renderMarks() {
    if (!parsed.tokens.length) return null;
    const sorted = [...parsed.tokens].sort((a, b) => a.start - b.start);
    const parts: React.ReactNode[] = [];
    let pos = 0;
    for (const token of sorted) {
      if (token.start > pos) {
        parts.push(
          <span
            key={`t-${pos}`}
            className="qam-tok-plain"
            data-t={input.slice(pos, token.start)}
          />,
        );
      }
      parts.push(
        <mark
          key={token.id}
          className={`qam-tok ${token.kind}`}
          data-t={input.slice(token.start, token.start + token.raw.length)}
        />,
      );
      pos = token.start + token.raw.length;
    }
    if (pos < input.length) {
      parts.push(
        <span
          key={`t-${pos}`}
          className="qam-tok-plain"
          data-t={input.slice(pos)}
        />,
      );
    }
    return parts;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!effectiveTitle || submitting) return;
    setSubmitting(true);
    try {
      const id = crypto.randomUUID();
      const sort_key = nextTaskSortKey(board.tasks, effectiveFolderId);
      const scheduled_date =
        parsed.scheduledDate || (defaultDate ? defaultDate : undefined);
      const ok = await mutate(
        [
          {
            type: "create_task",
            task: {
              id,
              folder_id: effectiveFolderId,
              title: effectiveTitle,
              description: description.trim(),
              sort_key,
              status: "open",
              priority: effectivePriority,
              estimate_min: parsed.estimateMin,
              due: effectiveDue,
              repeat: hasRepeat ? effectiveRepeat : undefined,
              scheduled_date,
              scheduled_start_min: parsed.scheduledStartMin,
              scheduled_duration_min: parsed.scheduledDurationMin,
            },
          },
        ],
        `Added "${effectiveTitle}"`,
      );
      if (!ok) return;
      onCreated?.(id);
      if (createMore) {
        setInput("");
        setDescription("");
        setDismissed(new Set());
        setManualDue(defaultDate);
        setManualPriority("");
        setManualRepeat(undefined);
        setOpenMenu(null);
        queueMicrotask(() => inputRef.current?.focus());
      } else {
        setInput("");
        setDescription("");
        setDismissed(new Set());
        setOpenMenu(null);
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <dialog
        ref={dialogRef}
        className="modal quick-add-modal"
        aria-label="Quick add task"
        onCancel={(e) => {
          e.preventDefault();
          if (openMenu) {
            setOpenMenu(null);
          } else {
            onClose();
          }
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <form className="qam-form" onSubmit={handleSubmit}>
          <div className="qam-body">
            {parsed.tokens.length > 0 && (
              <div className="qam-top-row">
                <div className="qam-chips" aria-label="Parsed properties">
                  {parsed.tokens.map((tok) => (
                    <span key={tok.id} className={`qam-chip ${tok.kind}`}>
                      {chipIcon(tok.kind)}
                      <span>{tok.value}</span>
                      <button
                        type="button"
                        className="qam-chip-x"
                        aria-label={`Dismiss ${tok.raw}`}
                        onClick={() =>
                          setDismissed((prev) => new Set(prev).add(tok.id))
                        }
                      >
                        <X size={10} />
                      </button>
                    </span>
                  ))}
                </div>
                <kbd className="qam-esc" aria-hidden="true">
                  ESC
                </kbd>
              </div>
            )}

            <div className="qam-title-row">
              <div className="qam-title-wrap">
                {parsed.tokens.length > 0 && (
                  <div
                    ref={marksRef}
                    className="qam-title-marks"
                    aria-hidden="true"
                  >
                    {renderMarks()}
                  </div>
                )}
                <input
                  ref={inputRef}
                  type="text"
                  className="qam-title-input"
                  aria-label="Task title"
                  placeholder="Add a task… try tomorrow 3pm-4pm !high @Frontend"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onScroll={(e) => {
                    if (marksRef.current) {
                      marksRef.current.scrollLeft = e.currentTarget.scrollLeft;
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      if (openMenu) {
                        setOpenMenu(null);
                      } else {
                        onClose();
                      }
                    }
                  }}
                />
              </div>
              {parsed.tokens.length === 0 && (
                <kbd className="qam-esc" aria-hidden="true">
                  ESC
                </kbd>
              )}
            </div>

            <textarea
              className="qam-desc-input"
              aria-label="Task description"
              rows={2}
              placeholder="Add description… (Markdown supported)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="qam-toolbar">
            <div className="qam-tools-left">
              <div className="qam-tool-wrap" data-qam-menu>
                <button
                  type="button"
                  className={`qam-tool-btn${effectiveFolderId ? " on" : ""}`}
                  aria-label="Task folder"
                  aria-haspopup="listbox"
                  aria-expanded={openMenu === "folder"}
                  onClick={() =>
                    setOpenMenu((prev) => (prev === "folder" ? null : "folder"))
                  }
                >
                  <Folder size={12} aria-hidden="true" />
                  <span className="qam-tool-label">
                    {activeFolder ? activeFolder.path : "Folder"}
                  </span>
                </button>
                {openMenu === "folder" && (
                  <div
                    className="qam-popover"
                    role="listbox"
                    aria-label="Select folder"
                  >
                    <button
                      type="button"
                      role="option"
                      aria-selected={!effectiveFolderId}
                      className={`qam-popover-item${!effectiveFolderId ? " active" : ""}`}
                      onClick={() => {
                        setManualFolderId("");
                        setOpenMenu(null);
                      }}
                    >
                      <Folder size={13} aria-hidden="true" />
                      <span className="qam-popover-label">No folder</span>
                      {!effectiveFolderId && (
                        <Check size={13} aria-hidden="true" />
                      )}
                    </button>
                    {folders.map((f) => {
                      const meta = board.folders[f.id];
                      const selected = effectiveFolderId === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          className={`qam-popover-item${selected ? " active" : ""}`}
                          onClick={() => {
                            setManualFolderId(f.id);
                            setOpenMenu(null);
                          }}
                        >
                          <span
                            className="qam-popover-ic"
                            style={
                              meta?.color ? { color: meta.color } : undefined
                            }
                            aria-hidden="true"
                          >
                            <FolderIcon name={meta?.icon} size={13} />
                          </span>
                          <span className="qam-popover-label">{f.path}</span>
                          {selected && <Check size={13} aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <button
                type="button"
                className={`qam-tool-btn${effectiveDue ? " on" : ""}`}
                aria-label="Task due date"
                onClick={() => {
                  setOpenMenu(null);
                  setRepeatOpen(true);
                }}
              >
                <Calendar size={12} aria-hidden="true" />
                <span className="qam-tool-label">
                  {effectiveDue
                    ? formatShortDate(effectiveDue.slice(0, 10))
                    : "Due"}
                </span>
              </button>

              <div className="qam-tool-wrap" data-qam-menu>
                <button
                  type="button"
                  className={`qam-tool-btn${effectivePriority ? ` on prio-${effectivePriority}` : ""}`}
                  aria-label="Task priority"
                  aria-haspopup="listbox"
                  aria-expanded={openMenu === "priority"}
                  onClick={() =>
                    setOpenMenu((prev) =>
                      prev === "priority" ? null : "priority",
                    )
                  }
                >
                  <Flag size={12} aria-hidden="true" />
                  <span className="qam-tool-label">
                    {priorityLabel(effectivePriority)}
                  </span>
                </button>
                {openMenu === "priority" && (
                  <div
                    className="qam-popover"
                    role="listbox"
                    aria-label="Select priority"
                  >
                    {PRIORITY_OPTIONS.map((opt) => {
                      const selected = effectivePriority === opt.value;
                      return (
                        <button
                          key={opt.value || "none"}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          className={`qam-popover-item${selected ? " active" : ""}`}
                          onClick={() => {
                            setManualPriority(opt.value);
                            setOpenMenu(null);
                          }}
                        >
                          <Flag
                            size={13}
                            className={
                              opt.value ? `qam-prio-ic ${opt.value}` : ""
                            }
                            aria-hidden="true"
                          />
                          <span className="qam-popover-label">{opt.label}</span>
                          {selected && <Check size={13} aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <button
                type="button"
                className={`qam-tool-btn${hasRepeat ? " on" : ""}`}
                onClick={() => {
                  setOpenMenu(null);
                  setRepeatOpen(true);
                }}
              >
                <Repeat size={12} aria-hidden="true" />
                <span className="qam-tool-label">
                  {hasRepeat && effectiveRepeat
                    ? describeRepeatRule(
                        effectiveRepeat,
                        board.prefs?.week_start,
                      )
                    : "Repeat"}
                </span>
              </button>
            </div>

            <div className="qam-tools-right">
              <label className="qam-create-more">
                <input
                  type="checkbox"
                  checked={createMore}
                  onChange={(e) => setCreateMore(e.target.checked)}
                />
                <span>Create more</span>
              </label>
              <button
                type="submit"
                className="qam-submit-btn"
                disabled={!effectiveTitle || submitting}
              >
                Add task ↵
              </button>
            </div>
          </div>
        </form>
      </dialog>

      <DateRepeatDialog
        open={repeatOpen}
        initialDate={effectiveDue.slice(0, 10) || today}
        initialRule={effectiveRepeat}
        todayIso={today}
        weekStart={board.prefs?.week_start ?? "monday"}
        onSave={({ date, rule }) => {
          setManualDue(date);
          setManualRepeat(rule.kind === "none" ? undefined : rule);
          setRepeatOpen(false);
        }}
        onClose={() => setRepeatOpen(false)}
      />
    </>
  );
}
