import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, useInRouterContext, useNavigate } from "react-router";
import {
  ChevronRight,
  Columns2,
  Ellipsis,
  FolderPlus,
  GitBranch,
  List,
  Pencil,
  Trash2,
} from "lucide-react";
import { useWindowWidth } from "./columns";
import { folderOpenTasks, sortKeyAfter, type WorkspaceTask } from "./dag";
import { RowFold } from "./Fold";
import { FolderIcon } from "./folderIcons";
import { plainRail, railLayout } from "./rail";
import { useWorkspace } from "./store";
import { TaskRow } from "./TaskRow";

export type FolderViewMode = "list" | "split" | "graph";

export interface FolderProps {
  folderId: string;
  inbox?: boolean;
  embedded?: boolean;
  selectedId?: string;
  onSelect: (id: string) => void;
  onViewChange: (mode: FolderViewMode) => void;
  quickAdd?: ReactNode;
}

function FolderActionsMenu({ folderId }: { folderId: string }) {
  const { board, mutate } = useWorkspace();
  const navigate = useNavigate();
  const { folders } = board;
  const folder = folders[folderId];
  const [menuOpen, setMenuOpen] = useState(false);
  const [subName, setSubName] = useState("");
  const [renameValue, setRenameValue] = useState("");
  const [busy, setBusy] = useState(false);
  const subDialog = useRef<HTMLDialogElement>(null);
  const renameDialog = useRef<HTMLDialogElement>(null);
  const deleteDialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function onDocClick(e: MouseEvent) {
      if (!(e.target as Element | null)?.closest("[data-head-menu]"))
        setMenuOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  if (!folder) return null;

  async function createSubfolder(e: FormEvent) {
    e.preventDefault();
    if (!folder || !subName.trim() || busy) return;
    const siblings = Object.values(folders)
      .filter((f) => f.parent_id === folder.id && !f.archived)
      .sort((a, b) =>
        a.sort_key < b.sort_key ? -1 : a.sort_key > b.sort_key ? 1 : 0,
      );
    const created = {
      id: crypto.randomUUID(),
      parent_id: folder.id,
      name: subName.trim(),
      sort_key: sortKeyAfter(siblings.at(-1)?.sort_key ?? ""),
    };
    setBusy(true);
    const ok = await mutate(
      [{ type: "create_folder", folder: created }],
      `Created ${created.name}`,
    );
    setBusy(false);
    if (ok) {
      subDialog.current?.close();
      setSubName("");
    }
  }

  async function commitRename(e: FormEvent) {
    e.preventDefault();
    if (!folder || !renameValue.trim() || busy) return;
    const trimmed = renameValue.trim();
    if (trimmed === folder.name) {
      renameDialog.current?.close();
      return;
    }
    setBusy(true);
    const ok = await mutate(
      [
        {
          type: "update_folder",
          expected_version: folder.version,
          folder: { ...folder, name: trimmed },
        },
      ],
      `Renamed "${folder.name}" to "${trimmed}"`,
    );
    setBusy(false);
    if (ok) renameDialog.current?.close();
  }

  async function confirmDelete() {
    if (!folder || busy) return;
    deleteDialog.current?.close();
    setBusy(true);
    const ok = await mutate(
      [{ type: "delete_folder", folder: { id: folder.id } }],
      `Deleted "${folder.name}"`,
    );
    setBusy(false);
    if (ok) {
      navigate(folder.parent_id ? `/folders/${folder.parent_id}` : "/folders");
    }
  }

  return (
    <div style={{ position: "relative" }} data-head-menu>
      <button
        type="button"
        className="icon-btn"
        aria-label="Folder actions"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((v) => !v)}
      >
        <Ellipsis size={18} />
      </button>
      {menuOpen && (
        <div
          className="menu"
          role="menu"
          style={{ top: "100%", right: 0, marginTop: 4 }}
        >
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              setMenuOpen(false);
              setSubName("");
              requestAnimationFrame(() => subDialog.current?.showModal());
            }}
          >
            <FolderPlus size={15} />
            New subfolder
          </button>
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              setMenuOpen(false);
              setRenameValue(folder.name);
              requestAnimationFrame(() => renameDialog.current?.showModal());
            }}
          >
            <Pencil size={15} />
            Rename
          </button>
          <div className="menu-line" />
          <button
            type="button"
            role="menuitem"
            className="menu-item danger-text"
            onClick={() => {
              setMenuOpen(false);
              requestAnimationFrame(() => deleteDialog.current?.showModal());
            }}
          >
            <Trash2 size={15} />
            Delete
          </button>
        </div>
      )}
      <dialog
        ref={subDialog}
        className="ws-dialog"
        aria-labelledby="sub-folder-title"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <h2 id="sub-folder-title">New subfolder</h2>
        <form onSubmit={createSubfolder}>
          <label className="field">
            <span>Subfolder name</span>
            <input
              autoFocus
              value={subName}
              onChange={(e) => setSubName(e.target.value)}
            />
          </label>
          <div className="dialog-actions">
            <button
              type="button"
              className="text-btn"
              onClick={() => subDialog.current?.close()}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="filled-btn"
              disabled={busy || !subName.trim()}
            >
              Create
            </button>
          </div>
        </form>
      </dialog>
      <dialog
        ref={renameDialog}
        className="ws-dialog"
        aria-labelledby="head-rename-title"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <h2 id="head-rename-title">Rename folder</h2>
        <form onSubmit={commitRename}>
          <label className="field">
            <span>Folder name</span>
            <input
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
            />
          </label>
          <div className="dialog-actions">
            <button
              type="button"
              className="text-btn"
              onClick={() => renameDialog.current?.close()}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="filled-btn"
              disabled={busy || !renameValue.trim()}
            >
              Save
            </button>
          </div>
        </form>
      </dialog>
      <dialog
        ref={deleteDialog}
        className="ws-dialog"
        aria-labelledby="head-delete-title"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <h2 id="head-delete-title">Delete folder?</h2>
        <p>Delete “{folder.name}” and all subfolders and tasks inside it?</p>
        <div className="dialog-actions">
          <button
            type="button"
            className="text-btn"
            autoFocus
            onClick={() => deleteDialog.current?.close()}
          >
            Cancel
          </button>
          <button
            type="button"
            className="text-btn danger-text"
            onClick={() => void confirmDelete()}
          >
            Delete folder
          </button>
        </div>
      </dialog>
    </div>
  );
}

