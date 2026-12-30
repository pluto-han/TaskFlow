import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Check, Copy as CopyIcon, KeyRound } from "lucide-react";
import { dagApi, type WorkspaceToken } from "../api/dag";
import { useAuth } from "../auth/AuthProvider";

const clients = {
  claude_desktop: "Claude Desktop",
  claude_code: "Claude Code",
  cursor: "Cursor",
  codex: "Codex",
};
type Client = keyof typeof clients;
const clientKeys = Object.keys(clients) as Client[];

function Copy({ text, label }: { text: string; label: string }) {
  const [result, setResult] = useState("");
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <button
        type="button"
        className="text-btn"
        disabled={!text}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setResult("Copied");
          } catch {
            setResult("Copy failed. Select and copy the text manually.");
          }
        }}
      >
        {result === "Copied" ? <Check size={14} /> : <CopyIcon size={14} />}
        {label}
      </button>
      {result && (
        <span
          role="status"
          style={{ fontSize: 12, color: "var(--on-surface-variant)" }}
        >
          {result}
        </span>
      )}
    </span>
  );
}

function snippet(config: Record<string, unknown>) {
  // Only display and copy configurations containing the public placeholder.
  const raw =
    typeof config.command === "string" && Object.keys(config).length === 1
      ? config.command
      : JSON.stringify(config, null, 2);
  const text = raw.replace(/tf_[A-Za-z0-9_-]*/g, "YOUR_TASKFLOW_TOKEN");
  return text.includes("YOUR_TASKFLOW_TOKEN") ? text : "";
}

