import { useRef, useState, type CSSProperties } from "react";
import { Link } from "react-router";
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Sparkles,
  Upload,
  UserRound,
} from "lucide-react";
import { AgentSettingsView } from "./AgentSettingsView";
import { exportWorkspaceJSON, ImportError, parseImport } from "./importExport";
import { useWorkspace } from "./store";
import { ACCENT_PRESETS, type useWorkspaceTheme } from "./theme";

const schemes = [
  ["system", "System"],
  ["light", "Light"],
  ["dark", "Dark"],
] as const;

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
  const { board, mutate, loadExamplePlan } = useWorkspace();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [devOpen, setDevOpen] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();
  const file = useRef<HTMLInputElement>(null);
  const timezone = board.timezone || "UTC";
  const schemeIndex = schemes.findIndex(([id]) => id === theme.scheme);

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
    <>
      <header className="main-head narrow">
        <div className="head-left">
          <h1 className="main-title">Settings</h1>
        </div>
      </header>

      <div className="main-scroll">
        <section className="settings-page">
          <h2 className="group-title">
            <span>Appearance</span>
          </h2>
          <div className="group settings">
            <div className="row no-hover">
              <div className="row-inner" style={{ flexWrap: "wrap", gap: 12 }}>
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
          </div>

          <h2 className="group-title">
            <span>Timezone</span>
          </h2>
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
          </div>

          <h2 className="group-title">
            <span>Data &amp; starter plan</span>
          </h2>
          <div className="group settings">
            <button
              type="button"
              className="row"
              disabled={busy}
              onClick={() => void run(loadExamplePlan, 'Loaded "Ship v1.0".')}
            >
              <div className="row-inner">
                <Sparkles size={18} color="var(--primary)" />
                <span className="folder-main">
                  <span className="row-name">
                    Load &quot;Ship v1.0&quot; example plan
                  </span>
                  <span className="folder-sub">
                    Add a sample release folder with linked dependencies
                  </span>
                </span>
              </div>
            </button>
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
                    role={message.ok ? "status" : "alert"}
                    style={{
                      marginTop: 10,
                      fontSize: 13,
                      color: message.ok ? "var(--primary)" : "var(--error)",
                    }}
                  >
                    {message.text}
                  </p>
                )}
              </div>
            </div>
          </div>

          <h2 className="group-title">
            <span>Developer</span>
          </h2>
          <div className="group settings">
            <button
              type="button"
              className="row"
              aria-expanded={devOpen}
              onClick={() => setDevOpen((v) => !v)}
            >
              <div className="row-inner">
                <Bot size={18} color="var(--primary)" />
                <span className="folder-main">
                  <span className="row-name">Agent &amp; MCP</span>
                  <span className="folder-sub">
                    API tokens and MCP client setup for Claude, Cursor, and
                    Codex
                  </span>
                </span>
                {devOpen ? (
                  <ChevronDown size={16} className="chev" />
                ) : (
                  <ChevronRight size={16} className="chev" />
                )}
              </div>
            </button>
          </div>
          {devOpen && <AgentSettingsView embedded />}

          <h2 className="group-title">
            <span>Account</span>
          </h2>
          <div className="group settings">
            <Link className="row" to="/settings/account">
              <div className="row-inner">
                <UserRound size={18} color="var(--on-surface-variant)" />
                <span className="folder-main">
                  <span className="row-name">Account settings</span>
                  <span className="folder-sub">
                    Profile, password, sessions, and integrations
                  </span>
                </span>
                <ChevronRight size={16} className="chev" />
              </div>
            </Link>
          </div>
        </section>
      </div>
    </>
  );
}
