import { useState, type FormEvent } from "react";
import { NavLink, useMatch } from "react-router";
import {
  Bot,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Folder,
  GitFork,
  ListChecks,
  PanelLeftClose,
  Plus,
  Search,
  Settings,
  StepForward,
  X,
} from "lucide-react";
import { useAuth } from "../auth/AuthProvider";
import { useWorkspace } from "./store";
import { sortKeyAfter, type WorkspaceFolder } from "./dag";

const status = {
  loading: "Loading…",
  synced: "Synced",
  reconnecting: "Reconnecting…",
  error: "Sync failed",
};
const links = [
  ["Agent & MCP", "/agent", Bot],
  ["Settings", "/workspace/settings", Settings],
  ["Legacy Tasks", "/tasks", ListChecks],
] as const;

interface SidebarProps {
  onCollapse: () => void;
  onSearch: (query: string) => void;
  query?: string;
}

export function Sidebar({ onCollapse, onSearch, query }: SidebarProps) {
  const { user } = useAuth();
  const { board, view, syncState, seq, mutate } = useWorkspace();
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const [name, setName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const match = useMatch("/folders/:folderId");
  const parent = board.folders[match?.params.folderId ?? ""];
  const children = new Map<string, WorkspaceFolder[]>();
  const counts = new Map<string, { ready: number; open: number }>();
  for (const folder of Object.values(board.folders)) {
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
    if (task.status !== "open") continue;
    const count = counts.get(task.folder_id);
    if (!count) continue;
    count.open++;
    if (view.summary[task.id].status === "ready") count.ready++;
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
  function tree(id: string, depth = 0): React.ReactNode {
    return children.get(id)?.map((folder) => {
      const count = counts.get(folder.id)!;
      const expanded = !collapsed.has(folder.id);
      return (
        <div key={folder.id}>
          <div
            className="ws-line"
            style={{ paddingLeft: Math.min(depth, 3) * 10 }}
          >
            {children.has(folder.id) && (
              <button
                aria-expanded={expanded}
                aria-label={`${expanded ? "Collapse" : "Expand"} ${folder.name}`}
                onClick={() => {
                  const next = new Set(collapsed);
                  if (expanded) next.add(folder.id);
                  else next.delete(folder.id);
                  setCollapsed(next);
                }}
              >
                {expanded ? (
                  <ChevronDown size={16} />
                ) : (
                  <ChevronRight size={16} />
                )}
              </button>
            )}
            <NavLink className="sidebar-item" to={`/folders/${folder.id}`}>
              <Folder size={17} />
              {folder.name}
              <span className="count">
                {count.ready}/{count.open}
              </span>
            </NavLink>
          </div>
          {expanded && tree(folder.id, depth + 1)}
        </div>
      );
    });
  }
  async function create(e: FormEvent) {
    e.preventDefault();
    if (!name?.trim() || saving) return;
    const parent_id = parent?.id ?? "";
    const last = children.get(parent_id)?.at(-1)?.sort_key ?? "";
    const folder = {
      id: crypto.randomUUID(),
      parent_id,
      name: name.trim(),
      sort_key: sortKeyAfter(last),
    };
    setSaving(true);
    const saved = await mutate(
      [{ type: "create_folder", folder }],
      `Created ${folder.name}`,
    );
    setSaving(false);
    if (saved) {
      setName(null);
      setCollapsed((prev) => {
        const next = new Set(prev);
        next.delete(parent_id);
        return next;
      });
    }
  }
  return (
    <nav className="ws-sidebar" aria-label="Workspace">
      <div className="ws-line">
        <strong className="ws-line">
          <GitFork size={22} color="var(--primary)" />
          TaskFlow
        </strong>
        <button aria-label="Collapse sidebar" onClick={onCollapse}>
          <PanelLeftClose size={18} />
        </button>
      </div>
      <label className="ws-search">
        <Search size={18} />
        <input
          aria-label="Search tasks"
          type="search"
          placeholder="Search"
          value={query}
          onChange={(e) => onSearch(e.target.value)}
        />
        <kbd>⌘K</kbd>
      </label>
      <div className="ws-line">
        <NavLink className="sidebar-item" to="/next">
          <StepForward size={18} />
          Next<span className="count">{view.next_tasks.length}</span>
        </NavLink>
      </div>
      <div className="ws-line">
        <NavLink className="sidebar-item" to="/done">
          <CircleCheck size={18} />
          Done
        </NavLink>
      </div>
      <div className="ws-line">
        <NavLink to="/folders" end>
          Folders
        </NavLink>
        {!!branches.length && (
          <button
            onClick={() =>
              setCollapsed(collapsed.size ? new Set() : new Set(branches))
            }
          >
            {collapsed.size ? "Expand all" : "Collapse all"}
          </button>
        )}
      </div>
      <div>{tree("")}</div>
      {name === null ? (
        <button onClick={() => setName("")}>
          <Plus size={16} />
          New folder
        </button>
      ) : (
        <form onSubmit={create}>
          {parent && <span className="meta">In {parent.name}</span>}
          <div className="ws-search">
            <input
              autoFocus
              aria-label="Folder name"
              placeholder="Folder name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  setName(null);
                }
              }}
            />
            <button
              disabled={saving || !name.trim()}
              aria-label="Create folder"
            >
              <Plus size={16} />
            </button>
            <button
              type="button"
              aria-label="Cancel"
              onClick={() => setName(null)}
            >
              <X size={16} />
            </button>
          </div>
        </form>
      )}
      {links.map(([label, to, Icon]) => (
        <div key={to} className="ws-line">
          <NavLink to={to} className="sidebar-item">
            <Icon size={18} />
            {label}
          </NavLink>
        </div>
      ))}
      <footer className="ws-account">
        <div className="ws-line">
          <span className="badge">{user?.email?.[0]?.toUpperCase() ?? "?"}</span>
          {user?.email}
        </div>
        <span
          role="status"
          className="meta"
          style={{
            color: syncState === "synced" ? "var(--primary)" : "var(--warn)",
          }}
        >
          {syncState === "synced" ? `Synced · seq #${seq}` : status[syncState]}
        </span>
      </footer>
    </nav>
  );
}
