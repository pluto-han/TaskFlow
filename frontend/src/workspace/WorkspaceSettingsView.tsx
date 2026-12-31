import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useSearchParams } from "react-router";
import {
  Bell,
  CalendarDays,
  Check,
  Database,
  Download,
  Globe,
  Keyboard,
  Palette,
  ShieldCheck,
  Sparkles,
  Upload,
  UserRound,
} from "lucide-react";
import { BrandMark } from "../components/BrandMark";
import { AgentSettingsView } from "./AgentSettingsView";
import {
  ExternalSyncPanel,
  type ExternalSyncController,
} from "./ExternalSyncPanel";
import { StorageModePanel } from "./StorageModePanel";
import { resolveWorkspacePrefs, type WorkspacePrefs } from "./dag";
import { exportWorkspaceJSON, ImportError, parseImport } from "./importExport";
import { AccountSettingsTab } from "./settings/AccountSettingsTab";
import { AiSettingsTab } from "./settings/AiSettingsTab";
import { PluginsSettingsTab } from "./settings/PluginsSettingsTab";
import { SecuritySettingsTab } from "./settings/SecuritySettingsTab";
import { resolveTimezone } from "./shortSyntax";
import { useWorkspace } from "./store";
import { ACCENT_PRESETS, type useWorkspaceTheme } from "./theme";
import { formatDurationShort, formatMinuteOfDay } from "./timeGrid";

const WEEK_START_OPTIONS = [
  ["monday", "Monday"],
  ["sunday", "Sunday"],
] as const;

const TIME_FORMAT_OPTIONS = [
  ["24h", "24-hour"],
  ["12h", "12-hour"],
] as const;

const SNAP_OPTIONS = [
  [15, "15 min"],
  [30, "30 min"],
] as const;

const DEFAULT_DUR_OPTIONS = [15, 30, 45, 60, 90, 120] as const;

const SHORTCUT_GROUPS: Array<{
  title: string;
  items: Array<{ label: string; keys: string[] }>;
}> = [
  {
    title: "Navigation & Panels",
    items: [
      { label: "Open Command Palette", keys: ["⌘", "K"] },
      { label: "Open History (completed & activity)", keys: ["G", "H"] },
      { label: "Toggle project sidebar", keys: ["["] },
      { label: "Toggle right Schedule / Details panel", keys: ["]"] },
      { label: "Open keyboard shortcuts", keys: ["?"] },
      { label: "Close dialog or detail panel", keys: ["Esc"] },
    ],
  },
  {
    title: "Tasks & Views",
    items: [
      { label: "Focus Quick Add bar", keys: ["N"] },
      { label: "Move selection down / up", keys: ["J", "K"] },
      { label: "Open selected task details", keys: ["Enter"] },
      { label: "Complete selected task", keys: ["Space"] },
      { label: "Switch Folder view: List / Split / Graph", keys: ["L", "S", "G"] },
      { label: "Undo last workspace action", keys: ["⌘", "Z"] },
    ],
  },
  {
    title: "Schedule & Timeboxing",
    items: [
      { label: "Fine 5-minute snap while dragging or resizing", keys: ["Alt", "Drag"] },
    ],
  },
];

const schemes = [
  ["system", "System"],
  ["light", "Light"],
  ["dark", "Dark"],
] as const;

const DENSITY_OPTIONS = [
  ["compact", "Compact (42px)"],
  ["comfortable", "Comfortable (48px)"],
] as const;

const RIGHT_PANEL_OPTIONS = [
  ["schedule", "Schedule Open"],
  ["collapsed", "Collapsed"],
] as const;

type SettingsTabId =
  | "appearance"
  | "datetime"
  | "calendar"
  | "shortcuts"
  | "data"
  | "notifications"
  | "ai"
  | "profile"
  | "security"
  | "developer";

interface TabDef {
  id: SettingsTabId;
  label: string;
  description: string;
  icon: typeof Palette;
}

