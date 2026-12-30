import { Fragment, useRef, useState, type ReactNode } from "react";
import { ArrowUp, Clock, Flag, Folder, Hash, Plus, Timer, X } from "lucide-react";
import { generateUUID } from "../lib/uuid";
import { nextTaskSortKey } from "./dag";
import { FolderIcon } from "./folderIcons";
import { useWorkspace } from "./store";
import {
  folderOptions,
  plusDays,
  shortSyntax,
  workspaceDate,
} from "./shortSyntax";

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

const PRIORITY_PRESETS = [
  { key: "high", label: "High" },
  { key: "medium", label: "Medium" },
  { key: "low", label: "Low" },
] as const;

export function QuickAddBar({
  folderId = "",
  defaultDue = "",
  defaultScheduledDate = "",
  narrow = false,
  placeholder = "Add a task… @folder @due @priority",
}: {
  folderId?: string;
  defaultDue?: string;
  defaultScheduledDate?: string;
  narrow?: boolean;
  placeholder?: string;
}) {
  const { board, mutate } = useWorkspace();
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [dismissed, setDismissed] = useState(new Set<string>());
  const [focused, setFocused] = useState(false);
  const [suggestIdx, setSuggestIdx] = useState(0);
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const marks = useRef<HTMLDivElement>(null);
  const today = workspaceDate(board.timezone);
  const folders = folderOptions(board.folders);
  const {
    tokens,
    title,
    due,
    priority,
    estimateMin,
    folderId: parsed,
  } = shortSyntax(text, folders, today, dismissed);
  const prefix = text.slice(0, Math.min(caret, text.length));
  const query = /(?<!\S)@(folder:|due:|priority:)?("[^"]*|[^"\s]*)$/i.exec(
    prefix,
  );
  const suggestions: SuggestionItem[] = (() => {
    if (!query || dismissed.has(query.index + ":" + query[0])) return [];
    const cmd = (query[1] ?? "").toLowerCase();
    const arg = (query[2] ?? "").replace(/^"/, "").toLowerCase();

    const folderItems = (prefixStr: string) =>
      folders
        .filter((f) => f.path.toLowerCase().includes(arg))
        .slice(0, 6)
        .map((f): SuggestionItem => {
          const meta = board.folders[f.id];
          const quoted = /\s/.test(f.path) ? `"${f.path}"` : f.path;
          return {
            key: `folder:${f.id}`,
            label: f.path,
            icon: (
              <span
                style={meta?.color ? { color: meta.color } : undefined}
                aria-hidden="true"
              >
                <FolderIcon name={meta?.icon} size={14} />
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
      ).map((p): SuggestionItem => {
        const iso = plusDays(today, p.offset);
        return {
          key: `due:${p.key}`,
          label: p.label,
          hint: iso,
          icon: <Timer size={14} />,
          insert: `@due:${p.key} `,
        };
      });
    }
    if (cmd === "priority:") {
      return PRIORITY_PRESETS.filter(
        (p) => p.key.includes(arg) || p.label.toLowerCase().includes(arg),
      ).map(
        (p): SuggestionItem => ({
          key: `priority:${p.key}`,
          label: p.label,
          icon: <Flag size={14} />,
          insert: `@priority:${p.key} `,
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
          icon: <Folder size={14} />,
          insert: "@folder:",
        },
        {
          key: "cmd:due",
          name: "due",
          label: "@due",
          hint: "Due date",
          icon: <Timer size={14} />,
          insert: "@due:",
        },
        {
          key: "cmd:priority",
          name: "priority",
          label: "@priority",
          hint: "Priority",
          icon: <Flag size={14} />,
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
    const after = text.slice(Math.min(caret, text.length));
    const trailingSpace = item.insert.endsWith(" ");
    const nextText =
      text.slice(0, query.index) +
      item.insert +
      (trailingSpace ? after.replace(/^\s+/, "") : after);
    const nextCaret = query.index + item.insert.length;
    setText(nextText);
    setCaret(nextCaret);
    setSuggestIdx(0);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(nextCaret, nextCaret);
    });
  }

  async function submit() {
    if (!title || saving) return;
    setSaving(true);
    try {
      const folder_id = parsed || folderId;
      const effectiveDue = due || defaultDue;
      const scheduledDate = !effectiveDue && defaultScheduledDate
        ? defaultScheduledDate
        : "";
      const sort_key = nextTaskSortKey(board.tasks, folder_id);
      if (
        await mutate(
          [
            {
              type: "create_task",
              task: {
                id: generateUUID(),
                title,
                due: effectiveDue,
                ...(priority ? { priority } : {}),
                ...(scheduledDate ? { scheduled_date: scheduledDate } : {}),
                ...(estimateMin !== null ? { estimate_min: estimateMin } : {}),
                folder_id,
                sort_key,
              },
            },
          ],
          'Created "' + title + '"',
        )
      ) {
        setText("");
        setDismissed(new Set());
        setSuggestIdx(0);
      }
    } finally {
      setSaving(false);
      input.current?.focus();
    }
  }

  function renderMarks() {
    if (!tokens.length) return null;
    const sorted = [...tokens].sort((a, b) => a.start - b.start);
    const parts: React.ReactNode[] = [];
    let pos = 0;
    for (const token of sorted) {
      if (token.start > pos) {
        parts.push(
          <Fragment key={`t-${pos}`}>{text.slice(pos, token.start)}</Fragment>,
        );
      }
      parts.push(
        <mark key={token.id}>
          {text.slice(token.start, token.start + token.raw.length)}
        </mark>,
      );
      pos = token.start + token.raw.length;
    }
    if (pos < text.length) {
      parts.push(<Fragment key={`t-${pos}`}>{text.slice(pos)}</Fragment>);
    }
    return parts;
  }

  const expanded = focused || text.length > 0;

  return (
    <div
      className={`quick-add-wrap${narrow ? " narrow" : ""}${expanded ? " active" : ""}`}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setFocused(false);
        }
      }}
    >
      <form
        className="quick-add"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="qa-field">
          {tokens.length > 0 && (
            <div className="set-chips">
              {tokens.map((t) => {
                const folderMeta =
                  t.kind === "folder" && parsed
                    ? board.folders[parsed]
                    : undefined;
                return (
                  <span className="set-chip" key={t.id}>
                    <span className="set-chip-main">
                      {t.kind === "folder" ? (
                        <span
                          style={
                            folderMeta?.color
                              ? { color: folderMeta.color }
                              : undefined
                          }
                          aria-hidden="true"
                        >
                          <FolderIcon name={folderMeta?.icon} size={12} />
                        </span>
                      ) : t.kind === "due" ? (
                        <Timer size={12} />
                      ) : t.kind === "priority" ? (
                        <Flag size={12} />
                      ) : t.kind === "duration" ? (
                        <Clock size={12} />
                      ) : (
                        <Hash size={12} />
                      )}
                      <span>{t.value}</span>
                    </span>
                    <button
                      type="button"
                      className="set-chip-x"
                      aria-label={"Dismiss " + t.raw}
                      onClick={() => {
                        setDismissed(new Set(dismissed).add(t.id));
                        input.current?.focus();
                      }}
                    >
                      <X size={12} />
                    </button>
                  </span>
                );
              })}
            </div>
          )}
          <div className="qa-input-row">
            <Plus size={15} className="qa-plus-ic" aria-hidden="true" />
            <div className="qa-input">
              <div className="qa-marks" ref={marks} aria-hidden="true">
                {renderMarks()}
              </div>
              <input
                aria-label="Quick add"
                placeholder={placeholder}
                ref={input}
                value={text}
                readOnly={saving}
                onChange={(e) => {
                  setText(e.target.value);
                  setCaret(e.target.selectionStart ?? e.target.value.length);
                  setSuggestIdx(0);
                }}
                onClick={(e) => {
                  setCaret(e.currentTarget.selectionStart ?? text.length);
                }}
                onKeyUp={(e) => {
                  setCaret(e.currentTarget.selectionStart ?? text.length);
                }}
                onSelect={(e) => {
                  setCaret(e.currentTarget.selectionStart ?? text.length);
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
                  }
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setFocused(false);
                    input.current?.blur();
                  }
                }}
                onScroll={(e) => {
                  if (marks.current)
                    marks.current.scrollLeft = e.currentTarget.scrollLeft;
                }}
              />
            </div>
            {!expanded ? (
              <kbd className="qa-kbd" aria-hidden="true">
                N
              </kbd>
            ) : (
              <button
                type="submit"
                className="qa-btn icon send"
                aria-label="Add task"
                disabled={saving || !title}
              >
                <ArrowUp size={16} />
              </button>
            )}
          </div>
        </div>
      </form>
      {query && suggestions.length > 0 && (
        <div
          className="qa-suggestions"
          role="listbox"
          aria-label="Quick add suggestions"
        >
          {suggestions.map((item, idx) => (
            <button
              key={item.key}
              type="button"
              role="option"
              aria-selected={idx === activeSuggest}
              className={`menu-item${idx === activeSuggest ? " active" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setSuggestIdx(idx)}
              onClick={() => applySuggestion(item)}
            >
              {item.icon}
              <span>{item.label}</span>
              {item.hint && <span className="qa-suggest-hint">{item.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
