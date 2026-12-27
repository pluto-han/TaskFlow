import { useRef, useState } from "react";
import { ArrowUp } from "lucide-react";
import { sortKeyAfter } from "./dag";
import { useWorkspace } from "./store";
import { folderOptions, shortSyntax, workspaceDate } from "./shortSyntax";

export function QuickAddBar({ folderId = "" }: { folderId?: string }) {
  const { board, mutate } = useWorkspace();
  const [text, setText] = useState("");
  const [dismissed, setDismissed] = useState(new Set<string>());
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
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
                due,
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
  return (
    <form
      className="ws-quick"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="meta">
        {tokens.map((t) => (
          <button
            type="button"
            className="badge"
            key={t.id}
            aria-label={"Dismiss " + t.raw}
            onClick={() => {
              setDismissed(new Set(dismissed).add(t.id));
              input.current?.focus();
            }}
          >
            {t.value} ×
          </button>
        ))}
      </div>
      <div className="ws-search">
        <input
          aria-label="Quick add"
          placeholder="Add a task…"
          ref={input}
          value={text}
          readOnly={saving}
          onChange={(e) => setText(e.target.value)}
        />
        <button aria-label="Add task" disabled={saving || !title}>
          <ArrowUp size={18} />
        </button>
      </div>
      {query && suggestions.length > 0 && (
        <div className="ws-card ws-suggestions">
          {suggestions.map((f) => (
            <button
              key={f.id}
              type="button"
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
              {f.path}
            </button>
          ))}
        </div>
      )}
    </form>
  );
}
