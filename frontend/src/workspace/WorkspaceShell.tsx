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
  Folder,
  PanelLeft,
  Settings,
  Sun,
} from "lucide-react";
import { useColumns, useWindowWidth } from "./columns";
import { useWorkspaceTheme } from "./theme";
import "../styles/ws-shell.css";
import "../styles/ws-lists.css";
import "../styles/ws-done.css";
import "../styles/ws-detail.css";
import "../styles/ws-dates.css";
import "../styles/ws-schedule.css";
import "../styles/ws-controls.css";
import "../styles/ws-sharing.css";
import { TASK_DRAG_MIME } from "./TaskRow";

const tabs = [
  ["Today", "/today", Sun],
  ["Calendar", "/calendar", Calendar],
  ["Folders", "/folders", Folder],
  ["Settings", "/workspace/settings", Settings],
] as const;

export type RightSlotMode = "schedule" | "details";

const SHELL_STATE_KEY = "tf-shell-state";

interface StoredShellState {
  treeCollapsed?: boolean;
  rightCollapsed?: boolean;
  rightTab?: RightSlotMode;
}

function readShellState(): StoredShellState {
  try {
    const raw = localStorage.getItem(SHELL_STATE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as StoredShellState;
    return {
      treeCollapsed:
        typeof parsed.treeCollapsed === "boolean"
          ? parsed.treeCollapsed
          : undefined,
      rightCollapsed:
        typeof parsed.rightCollapsed === "boolean"
          ? parsed.rightCollapsed
          : undefined,
      rightTab:
        parsed.rightTab === "schedule" || parsed.rightTab === "details"
          ? parsed.rightTab
          : undefined,
    };
  } catch {
    return {};
  }
}

function writeShellState(patch: StoredShellState) {
  try {
    const prev = readShellState();
    localStorage.setItem(SHELL_STATE_KEY, JSON.stringify({ ...prev, ...patch }));
  } catch {
    /* Ignore storage failures. */
  }
}

interface ShellProps {
  sidebar?: (collapse: () => void) => ReactNode;
  children:
    | ReactNode
    | ((theme: ReturnType<typeof useWorkspaceTheme>) => ReactNode);
  detail?: ReactNode;
  detailKey?: string;
  schedule?: ReactNode | ((days: 1 | 3) => ReactNode);
  scheduleHeaderActions?: ReactNode;
  listDensity?: "comfortable" | "compact";
  defaultRightPanel?: "schedule" | "collapsed";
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
  detailKey,
  schedule,
  scheduleHeaderActions,
  listDensity = "comfortable",
  defaultRightPanel = "schedule",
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
  const railWidth = 0;

  const [collapsed, setCollapsed] = useState(
    () => readShellState().treeCollapsed ?? false,
  );
  const [rightCollapsedOverride, setRightCollapsedOverride] = useState<
    boolean | undefined
  >(() => readShellState().rightCollapsed);
  const rightCollapsed =
    rightCollapsedOverride ?? defaultRightPanel === "collapsed";
  const [rightTab, setRightTab] = useState<RightSlotMode>(() => {
    const saved = readShellState().rightTab;
    if (saved) return saved;
    return detail ? "details" : "schedule";
  });
  const [drawer, setDrawer] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const currentDetailKey = detailKey ?? (detail ? "__detail__" : "");
  const prevDetailKey = useRef(currentDetailKey);
  useEffect(() => {
    if (currentDetailKey && currentDetailKey !== prevDetailKey.current) {
      setRightTab("details");
      setRightCollapsedOverride(false);
    } else if (!currentDetailKey && prevDetailKey.current) {
      setRightTab("schedule");
    }
    prevDetailKey.current = currentDetailKey;
  }, [currentDetailKey]);

  function toggleTree() {
    if (over) {
      setDrawer((d) => !d);
      return;
    }
    setCollapsed((prev) => {
      const next = !prev;
      writeShellState({ treeCollapsed: next });
      return next;
    });
  }

  function setRightCollapsedPref(next: boolean) {
    setRightCollapsedOverride(next);
    writeShellState({ rightCollapsed: next });
  }

  function setRightTabPref(next: RightSlotMode) {
    setRightTab(next);
    writeShellState({ rightTab: next });
  }

  const scheduleNode =
    typeof schedule === "function" ? schedule(ultrawide ? 3 : 1) : schedule;
  const open = Boolean(sidebar) && !mobile && !over && !collapsed;
  const hasRightSlot = Boolean(detail || scheduleNode) && !rightCollapsed;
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
      if (document.querySelector("dialog.ws-dialog[open]")) return;
      if ((mobile || over) && drawer) closeDrawer();
      else if (detail) onCloseDetail?.();
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [mobile, over, drawer, detail, onCloseDetail]);

  const content = typeof children === "function" ? children(theme) : children;

  if (mobile) {
    return (
      <div
        ref={rootRef}
        className="tf-ws phone"
        data-dragging={dragging}
        data-density={listDensity}
      >
        {sidebar && (
          <button
            type="button"
            className="icon-btn mobile-open ws-open"
            aria-label="Open sidebar"
            onClick={() => setDrawer(true)}
          >
            <PanelLeft size={20} />
          </button>
        )}
        <main className="main">{content}</main>
        <nav aria-label="Workspace tabs" className="tabbar">
          {tabs.map(([label, to, Icon]) =>
            to === "/folders" && sidebar ? (
              <button
                key={to}
                type="button"
                className={`tab${drawer ? " active" : ""}`}
                onClick={() => setDrawer(true)}
              >
                <span className="tab-ic">
                  <Icon size={20} />
                </span>
                <span className="tab-label">{label}</span>
              </button>
            ) : (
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
            ),
          )}
        </nav>
        {sidebar && drawer && (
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
    detail && (!scheduleNode || rightTab === "details") ? "details" : "schedule";
  const showDual =
    dualRight && !over && (Boolean(detail) || Boolean(scheduleNode));
  const detailDualW = width >= 2560 ? 440 : 380;
  const scheduleDualW = ultrawide ? 860 : width >= 2560 ? 440 : 380;

  const showRightReopen = !over && rightCollapsed && Boolean(detail || schedule);

  const colsClass = [
    "desk-cols",
    !open && "side-closed",
    (!hasRightSlot || over || showDual) && "pane-closed",
    showRightReopen && "right-reopen",
    showDual && "dual-right",
    over && "over",
    dragging && "resizing",
  ]
    .filter(Boolean)
    .join(" ");

  const colsStyle = {
    "--sidebar": `${ultrawide && open ? Math.max(shown.sidebar, 260) : shown.sidebar}px`,
    "--pane": `${shown.pane}px`,
    "--dual-detail-w": detail ? `${detailDualW}px` : "0px",
    "--dual-schedule-w": schedule && !rightCollapsed ? `${scheduleDualW}px` : "0px",
  } as CSSProperties;

  return (
    <div
      ref={rootRef}
      className="tf-ws desk"
      data-dragging={dragging}
      data-density={listDensity}
    >
      <div className={colsClass} style={colsStyle}>
        {!over && (
          sidebar && open ? (
            <aside
              className="sidebar"
              style={{
                width: ultrawide ? Math.max(shown.sidebar, 260) : shown.sidebar,
              }}
            >
              <div
                className="sb-inner"
                style={{
                  width: ultrawide
                    ? Math.max(shown.sidebar, 260)
                    : shown.sidebar,
                }}
              >
                {sidebar(() => {
                  setCollapsed(true);
                  writeShellState({ treeCollapsed: true });
                })}
              </div>
              <div className="col-edge sidebar-edge ws-edge" {...edge("sidebar")} />
            </aside>
          ) : (
            <div aria-hidden="true" />
          )
        )}
        <main className="main">
          {sidebar && (over || collapsed) && (
            <button
              type="button"
              className="icon-btn sm desk-open-sidebar"
              aria-label="Open sidebar"
              title="Open sidebar ([)"
              onClick={toggleTree}
            >
              <PanelLeft size={16} />
            </button>
          )}
          {content}
        </main>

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
            {scheduleNode && !rightCollapsed ? (
              <aside
                aria-label="Today schedule"
                className="schedule-pane dual-pane"
                style={{ width: scheduleDualW }}
              >
                <div className="right-slot-bar">
                  <span className="schedule-slot-title">
                    {ultrawide ? "3-Day Schedule" : "Schedule"}
                  </span>
                  <div className="right-slot-actions">
                    {scheduleHeaderActions}
                    <button
                      type="button"
                      className="icon-btn sm right-collapse-btn"
                      aria-label="Collapse right panel"
                      title="Collapse right panel (])"
                      onClick={() => setRightCollapsedPref(true)}
                    >
                      <ChevronsRight size={15} />
                    </button>
                  </div>
                </div>
                <div className="pane-inner">{scheduleNode}</div>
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
            className={`detail-pane right-slot mode-${activeMode}`}
            style={{ width: shown.pane }}
            onDragEnter={(e) => {
              if (
                scheduleNode &&
                activeMode === "details" &&
                e.dataTransfer.types.includes(TASK_DRAG_MIME)
              ) {
                setRightTab("schedule");
              }
            }}
          >
            <div className="col-edge pane-edge ws-edge" {...edge("pane")} />
            {scheduleNode && (
              <div className="right-slot-bar">
                <div className="right-slot-seg" role="tablist" aria-label="Right panel mode">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeMode === "schedule"}
                    className={activeMode === "schedule" ? "active" : ""}
                    onClick={() => setRightTabPref("schedule")}
                  >
                    Schedule
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeMode === "details"}
                    className={activeMode === "details" ? "active" : ""}
                    disabled={!detail}
                    onClick={() => setRightTabPref("details")}
                  >
                    Details
                  </button>
                </div>
                <div className="right-slot-actions">
                  {activeMode === "schedule" && scheduleHeaderActions}
                  <button
                    type="button"
                    className="icon-btn sm right-collapse-btn"
                    aria-label="Collapse right panel"
                    title="Collapse right panel (])"
                    onClick={() => setRightCollapsedPref(true)}
                  >
                    <ChevronsRight size={15} />
                  </button>
                </div>
              </div>
            )}
            <div className="pane-inner">
              {activeMode === "details" ? detail : scheduleNode}
            </div>
          </aside>
        ) : (
          !over && <div aria-hidden="true" />
        )}
      </div>

      {showRightReopen && (
        <button
          type="button"
          className="icon-btn right-reopen-btn"
          aria-label="Open right panel"
          title="Open right panel (])"
          onClick={() => setRightCollapsedPref(false)}
        >
          <ChevronsLeft size={16} />
        </button>
      )}

      {sidebar && over && drawer && (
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
