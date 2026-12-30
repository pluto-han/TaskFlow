import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  Bot,
  Calendar,
  CircleCheck,
  FolderPlus,
  LayoutTemplate,
  Moon,
  PanelLeft,
  PanelRight,
  RotateCcw,
  Search,
  Settings,
  Sun,
} from "lucide-react";
import { FolderIcon } from "./folderIcons";
import { useWorkspace } from "./store";
import type { useWorkspaceTheme } from "./theme";

function fuzzyMatch(query: string, text: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = text.toLowerCase();
  const tokens = q.split(/\s+/).filter(Boolean);
  for (const token of tokens) {
    if (hay.includes(token)) continue;
    let ti = 0;
    for (let hi = 0; hi < hay.length && ti < token.length; hi++) {
      if (hay[hi] === token[ti]) ti++;
    }
    if (ti < token.length) return false;
  }
  return true;
}

interface CommandItem {
  id: string;
  group: "Tasks" | "Folders & Views" | "Actions";
  label: string;
  sub?: string;
  shortcut?: string;
  icon: React.ReactNode;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onSelectTask: (id: string) => void;
  onToggleSidebar: () => void;
  onToggleRightPanel?: () => void;
  onNewFolder?: () => void;
  onOpenTemplateGallery?: () => void;
  theme?: ReturnType<typeof useWorkspaceTheme>;
}