export function AgentSettingsView({
  embedded = false,
}: {
  embedded?: boolean;
}) {
  const { authorize, storageMode } = useAuth();
  const isLocal = storageMode === "local";
  const [tokens, setTokens] = useState<WorkspaceToken[]>();
  const [config, setConfig] = useState<Awaited<
    ReturnType<typeof dagApi.mcpConfig>
  > | null>();
  const [client, setClient] = useState<Client>("claude_desktop");
  const [name, setName] = useState("");
  const [scope, setScope] = useState<WorkspaceToken["scope"]>("read");
  const [issued, setIssued] = useState<{ id: string; secret: string }>();
  const secret = issued?.secret;
  const [target, setTarget] = useState<WorkspaceToken>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (isLocal) return;
    let active = true;
    authorize(dagApi.tokens).then(
      ({ tokens }) => {
        if (active) setTokens(tokens);
      },
      () => {
        if (active) setError("Could not load tokens.");
      },
    );
    authorize(dagApi.mcpConfig).then(
      (data) => {
        if (active) setConfig(data);
      },
      () => {
        if (active) setConfig(null);
      },
    );
    return () => {
      active = false;
    };
  }, [authorize, isLocal]);

  if (isLocal) {
    return (
      <div className={embedded ? "group settings" : "ws-page"}>
        <div className="row no-hover">
          <div className="ws-settings-stack">
            <p className="row-name" style={{ margin: 0 }}>
              Agent &amp; MCP requires a TaskFlow server
            </p>
            <p className="folder-sub" style={{ margin: "6px 0 0" }}>
              You are running in Web Local-Only mode (IndexedDB). Connect a
              self-hosted or cloud TaskFlow server to issue API tokens and use
              MCP endpoints.
            </p>
          </div>
        </div>
      </div>
    );
  }

  async function create() {
    if (!name.trim() || busy || secret || !tokens) return;
    setError("");
    setBusy(true);
    try {
      const { secret, ...token } = await authorize((auth) =>
        dagApi.createToken(auth, { name: name.trim(), scope }),
      );
      setTokens([token, ...tokens]);
      setIssued({ id: token.id, secret });
      setName("");
    } catch {
      setError("Could not create token.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    if (!target || busy) return;
    dialog.current?.close();
    setBusy(true);
    setError("");
    try {
      await authorize((auth) => dagApi.revokeToken(auth, target.id));
      if (target.id === issued?.id) setIssued(undefined);
      setTokens((list) => list?.filter((t) => t.id !== target.id));
      setTarget(undefined);
    } catch {
      setError("Could not revoke token.");
    } finally {
      setBusy(false);
    }
  }

  const text = config?.[client] ? snippet(config[client]) : "";
  const activeTokens = tokens?.filter((t) => !t.revoked_at) ?? [];
  const clientIndex = clientKeys.indexOf(client);

  const body = (
    <>
      <h2 className="group-title">
        <span>API tokens</span>
      </h2>
      <div className="group settings">
        <div className="row no-hover">
          <form
            className="row-inner"
            style={{ flexWrap: "wrap", gap: 8 }}
            onSubmit={(e) => {
              e.preventDefault();
              void create();
            }}
          >
            <input
              className="ws-input"
              style={{ flex: "1 1 180px", height: 40 }}
              aria-label="Token name"
              placeholder="Token name (e.g. Claude Code)"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <select
              className="select"
              style={{ width: "auto", height: 40 }}
              aria-label="Scope"
              value={scope}
              onChange={(e) =>
                setScope(e.target.value === "write" ? "write" : "read")
              }
            >
              <option value="read">read</option>
              <option value="write">write</option>
            </select>
            <button
              type="submit"
              className="filled-btn"
              disabled={busy || !tokens || !name.trim() || !!secret}
            >
              Create token
            </button>
          </form>
        </div>
      </div>

      {error && (
        <p className="empty" style={{ color: "var(--error)" }} role="alert">
          {error}
        </p>
      )}

      {secret && (
        <section
          aria-label="New token"
          className="group"
          style={{ marginTop: 12, padding: 16 }}
        >
          <p
            style={{
              fontSize: 13,
              color: "var(--on-surface-variant)",
              marginBottom: 10,
            }}
          >
            Copy this token now. It won’t be shown again.
          </p>
          <div className="secret">
            <code>{secret}</code>
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "flex-end",
              gap: 8,
              marginTop: 10,
            }}
          >
            <Copy text={secret} label="Copy token" />
            <button
              type="button"
              className="tonal-btn"
              onClick={() => setIssued(undefined)}
            >
              Done
            </button>
          </div>
        </section>
      )}

      <ul
        className="group settings"
        style={{ marginTop: 12 }}
        aria-label="Active API tokens"
      >
        {activeTokens.map((t) => (
          <li className="row no-hover" key={t.id}>
            <div className="row-inner">
              <span className="token-ic" aria-hidden="true">
                <KeyRound size={15} />
              </span>
              <span className="folder-main">
                <span className="row-name">{t.name}</span>
              </span>
              <span className="pill ready">{t.scope}</span>
              <button
                type="button"
                className="text-btn danger-text"
                disabled={busy}
                onClick={() => {
                  setTarget(t);
                  dialog.current?.showModal();
                }}
              >
                Revoke
              </button>
            </div>
          </li>
        ))}
      </ul>

      <dialog
        className="ws-dialog"
        ref={dialog}
        aria-label="Revoke token"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <h2>Revoke token?</h2>
        <p>
          Revoke “{target?.name}”? Clients using this token will lose access.
        </p>
        <div className="dialog-actions">
          <button
            type="button"
            className="text-btn"
            autoFocus
            onClick={() => dialog.current?.close()}
          >
            Cancel
          </button>
          <button
            type="button"
            className="text-btn danger-text"
            onClick={() => void revoke()}
          >
            Revoke token
          </button>
        </div>
      </dialog>

      <h2 className="group-title">
        <span>MCP client setup</span>
      </h2>
      <div className="group" style={{ padding: 16 }}>
        <div
          role="tablist"
          aria-label="MCP client"
          className="seg"
          style={
            { "--n": clientKeys.length, "--i": clientIndex } as CSSProperties
          }
        >
          {clientKeys.map((key) => (
            <button
              type="button"
              role="tab"
              aria-selected={key === client}
              key={key}
              onClick={() => setClient(key)}
            >
              {clients[key]}
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          aria-label={clients[client]}
          style={{ marginTop: 14 }}
        >
          {text ? (
            <>
              <p
                style={{
                  fontSize: 13,
                  color: "var(--on-surface-variant)",
                  marginBottom: 10,
                }}
              >
                Replace YOUR_TASKFLOW_TOKEN in your client with your API token.
              </p>
              <div className="secret">
                <pre>{text}</pre>
              </div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  marginTop: 8,
                }}
              >
                <Copy key={client} text={text} label="Copy configuration" />
              </div>
            </>
          ) : config === undefined ? (
            <p style={{ fontSize: 14, color: "var(--on-surface-variant)" }}>
              Loading…
            </p>
          ) : (
            <p role="alert" style={{ fontSize: 14, color: "var(--error)" }}>
              Configuration unavailable.
            </p>
          )}
        </div>
      </div>
    </>
  );

  if (embedded) return body;

  return (
    <>
      <header className="main-head narrow">
        <div className="head-left">
          <h1 className="main-title">Agent &amp; MCP</h1>
        </div>
      </header>
      <div className="main-scroll">
        <div className="settings-page">{body}</div>
      </div>
    </>
  );
}
