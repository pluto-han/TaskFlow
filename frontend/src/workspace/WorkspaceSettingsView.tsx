import { useRef, useState } from "react";
import { Link } from "react-router";
import { ACCENT_PRESETS, type useWorkspaceTheme } from "./theme";
import { useWorkspace } from "./store";
import { exportWorkspaceJSON, ImportError, parseImport } from "./importExport";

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
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();
  const file = useRef<HTMLInputElement>(null);
  const timezone = board.timezone || "UTC";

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
    <section className="ws-agent ws-settings">
      <h1 className="main-title">Settings</h1>
      <h2 className="group-title">Appearance</h2>
      <div role="radiogroup" aria-label="Color scheme" className="segment">
        {schemes.map(([id, label]) => (
          <button
            key={id}
            role="radio"
            aria-checked={theme.scheme === id}
            onClick={() => theme.setScheme(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        role="radiogroup"
        aria-label="Accent color"
        className="ws-line ws-wrap"
      >
        {ACCENT_PRESETS.map((p) => (
          <button
            key={p.id}
            role="radio"
            aria-checked={theme.accent === p.id}
            aria-label={p.label}
            title={p.label}
            className="ws-swatch"
            style={{ background: p.preview }}
            onClick={() => theme.setAccent(p.id)}
          />
        ))}
      </div>
      <h2 className="group-title">Timezone</h2>
      <label className="ws-line ws-wrap">
        <span>Dates and the Next view follow</span>
        <select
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
      <h2 className="group-title">Data &amp; starter plan</h2>
      <div className="ws-line ws-wrap">
        <button
          disabled={busy}
          onClick={() => void run(loadExamplePlan, 'Loaded "Ship v1.0".')}
        >
          Load "Ship v1.0" example plan
        </button>
        <button onClick={download}>Export workspace JSON</button>
      </div>
      <textarea
        aria-label="Import data"
        placeholder="Paste a Todoist CSV/JSON export or a TaskFlow JSON export"
        rows={4}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="ws-line ws-wrap">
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
        <button disabled={busy} onClick={() => file.current?.click()}>
          Import from file…
        </button>
        <button
          className="ws-primary"
          disabled={busy || !text.trim()}
          onClick={() => void runImport(text)}
        >
          Import from Todoist / JSON
        </button>
      </div>
      {message && <p role={message.ok ? "status" : "alert"}>{message.text}</p>}
      <h2 className="group-title">About</h2>
      <p>
        The calm DAG workspace adapts ideas from NextTodo, MIT License,
        Copyright (c) 2026 JunieXD.
      </p>
      <p>
        <Link to="/settings/account">Account settings</Link>
      </p>
    </section>
  );
}
