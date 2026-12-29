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
  ChevronsLeft,
  ChevronsRight,
  CircleCheck,
  Folder,
  ListTodo,
  PanelLeft,
  Settings,
} from "lucide-react";
import { useColumns, useWindowWidth } from "./columns";
import { LaunchBar } from "./LaunchBar";
import { useWorkspaceTheme } from "./theme";
import "../styles/ws-shell.css";
import "../styles/ws-lists.css";
import "../styles/ws-done.css";
import "../styles/ws-detail.css";
import "../styles/ws-dates.css";
import "../styles/ws-controls.css";

const tabs = [
  ["Next", "/next", ListTodo],
  ["Calendar", "/calendar", Calendar],
  ["Folders", "/folders", Folder],
  ["Done", "/done", CircleCheck],
  ["Settings", "/workspace/settings", Settings],
] as const;

export type RightSlotMode = "schedule" | "details";

interface ShellProps {
  sidebar: (collapse: () => void) => ReactNode;
  children:
    | ReactNode
    | ((theme: ReturnType<typeof useWorkspaceTheme>) => ReactNode);
  detail?: ReactNode;
  schedule?: ReactNode;
  onCloseDetail?: () => void;
  snackbar?: ReactNode;
  syncNotice?: string;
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
  schedule,
  onCloseDetail,
  snackbar,
  syncNotice,
}: ShellProps) {
  const theme = useWorkspaceTheme();
  const width = useWindowWidth();
  const mobile = width < 768;
  const over = width < 1024;
  const dualRight = width >= 1920;
  const ultrawide = width >= 3440;
  const railWidth = ultrawide ? 48 : 44;

  const [collapsed, setCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [rightTab, setRightTab] = useState<RightSlotMode>(() =>
    detail ? "details" : "schedule",
  );
  const [drawer, setDrawer] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const prevDetail = useRef(Boolean(detail));
  useEffect(() => {
    const hasDetail = Boolean(detail);
    if (hasDetail && !prevDetail.current) {
      setRightTab("details");
      setRightCollapsed(false);
    } else if (!hasDetail && prevDetail.current) {
      setRightTab("schedule");
    }
    prevDetail.current = hasDetail;
  }, [detail]);

  const open = !mobile && !collapsed;
  const hasRightSlot = Boolean(detail || schedule) && !rightCollapsed;
  const { shown, edge, dragging } = useColumns(
    { sidebar: open, pane: hasRightSlot && !dualRight },
    width,
    over,
    railWidth,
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
        {syncNotice && (
          <div className="ws-sync-toast" role="status" aria-live="polite">
            {syncNotice}
          </div>
        )}
        {snackbar && <div className="snackbar-host ws-snackbar">{snackbar}</div>}
      </div>
    );
  }

  const activeMode: RightSlotMode =
    detail && (!schedule || rightTab === "details") ? "details" : "schedule";
  const showDual = dualRight && !over && (Boolean(detail) || Boolean(schedule));
  const detailDualW = width >= 2560 ? 440 : 380;
  const scheduleDualW = ultrawide ? 860 : width >= 2560 ? 440 : 380;

  const colsClass = [
    "desk-cols",
    !open && "side-closed",
    (!hasRightSlot || over || showDual) && "pane-closed",
    showDual && "dual-right",
    over && "over",
    dragging && "resizing",
  ]
    .filter(Boolean)
    .join(" ");

  const colsStyle = {
    "--rail-w": `${railWidth}px`,
    "--sidebar": `${shown.sidebar}px`,
    "--pane": `${shown.pane}px`,
    "--dual-detail-w": detail ? `${detailDualW}px` : "0px",
    "--dual-schedule-w": schedule && !rightCollapsed ? `${scheduleDualW}px` : "0px",
  } as CSSProperties;

  return (
    <div ref={rootRef} className="tf-ws desk" data-dragging={dragging}>
      <div className={colsClass} style={colsStyle}>
        <LaunchBar
          treeOpen={open}
          onToggleTree={() => setCollapsed((c) => !c)}
          wide={ultrawide}
        />
        {open ? (
          <aside className="sidebar" style={{ width: shown.sidebar }}>
            <div className="sb-inner" style={{ width: shown.sidebar }}>
              {sidebar(() => setCollapsed(true))}
            </div>
            <div className="col-edge sidebar-edge ws-edge" {...edge("sidebar")} />
          </aside>
        ) : (
          <div aria-hidden="true" />
        )}
        <main className="main">{content}</main>

        {showDual ? (
          <>
            {detail ? (
              <aside
                aria-label="Task details"
                className="detail-pane dual-pane"
                style={{ width: detailDualW }}
              >
                <div className="pane-inner">{detail}</div>
              </aside>
            ) : (
              <div aria-hidden="true" />
            )}
            {schedule && !rightCollapsed ? (
              <aside
                aria-label="Today schedule"
                className="schedule-pane dual-pane"
                style={{ width: scheduleDualW }}
              >
                <div className="pane-inner">{schedule}</div>
              </aside>
            ) : (
              <div aria-hidden="true" />
            )}
          </>
        ) : hasRightSlot && !over ? (
          <aside
            aria-label={
              activeMode === "details" ? "Task details" : "Today schedule"
            }
            className="detail-pane right-slot"
            style={{ width: shown.pane }}
          >
            <div className="col-edge pane-edge ws-edge" {...edge("pane")} />
            {schedule && (
              <div className="right-slot-bar">
                <div className="right-slot-seg" role="tablist" aria-label="Right panel mode">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeMode === "schedule"}
                    className={activeMode === "schedule" ? "active" : ""}
                    onClick={() => setRightTab("schedule")}
                  >
                    Schedule
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeMode === "details"}
                    className={activeMode === "details" ? "active" : ""}
                    disabled={!detail}
                    onClick={() => setRightTab("details")}
                  >
                    Details
                  </button>
                </div>
                <button
                  type="button"
                  className="icon-btn sm right-collapse-btn"
                  aria-label="Collapse right panel"
                  title="Collapse right panel (])"
                  onClick={() => setRightCollapsed(true)}
                >
                  <ChevronsRight size={15} />
                </button>
              </div>
            )}
            <div className="pane-inner">
              {activeMode === "details" ? detail : schedule}
            </div>
          </aside>
        ) : (
          !over && <div aria-hidden="true" />
        )}
      </div>

      {!over && rightCollapsed && Boolean(detail || schedule) && (
        <button
          type="button"
          className="icon-btn right-reopen-btn"
          aria-label="Open right panel"
          title="Open right panel (])"
          onClick={() => setRightCollapsed(false)}
        >
          <ChevronsLeft size={16} />
        </button>
      )}

      {detail && over && (
        <Overlay close={() => onCloseDetail?.()} width={shown.pane}>
          {detail}
        </Overlay>
      )}
      {syncNotice && (
        <div className="ws-sync-toast" role="status" aria-live="polite">
          {syncNotice}
        </div>
      )}
      {snackbar && <div className="snackbar-host ws-snackbar">{snackbar}</div>}
    </div>
  );
}
