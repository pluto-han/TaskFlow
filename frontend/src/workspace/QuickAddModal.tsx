import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  Calendar,
  Check,
  Clock,
  Flag,
  Folder,
  Hash,
  Repeat,
  Sparkles,
  Timer,
  X,
} from "lucide-react";
import "../styles/ws-ai.css";
import { nextTaskSortKey, type TaskPriority } from "./dag";
import { generateUUID } from "../lib/uuid";
import { DateRepeatDialog } from "./DateRepeatDialog";
import { FolderIcon } from "./folderIcons";
import { describeRepeatRule, formatShortDate, type RepeatRule } from "./repeat";
import {
  folderOptions,
  parseQuickAdd,
  plusDays,
  workspaceDate,
  type QuickAddToken,
} from "./shortSyntax";
import { useWorkspace } from "./store";

interface SuggestionItem {
  key: string;
  label: string;
  hint?: string;
  icon: ReactNode;
  insert: string;
}

const DUE_PRESETS = [
  { key: "today", label: "Today", offset: 0 },
  { key: "tomorrow", label: "Tomorrow", offset: 1 },
  { key: "nextweek", label: "Next week", offset: 7 },
] as const;

export interface QuickAddModalProps {
  open: boolean;
  defaultFolderId?: string;
  defaultDate?: string;
  onClose: () => void;
  onCreated?: (taskId: string) => void;
  onOpenAiOrganize?: () => void;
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
  onOpenAiOrganize,
}: QuickAddModalProps) {
  const { board, mutate } = useWorkspace();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const marksRef = useRef<HTMLDivElement>(null);

  const [input, setInput] = useState("");
  const [caret, setCaret] = useState(0);
  const [suggestIdx, setSuggestIdx] = useState(0);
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
      setCaret(0);
      setSuggestIdx(0);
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

  const prefix = input.slice(0, Math.min(caret, input.length));
  const query = /(?<!\S)@(folder:|due:|priority:)?("[^"]*|[^"\s]*)$/i.exec(
    prefix,
  );
  const suggestions: SuggestionItem[] = (() => {
    if (!query || dismissed.has(`${query.index}:${query[0]}`)) return [];
    const cmd = (query[1] ?? "").toLowerCase();
    const arg = (query[2] ?? "").replace(/^"/, "").toLowerCase();

    const folderItems = (prefixStr: string, limit = 6) =>
      folders
        .filter((f) => f.path.toLowerCase().includes(arg))
        .slice(0, limit)
        .map((f): SuggestionItem => {
          const meta = board.folders[f.id];
          const quoted = /\s/.test(f.path) ? `"${f.path}"` : f.path;
          return {
            key: `folder:${f.id}`,
            label: f.path,
            icon: (
              <span
                className="qam-popover-ic"
                style={meta?.color ? { color: meta.color } : undefined}
                aria-hidden="true"
              >
                <FolderIcon name={meta?.icon} size={13} />
              </span>
            ),
            insert: `${prefixStr}${quoted} `,
          };
        });

    if (cmd === "folder:") {
      return folderItems("@folder:");
    }
    if (cmd === "due:") {
      return DUE_PRESETS.filter(
        (p) =>
          p.key.includes(arg) ||
          p.label.toLowerCase().includes(arg) ||
          plusDays(today, p.offset).includes(arg),
      ).map((p): SuggestionItem => ({
        key: `due:${p.key}`,
        label: p.label,
        hint: plusDays(today, p.offset),
        icon: <Timer size={13} aria-hidden="true" />,
        insert: `@due:${p.key} `,
      }));
    }
    if (cmd === "priority:") {
      return PRIORITY_OPTIONS.filter((p) => p.value)
        .filter(
          (p) =>
            p.value.includes(arg) || p.label.toLowerCase().includes(arg),
        )
        .map(
          (p): SuggestionItem => ({
            key: `priority:${p.value}`,
            label: p.label,
            icon: (
              <Flag
                size={13}
                className={`qam-prio-ic ${p.value}`}
                aria-hidden="true"
              />
            ),
            insert: `@priority:${p.value} `,
          }),
        );
    }

    const commandItems: SuggestionItem[] = (
      [
        {
          key: "cmd:folder",
          name: "folder",
          label: "@folder",
          hint: "Project",
          icon: <Folder size={13} aria-hidden="true" />,
          insert: "@folder:",
        },
        {
          key: "cmd:due",
          name: "due",
          label: "@due",
          hint: "Due date",
          icon: <Timer size={13} aria-hidden="true" />,
          insert: "@due:",
        },
        {
          key: "cmd:priority",
          name: "priority",
          label: "@priority",
          hint: "Priority",
          icon: <Flag size={13} aria-hidden="true" />,
          insert: "@priority:",
        },
      ] as const
    ).filter((c) => !arg || c.name.includes(arg));

    return arg ? [...commandItems, ...folderItems("@")] : commandItems;
  })();
  const activeSuggest = suggestions.length
    ? Math.min(suggestIdx, suggestions.length - 1)
    : 0;

  function applySuggestion(item: SuggestionItem) {
    if (!query) return;
    const after = input.slice(Math.min(caret, input.length));
    const trailingSpace = item.insert.endsWith(" ");
    const nextText =
      input.slice(0, query.index) +
      item.insert +
      (trailingSpace ? after.replace(/^\s+/, "") : after);
    const nextCaret = query.index + item.insert.length;
    setInput(nextText);
    setCaret(nextCaret);
    setSuggestIdx(0);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(nextCaret, nextCaret);
    });
  }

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
          className={`qam-tok ${token.kind}${token.kind === "priority" ? ` prio-${token.value.toLowerCase()}` : ""}`}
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
      const id = generateUUID();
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
        setCaret(0);
        setSuggestIdx(0);
        setDescription("");
        setDismissed(new Set());
        setManualDue(defaultDate);
        setManualPriority("");
        setManualRepeat(undefined);
        setOpenMenu(null);
        queueMicrotask(() => inputRef.current?.focus());
      } else {
        setInput("");
        setCaret(0);
        setSuggestIdx(0);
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
                    <span
                      key={tok.id}
                      className={`qam-chip ${tok.kind}${tok.kind === "priority" ? ` prio-${tok.value.toLowerCase()}` : ""}`}
                    >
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
                  onChange={(e) => {
                    setInput(e.target.value);
                    setCaret(e.target.selectionStart ?? e.target.value.length);
                    setSuggestIdx(0);
                  }}
                  onClick={(e) => {
                    setCaret(e.currentTarget.selectionStart ?? input.length);
                  }}
                  onKeyUp={(e) => {
                    setCaret(e.currentTarget.selectionStart ?? input.length);
                  }}
                  onSelect={(e) => {
                    setCaret(e.currentTarget.selectionStart ?? input.length);
                  }}
                  onScroll={(e) => {
                    if (marksRef.current) {
                      marksRef.current.scrollLeft = e.currentTarget.scrollLeft;
                    }
                  }}
                  onKeyDown={(e) => {
                    if (suggestions.length > 0) {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setSuggestIdx((activeSuggest + 1) % suggestions.length);
                        return;
                      }
                      if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setSuggestIdx(
                          (activeSuggest - 1 + suggestions.length) %
                            suggestions.length,
                        );
                        return;
                      }
                      if (e.key === "Tab" || e.key === "Enter") {
                        e.preventDefault();
                        applySuggestion(suggestions[activeSuggest]);
                        return;
                      }
                      if (e.key === "Escape" && query) {
                        e.preventDefault();
                        setDismissed((prev) =>
                          new Set(prev).add(`${query.index}:${query[0]}`),
                        );
                        return;
                      }
                    }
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
                {query && suggestions.length > 0 && (
                  <div
                    className="qam-popover qam-suggestions"
                    role="listbox"
                    aria-label="Quick add suggestions"
                  >
                    {suggestions.map((item, idx) => (
                      <button
                        key={item.key}
                        type="button"
                        role="option"
                        aria-selected={idx === activeSuggest}
                        className={`qam-popover-item${idx === activeSuggest ? " active" : ""}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onMouseEnter={() => setSuggestIdx(idx)}
                        onClick={() => applySuggestion(item)}
                      >
                        {item.icon}
                        <span className="qam-popover-label">{item.label}</span>
                        {item.hint && (
                          <span className="qam-suggest-hint">{item.hint}</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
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

              {onOpenAiOrganize && (
                <button
                  type="button"
                  className="ws-qam-ai-btn"
                  onClick={() => {
                    setOpenMenu(null);
                    onOpenAiOrganize();
                  }}
                >
                  <Sparkles size={13} aria-hidden="true" />
                  <span>AI Organize</span>
                </button>
              )}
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
        initialDate={effectiveDue.slice(0, 10)}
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