function CommandPaletteBody({
  onClose,
  onSelectTask,
  onToggleSidebar,
  onToggleRightPanel,
  onNewFolder,
  onOpenTemplateGallery,
  theme,
}: Omit<CommandPaletteProps, "open">) {
  const { board, undoToast, undo } = useWorkspace();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const items = useMemo<CommandItem[]>(() => {
    const match = (text: string) => fuzzyMatch(query, text);
    const out: CommandItem[] = [];

    const tasks = Object.values(board.tasks)
      .filter((t) => !t.archived && match(`${t.title} #${t.number}`))
      .slice(0, 6);
    for (const t of tasks) {
      const folder = board.folders[t.folder_id]?.name ?? "Inbox";
      out.push({
        id: `task:${t.id}`,
        group: "Tasks",
        label: t.title,
        sub: folder,
        icon: <CircleCheck size={14} />,
        run: () => {
          onSelectTask(t.id);
          onClose();
        },
      });
    }

    const views: Array<{
      id: string;
      label: string;
      to: string;
      icon: React.ReactNode;
    }> = [
      { id: "v:today", label: "Today", to: "/today", icon: <Sun size={14} /> },
      {
        id: "v:calendar",
        label: "Calendar",
        to: "/calendar",
        icon: <Calendar size={14} />,
      },
      {
        id: "v:history",
        label: "History",
        to: "/history",
        icon: <CircleCheck size={14} />,
      },
      {
        id: "v:agent",
        label: "Agent & MCP",
        to: "/agent",
        icon: <Bot size={14} />,
      },
      {
        id: "v:settings",
        label: "Settings",
        to: "/workspace/settings",
        icon: <Settings size={14} />,
      },
    ];
    for (const v of views) {
      if (!match(v.label)) continue;
      out.push({
        id: v.id,
        group: "Folders & Views",
        label: v.label,
        icon: v.icon,
        run: () => {
          navigate(v.to);
          onClose();
        },
      });
    }

    const folders = Object.values(board.folders)
      .filter((f) => !f.archived && match(f.name))
      .slice(0, 6);
    for (const f of folders) {
      out.push({
        id: `folder:${f.id}`,
        group: "Folders & Views",
        label: f.name,
        icon: <FolderIcon name={f.icon} size={14} />,
        run: () => {
          navigate(`/folders/${f.id}`);
          onClose();
        },
      });
    }

    const actions: CommandItem[] = [
      {
        id: "a:sidebar",
        group: "Actions",
        label: "Toggle sidebar",
        shortcut: "[",
        icon: <PanelLeft size={14} />,
        run: () => {
          onToggleSidebar();
          onClose();
        },
      },
    ];
    if (onToggleRightPanel) {
      actions.push({
        id: "a:right-panel",
        group: "Actions",
        label: "Toggle right panel",
        shortcut: "]",
        icon: <PanelRight size={14} />,
        run: () => {
          onToggleRightPanel();
          onClose();
        },
      });
    }
    if (onNewFolder) {
      actions.push({
        id: "a:new-folder",
        group: "Actions",
        label: "New folder",
        icon: <FolderPlus size={14} />,
        run: () => {
          onClose();
          onNewFolder();
        },
      });
    }
    if (onOpenTemplateGallery) {
      actions.push({
        id: "a:new-from-template",
        group: "Actions",
        label: "New project from template",
        icon: <LayoutTemplate size={14} />,
        run: () => {
          onClose();
          onOpenTemplateGallery();
        },
      });
    }
    if (theme) {
      actions.push(
        {
          id: "a:light",
          group: "Actions",
          label: "Switch to Light mode",
          icon: <Sun size={14} />,
          run: () => {
            theme.setScheme("light");
            onClose();
          },
        },
        {
          id: "a:dark",
          group: "Actions",
          label: "Switch to Dark mode",
          icon: <Moon size={14} />,
          run: () => {
            theme.setScheme("dark");
            onClose();
          },
        },
      );
    }
    if (undoToast) {
      actions.push({
        id: "a:undo",
        group: "Actions",
        label: `Undo: ${undoToast.label}`,
        shortcut: "⌘Z",
        icon: <RotateCcw size={14} />,
        run: () => {
          void undo(undoToast.seq);
          onClose();
        },
      });
    }
    for (const a of actions) {
      if (match(a.label)) out.push(a);
    }
    return out;
  }, [
    board.folders,
    board.tasks,
    navigate,
    onClose,
    onNewFolder,
    onOpenTemplateGallery,
    onSelectTask,
    onToggleRightPanel,
    onToggleSidebar,
    query,
    theme,
    undo,
    undoToast,
  ]);

  const activeIndex = items.length ? Math.min(cursor, items.length - 1) : 0;
  const activeOptionId = items[activeIndex]
    ? `cp-opt-${activeIndex}`
    : undefined;
  const groups = (["Tasks", "Folders & Views", "Actions"] as const).filter(
    (g) => items.some((item) => item.group === g),
  );

  useEffect(() => {
    if (!activeOptionId) return;
    document
      .getElementById(activeOptionId)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [activeOptionId]);

  return (
    <div
      className="cp-box"
      onKeyDown={(e) => {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          if (items.length) setCursor((activeIndex + 1) % items.length);
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          if (items.length)
            setCursor((activeIndex - 1 + items.length) % items.length);
        } else if (e.key === "Enter" && items[activeIndex]) {
          e.preventDefault();
          items[activeIndex].run();
        }
      }}
    >
      <div className="cp-input-row">
        <Search size={15} className="cp-search-ic" aria-hidden="true" />
        <input
          ref={inputRef}
          autoFocus
          type="search"
          role="combobox"
          aria-expanded="true"
          aria-controls="cp-results-list"
          aria-activedescendant={activeOptionId}
          aria-label="Search commands"
          placeholder="Search tasks, jump to a project, or run a command…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setCursor(0);
          }}
        />
        <kbd className="cp-kbd">Esc</kbd>
      </div>

      <div
        id="cp-results-list"
        className="cp-results"
        role="listbox"
        aria-label="Command results"
      >
        {items.length === 0 ? (
          <p className="cp-empty">No matching tasks, folders, or commands.</p>
        ) : (
          groups.map((group) => (
            <div key={group} className="cp-group">
              <div className="cp-group-label">{group}</div>
              {items
                .map((item, idx) => ({ item, idx }))
                .filter(({ item }) => item.group === group)
                .map(({ item, idx }) => (
                  <button
                    key={item.id}
                    id={`cp-opt-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={idx === activeIndex}
                    className={`cp-item${idx === activeIndex ? " active" : ""}`}
                    onMouseEnter={() => setCursor(idx)}
                    onClick={item.run}
                  >
                    <span className="cp-item-ic" aria-hidden="true">
                      {item.icon}
                    </span>
                    <span className="cp-item-label">{item.label}</span>
                    {item.sub && <span className="cp-item-sub">{item.sub}</span>}
                    {item.shortcut && (
                      <kbd className="cp-kbd">{item.shortcut}</kbd>
                    )}
                  </button>
                ))}
            </div>
          ))
        )}
      </div>

      <div className="cp-footer" aria-hidden="true">
        <span>↑↓ Navigate</span>
        <span>↵ Open</span>
        <span>Esc Close</span>
      </div>
    </div>
  );
}

export function CommandPalette(props: CommandPaletteProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (props.open) {
      if (!dialog.open) dialog.showModal();
      dialog.querySelector<HTMLInputElement>("input")?.focus();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [props.open]);

  return (
    <dialog
      ref={ref}
      className="ws-dialog cp-dialog"
      aria-label="Command palette"
      onCancel={(e) => {
        e.preventDefault();
        props.onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose();
      }}
    >
      {props.open && <CommandPaletteBody {...props} />}
    </dialog>
  );
}
