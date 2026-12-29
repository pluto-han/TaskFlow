import { Fragment, useRef, useState } from "react";
import { ArrowUp, Calendar, Clock, Hash, Plus, X } from "lucide-react";
import { sortKeyAfter } from "./dag";
import { FolderIcon } from "./folderIcons";
import { useWorkspace } from "./store";
import { folderOptions, shortSyntax, workspaceDate } from "./shortSyntax";

export function QuickAddBar({
  folderId = "",
  defaultDue = "",
  defaultScheduledDate = "",
  narrow = false,
  placeholder = "Add a task… @folder due:tomorrow 30m",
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
  const folders = folderOptions(board.folders);
  const {
    tokens,
    title,
    due,
    estimateMin,
    folderId: parsed,
  } = shortSyntax(text, folders, workspaceDate(board.timezone), dismissed);
  const prefix = text.slice(0, Math.min(caret, text.length));
  const query = /(?<!\S)@("[^"]*|[^"\s]*)$/.exec(prefix);
  const suggestions =
    query && !dismissed.has(query.index + ":" + query[0])
      ? folders
          .filter((f) =>
            f.path
              .toLowerCase()
              .includes(query[1].replace(/^"/, "").toLowerCase()),
          )
          .slice(0, 6)
      : [];
  const activeSuggest = suggestions.length
    ? Math.min(suggestIdx, suggestions.length - 1)
    : 0;

  function applySuggestion(f: (typeof folders)[number]) {
    if (!query) return;
    const inserted =
      "@" + (/\s/.test(f.path) ? '"' + f.path + '"' : f.path) + " ";
    const after = text.slice(Math.min(caret, text.length));
    const nextText =
      text.slice(0, query.index) + inserted + after.replace(/^\s+/, "");
    const nextCaret = query.index + inserted.length;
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
      const last = Object.values(board.tasks)
        .filter((t) => t.folder_id === folder_id)
        .reduce((max, t) => (t.sort_key > max ? t.sort_key : max), "");
      if (
        await mutate(
          [
            {
              type: "create_task",
              task: {
                id: crypto.randomUUID(),
                title,
                due: effectiveDue,
                ...(scheduledDate ? { scheduled_date: scheduledDate } : {}),
                ...(estimateMin !== null ? { estimate_min: estimateMin } : {}),
                folder_id,
                sort_key: sortKeyAfter(last),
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
                        <Calendar size={12} />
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
        <div className="qa-suggestions" role="listbox" aria-label="Folders">
          {suggestions.map((f, idx) => {
            const meta = board.folders[f.id];
            return (
              <button
                key={f.id}
                type="button"
                role="option"
                aria-selected={idx === activeSuggest}
                className={`menu-item${idx === activeSuggest ? " active" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setSuggestIdx(idx)}
                onClick={() => applySuggestion(f)}
              >
                <span
                  style={meta?.color ? { color: meta.color } : undefined}
                  aria-hidden="true"
                >
                  <FolderIcon name={meta?.icon} size={14} />
                </span>
                <span>{f.path}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
