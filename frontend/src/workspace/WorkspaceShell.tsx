import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { NavLink } from "react-router";
import {
  Calendar,
  CircleCheck,
  Folder,
  PanelLeft,
  Settings,
  StepForward,
} from "lucide-react";
import { useColumns, useWindowWidth } from "./columns";
import { useWorkspaceTheme } from "./theme";
import "../styles/ws-shell.css";
import "../styles/ws-lists.css";
import "../styles/ws-done.css";
import "../styles/ws-detail.css";
import "../styles/ws-dates.css";
import "../styles/ws-controls.css";

const tabs = [
  ["Next", "/next", StepForward],
  ["Calendar", "/calendar", Calendar],
  ["Folders", "/folders", Folder],
  ["Done", "/done", CircleCheck],
  ["Settings", "/workspace/settings", Settings],
] as const;

interface ShellProps {
  sidebar: (collapse: () => void) => ReactNode;
  children:
    | ReactNode
    | ((theme: ReturnType<typeof useWorkspaceTheme>) => ReactNode);
  detail?: ReactNode;
  onCloseDetail?: () => void;
  snackbar?: ReactNode;
}

function Overlay({
  drawer = false,
  close,
  children,
  width,
}: {
  drawer?: boolean;
  close: () => void;
  children: ReactNode;
  width?: number;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const start = useRef(0);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={drawer ? "ws-drawer" : "ws-sheet"}
      style={{ width }}
      aria-label={drawer ? "Navigation" : "Task details"}
      {...({ closedby: "any" } as Record<string, string>)}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="ws-overlay-body">
        {!drawer && (
          <button
            type="button"
            aria-label="Close details"
            className="sheet-grab"
            onClick={close}
            onPointerDown={(e) => {
              start.current = e.clientY;
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerUp={(e) => {
              if (e.clientY - start.current > 60) close();
            }}
          >
            <span className="handle" aria-hidden="true" />
          </button>
        )}
        <div className={drawer ? "ws-drawer-content" : "ws-overlay-scroll"}>
          {children}
        </div>
      </div>
    </dialog>
  );
}

export function WorkspaceShell({
  sidebar,
  children,
  detail,
  onCloseDetail,
  snackbar,
}: ShellProps) {
  const theme = useWorkspaceTheme();
  const width = useWindowWidth();
  const mobile = width < 768;
  const over = width < 1024;
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const open = !mobile && !collapsed;
  const { shown, edge, dragging } = useColumns(
    { sidebar: open, pane: !!detail },
    width,
    over,
  );
  function closeDrawer() {
    setDrawer(false);
  }
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Tab" || e.key.startsWith("Arrow")) {
        rootRef.current?.setAttribute("data-keys", "");
      }
    }
    function onPointer() {
      rootRef.current?.removeAttribute("data-keys");
    }
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPointer, true);
    };
  }, []);
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (mobile && drawer) closeDrawer();
      else if (detail) onCloseDetail?.();
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [mobile, drawer, detail, onCloseDetail]);

  const content = typeof children === "function" ? children(theme) : children;

  if (mobile) {
    return (
      <div ref={rootRef} className="tf-ws phone" data-dragging={dragging}>
        <button
          type="button"
          className="icon-btn mobile-open ws-open"
          aria-label="Open sidebar"
          onClick={() => setDrawer(true)}
        >
          <PanelLeft size={20} />
        </button>
        <main className="main">{content}</main>
        <nav aria-label="Workspace tabs" className="tabbar">
          {tabs.map(([label, to, Icon]) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) => `tab${isActive ? " active" : ""}`}
            >
              <span className="tab-ic">
                <Icon size={20} />
              </span>
              <span className="tab-label">{label}</span>
            </NavLink>
          ))}
        </nav>
        {drawer && (
          <Overlay drawer close={closeDrawer}>
            <div
              className="sb-inner"
              onClick={(e) => {
                if ((e.target as Element).closest("a")) closeDrawer();
              }}
            >
              {sidebar(closeDrawer)}
            </div>
          </Overlay>
        )}
        {detail && (
          <Overlay close={() => onCloseDetail?.()}>{detail}</Overlay>
        )}
        {snackbar && <div className="snackbar-host ws-snackbar">{snackbar}</div>}
      </div>
    );
  }

  const colsClass = [
    "desk-cols",
    !open && "side-closed",
    (!detail || over) && "pane-closed",
    over && "over",
    dragging && "resizing",
  ]
    .filter(Boolean)
    .join(" ");

  const colsStyle = {
    "--sidebar": `${shown.sidebar}px`,
    "--pane": `${shown.pane}px`,
  } as CSSProperties;

  return (
    <div ref={rootRef} className="tf-ws desk" data-dragging={dragging}>
      <div className={colsClass} style={colsStyle}>
        {open ? (
          <aside className="sidebar" style={{ width: shown.sidebar }}>
            <div className="sb-inner" style={{ width: shown.sidebar }}>
              {sidebar(() => setCollapsed(true))}
            </div>
            <div className="col-edge sidebar-edge ws-edge" {...edge("sidebar")} />
          </aside>
        ) : (
          <>
            <div aria-hidden="true" />
            <button
              type="button"
              className="icon-btn side-toggle ws-open"
              aria-label="Open sidebar"
              onClick={() => setCollapsed(false)}
            >
              <PanelLeft size={20} />
            </button>
          </>
        )}
        <main className="main">{content}</main>
        {detail && !over ? (
          <aside
            aria-label="Task details"
            className="detail-pane"
            style={{ width: shown.pane }}
          >
            <div className="col-edge pane-edge ws-edge" {...edge("pane")} />
            <div className="pane-inner">{detail}</div>
          </aside>
        ) : (
          !over && <div aria-hidden="true" />
        )}
      </div>
      {detail && over && (
        <Overlay close={() => onCloseDetail?.()} width={shown.pane}>
          {detail}
        </Overlay>
      )}
      {snackbar && <div className="snackbar-host ws-snackbar">{snackbar}</div>}
    </div>
  );
}
