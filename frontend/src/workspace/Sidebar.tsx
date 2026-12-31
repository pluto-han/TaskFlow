import { useEffect, useRef, useState, type FormEvent } from "react";
import { NavLink, useMatch, useNavigate, useSearchParams } from "react-router";
import {
  Calendar,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Command,
  Crosshair,
  Ellipsis,
  FolderPlus,
  LayoutTemplate,
  LogOut,
  Palette,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Settings,
  Sun,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { BrandMark } from "../components/BrandMark";
import { generateUUID } from "../lib/uuid";
import { useWorkspace } from "./store";
import {
  isFolderViewer,
  isSharedWithMeFolder,
  nextTaskSortKey,
  resolveShareRootFolder,
  sortKeyAfter,
  type WorkspaceFolder,
} from "./dag";
import { FolderIcon } from "./folderIcons";
import { FolderStyleDialog } from "./FolderStyleDialog";
import { LeaveFolderDialog, ShareFolderDialog } from "./ShareFolderDialog";
import { TASK_DRAG_MIME } from "./TaskRow";

interface SidebarProps {
  onOpenCommandPalette?: () => void;
  onCollapse?: () => void;
  onSaveAsTemplate?: (folderId: string) => void;
  onOpenTemplateGallery?: () => void;
  selectedTaskId?: string;
}

export function Sidebar({
  onOpenCommandPalette,
  onCollapse,
  onSaveAsTemplate,
  onOpenTemplateGallery,
  selectedTaskId = "",
}: SidebarProps) {
  const { board, view, mutate, storageMode, currentUser } = useWorkspace();
  const user = currentUser ?? null;
  const isRemoteAuth = storageMode === "remote" && Boolean(user);
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const [creatingIn, setCreatingIn] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [saving, setSaving] = useState(false);
  const [menuFolderId, setMenuFolderId] = useState<string | null>(null);
  const [todayMenuOpen, setTodayMenuOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<WorkspaceFolder | null>(
    null,
  );
  const [renameValue, setRenameValue] = useState("");
  const [styleTarget, setStyleTarget] = useState<WorkspaceFolder | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WorkspaceFolder | null>(
    null,
  );
  const [shareTarget, setShareTarget] = useState<WorkspaceFolder | null>(null);
  const [leaveTarget, setLeaveTarget] = useState<WorkspaceFolder | null>(null);
  const [dropFolderId, setDropFolderId] = useState<string | null>(null);
  const renameDialog = useRef<HTMLDialogElement>(null);
  const deleteDialog = useRef<HTMLDialogElement>(null);

  const match = useMatch("/folders/:folderId");
  const [searchParams] = useSearchParams();
  const currentFolderId = match?.params.folderId ?? "";
  const activeView = match ? searchParams.get("view") : null;
  const folderViewSuffix =
    activeView === "split" || activeView === "graph"
      ? `?view=${activeView}`
      : "";
  const activeParent = board.folders[currentFolderId];

  useEffect(() => {
    if (!menuFolderId && !todayMenuOpen) return;
    function onDocClick(e: MouseEvent) {
      const target = e.target as Element | null;
      if (!target?.closest("[data-folder-menu]")) setMenuFolderId(null);
      if (!target?.closest("[data-today-menu]")) setTodayMenuOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMenuFolderId(null);
        setTodayMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuFolderId, todayMenuOpen]);

  const children = new Map<string, WorkspaceFolder[]>();
  const counts = new Map<string, { ready: number; open: number }>();
  for (const folder of Object.values(board.folders)) {
    if (folder.archived) continue;
    if (!children.has(folder.parent_id)) children.set(folder.parent_id, []);
    children.get(folder.parent_id)!.push(folder);
    counts.set(folder.id, { ready: 0, open: 0 });
  }
  for (const [, siblings] of children.entries()) {
    siblings.sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) {
        return a.pinned ? -1 : 1;
      }
      return a.sort_key === b.sort_key
        ? a.id.localeCompare(b.id)
        : a.sort_key < b.sort_key
          ? -1
          : 1;
    });
  }

  const readyCount = view.next_tasks.length;

  for (const task of Object.values(board.tasks)) {
    if (task.status !== "open" || task.archived) continue;
    if (!task.folder_id) continue;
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

  function locateActive() {
    const targetFolderId =
      (selectedTaskId && board.tasks[selectedTaskId]?.folder_id) ||
      currentFolderId;
    if (!targetFolderId) {
      navigate("/today");
      return;
    }
    const next = new Set(collapsed);
    let cursor = board.folders[targetFolderId]?.parent_id ?? "";
    while (cursor) {
      next.delete(cursor);
      cursor = board.folders[cursor]?.parent_id ?? "";
    }
    setCollapsed(next);
    if (currentFolderId !== targetFolderId) {
      navigate(`/folders/${targetFolderId}`);
    }
  }

  useEffect(() => {
    function onShortcut(e: KeyboardEvent) {
      if (e.defaultPrevented || document.querySelector("dialog[open]")) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      ) {
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "c") {
        e.preventDefault();
        setCollapsed((prev) => (prev.size ? new Set() : new Set(branches)));
      } else if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === ".") {
        e.preventDefault();
        locateActive();
      }
    }
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  });

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim() || saving || creatingIn === null) return;
    const parent_id = creatingIn;
    const last = children.get(parent_id)?.at(-1)?.sort_key ?? "";
    const folder = {
      id: generateUUID(),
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
      setNewName("");
      setCreatingIn(null);
      if (parent_id) {
        const next = new Set(collapsed);
        next.delete(parent_id);
        setCollapsed(next);
      }
      navigate(`/folders/${folder.id}`);
    }
  }

  async function togglePin(folder: WorkspaceFolder) {
    const nextPinned = !folder.pinned;
    await mutate(
      [
        {
          type: "update_folder",
          folder: { ...folder, pinned: nextPinned },
          expected_version: folder.version,
        },
      ],
      nextPinned ? `Pinned ${folder.name}` : `Unpinned ${folder.name}`,
    );
  }

  async function commitRename(e: FormEvent) {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim() || saving) return;
    const name = renameValue.trim();
    if (name === renameTarget.name) {
      renameDialog.current?.close();
      setRenameTarget(null);
      return;
    }
    setSaving(true);
    const saved = await mutate(
      [
        {
          type: "update_folder",
          folder: { ...renameTarget, name },
          expected_version: renameTarget.version,
        },
      ],
      `Renamed to ${name}`,
    );
    setSaving(false);
    if (saved) {
      renameDialog.current?.close();
      setRenameTarget(null);
    }
  }

  async function commitStyle(color: string, icon: string): Promise<boolean> {
    if (!styleTarget) return false;
    return mutate(
      [
        {
          type: "update_folder",
          folder: { ...styleTarget, color, icon },
          expected_version: styleTarget.version,
        },
      ],
      `Updated ${styleTarget.name}`,
    );
  }

  async function confirmDelete() {
    if (!deleteTarget || saving) return;
    const target = deleteTarget;
    setSaving(true);
    const saved = await mutate(
      [{ type: "delete_folder", folder: { id: target.id } }],
      `Deleted ${target.name}`,
    );
    setSaving(false);
    if (saved) {
      deleteDialog.current?.close();
      setDeleteTarget(null);
      if (currentFolderId === target.id) navigate("/today");
    }
  }

  async function moveTaskToFolder(taskId: string, targetFolderId: string) {
    const task = board.tasks[taskId];
    if (!task || task.folder_id === targetFolderId) return;
    const targetName = targetFolderId
      ? board.folders[targetFolderId]?.name ?? "folder"
      : "Inbox";
    await mutate(
      [
        {
          type: "update_task",
          expected_version: task.version,
          task: {
            ...task,
            folder_id: targetFolderId,
            sort_key: nextTaskSortKey(board.tasks, targetFolderId),
          },
        },
      ],
      `Moved "${task.title}" to ${targetName}`,
    );
  }

  function countMyAssignedTasks(rootId: string): number {
    if (!user?.id) return 0;
    const ids = new Set<string>([rootId]);
    for (const id of ids) {
      for (const f of Object.values(board.folders)) {
        if (!f.archived && f.parent_id === id) ids.add(f.id);
      }
    }
    let n = 0;
    for (const t of Object.values(board.tasks)) {
      if (
        !t.archived &&
        t.status === "open" &&
        ids.has(t.folder_id) &&
        Array.isArray(t.assignees) &&
        t.assignees.includes(user.id)
      ) {
        n++;
      }
    }
    return n;
  }

  const rootFolders = children.get("") ?? [];
  const ownedRootFolders = rootFolders.filter((f) => !isSharedWithMeFolder(f));
  const sharedRootFolders = isRemoteAuth
    ? rootFolders.filter((f) => isSharedWithMeFolder(f))
    : [];

  function renderFolderList(folders: WorkspaceFolder[], depth = 0): React.ReactNode {
    return folders.map((folder) => {
      const count = counts.get(folder.id)!;
      const hasChildren = (children.get(folder.id)?.length ?? 0) > 0;
      const expanded = !collapsed.has(folder.id);
      const isCurrent = currentFolderId === folder.id;
      const menuOpen = menuFolderId === folder.id;
      const indent = depth === 0 ? 4 : 34 + (depth - 1) * 16;
      const sharedWithMe = isSharedWithMeFolder(folder);
      const viewer = isFolderViewer(folder);
      return (
        <div key={folder.id}>
          <div
            className={`sb-tree-row${isCurrent ? " on" : ""}${dropFolderId === folder.id ? " drop-target" : ""}`}
            style={{ paddingLeft: indent }}
            data-folder-menu
            onContextMenu={(e) => {
              e.preventDefault();
              setMenuFolderId(folder.id);
            }}
            onDragOver={(e) => {
              if (!viewer && e.dataTransfer.types.includes(TASK_DRAG_MIME)) {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (dropFolderId !== folder.id) setDropFolderId(folder.id);
              }
            }}
            onDragLeave={() => {
              if (dropFolderId === folder.id) setDropFolderId(null);
            }}
            onDrop={(e) => {
              const draggedId = e.dataTransfer.getData(TASK_DRAG_MIME);
              setDropFolderId(null);
              if (!viewer && draggedId) {
                e.preventDefault();
                void moveTaskToFolder(draggedId, folder.id);
              }
            }}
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
                <ChevronRight size={13} />
              </button>
            ) : (
              <span className="tw" aria-hidden="true" />
            )}
            <NavLink
              className={`sb-item${isCurrent ? " on" : ""}`}
              to={`/folders/${folder.id}${folderViewSuffix}`}
            >
              {folder.pinned && !sharedWithMe && (
                <Pin size={11} className="sb-pin-ic" aria-label="Pinned" />
              )}
              <span
                className="sb-folder-ic"
                style={folder.color ? { color: folder.color } : undefined}
                aria-hidden="true"
              >
                <FolderIcon name={folder.icon} size={15} />
              </span>
              <span className="sb-name">{folder.name}</span>
              {sharedWithMe && depth === 0 && folder.owner_handle && (
                <span className="sb-owner-tag">@{folder.owner_handle}</span>
              )}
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
              <Ellipsis size={14} />
            </button>
            {menuOpen && (
              <div
                className="menu"
                role="menu"
                style={{ top: "100%", right: 4 }}
              >
                {!sharedWithMe && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className="menu-item"
                      onClick={() => {
                        setMenuFolderId(null);
                        void togglePin(folder);
                      }}
                    >
                      {folder.pinned ? <PinOff size={14} /> : <Pin size={14} />}
                      {folder.pinned ? "Unpin" : "Pin to top"}
                    </button>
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
                      <Pencil size={14} />
                      Rename folder
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="menu-item"
                      onClick={() => {
                        setMenuFolderId(null);
                        setStyleTarget(folder);
                      }}
                    >
                      <Palette size={14} />
                      Color and icon
                    </button>
                  </>
                )}
                {!viewer && (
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
                    <FolderPlus size={14} />
                    New subfolder
                  </button>
                )}
                {isRemoteAuth && !sharedWithMe && (
                  <button
                    type="button"
                    role="menuitem"
                    className="menu-item"
                    onClick={() => {
                      setMenuFolderId(null);
                      setShareTarget(folder);
                    }}
                  >
                    <Users size={14} />
                    Share…
                  </button>
                )}
                {!viewer && onSaveAsTemplate && (
                  <button
                    type="button"
                    role="menuitem"
                    className="menu-item"
                    onClick={() => {
                      setMenuFolderId(null);
                      onSaveAsTemplate(folder.id);
                    }}
                  >
                    <LayoutTemplate size={14} />
                    Save as template
                  </button>
                )}
                {sharedWithMe ? (
                  <>
                    {!viewer && <div className="menu-line" />}
                    <button
                      type="button"
                      role="menuitem"
                      className="menu-item danger-text"
                      onClick={() => {
                        setMenuFolderId(null);
                        setLeaveTarget(
                          resolveShareRootFolder(board, folder.id) ?? folder,
                        );
                      }}
                    >
                      <LogOut size={14} />
                      Leave shared folder…
                    </button>
                  </>
                ) : (
                  <>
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
                      <Trash2 size={14} />
                      Delete folder…
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
          {expanded && renderFolderList(children.get(folder.id) ?? [], depth + 1)}
        </div>
      );
    });
  }

  const creatingParent = creatingIn ? board.folders[creatingIn] : undefined;

  return (
    <nav className="sb-inner" aria-label="Workspace">
      <div className="sb-head">
        <NavLink to="/today" className="sb-brand-link" title="TaskFlow">
          <BrandMark size={26} />
          <span className="sb-brand-title">TaskFlow</span>
        </NavLink>
        <div className="sb-head-tools">
          <button
            type="button"
            className="sb-tool-btn"
            aria-label="Open command palette"
            title="Command palette (⌘K)"
            onClick={() => onOpenCommandPalette?.()}
          >
            <Command size={14} />
          </button>
          <button
            type="button"
            className="sb-tool-btn"
            aria-label="Locate current task"
            title="Locate current task (Ctrl+.)"
            onClick={locateActive}
          >
            <Crosshair size={14} />
          </button>
          {branches.length > 0 && (
            <button
              type="button"
              className="sb-tool-btn"
              aria-label={collapsed.size ? "Expand all" : "Collapse all"}
              title={
                collapsed.size ? "Expand all (Alt+C)" : "Collapse all (Alt+C)"
              }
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
          {onCollapse && (
            <button
              type="button"
              className="sb-tool-btn"
              aria-label="Collapse sidebar"
              title="Collapse sidebar ([)"
              onClick={onCollapse}
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      <div className="sb-scroll">
        <div className="sb-primary-nav">
          <div className="sb-today-row" data-today-menu>
            <NavLink
              className={({ isActive }) =>
                `sb-item sb-nav-today${isActive ? " on" : ""}`
              }
              to="/today"
            >
              <Sun size={15} />
              <span className="sb-name">Today</span>
              <span className="sb-today-right">
                <button
                  type="button"
                  className="sb-today-more"
                  aria-label="Today options"
                  aria-haspopup="menu"
                  aria-expanded={todayMenuOpen}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setTodayMenuOpen((open) => !open);
                  }}
                >
                  <Ellipsis size={13} />
                </button>
                {readyCount > 0 && (
                  <span className="count">{readyCount}</span>
                )}
              </span>
            </NavLink>
            {todayMenuOpen && (
              <div
                className="menu sb-today-menu"
                role="menu"
                aria-label="Today menu"
              >
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item sb-today-menu-item"
                  onClick={() => {
                    setTodayMenuOpen(false);
                    navigate("/history");
                  }}
                >
                  <span>History</span>
                  <kbd className="sb-menu-kbd">G H</kbd>
                </button>
              </div>
            )}
          </div>

          <NavLink
            className={({ isActive }) =>
              `sb-item sb-nav-primary${isActive ? " on" : ""}`
            }
            to="/calendar"
          >
            <Calendar size={15} />
            <span className="sb-name">Calendar</span>
          </NavLink>
        </div>

        <div className="sb-label">
          <span>Projects</span>
          <div className="sb-label-actions">
            {onOpenTemplateGallery && (
              <button
                type="button"
                className="sb-fold"
                aria-label="New from template…"
                title="New from template…"
                onClick={onOpenTemplateGallery}
              >
                <LayoutTemplate size={14} />
              </button>
            )}
            <button
              type="button"
              className="sb-fold"
              aria-label="New folder"
              title="New folder"
              onClick={() => {
                setCreatingIn(activeParent?.id ?? "");
                setNewName("");
              }}
            >
              <Plus size={14} />
            </button>
          </div>
        </div>

        <div>{renderFolderList(ownedRootFolders)}</div>

        {sharedRootFolders.length > 0 && (
          <>
            <div className="sb-label sb-label-shared">
              <span>Shared with me</span>
            </div>
            <div>{renderFolderList(sharedRootFolders)}</div>
          </>
        )}

        {creatingIn !== null && (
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

      <div className="sb-footer">
        <NavLink
          className={({ isActive }) =>
            `sb-item sb-settings-link${isActive ? " on" : ""}`
          }
          to="/workspace/settings"
        >
          <Settings size={15} />
          <span className="sb-name">Settings</span>
        </NavLink>
      </div>

      <FolderStyleDialog
        folder={styleTarget}
        onClose={() => setStyleTarget(null)}
        onSave={commitStyle}
      />

      {shareTarget && (
        <ShareFolderDialog
          folder={shareTarget}
          onClose={() => setShareTarget(null)}
        />
      )}

      {leaveTarget && (
        <LeaveFolderDialog
          folder={leaveTarget}
          assignedCount={countMyAssignedTasks(leaveTarget.id)}
          onClose={() => setLeaveTarget(null)}
          onLeft={() => {
            const leftId = leaveTarget.id;
            setLeaveTarget(null);
            if (leftId && currentFolderId) {
              const curRoot = resolveShareRootFolder(board, currentFolderId);
              if (currentFolderId === leftId || curRoot?.id === leftId) {
                navigate("/today");
              }
            }
          }}
        />
      )}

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
