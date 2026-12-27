import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink } from "react-router";
import {
  CircleCheck,
  Folder,
  PanelLeft,
  Settings,
  StepForward,
  X,
} from "lucide-react";
import { useColumns, useWindowWidth } from "./columns";
import { useWorkspaceTheme } from "./theme";
import "../styles/ws-layout.css";

const tabs = [
  ["Next", "/next", StepForward],
  ["Folders", "/folders", Folder],
  ["Done", "/done", CircleCheck],
  ["Settings", "/workspace/settings", Settings],
] as const;

interface ShellProps {
  sidebar: (collapse: () => void) => ReactNode;
  children:
    ReactNode | ((theme: ReturnType<typeof useWorkspaceTheme>) => ReactNode);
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
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={drawer ? "ws-drawer" : "ws-sheet"}
      style={{ width }}
      aria-label={drawer ? "Navigation" : "Task details"}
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
            aria-label="Close details"
            className="ws-grip"
            onClick={close}
            onPointerDown={(e) => {
              start.current = e.clientY;
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerUp={(e) => {
              if (e.clientY - start.current > 60) close();
            }}
          >
            <X size={18} />
          </button>
        )}
        {children}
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
  const mobile = width < 768,
    over = width < 1024;
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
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
    function escape(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (mobile && drawer) closeDrawer();
      else if (detail) onCloseDetail?.();
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [mobile, drawer, detail, onCloseDetail]);
  return (
    <div className="tf-ws" data-dragging={dragging}>
      {open && (
        <aside className="ws-side" style={{ width: shown.sidebar }}>
          {sidebar(() => setCollapsed(true))}
          <div className="ws-edge" {...edge("sidebar")} />
        </aside>
      )}
      <main className="ws-main">
        {!open && (
          <button
            className="ws-open"
            aria-label="Open sidebar"
            onClick={() => (mobile ? setDrawer(true) : setCollapsed(false))}
          >
            <PanelLeft size={20} />
          </button>
        )}
        {typeof children === "function" ? children(theme) : children}
      </main>
      {mobile && (
        <nav aria-label="Workspace tabs" className="ws-tabs">
          {tabs.map(([label, to, Icon]) => (
            <NavLink key={to} to={to}>
              <span>
                <Icon size={20} />
              </span>
              {label}
            </NavLink>
          ))}
        </nav>
      )}
      {mobile && drawer && (
        <Overlay drawer close={closeDrawer}>
          <div
            className="ws-drawer-content"
            onClick={(e) => {
              if ((e.target as Element).closest("a")) closeDrawer();
            }}
          >
            {sidebar(closeDrawer)}
          </div>
        </Overlay>
      )}
      {detail &&
        (over ? (
          <Overlay
            close={() => onCloseDetail?.()}
            width={mobile ? undefined : shown.pane}
          >
            {detail}
          </Overlay>
        ) : (
          <aside
            aria-label="Task details"
            className="ws-detail"
            style={{ width: shown.pane }}
          >
            <div className="ws-edge" {...edge("pane")} />
            {detail}
          </aside>
        ))}
      {snackbar && <div className="ws-snackbar">{snackbar}</div>}
    </div>
  );
}