export function FolderHeader({
  folderId,
  inbox = false,
  openCount,
  mode,
  onViewChange,
}: Pick<FolderProps, "folderId" | "inbox" | "onViewChange"> & {
  openCount?: number;
  mode: FolderViewMode;
}) {
  const {
    board: { folders },
  } = useWorkspace();
  const inRouter = useInRouterContext();
  const folder = inbox ? undefined : folders[folderId];
  const parents = [];
  for (let f = folders[folder?.parent_id ?? ""]; f; f = folders[f.parent_id])
    parents.unshift(f);

  const modeIndex = mode === "graph" ? 2 : mode === "split" ? 1 : 0;

  return (
    <header className="main-head">
      <div className="head-left">
        {folder && inRouter && (
          <nav className="crumbs" aria-label="Breadcrumb">
            <Link to="/folders">Folders</Link>
            {parents.map((f) => (
              <span key={f.id} className="crumb">
                {" / "}
                <Link to={"/folders/" + f.id}>{f.name}</Link>
              </span>
            ))}
          </nav>
        )}
        <h1 className="main-title">
          {inbox ? "Inbox" : (folder?.name ?? "Folders")}
        </h1>
        {inbox && typeof openCount === "number" && openCount > 0 && (
          <span className="main-count">{openCount}</span>
        )}
      </div>
      {!inbox && (
        <div className="head-actions">
          <div
            className="seg"
            style={{ "--n": 3, "--i": modeIndex } as CSSProperties}
          >
            <button
              type="button"
              aria-pressed={mode === "list"}
              onClick={() => onViewChange("list")}
            >
              <List size={14} />
              List
            </button>
            <button
              type="button"
              aria-pressed={mode === "split"}
              onClick={() => onViewChange("split")}
            >
              <Columns2 size={14} />
              Split
            </button>
            <button
              type="button"
              aria-pressed={mode === "graph"}
              onClick={() => onViewChange("graph")}
            >
              <GitBranch size={14} />
              Graph
            </button>
          </div>
          {folder && inRouter && <FolderActionsMenu folderId={folder.id} />}
        </div>
      )}
    </header>
  );
}

const height = 52;

