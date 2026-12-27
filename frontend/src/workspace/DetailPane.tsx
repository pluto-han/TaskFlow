import { lazy, Suspense, useRef, useState } from "react";
import { X } from "lucide-react";
import { useWorkspace } from "./store";
import type { WorkspaceTask } from "./dag";
import { folderOptions, plusDays, workspaceDate } from "./shortSyntax";

const Preview = lazy(async () => {
  const [{ default: Markdown }, { default: gfm }] = await Promise.all([
    import("react-markdown"),
    import("remark-gfm"),
  ]);
  return {
    default: ({ text }: { text: string }) => (
      <Markdown skipHtml disallowedElements={["img"]} remarkPlugins={[gfm]}>
        {text}
      </Markdown>
    ),
  };
});
interface Props {
  taskId: string;
  onClose: () => void;
  onSelect: (id: string) => void;
}
export function DetailPane(props: Props) {
  const { board } = useWorkspace();
  const task = board.tasks[props.taskId];
  return task ? <Editor key={task.id} task={task} {...props} /> : null;
}
function Editor({ task, onClose, onSelect }: Props & { task: WorkspaceTask }) {
  const { board, view, taskActors, mutate } = useWorkspace();
  const [editing, setEditing] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const { id, title, version, status } = task;
  const { status: state, effective_deadline: deadline } = view.summary[id];
  const own = task.due_from || task.due;
  const inherited =
    deadline !==
    (own.length === 10 ? own + (task.due_from ? "T00:00" : "T24:00") : own);
  const parents = board.edges
    .filter((e) => e.after_id === id)
    .map((e) => e.before_id);
  const children = board.edges
    .filter((e) => e.before_id === id)
    .map((e) => e.after_id);
  const open = status === "open";
  const today = workspaceDate(board.timezone);
  function update(patch: Partial<WorkspaceTask>, action = "Updated") {
    return mutate(
      [
        {
          type: "update_task",
          task: { ...task, ...patch },
          expected_version: version,
        },
      ],
      action + ' "' + title + '"',
    );
  }
  function toggle() {
    void update(
      { status: open ? "done" : "open" },
      open ? "Completed" : "Reopened",
    );
  }
  function dependency(before_id: string, add: boolean) {
    void mutate(
      [
        {
          type: add ? "add_dependency" : "remove_dependency",
          edge: { before_id, after_id: id },
        },
      ],
      add ? "Added prerequisite" : "Removed prerequisite",
    );
  }
  function jump(other: string) {
    return (
      <button className="sidebar-item" onClick={() => onSelect(other)}>
        #{board.tasks[other].number} {board.tasks[other].title}
      </button>
    );
  }
  return (
    <section className="ws-editor">
      <header className="ws-line">
        <select
          aria-label="Folder"
          value={task.folder_id}
          onChange={(e) => void update({ folder_id: e.target.value })}
        >
          <option value="">Folders</option>
          {folderOptions(board.folders).map((f) => (
            <option key={f.id} value={f.id}>
              {f.path}
            </option>
          ))}
        </select>
        <span className="task-number">
          #{task.number} · v{version}
        </span>
        <button aria-label="Close task" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <h2 className="group-title">Blocked by</h2>
      {parents.map((p) => (
        <div key={p} className="ws-line">
          {jump(p)}
          <button
            aria-label={"Remove " + board.tasks[p].title}
            onClick={() => dependency(p, false)}
          >
            ×
          </button>
        </div>
      ))}
      <select
        aria-label="Add prerequisite"
        value=""
        onChange={(e) => dependency(e.target.value, true)}
      >
        <option value="" disabled>
          + Add prerequisite
        </option>
        {Object.values(board.tasks)
          .filter((t) => t.id !== id && !parents.includes(t.id) && !t.archived)
          .map((t) => (
            <option key={t.id} value={t.id}>
              #{t.number} {t.title}
            </option>
          ))}
      </select>
      <div className="ws-line">
        <button
          className="ws-circle"
          data-status={state}
          aria-label="Toggle completion"
          onClick={toggle}
        />
        <input
          key={title}
          className="d-title"
          aria-label="Title"
          defaultValue={title}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          onBlur={(e) => {
            const value = e.target.value.trim();
            if (value && value !== title) void update({ title: value });
            else e.target.value = title;
          }}
        />
      </div>
      <div className="meta">
        <span className="badge" data-status={state}>
          {state}
        </span>
        {taskActors[id] && <span className="badge">by {taskActors[id]}</span>}
      </div>
      <section className="ws-card">
        <div className="ws-line">
          <h2 className="group-title">Description</h2>
          <button onClick={() => setEditing(!editing)}>
            {editing ? "Preview" : "Edit"}
          </button>
        </div>
        {editing ? (
          <textarea
            key={task.description}
            aria-label="Description"
            rows={6}
            defaultValue={task.description}
            onBlur={(e) => {
              if (e.target.value !== task.description)
                void update({ description: e.target.value });
            }}
          />
        ) : (
          <Suspense fallback="Loading…">
            <Preview text={task.description} />
          </Suspense>
        )}
      </section>
      <label className="ws-line">
        Start date
        <input
          type="date"
          value={task.start_date}
          onChange={(e) => void update({ start_date: e.target.value })}
        />
      </label>
      <label className="ws-line">
        Due date
        <input
          type="date"
          value={task.due.slice(0, 10)}
          onChange={(e) =>
            void update({
              due: e.target.value ? e.target.value + task.due.slice(10) : "",
            })
          }
        />
      </label>
      <div className="ws-line ws-wrap">
        Effective deadline{" "}
        <span>
          {deadline.replace(/T24:00$/, "").replace("T", " ") || "None"}
          {inherited && " · Inherited"}
        </span>
      </div>
      <h2 className="group-title">Defer</h2>
      <div className="ws-line ws-wrap">
        {(
          [
            ["Tomorrow", 1],
            ["Next week", 7],
            ["Clear", 0],
          ] as const
        ).map(([label, days]) => (
          <button
            key={label}
            onClick={() =>
              void update({ start_date: days ? plusDays(today, days) : "" })
            }
          >
            {label}
          </button>
        ))}
      </div>
      <h2 className="group-title">Unlocks</h2>
      {children.map((c) => (
        <div className="ws-line" key={c}>
          {jump(c)}
        </div>
      ))}
      <footer className="ws-line ws-wrap">
        {open && (
          <>
            <button
              onClick={() =>
                void update(
                  { paused: !task.paused },
                  task.paused ? "Resumed" : "Paused",
                )
              }
            >
              {task.paused ? "Resume" : "Pause"}
            </button>
            <button
              onClick={() => void update({ status: "dropped" }, "Dropped")}
            >
              Drop
            </button>
          </>
        )}
        <button onClick={() => dialog.current?.showModal()}>Delete</button>
        <button className="ws-primary" onClick={toggle}>
          {open ? "Complete" : "Reopen"}
        </button>
      </footer>
      <dialog
        aria-label="Delete task"
        ref={dialog}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <p>Delete “{title}” and its dependencies?</p>
        <button onClick={() => dialog.current?.close()}>Cancel</button>
        <button
          onClick={async () => {
            dialog.current?.close();
            if (
              await mutate(
                [{ type: "delete_task", task: { id } }],
                'Deleted "' + title + '"',
              )
            )
              onClose();
          }}
        >
          Delete task
        </button>
      </dialog>
    </section>
  );
}
