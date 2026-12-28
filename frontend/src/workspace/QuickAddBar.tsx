import { Fragment, useRef, useState } from "react";
import { ArrowUp, Calendar, Folder, Hash, X } from "lucide-react";
import { sortKeyAfter } from "./dag";
import { useWorkspace } from "./store";
import { folderOptions, shortSyntax, workspaceDate } from "./shortSyntax";

export function QuickAddBar({
  folderId = "",
  defaultDue = "",
  narrow = false,
  placeholder = "Add a task… (try tomorrow or @Folder)",
}: {
  folderId?: string;
  defaultDue?: string;
  narrow?: boolean;
  placeholder?: string;
}) {
  const { board, mutate } = useWorkspace();
  const [text, setText] = useState("");
  const [dismissed, setDismissed] = useState(new Set<string>());
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const marks = useRef<HTMLDivElement>(null);
  const folders = folderOptions(board.folders);
  const {
    tokens,
    title,
    due,
    folderId: parsed,
  } = shortSyntax(text, folders, workspaceDate(board.timezone), dismissed);
  const query = /(?<!\S)@("[^"]*|[^"\s]*)$/.exec(text);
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

  async function submit() {
    if (!title || saving) return;
    setSaving(true);
    try {
      const folder_id = parsed || folderId;
      const effectiveDue = due || defaultDue;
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

  return (
    <div className={`quick-add-wrap${narrow ? " narrow" : ""}`}>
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
                const Icon =
                  t.kind === "folder"
                    ? Folder
                    : t.kind === "due"
                      ? Calendar
                      : Hash;
                return (
                  <span className="set-chip" key={t.id}>
                    <span className="set-chip-main">
                      <Icon size={13} />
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
                      <X size={13} />
                    </button>
                  </span>
                );
              })}
            </div>
          )}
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
              onChange={(e) => setText(e.target.value)}
              onScroll={(e) => {
                if (marks.current)
                  marks.current.scrollLeft = e.currentTarget.scrollLeft;
              }}
            />
          </div>
        </div>
        <button
          type="submit"
          className="qa-btn icon send"
          aria-label="Add task"
          disabled={saving || !title}
        >
          <ArrowUp size={18} />
        </button>
      </form>
      {query && suggestions.length > 0 && (
        <div className="qa-suggestions" role="listbox" aria-label="Folders">
          {suggestions.map((f) => (
            <button
              key={f.id}
              type="button"
              className="menu-item"
              onClick={() => {
                setText(
                  text.slice(0, query.index) +
                    "@" +
                    (/\s/.test(f.path) ? '"' + f.path + '"' : f.path) +
                    " ",
                );
                input.current?.focus();
              }}
            >
              <Folder size={15} />
              <span>{f.path}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
