import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useSearchParams } from "react-router";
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
  Upload,
  UserRound,
} from "lucide-react";
import { AgentSettingsView } from "./AgentSettingsView";
import { resolveWorkspacePrefs, type WorkspacePrefs } from "./dag";
import { exportWorkspaceJSON, ImportError, parseImport } from "./importExport";
import { AccountSettingsTab } from "./settings/AccountSettingsTab";
import { PluginsSettingsTab } from "./settings/PluginsSettingsTab";
import { SecuritySettingsTab } from "./settings/SecuritySettingsTab";
import { useWorkspace } from "./store";
import { ACCENT_PRESETS, type useWorkspaceTheme } from "./theme";

const schemes = [
  ["system", "System"],
  ["light", "Light"],
  ["dark", "Dark"],
] as const;

const DENSITY_OPTIONS = [
  ["comfortable", "Comfortable"],
  ["compact", "Compact"],
] as const;

const RIGHT_PANEL_OPTIONS = [
  ["schedule", "Schedule"],
  ["collapsed", "Collapsed"],
] as const;

type SettingsTabId =
  | "appearance"
  | "datetime"
  | "calendar"
  | "shortcuts"
  | "data"
  | "notifications"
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
        description: "Connect Discord reminders and view delivery logs",
        icon: Bell,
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
}: {
  theme: ReturnType<typeof useWorkspaceTheme>;
}) {
  const { board, mutate } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const activeTab = resolveTab(params.get("tab"));
  const activeMeta = ALL_TABS.find((t) => t.id === activeTab) ?? ALL_TABS[0];
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();
  const file = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const timezone = board.timezone || "UTC";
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
          <h1 className="ws-settings-nav-title">Settings</h1>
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
            <header className="ws-settings-panel-head">
              <p className="ws-settings-panel-desc">{activeMeta.description}</p>
            </header>

          {activeTab === "appearance" && (
            <div className="group settings">
              <div className="row no-hover">
                <div
                  className="row-inner"
                  style={{ flexWrap: "wrap", gap: 12 }}
                >
                  <span className="row-name">Theme</span>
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
                      fontSize: 13,
                      color: "var(--on-surface-variant)",
                    }}
                  >
                    Workspace tone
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
                    <span className="row-name">List density</span>
                    <span className="folder-sub">
                      Adjusts task row height across Next and Folders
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
                    <span className="row-name">Default right panel (1440px)</span>
                    <span className="folder-sub">
                      Initial state of the right Schedule slot on desktop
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

          {activeTab === "data" && (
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
          )}

          {activeTab === "notifications" && <PluginsSettingsTab />}
          {activeTab === "developer" && <AgentSettingsView embedded />}
          {activeTab === "profile" && <AccountSettingsTab />}
          {activeTab === "security" && <SecuritySettingsTab />}
          </section>
        </div>
      </div>
    </div>
  );
}
