import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Calendar,
  Flag,
  Folder,
  Repeat,
  X,
} from "lucide-react";
import { nextTaskSortKey, type TaskPriority } from "./dag";
import { DateRepeatDialog } from "./DateRepeatDialog";
import { describeRepeatRule, type RepeatRule } from "./repeat";
import {
  folderOptions,
  parseQuickAdd,
  workspaceDate,
} from "./shortSyntax";
import { useWorkspace } from "./store";

export interface QuickAddModalProps {
  open: boolean;
  defaultFolderId?: string;
  defaultDate?: string;
  onClose: () => void;
  onCreated?: (taskId: string) => void;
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

  const [input, setInput] = useState("");
  const [description, setDescription] = useState("");
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  const [manualFolderId, setManualFolderId] = useState(defaultFolderId);
  const [manualDue, setManualDue] = useState(defaultDate);
  const [manualPriority, setManualPriority] = useState<TaskPriority>("");
  const [manualRepeat, setManualRepeat] = useState<RepeatRule | undefined>(
    undefined,
  );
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

  if (!open) return null;

  const parsed = parseQuickAdd(input, { folders, today, dismissed }, "en");
  const effectiveFolderId = parsed.folderId || manualFolderId;
  const effectiveDue = parsed.due || manualDue;
  const effectivePriority = parsed.priority || manualPriority;
  const effectiveRepeat = parsed.repeat ?? manualRepeat;
  const effectiveTitle = parsed.title.trim();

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
              repeat:
                effectiveRepeat && effectiveRepeat.kind !== "none"
                  ? effectiveRepeat
                  : undefined,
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
        queueMicrotask(() => inputRef.current?.focus());
      } else {
        setInput("");
        setDescription("");
        setDismissed(new Set());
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
          onClose();
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <form className="qam-form" onSubmit={handleSubmit}>
          {parsed.tokens.length > 0 && (
            <div className="qam-chips" aria-label="Parsed properties">
              {parsed.tokens.map((tok) => (
                <span key={tok.id} className={`qam-chip ${tok.kind}`}>
                  <span>{tok.value}</span>
                  <button
                    type="button"
                    className="qam-chip-x"
                    aria-label={`Dismiss ${tok.raw}`}
                    onClick={() =>
                      setDismissed((prev) => new Set(prev).add(tok.id))
                    }
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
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
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              }
            }}
          />

          <textarea
            className="qam-desc-input"
            aria-label="Task description"
            rows={2}
            placeholder="Description (optional, Markdown supported)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />

          <div className="qam-toolbar">
            <div className="qam-tools-left">
              <label className="qam-tool" aria-label="Folder">
                <Folder size={13} aria-hidden="true" />
                <select
                  aria-label="Task folder"
                  value={effectiveFolderId}
                  onChange={(e) => setManualFolderId(e.target.value)}
                >
                  <option value="">No folder</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.path}
                    </option>
                  ))}
                </select>
              </label>

              <label className="qam-tool" aria-label="Due date">
                <Calendar size={13} aria-hidden="true" />
                <input
                  type="date"
                  aria-label="Task due date"
                  value={effectiveDue.slice(0, 10)}
                  onChange={(e) => setManualDue(e.target.value)}
                />
              </label>

              <label className="qam-tool" aria-label="Priority">
                <Flag size={13} aria-hidden="true" />
                <select
                  aria-label="Task priority"
                  value={effectivePriority}
                  onChange={(e) =>
                    setManualPriority(e.target.value as TaskPriority)
                  }
                >
                  <option value="">Priority</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </label>

              <button
                type="button"
                className={`qam-tool-btn${effectiveRepeat && effectiveRepeat.kind !== "none" ? " on" : ""}`}
                onClick={() => setRepeatOpen(true)}
              >
                <Repeat size={13} aria-hidden="true" />
                <span>
                  {effectiveRepeat && effectiveRepeat.kind !== "none"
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
                className="filled-btn"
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