const NAV_GROUPS: Array<{ label: string; tabs: TabDef[] }> = [
  {
    label: "Workspace",
    tabs: [
      {
        id: "appearance",
        label: "Appearance",
        description: "Color mode, surface tone, list density, and default panels",
        icon: Palette,
      },
      {
        id: "datetime",
        label: "Date & Timezone",
        description: "Timezone, week start, time format, and daily working hours",
        icon: Globe,
      },
      {
        id: "calendar",
        label: "Calendar",
        description: "Local timeboxing snap interval and default block duration",
        icon: CalendarDays,
      },
      {
        id: "shortcuts",
        label: "Shortcuts",
        description: "Keyboard shortcuts active across your workspace",
        icon: Keyboard,
      },
    ],
  },
  {
    label: "Data & Integrations",
    tabs: [
      {
        id: "data",
        label: "Import & Export",
        description: "Export or import folders, tasks, and dependencies",
        icon: Database,
      },
      {
        id: "notifications",
        label: "Notifications",
        description: "Discord, Telegram, and reminder rules",
        icon: Bell,
      },
      {
        id: "ai",
        label: "AI & Models",
        description: "Model provider, API key, and AI Organize defaults",
        icon: Sparkles,
      },
    ],
  },
  {
    label: "Account",
    tabs: [
      {
        id: "profile",
        label: "Profile",
        description: "Email verification, profile details, and sign out",
        icon: UserRound,
      },
      {
        id: "security",
        label: "Security",
        description: "Password changes and active browser or API sessions",
        icon: ShieldCheck,
      },
    ],
  },
];

const ALL_TABS = NAV_GROUPS.flatMap((group) => group.tabs);

const TAB_ALIASES: Record<string, SettingsTabId> = {
  appearance: "appearance",
  datetime: "datetime",
  timezone: "datetime",
  calendar: "calendar",
  shortcuts: "shortcuts",
  data: "data",
  notifications: "notifications",
  plugins: "notifications",
  integrations: "notifications",
  discord: "notifications",
  ai: "ai",
  models: "ai",
  developer: "developer",
  agent: "developer",
  mcp: "developer",
  profile: "profile",
  account: "profile",
  security: "security",
  sessions: "security",
};

function resolveTab(raw: string | null): SettingsTabId {
  if (!raw) return "appearance";
  return TAB_ALIASES[raw.toLowerCase()] ?? "appearance";
}

function zones(current: string) {
  let list: string[] = [];
  try {
    list = Intl.supportedValuesOf("timeZone");
  } catch {
    /* Older engines: offer the current and device zones only. */
  }
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return [...new Set(["UTC", current, device, ...list])].filter(Boolean).sort();
}

