import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Lock } from "lucide-react";
import {
  Navigate,
  useLocation,
  useMatch,
  useNavigate,
  useSearchParams,
} from "react-router";
import { useAuth } from "../auth/AuthProvider";
import { loginTarget } from "../auth/navigation";
import { AgentSettingsView } from "./AgentSettingsView";
import { AiOrganizeModal, AiUndoToast } from "./AiOrganizeModal";
import { CalendarView } from "./CalendarView";
import { CommandPalette } from "./CommandPalette";
import { DailyStatsPopover } from "./DailyStatsPopover";
import { resolveWorkspacePrefs } from "./dag";
import { DetailPane } from "./DetailPane";
import { DoneView } from "./DoneView";
import { ExternalSyncConflictDialog } from "./ExternalSyncConflictDialog";
import { FolderListView, type FolderViewMode } from "./FolderListView";
import { FolderSplitView } from "./FolderSplitView";
import { InboxView } from "./InboxView";
import {
  hasSeenLocalWelcome,
  LocalModeWelcomeDialog,
} from "./LocalModeWelcomeDialog";
import { NextView } from "./NextView";
import { QuickAddModal } from "./QuickAddModal";
import { SchedulePanel } from "./SchedulePanel";
import { plusDays, workspaceDate } from "./shortSyntax";
import { Sidebar } from "./Sidebar";
import { useWorkspace, WorkspaceProvider } from "./store";
import { TemplateGalleryDialog } from "./TemplateGalleryDialog";
import { TemplateSaveDialog } from "./TemplateSaveDialog";
import { UndoSnackbar } from "./UndoSnackbar";
import { useExternalSync } from "./useExternalSync";
import { WorkspaceSettingsView } from "./WorkspaceSettingsView";
import { WorkspaceShell } from "./WorkspaceShell";
import type { useWorkspaceTheme } from "./theme";

const GraphView = lazy(() => import("./GraphView"));

function typing(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}
// Shell-owned controls are driven through their accessible buttons so the
// shell stays the single owner of sidebar and drawer state.
const find = <T extends HTMLElement>(selector: string) =>
  document.querySelector<T>(`.tf-ws ${selector}`);