export function FolderListView({
  folderId,
  inbox = false,
  embedded = false,
  selectedId = "",
  onSelect,
  onViewChange,
  quickAdd,
  children,
}: FolderProps & { children?: ReactNode }) {
  const { board, view, mutate, unlockedIds } = useWorkspace();
  const [completed, setCompleted] = useState(false);
  const folder = inbox ? undefined : board.folders[folderId];
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: board.timezone || "UTC",
  }).format(new Date());

  const subfolders = inbox
    ? []
    : Object.values(board.folders)
        .filter((f) => f.parent_id === folderId && !f.archived)
        .sort((a, b) =>
          a.sort_key < b.sort_key ? -1 : a.sort_key > b.sort_key ? 1 : 0,
        );

  function subfolderCounts(rootId: string) {
    const ids = new Set([rootId]);
    for (const id of ids) {
      for (const f of Object.values(board.folders)) {
        if (!f.archived && f.parent_id === id) ids.add(f.id);
      }
    }
    let ready = 0;
    let open = 0;
    for (const t of Object.values(board.tasks)) {
      if (t.status !== "open" || t.archived || !ids.has(t.folder_id)) continue;
      open++;
      if (view.summary[t.id]?.status === "ready") ready++;
    }
    return { ready, open };
  }

  const openTasks = folderOpenTasks(board, folderId)
    .map((id) => board.tasks[id])
    .filter((t) => !t.archived);
  const openIds = new Set(openTasks.map((t) => t.id));
  const connectedIds = new Set<string>();
  for (const e of board.edges) {
    if (openIds.has(e.before_id) && openIds.has(e.after_id)) {
      connectedIds.add(e.before_id);
      connectedIds.add(e.after_id);
    }
  }
  const standaloneTasks = openTasks
    .filter((t) => !connectedIds.has(t.id))
    .sort(
      (a, b) =>
        (b.created_at ?? 0) - (a.created_at ?? 0) ||
        (b.number ?? 0) - (a.number ?? 0) ||
        (a.sort_key < b.sort_key ? -1 : a.sort_key > b.sort_key ? 1 : 0),
    );
  const dagTasks = openTasks.filter((t) => connectedIds.has(t.id));
  const tasks = [...standaloneTasks, ...dagTasks];
  const done = Object.values(board.tasks).filter(
    (t) => t.folder_id === folderId && t.status === "done" && !t.archived,
  );
  const rail = railLayout(tasks, board, view, useWindowWidth() < 768 ? 2 : 4);
  const paths = rail?.paths((i) => ({
    top: i * height,
    mid: (i + 0.5) * height,
    bottom: (i + 1) * height,
    clear: 12,
  }));

  function renderTaskRow(task: WorkspaceTask, useRail: boolean) {
    const { id, title } = task;
    const isOpen = task.status === "open";
    const x = useRail && rail ? rail.x(task) : plainRail.x;
    const gutter = useRail && rail ? rail.gutter : plainRail.gutter;
    const { status, waiting_on, unlocks } = view.summary[id];

    return (
      <TaskRow
        key={id}
        task={task}
        status={status}
        today={today}
        deadline={task.due}
        waitingOn={waiting_on}
        unlocks={unlocks}
        selected={selectedId === id}
        unlocked={unlockedIds.has(id)}
        railStyle={{ x, gutter }}
        onToggleDone={() =>
          void mutate(
            [
              {
                type: "update_task",
                expected_version: task.version,
                task: { ...task, status: isOpen ? "done" : "open" },
              },
            ],
            (isOpen ? "Completed" : "Reopened") + ' "' + title + '"',
          )
        }
        onSelect={() => onSelect(id)}
      />
    );
  }

  return (
    <>
      {!embedded && (
        <FolderHeader
          folderId={folderId}
          inbox={inbox}
          openCount={tasks.length}
          mode="list"
          onViewChange={onViewChange}
        />
      )}
      {folder?.description && (
        <p className="folder-desc">{folder.description}</p>
      )}
      {quickAdd}
      {children}
      <div className="main-scroll">
        {subfolders.length > 0 && (
          <div className="group">
            {subfolders.map((f) => {
              const c = subfolderCounts(f.id);
              return (
                <Link
                  className="row folder-row"
                  key={f.id}
                  to={"/folders/" + f.id}
                >
                  <div className="row-inner">
                    <span
                      className="folder-glyph"
                      style={f.color ? { color: f.color } : undefined}
                      aria-hidden="true"
                    >
                      <FolderIcon name={f.icon} size={19} />
                    </span>
                    <span className="folder-main">
                      <span>{f.name}</span>
                    </span>
                    <span className="row-value">
                      {c.ready}/{c.open}
                    </span>
                    <ChevronRight size={16} className="chev" />
                  </div>
                </Link>
              );
            })}
          </div>
        )}

        {!rail && tasks.length > 0 && (
          <div className="group" style={{ marginTop: subfolders.length ? 16 : 0 }}>
            <div className="row no-hover">
              <div className="row-inner" style={{ minHeight: 46 }}>
                <span style={{ fontSize: 13, color: "var(--on-surface-variant)" }}>
                  Too many parallel chains for list rails.
                </span>
                <button
                  type="button"
                  className="text-btn"
                  style={{ marginLeft: "auto" }}
                  onClick={() => onViewChange("graph")}
                >
                  View dependencies in Graph
                </button>
              </div>
            </div>
          </div>
        )}

        {tasks.length > 0 ? (
          <div className="group ws-folder-list">
            <div className="rail-list">
              {paths?.length ? (
                <svg
                  aria-hidden="true"
                  className="rail ws-rail"
                  width={rail?.gutter}
                  height={height * tasks.length}
                >
                  {paths.map(({ key, d, live }) => (
                    <path
                      key={key}
                      d={d}
                      className={live ? "live" : undefined}
                      stroke={live ? "var(--primary)" : undefined}
                    />
                  ))}
                </svg>
              ) : null}
              {tasks.map((t) => renderTaskRow(t, true))}
            </div>
          </div>
        ) : (
          !subfolders.length && (
            <p className="empty">
              {inbox
                ? "Inbox is clear. Capture quick tasks above."
                : "No open tasks in this folder yet."}
            </p>
          )
        )}

        {done.length > 0 && (
          <div className="group" style={{ marginTop: 18 }}>
            <RowFold
              label={`${completed ? "Hide" : "Show"} completed (${done.length})`}
              open={completed}
              onToggle={() => setCompleted(!completed)}
            >
              <div className="rail-list">
                {done.map((t) => renderTaskRow(t, false))}
              </div>
            </RowFold>
          </div>
        )}
      </div>
    </>
  );
}