export function WorkspaceSettingsView({
  theme,
  externalSync,
}: {
  theme: ReturnType<typeof useWorkspaceTheme>;
  externalSync?: ExternalSyncController;
}) {
  const { board, mutate, storageMode } = useWorkspace();
  const isLocal = storageMode === "local";
  const [params, setParams] = useSearchParams();
  const activeTab = resolveTab(params.get("tab"));
  const activeMeta = ALL_TABS.find((t) => t.id === activeTab) ?? ALL_TABS[0];
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();
  const file = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const timezone = resolveTimezone(board.timezone);
  const prefs = resolveWorkspacePrefs(board.prefs);
  const schemeIndex = schemes.findIndex(([id]) => id === theme.scheme);
  const densityIndex = DENSITY_OPTIONS.findIndex(
    ([id]) => id === prefs.list_density,
  );
  const rightPanelIndex = RIGHT_PANEL_OPTIONS.findIndex(
    ([id]) => id === prefs.right_panel_default,
  );

  function savePrefs(patch: Partial<WorkspacePrefs>, label: string) {
    const next: WorkspacePrefs = { ...prefs, ...patch };
    return run(
      () => mutate([{ type: "set_prefs", prefs: next }], label),
      `${label}.`,
    );
  }

  useEffect(() => {
    if (panelRef.current) panelRef.current.scrollTop = 0;
  }, [activeTab]);

  function selectTab(id: SettingsTabId) {
    setMessage(undefined);
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (id === "appearance") next.delete("tab");
      else next.set("tab", id);
      return next;
    });
  }

  async function run(job: () => Promise<boolean>, success: string) {
    setBusy(true);
    setMessage(undefined);
    const ok = await job();
    setBusy(false);
    setMessage({ ok, text: ok ? success : "Could not update the workspace." });
    return ok;
  }

  async function runImport(raw: string) {
    let ops;
    try {
      ops = parseImport(raw, board);
    } catch (err) {
      setMessage({
        ok: false,
        text:
          err instanceof ImportError
            ? err.message
            : "Could not read the import.",
      });
      return;
    }
    const count = ops.filter((op) => op.type === "create_task").length;
    const label = `Imported ${count} task${count === 1 ? "" : "s"}`;
    if (await run(() => mutate(ops, label), label + ".")) setText("");
  }

  function download() {
    const blob = new Blob([exportWorkspaceJSON(board)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `taskflow-workspace-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="ws-settings-shell">
      <aside className="ws-settings-nav">
        <div className="ws-settings-nav-head">
          <Link
            to="/today"
            className="ws-settings-brand"
            title="Back to workspace"
          >
            <BrandMark size={26} />
            <h1 className="ws-settings-nav-title">Settings</h1>
          </Link>
        </div>
        <nav className="ws-settings-nav-list" aria-label="Settings sections">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} style={{ display: "contents" }}>
              <span className="ws-settings-group-label" aria-hidden="true">
                {group.label}
              </span>
              {group.tabs.map((tab) => {
                const Icon = tab.icon;
                const active = tab.id === activeTab;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    className="ws-settings-tab"
                    aria-current={active ? "page" : undefined}
                    onClick={() => selectTab(tab.id)}
                  >
                    <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>

      <div className="ws-settings-main">
        <div className="ws-settings-topbar">
          <h2 id="ws-settings-panel-title" className="ws-settings-topbar-title">
            {activeMeta.label}
          </h2>
        </div>
        <div ref={panelRef} className="ws-settings-panel">
          <section
            className="ws-settings-body"
            aria-labelledby="ws-settings-panel-title"
          >
          {activeTab !== "appearance" && (
            <header className="ws-settings-panel-head">
              <p className="ws-settings-panel-desc">{activeMeta.description}</p>
            </header>
          )}

          {activeTab === "appearance" && (
            <div className="group settings">
              <div className="row no-hover">
                <div
                  className="row-inner"
                  style={{ flexWrap: "wrap", gap: 12 }}
                >
                  <span className="folder-main">
                    <span className="row-name">Color Mode</span>
                    <span className="folder-sub">
                      Follow system appearance or lock to Light / Dark mode
                    </span>
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Color scheme"
                    className="seg"
                    style={
                      {
                        "--n": 3,
                        "--i": Math.max(0, schemeIndex),
                        marginLeft: "auto",
                        minWidth: 210,
                      } as CSSProperties
                    }
                  >
                    {schemes.map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={theme.scheme === id}
                        onClick={() => theme.setScheme(id)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="row no-hover">
                <div style={{ padding: "8px 4px 10px" }}>
                  <div
                    style={{
                      padding: "4px 12px 2px",
                      fontSize: 13.5,
                      fontWeight: 500,
                      color: "var(--text-primary)",
                    }}
                  >
                    Workspace Tone
                  </div>
                  <div
                    role="radiogroup"
                    aria-label="Workspace tone"
                    className="tone-grid"
                  >
                    {ACCENT_PRESETS.map((p) => {
                      const checked = theme.accent === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          role="radio"
                          aria-checked={checked}
                          aria-label={p.label}
                          className="tone-card"
                          style={
                            {
                              "--swatch-bg": p.surfacePreview,
                              "--swatch-accent": p.preview,
                              "--swatch-dark-bg": p.darkSurfacePreview,
                              "--swatch-dark-accent": p.darkPreview,
                            } as CSSProperties
                          }
                          onClick={() => theme.setAccent(p.id)}
                        >
                          <span className="tone-swatch" aria-hidden="true" />
                          <span className="tone-meta">
                            <span className="tone-name">{p.label}</span>
                            <span className="tone-desc">{p.description}</span>
                          </span>
                          {checked && (
                            <Check
                              size={16}
                              strokeWidth={2}
                              className="tone-check"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
              <div className="row no-hover">
                <div
                  className="row-inner"
                  style={{ flexWrap: "wrap", gap: 12 }}
                >
                  <span className="folder-main">
                    <span className="row-name">List Information Density</span>
                    <span className="folder-sub">
                      Adjust desktop row height for Next &amp; Folder views
                    </span>
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="List density"
                    className="seg"
                    style={
                      {
                        "--n": 2,
                        "--i": Math.max(0, densityIndex),
                        marginLeft: "auto",
                        minWidth: 196,
                      } as CSSProperties
                    }
                  >
                    {DENSITY_OPTIONS.map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        disabled={busy}
                        aria-checked={prefs.list_density === id}
                        onClick={() =>
                          void savePrefs(
                            { list_density: id },
                            `List density set to ${label}`,
                          )
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="row no-hover">
                <div
                  className="row-inner"
                  style={{ flexWrap: "wrap", gap: 12 }}
                >
                  <span className="folder-main">
                    <span className="row-name">Right Panel Default (1440px)</span>
                    <span className="folder-sub">
                      Show daily Schedule automatically when opening Next
                    </span>
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Default right panel"
                    className="seg"
                    style={
                      {
                        "--n": 2,
                        "--i": Math.max(0, rightPanelIndex),
                        marginLeft: "auto",
                        minWidth: 196,
                      } as CSSProperties
                    }
                  >
                    {RIGHT_PANEL_OPTIONS.map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        disabled={busy}
                        aria-checked={prefs.right_panel_default === id}
                        onClick={() =>
                          void savePrefs(
                            { right_panel_default: id },
                            `Default right panel set to ${label}`,
                          )
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === "datetime" && (
            <div className="group settings">
              <div className="row no-hover">
                <label
                  className="row-inner"
                  style={{ flexWrap: "wrap", gap: 12, cursor: "pointer" }}
                >
                  <span className="folder-main">
                    <span className="row-name">Workspace timezone</span>
                    <span className="folder-sub">
                      Dates and the Next view follow this timezone
                    </span>
                  </span>
                  <select
                    className="select"
                    style={{ width: "auto", maxWidth: 230, height: 38 }}
                    aria-label="Timezone"
                    value={timezone}
                    disabled={busy}
                    onChange={(e) => {
                      const zone = e.target.value;
                      void run(
                        () =>
                          mutate(
                            [{ type: "set_timezone", timezone: zone }],
                            `Timezone set to ${zone}`,
                          ),
                        `Timezone set to ${zone}.`,
                      );
                    }}
                  >
                    {zones(timezone).map((z) => (
                      <option key={z}>{z}</option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="row no-hover">
                <div
                  className="row-inner"
                  style={{ flexWrap: "wrap", gap: 12 }}
                >
                  <span className="folder-main">
                    <span className="row-name">Week starts on</span>
                    <span className="folder-sub">
                      First column of monthly and mini-year calendars
                    </span>
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Week starts on"
                    className="seg"
                    style={
                      {
                        "--n": 2,
                        "--i": prefs.week_start === "sunday" ? 1 : 0,
                        marginLeft: "auto",
                        minWidth: 196,
                      } as CSSProperties
                    }
                  >
                    {WEEK_START_OPTIONS.map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        disabled={busy}
                        aria-checked={prefs.week_start === id}
                        onClick={() =>
                          void savePrefs(
                            { week_start: id },
                            `Week start set to ${label}`,
                          )
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="row no-hover">
                <div
                  className="row-inner"
                  style={{ flexWrap: "wrap", gap: 12 }}
                >
                  <span className="folder-main">
                    <span className="row-name">Time format</span>
                    <span className="folder-sub">
                      Clock labels across Next time spine and Schedule grid
                    </span>
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Time format"
                    className="seg"
                    style={
                      {
                        "--n": 2,
                        "--i": prefs.time_format === "12h" ? 1 : 0,
                        marginLeft: "auto",
                        minWidth: 196,
                      } as CSSProperties
                    }
                  >
                    {TIME_FORMAT_OPTIONS.map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        disabled={busy}
                        aria-checked={prefs.time_format === id}
                        onClick={() =>
                          void savePrefs(
                            { time_format: id },
                            `Time format set to ${label}`,
                          )
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="row no-hover">
                <div
                  className="row-inner"
                  style={{ flexWrap: "wrap", gap: 12 }}
                >
                  <span className="folder-main">
                    <span className="row-name">Working hours</span>
                    <span className="folder-sub">
                      Start hour of Schedule grid and Free time window in Daily
                      summary
                    </span>
                  </span>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      marginLeft: "auto",
                    }}
                  >
                    <select
                      className="select"
                      style={{ width: "auto", height: 36 }}
                      aria-label="Working hours start"
                      value={prefs.work_start_min}
                      disabled={busy}
                      onChange={(e) => {
                        const startMin = Number(e.target.value);
                        const endMin = Math.max(
                          prefs.work_end_min,
                          Math.min(1440, startMin + 60),
                        );
                        void savePrefs(
                          { work_start_min: startMin, work_end_min: endMin },
                          `Working hours updated to ${formatMinuteOfDay(startMin)}–${formatMinuteOfDay(endMin === 1440 ? 1439 : endMin)}`,
                        );
                      }}
                    >
                      {Array.from({ length: 23 }, (_, h) => h * 60).map((m) => (
                        <option key={m} value={m}>
                          {formatMinuteOfDay(m, prefs.time_format === "12h")}
                        </option>
                      ))}
                    </select>
                    <span style={{ color: "var(--text-muted)" }}>–</span>
                    <select
                      className="select"
                      style={{ width: "auto", height: 36 }}
                      aria-label="Working hours end"
                      value={prefs.work_end_min}
                      disabled={busy}
                      onChange={(e) => {
                        const endMin = Number(e.target.value);
                        if (endMin <= prefs.work_start_min) return;
                        void savePrefs(
                          { work_end_min: endMin },
                          `Working hours updated to ${formatMinuteOfDay(prefs.work_start_min)}–${endMin === 1440 ? "24:00" : formatMinuteOfDay(endMin)}`,
                        );
                      }}
                    >
                      {Array.from({ length: 24 }, (_, i) => (i + 1) * 60)
                        .filter((m) => m > prefs.work_start_min)
                        .map((m) => (
                          <option key={m} value={m}>
                            {m === 1440
                              ? "24:00"
                              : formatMinuteOfDay(
                                  m,
                                  prefs.time_format === "12h",
                                )}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>
              </div>
              {message && (
                <div className="row no-hover">
                  <div className="ws-settings-stack">
                    <p
                      className={`ws-alert ${message.ok ? "ok" : "error"}`}
                      role={message.ok ? "status" : "alert"}
                      style={{ margin: 0 }}
                    >
                      {message.text}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === "calendar" && (
            <div className="group settings">
              <div className="row no-hover">
                <div
                  className="row-inner"
                  style={{ flexWrap: "wrap", gap: 12 }}
                >
                  <span className="folder-main">
                    <span className="row-name">Drag snap interval</span>
                    <span className="folder-sub">
                      Default grid increment when dragging or resizing blocks
                      (hold Alt for 5m)
                    </span>
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Drag snap interval"
                    className="seg"
                    style={
                      {
                        "--n": 2,
                        "--i": prefs.snap_minutes === 30 ? 1 : 0,
                        marginLeft: "auto",
                        minWidth: 196,
                      } as CSSProperties
                    }
                  >
                    {SNAP_OPTIONS.map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        role="radio"
                        disabled={busy}
                        aria-checked={prefs.snap_minutes === val}
                        onClick={() =>
                          void savePrefs(
                            { snap_minutes: val },
                            `Drag snap set to ${label}`,
                          )
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="row no-hover">
                <label
                  className="row-inner"
                  style={{ flexWrap: "wrap", gap: 12, cursor: "pointer" }}
                >
                  <span className="folder-main">
                    <span className="row-name">Default scheduled duration</span>
                    <span className="folder-sub">
                      Duration assigned when dragging an unestimated task onto
                      the timeline
                    </span>
                  </span>
                  <select
                    className="select"
                    style={{ width: "auto", height: 36, marginLeft: "auto" }}
                    aria-label="Default scheduled duration"
                    value={prefs.default_duration_min}
                    disabled={busy}
                    onChange={(e) => {
                      const mins = Number(e.target.value);
                      void savePrefs(
                        { default_duration_min: mins },
                        `Default duration set to ${formatDurationShort(mins)}`,
                      );
                    }}
                  >
                    {DEFAULT_DUR_OPTIONS.map((m) => (
                      <option key={m} value={m}>
                        {formatDurationShort(m)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {message && (
                <div className="row no-hover">
                  <div className="ws-settings-stack">
                    <p
                      className={`ws-alert ${message.ok ? "ok" : "error"}`}
                      role={message.ok ? "status" : "alert"}
                      style={{ margin: 0 }}
                    >
                      {message.text}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === "shortcuts" && (
            <div className="ws-shortcut-groups">
              {SHORTCUT_GROUPS.map((group) => (
                <div key={group.title} className="group settings">
                  <div className="ws-shortcut-group-title">{group.title}</div>
                  {group.items.map((item) => (
                    <div key={item.label} className="row no-hover">
                      <div className="row-inner ws-shortcut-row">
                        <span className="row-name">{item.label}</span>
                        <span className="ws-shortcut-keys">
                          {item.keys.map((k) => (
                            <kbd key={k} className="ws-kbd">
                              {k}
                            </kbd>
                          ))}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}

          {activeTab === "data" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {isLocal && <ExternalSyncPanel controller={externalSync} />}
              <StorageModePanel />
              <div className="group settings">
                <button type="button" className="row" onClick={download}>
                <div className="row-inner">
                  <Download size={18} color="var(--on-surface-variant)" />
                  <span className="folder-main">
                    <span className="row-name">Export workspace JSON</span>
                    <span className="folder-sub">
                      Download all folders, tasks, and dependencies
                    </span>
                  </span>
                </div>
              </button>
              <div className="row no-hover">
                <div style={{ padding: "12px 16px 14px" }}>
                  <textarea
                    className="ws-textarea"
                    aria-label="Import data"
                    placeholder="Paste a Todoist CSV/JSON export or a TaskFlow JSON export"
                    rows={4}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                  />
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      alignItems: "center",
                      gap: 8,
                      marginTop: 10,
                    }}
                  >
                    <input
                      ref={file}
                      type="file"
                      accept=".csv,.json,text/csv,application/json"
                      aria-label="Import file"
                      hidden
                      onChange={async (e) => {
                        const picked = e.target.files?.[0];
                        e.target.value = "";
                        if (picked) await runImport(await picked.text());
                      }}
                    />
                    <button
                      type="button"
                      className="tonal-btn"
                      disabled={busy}
                      onClick={() => file.current?.click()}
                    >
                      <Upload size={15} />
                      Import from file…
                    </button>
                    <button
                      type="button"
                      className="filled-btn"
                      disabled={busy || !text.trim()}
                      onClick={() => void runImport(text)}
                    >
                      Import from Todoist / JSON
                    </button>
                  </div>
                  {message && (
                    <p
                      className={`ws-alert ${message.ok ? "ok" : "error"}`}
                      role={message.ok ? "status" : "alert"}
                      style={{ marginTop: 10, marginBottom: 0 }}
                    >
                      {message.text}
                    </p>
                  )}
                </div>
              </div>
              </div>
            </div>
          )}

          {activeTab === "notifications" &&
            (isLocal ? (
              <div className="group settings">
                <div className="row no-hover">
                  <div className="ws-settings-stack">
                    <p className="row-name" style={{ margin: 0 }}>
                      Notifications require a TaskFlow server
                    </p>
                    <p className="folder-sub" style={{ margin: "6px 0 12px" }}>
                      You are in Local-Only mode. Sign in to a TaskFlow server
                      to configure Discord and Telegram reminders.
                    </p>
                    <div className="ws-row-actions">
                      <button
                        type="button"
                        className="filled-btn"
                        onClick={() => selectTab("data")}
                      >
                        Connect server
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <PluginsSettingsTab />
            ))}
          {activeTab === "ai" &&
            (isLocal ? (
              <div className="group settings">
                <div className="row no-hover">
                  <div className="ws-settings-stack">
                    <p className="row-name" style={{ margin: 0 }}>
                      AI &amp; Models requires a TaskFlow server
                    </p>
                    <p className="folder-sub" style={{ margin: "6px 0 12px" }}>
                      You are in Local-Only mode. Connect a TaskFlow server to
                      configure AI models and use AI Organize.
                    </p>
                    <div className="ws-row-actions">
                      <button
                        type="button"
                        className="filled-btn"
                        onClick={() => selectTab("data")}
                      >
                        Connect server
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <AiSettingsTab />
            ))}
          {activeTab === "developer" && <AgentSettingsView embedded />}
          {activeTab === "profile" &&
            (isLocal ? (
              <div className="group settings">
                <div className="row no-hover">
                  <div className="ws-settings-stack">
                    <p className="row-name" style={{ margin: 0 }}>
                      No account required in Local-Only mode
                    </p>
                    <p className="folder-sub" style={{ margin: "6px 0 0" }}>
                      Your workspace is stored directly in this browser without
                      signing in.
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <AccountSettingsTab />
            ))}
          {activeTab === "security" &&
            (isLocal ? (
              <div className="group settings">
                <div className="row no-hover">
                  <div className="ws-settings-stack">
                    <p className="row-name" style={{ margin: 0 }}>
                      Password &amp; sessions require a TaskFlow server
                    </p>
                    <p className="folder-sub" style={{ margin: "6px 0 0" }}>
                      Local-Only mode has no remote account sessions to manage.
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <SecuritySettingsTab />
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