function Workspace() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const folder = useMatch("/folders/:folderId");
  const folderId = folder?.params.folderId ?? "";
  const inFolders = pathname === "/folders" || !!folder;
  const rawView = params.get("view");
  const mode: FolderViewMode =
    rawView === "graph" ? "graph" : rawView === "split" ? "split" : "list";
  const query = params.get("q") ?? "";
  const taskId = params.get("task") ?? "";
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [aiOrganizeOpen, setAiOrganizeOpen] = useState(false);
  const [aiToast, setAiToast] = useState<{ seq: number; count: number } | null>(
    null,
  );
  const [aiUndoing, setAiUndoing] = useState(false);
  const [saveTemplateFolderId, setSaveTemplateFolderId] = useState<
    string | null
  >(null);
  const [templateGalleryOpen, setTemplateGalleryOpen] = useState(false);
  const [workspaceConflictOpen, setWorkspaceConflictOpen] = useState(false);
  const externalSync = useExternalSync();
  const gChordAt = useRef(0);
  const {
    board,
    storageMode,
    undoToast,
    undo,
    refreshSnapshot,
    syncState,
    revokedFolders,
    clearRevokedFolder,
  } = useWorkspace();
  const [localWelcomeOpen, setLocalWelcomeOpen] = useState(
    () => storageMode === "local" && !hasSeenLocalWelcome(),
  );
  const today = workspaceDate(board.timezone);
  const activeFolderPath = (() => {
    if (!inFolders || !folderId || !board.folders[folderId]) return "";
    const segments: string[] = [];
    let cur: string | undefined = folderId;
    const seen = new Set<string>();
    while (cur && board.folders[cur] && !seen.has(cur)) {
      seen.add(cur);
      segments.unshift(board.folders[cur].name);
      cur = board.folders[cur].parent_id;
    }
    return segments.length > 0 ? `/${segments.join("/")}` : "";
  })();

  useEffect(() => {
    if (!aiToast) return;
    const timer = window.setTimeout(() => setAiToast(null), 10000);
    return () => window.clearTimeout(timer);
  }, [aiToast]);
  const syncNotice =
    syncState === "error"
      ? "Sync failed — retrying…"
      : syncState === "reconnecting"
        ? "Reconnecting to sync…"
        : "";

  function update(key: string, value: string) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  }
  const select = (id: string) => update("task", id);
  const setMode = (view: FolderViewMode) =>
    update("view", view === "list" ? "" : view);

  const keys = useRef({
    inFolders,
    setMode,
    undoToast,
    undo,
    update,
    navigate,
    paletteOpen,
  });
  useEffect(() => {
    keys.current = {
      inFolders,
      setMode,
      undoToast,
      undo,
      update,
      navigate,
      paletteOpen,
    };
  });
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const k = keys.current;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      const openDialog = document.querySelector("dialog[open]");
      if (mod && !e.altKey && key === "k") {
        if (openDialog && !k.paletteOpen) return;
        e.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if (e.key === "Escape") {
        return;
      }
      if (typing(e.target) || e.altKey || e.defaultPrevented) return;
      if (mod && key === "z" && !e.shiftKey) {
        if (!k.undoToast || openDialog) return;
        e.preventDefault();
        void k.undo(k.undoToast.seq);
        return;
      }
      if (e.key === "?" && !mod && !e.altKey && !openDialog) {
        e.preventDefault();
        k.navigate("/workspace/settings?tab=shortcuts");
        return;
      }
      // Single-key shortcuts never act behind an open dialog or sheet.
      if (mod || e.shiftKey || openDialog) return;
      if (key === "g" && !k.inFolders) {
        gChordAt.current = Date.now();
        return;
      }
      if (key === "h" && Date.now() - gChordAt.current < 800) {
        gChordAt.current = 0;
        e.preventDefault();
        k.navigate("/history");
        return;
      }
      gChordAt.current = 0;
      if (key === "n") {
        e.preventDefault();
        setQuickAddOpen(true);
      } else if ((key === "l" || key === "s" || key === "g") && k.inFolders) {
        k.setMode(key === "g" ? "graph" : key === "s" ? "split" : "list");
      } else if (e.key === "[" && window.innerWidth >= 768) {
        (
          find<HTMLButtonElement>('button[aria-label="Collapse sidebar"]') ??
          find<HTMLButtonElement>('button[aria-label="Open sidebar"]') ??
          find<HTMLButtonElement>(".ws-open")
        )?.click();
      } else if (e.key === "]" && window.innerWidth >= 1024) {
        (
          find<HTMLButtonElement>('button[aria-label="Collapse right panel"]') ??
          find<HTMLButtonElement>('button[aria-label="Open right panel"]')
        )?.click();
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  function view(theme: ReturnType<typeof useWorkspaceTheme>) {
    if (pathname === "/inbox")
      return (
        <InboxView
          selectedId={taskId}
          onSelect={select}
          onQuickAdd={() => setQuickAddOpen(true)}
        />
      );
    if (pathname === "/calendar")
      return <CalendarView selectedId={taskId} onSelect={select} />;
    if (pathname === "/history" || pathname === "/done")
      return <DoneView selectedId={taskId} onSelect={select} />;
    if (pathname === "/agent") return <AgentSettingsView />;
    if (pathname === "/workspace/settings")
      return (
        <WorkspaceSettingsView theme={theme} externalSync={externalSync} />
      );
    if (inFolders) {
      const revoked = folderId ? revokedFolders[folderId] : undefined;
      if (folderId && !board.folders[folderId] && revoked) {
        return (
          <section className="ws-revoked-view" aria-labelledby="revoked-heading">
            <span className="ws-revoked-icon" aria-hidden="true">
              <Lock size={20} />
            </span>
            <h1 id="revoked-heading">Folder unavailable</h1>
            <p>
              You no longer have access to “{revoked.folderName}”.
            </p>
            <button
              type="button"
              className="filled-btn"
              onClick={() => {
                clearRevokedFolder(folderId);
                navigate("/today", { replace: true });
              }}
            >
              Go to Today
            </button>
          </section>
        );
      }
      if (mode === "graph") {
        return (
          <Suspense fallback={<p className="empty" role="status">Loading graph…</p>}>
            <GraphView
              folderId={folderId}
              selectedId={taskId}
              onSelect={select}
              onViewChange={setMode}
              onQuickAdd={() => setQuickAddOpen(true)}
            />
          </Suspense>
        );
      }
      if (mode === "split") {
        return (
          <FolderSplitView
            folderId={folderId}
            selectedId={taskId}
            onSelect={select}
            onViewChange={setMode}
            onQuickAdd={() => setQuickAddOpen(true)}
          />
        );
      }
      return (
        <FolderListView
          folderId={folderId}
          selectedId={taskId}
          onSelect={select}
          onViewChange={setMode}
          onQuickAdd={() => setQuickAddOpen(true)}
        />
      );
    }
    return (
      <NextView
        title="Today"
        selectedId={taskId}
        onSelect={select}
        query={query}
        onQuickAdd={() => setQuickAddOpen(true)}
      />
    );
  }

  const showSidebar =
    pathname !== "/workspace/settings" && pathname !== "/agent";
  const showScheduleSlot =
    pathname === "/today" ||
    pathname === "/next" ||
    pathname === "/inbox" ||
    (inFolders && (mode === "list" || mode === "split"));
  const prefs = resolveWorkspacePrefs(board.prefs);

  return (
    <WorkspaceShell
      sidebar={
        showSidebar
          ? (collapse) => (
              <Sidebar
                onOpenCommandPalette={() => setPaletteOpen(true)}
                onCollapse={collapse}
                onSaveAsTemplate={(id) => setSaveTemplateFolderId(id)}
                onOpenTemplateGallery={() => setTemplateGalleryOpen(true)}
                selectedTaskId={taskId}
              />
            )
          : undefined
      }
      detailKey={taskId}
      detail={
        taskId ? (
          <DetailPane
            taskId={taskId}
            onClose={() => select("")}
            onSelect={select}
          />
        ) : undefined
      }
      schedule={
        showScheduleSlot
          ? (dayCount) =>
              inFolders && mode === "split" && dayCount < 3 ? null : (
                <SchedulePanel
                  days={
                    dayCount === 3
                      ? [today, plusDays(today, 1), plusDays(today, 2)]
                      : [today]
                  }
                  selectedId={taskId}
                  onSelect={select}
                  showColumnHeaders={dayCount === 3}
                />
              )
          : undefined
      }
      scheduleHeaderActions={
        showScheduleSlot ? <DailyStatsPopover date={today} /> : undefined
      }
      listDensity={prefs.list_density}
      defaultRightPanel={prefs.right_panel_default}
      onCloseDetail={() => select("")}
      syncNotice={syncNotice}
      snackbar={
        <UndoSnackbar
          suppressCycle={inFolders && (mode === "graph" || mode === "split")}
        />
      }
    >
      {(theme) => (
        <>
          {pathname !== "/workspace/settings" &&
            externalSync.state.status === "conflict" &&
            externalSync.state.conflict && (
              <div className="ws-sync-workspace-bar" role="alert">
                <span>Sync paused · Backup file has newer changes</span>
                <button
                  type="button"
                  className="ws-sync-btn primary"
                  onClick={() => setWorkspaceConflictOpen(true)}
                >
                  Resolve
                </button>
              </div>
            )}
          {view(theme)}
          {pathname !== "/workspace/settings" &&
            workspaceConflictOpen &&
            externalSync.state.conflict && (
              <ExternalSyncConflictDialog
                conflict={externalSync.state.conflict}
                onClose={() => setWorkspaceConflictOpen(false)}
                onResolve={async (decision) => {
                  await externalSync.resolveConflict(decision);
                  setWorkspaceConflictOpen(false);
                }}
              />
            )}
          {storageMode === "local" &&
            localWelcomeOpen &&
            pathname !== "/workspace/settings" && (
              <LocalModeWelcomeDialog
                onDismiss={() => setLocalWelcomeOpen(false)}
                onOpenSyncSettings={() => {
                  setLocalWelcomeOpen(false);
                  navigate("/workspace/settings?tab=data");
                }}
              />
            )}
          <QuickAddModal
            open={quickAddOpen}
            defaultFolderId={inFolders ? folderId : ""}
            defaultDate={
              pathname === "/today" || pathname === "/next" ? today : ""
            }
            onClose={() => setQuickAddOpen(false)}
            onOpenAiOrganize={() => {
              setQuickAddOpen(false);
              setAiOrganizeOpen(true);
            }}
          />
          <AiOrganizeModal
            open={aiOrganizeOpen}
            defaultFolderPath={activeFolderPath}
            onClose={() => setAiOrganizeOpen(false)}
            onOpenSettings={() => navigate("/workspace/settings?tab=ai")}
            onApplied={(res) => {
              setAiToast({ seq: res.seq, count: res.created_tasks });
              void refreshSnapshot();
            }}
          />
          {aiToast && (
            <AiUndoToast
              count={aiToast.count}
              undoing={aiUndoing}
              onDismiss={() => setAiToast(null)}
              onUndo={async () => {
                if (aiUndoing) return;
                setAiUndoing(true);
                try {
                  await undo(aiToast.seq);
                  setAiToast(null);
                } finally {
                  setAiUndoing(false);
                }
              }}
            />
          )}
          <TemplateSaveDialog
            folderId={saveTemplateFolderId}
            onClose={() => setSaveTemplateFolderId(null)}
          />
          <TemplateGalleryDialog
            open={templateGalleryOpen}
            onClose={() => setTemplateGalleryOpen(false)}
            onInstantiated={(newFolderId) =>
              navigate(`/folders/${newFolderId}?view=split`)
            }
          />
          <CommandPalette
            open={paletteOpen}
            onClose={() => setPaletteOpen(false)}
            onSelectTask={select}
            onOpenTemplateGallery={() => setTemplateGalleryOpen(true)}
            onToggleSidebar={() => {
              (
                find<HTMLButtonElement>('button[aria-label="Collapse sidebar"]') ??
                find<HTMLButtonElement>('button[aria-label="Open sidebar"]') ??
                find<HTMLButtonElement>(".ws-open")
              )?.click();
            }}
            onToggleRightPanel={() => {
              (
                find<HTMLButtonElement>('button[aria-label="Collapse right panel"]') ??
                find<HTMLButtonElement>('button[aria-label="Open right panel"]')
              )?.click();
            }}
            onNewFolder={() => {
              const btn = find<HTMLButtonElement>(
                'button[aria-label="New folder"]',
              );
              if (btn) {
                btn.click();
                return;
              }
              find<HTMLButtonElement>('button[aria-label="Open sidebar"]')?.click();
              requestAnimationFrame(() => {
                find<HTMLButtonElement>(
                  'button[aria-label="New folder"]',
                )?.click();
              });
            }}
            theme={theme}
          />
        </>
      )}
    </WorkspaceShell>
  );
}

export function CalmWorkspacePage() {
  const { user, storageMode } = useAuth();
  const { pathname, search } = useLocation();
  if (storageMode !== "local" && !user)
    return <Navigate to={loginTarget(pathname + search)} replace />;
  return (
    <WorkspaceProvider>
      <Workspace />
    </WorkspaceProvider>
  );
}
