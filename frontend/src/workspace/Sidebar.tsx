import { useEffect, useRef, useState, type FormEvent } from "react";
import { NavLink, useMatch, useNavigate } from "react-router";
import {
  Calendar,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleCheck,
  Ellipsis,
  Folder,
  FolderPlus,
  PanelLeftClose,
  Pencil,
  Plus,
  Search,
  StepForward,
  Trash2,
  X,
} from "lucide-react";
import { useAuth } from "../auth/AuthProvider";
import { BrandMark } from "../components/BrandMark";
import { useWorkspace } from "./store";
import { sortKeyAfter, type WorkspaceFolder } from "./dag";

interface SidebarProps {
  onCollapse: () => void;
  onSearch: (query: string) => void;
  query?: string;
}

export function Sidebar({ onCollapse, onSearch, query = "" }: SidebarProps) {
  const { user } = useAuth();
  const { board, view, syncState, mutate } = useWorkspace();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const [creatingIn, setCreatingIn] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [saving, setSaving] = useState(false);
  const [menuFolderId, setMenuFolderId] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<WorkspaceFolder | null>(
    null,
  );
  const [renameValue, setRenameValue] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<WorkspaceFolder | null>(
    null,
  );
  const renameDialog = useRef<HTMLDialogElement>(null);
  const deleteDialog = useRef<HTMLDialogElement>(null);

  const match = useMatch("/folders/:folderId");
  const currentFolderId = match?.params.folderId ?? "";
  const activeParent = board.folders[currentFolderId];

  useEffect(() => {
    if (!menuFolderId) return;
    function onDocClick(e: MouseEvent) {
      if (!(e.target as Element | null)?.closest("[data-folder-menu]"))
        setMenuFolderId(null);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuFolderId(null);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuFolderId]);

  const children = new Map<string, WorkspaceFolder[]>();
  const counts = new Map<string, { ready: number; open: number }>();
  for (const folder of Object.values(board.folders)) {
    if (folder.archived) continue;
    if (!children.has(folder.parent_id)) children.set(folder.parent_id, []);
    children.get(folder.parent_id)!.push(folder);
    counts.set(folder.id, { ready: 0, open: 0 });
  }
  for (const siblings of children.values())
    siblings.sort((a, b) =>
      a.sort_key === b.sort_key
        ? a.id.localeCompare(b.id)
        : a.sort_key < b.sort_key
          ? -1
          : 1,
    );
  for (const task of Object.values(board.tasks)) {
    if (task.status !== "open" || task.archived) continue;
    const count = counts.get(task.folder_id);
    if (!count) continue;
    count.open++;
    if (view.summary[task.id]?.status === "ready") count.ready++;
  }
  function total(id: string) {
    const count = counts.get(id)!;
    for (const child of children.get(id) ?? []) {
      const sub = total(child.id);
      count.ready += sub.ready;
      count.open += sub.open;
    }
    return count;
  }
  children.get("")?.forEach((f) => total(f.id));
  const branches = [...children.keys()].filter(Boolean);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim() || saving || creatingIn === null) return;
    const parent_id = creatingIn;
    const last = children.get(parent_id)?.at(-1)?.sort_key ?? "";
    const folder = {
      id: crypto.randomUUID(),
      parent_id,
      name: newName.trim(),
      sort_key: sortKeyAfter(last),
    };
    setSaving(true);
    const saved = await mutate(
      [{ type: "create_folder", folder }],
      `Created ${folder.name}`,
    );
    setSaving(false);
    if (saved) {
      setCreatingIn(null);
      setNewName("");
      if (parent_id) {
        setCollapsed((prev) => {
          const next = new Set(prev);
          next.delete(parent_id);
          return next;
        });
      }
    }
  }

  async function commitRename(e: FormEvent) {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim() || saving) return;
    const trimmed = renameValue.trim();
    if (trimmed === renameTarget.name) {
      renameDialog.current?.close();
      setRenameTarget(null);
      return;
    }
    setSaving(true);
    const saved = await mutate(
      [
        {
          type: "update_folder",
          expected_version: renameTarget.version,
          folder: { ...renameTarget, name: trimmed },
        },
      ],
      `Renamed "${renameTarget.name}" to "${trimmed}"`,
    );
    setSaving(false);
    if (saved) {
      renameDialog.current?.close();
      setRenameTarget(null);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget || saving) return;
    const target = deleteTarget;
    deleteDialog.current?.close();
    setDeleteTarget(null);
    setSaving(true);
    const saved = await mutate(
      [{ type: "delete_folder", folder: { id: target.id } }],
      `Deleted "${target.name}"`,
    );
    setSaving(false);
    if (saved && currentFolderId === target.id) {
      navigate(target.parent_id ? `/folders/${target.parent_id}` : "/folders");
    }
  }

  function tree(id: string, depth = 0): React.ReactNode {
    return children.get(id)?.map((folder) => {
      const count = counts.get(folder.id)!;
      const hasChildren = (children.get(folder.id)?.length ?? 0) > 0;
      const expanded = !collapsed.has(folder.id);
      const isCurrent = currentFolderId === folder.id;
      const menuOpen = menuFolderId === folder.id;
      return (
        <div key={folder.id}>
          <div
            className={`sb-tree-row${isCurrent ? " on" : ""}`}
            style={{ paddingLeft: 4 + Math.min(depth, 3) * 14 }}
            data-folder-menu
          >
            {hasChildren ? (
              <button
                type="button"
                className={`tw${expanded ? " open" : ""}`}
                aria-expanded={expanded}
                aria-label={`${expanded ? "Collapse" : "Expand"} ${folder.name}`}
                onClick={() => {
                  const next = new Set(collapsed);
                  if (expanded) next.add(folder.id);
                  else next.delete(folder.id);
                  setCollapsed(next);
                }}
              >
                <ChevronRight size={14} />
              </button>
            ) : (
              <span className="tw" aria-hidden="true" />
            )}
            <NavLink
              className={({ isActive }) => `sb-item${isActive ? " on" : ""}`}
              to={`/folders/${folder.id}`}
            >
              <Folder size={16} />
              <span className="sb-name">{folder.name}</span>
              <span className="count">
                {count.ready}/{count.open}
              </span>
            </NavLink>
            <button
              type="button"
              className="sb-more"
              aria-label={`Folder actions for ${folder.name}`}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuFolderId(menuOpen ? null : folder.id)}
            >
              <Ellipsis size={15} />
            </button>
            {menuOpen && (
              <div
                className="menu"
                role="menu"
                style={{ top: "100%", right: 4 }}
              >
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item"
                  onClick={() => {
                    setMenuFolderId(null);
                    setRenameTarget(folder);
                    setRenameValue(folder.name);
                    requestAnimationFrame(() =>
                      renameDialog.current?.showModal(),
                    );
                  }}
                >
                  <Pencil size={15} />
                  Rename
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item"
                  onClick={() => {
                    setMenuFolderId(null);
                    setCreatingIn(folder.id);
                    setNewName("");
                  }}
                >
                  <FolderPlus size={15} />
                  New subfolder
                </button>
                <div className="menu-line" />
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item danger-text"
                  onClick={() => {
                    setMenuFolderId(null);
                    setDeleteTarget(folder);
                    requestAnimationFrame(() =>
                      deleteDialog.current?.showModal(),
                    );
                  }}
                >
                  <Trash2 size={15} />
                  Delete
                </button>
              </div>
            )}
          </div>
          {expanded && tree(folder.id, depth + 1)}
        </div>
      );
    });
  }

  const syncIssue =
    syncState === "error"
      ? "Sync failed"
      : syncState === "reconnecting"
        ? "Reconnecting…"
        : "";
  const creatingParent = creatingIn ? board.folders[creatingIn] : undefined;

  return (
    <nav className="sb-inner" aria-label="Workspace">
      <div className="sb-head">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <BrandMark size={28} />
          </span>
          <span>TaskFlow</span>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Collapse sidebar"
          onClick={onCollapse}
        >
          <PanelLeftClose size={18} />
        </button>
      </div>

      <label className="search">
        <Search size={16} />
        <input
          aria-label="Search tasks"
          type="search"
          placeholder="Search"
          value={query}
          onChange={(e) => onSearch(e.target.value)}
        />
      </label>

      <div className="sb-scroll">
        <NavLink
          className={({ isActive }) => `sb-item${isActive ? " on" : ""}`}
          to="/next"
        >
          <StepForward size={16} />
          <span className="sb-name">Next</span>
          <span className="count">{view.next_tasks.length}</span>
        </NavLink>

        <NavLink
          className={({ isActive }) => `sb-item${isActive ? " on" : ""}`}
          to="/done"
        >
          <CircleCheck size={16} />
          <span className="sb-name">Done</span>
        </NavLink>

        <NavLink
          className={({ isActive }) => `sb-item${isActive ? " on" : ""}`}
          to="/calendar"
        >
          <Calendar size={16} />
          <span className="sb-name">Calendar</span>
        </NavLink>

        <div className="sb-label">
          <NavLink to="/folders" end>
            Folders
          </NavLink>
          <div className="sb-label-actions">
            {branches.length > 0 && (
              <button
                type="button"
                className="sb-fold"
                aria-label={collapsed.size ? "Expand all" : "Collapse all"}
                title={collapsed.size ? "Expand all" : "Collapse all"}
                onClick={() =>
                  setCollapsed(collapsed.size ? new Set() : new Set(branches))
                }
              >
                {collapsed.size ? (
                  <ChevronsUpDown size={14} />
                ) : (
                  <ChevronsDownUp size={14} />
                )}
              </button>
            )}
          </div>
        </div>

        <div>{tree("")}</div>

        {creatingIn === null ? (
          <button
            type="button"
            className="sb-add-btn"
            onClick={() => {
              setCreatingIn(activeParent?.id ?? "");
              setNewName("");
            }}
          >
            <Plus size={16} />
            New folder
          </button>
        ) : (
          <form className="sb-new-form" onSubmit={create}>
            {creatingParent && (
              <span className="sb-new-hint">In {creatingParent.name}</span>
            )}
            <div className="sb-new-box">
              <input
                autoFocus
                aria-label="Folder name"
                placeholder="Folder name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setCreatingIn(null);
                    setNewName("");
                  }
                }}
              />
              <button
                type="submit"
                className="icon-btn sm"
                disabled={saving || !newName.trim()}
                aria-label="Create folder"
              >
                <Plus size={15} />
              </button>
              <button
                type="button"
                className="icon-btn sm"
                aria-label="Cancel"
                onClick={() => {
                  setCreatingIn(null);
                  setNewName("");
                }}
              >
                <X size={15} />
              </button>
            </div>
          </form>
        )}
      </div>

      <footer className="sb-foot">
        <NavLink
          to="/workspace/settings"
          className={({ isActive }) => `sb-user${isActive ? " on" : ""}`}
        >
          <span className="avatar" aria-hidden="true">
            {user?.email?.[0]?.toUpperCase() ?? "?"}
          </span>
          <span className="folder-main">
            <span>{user?.email ?? "Workspace"}</span>
            <span
              className={`folder-sub${syncIssue ? " warn" : ""}`}
              role={syncIssue ? "status" : undefined}
            >
              {syncIssue || "Account & Settings"}
            </span>
          </span>
        </NavLink>
      </footer>

      <dialog
        ref={renameDialog}
        className="ws-dialog"
        aria-labelledby="rename-folder-title"
        onCancel={() => setRenameTarget(null)}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <h2 id="rename-folder-title">Rename folder</h2>
        {renameTarget && (
          <form onSubmit={commitRename}>
            <label className="field">
              <span>New folder name</span>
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
                onClick={() => {
                  renameDialog.current?.close();
                  setRenameTarget(null);
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="filled-btn"
                disabled={saving || !renameValue.trim()}
              >
                Save
              </button>
            </div>
          </form>
        )}
      </dialog>

      <dialog
        ref={deleteDialog}
        className="ws-dialog"
        aria-labelledby="delete-folder-title"
        onCancel={() => setDeleteTarget(null)}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <h2 id="delete-folder-title">Delete folder?</h2>
        <p>
          Delete “{deleteTarget?.name}” and all subfolders and tasks inside it?
        </p>
        <div className="dialog-actions">
          <button
            type="button"
            className="text-btn"
            autoFocus
            onClick={() => {
              deleteDialog.current?.close();
              setDeleteTarget(null);
            }}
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
    </nav>
  );
}
