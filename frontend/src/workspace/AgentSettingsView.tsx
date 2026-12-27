import { useEffect, useRef, useState } from "react";
import { dagApi, type WorkspaceToken } from "../api/dag";
import { useAuth } from "../auth/AuthProvider";

const clients = {
  claude_desktop: "Claude Desktop",
  cursor: "Cursor",
  codex: "Codex",
};
type Client = keyof typeof clients;
function Copy({ text, label }: { text: string; label: string }) {
  const [result, setResult] = useState("");
  return (
    <>
      <button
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
        {label}
      </button>
      <span role="status">{result}</span>
    </>
  );
}
function snippet(config: Record<string, unknown>) {
  // Only display and copy configurations containing the public placeholder.
  const text = JSON.stringify(config, null, 2).replace(
    /tf_[A-Za-z0-9_-]*/g,
    "YOUR_TASKFLOW_TOKEN",
  );
  return text.includes("YOUR_TASKFLOW_TOKEN") ? text : "";
}
export function AgentSettingsView() {
  const { authorize } = useAuth();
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
  }, [authorize]);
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
  return (
    <section className="ws-agent">
      <h1 className="main-title">Agent &amp; MCP</h1>
      <h2 className="group-title">API tokens</h2>
      <form
        className="ws-line ws-wrap"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <input
          aria-label="Token name"
          placeholder="Token name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <select
          aria-label="Scope"
          value={scope}
          onChange={(e) =>
            setScope(e.target.value === "write" ? "write" : "read")
          }
        >
          <option>read</option>
          <option>write</option>
        </select>
        <button
          className="ws-primary"
          disabled={busy || !tokens || !name.trim() || !!secret}
        >
          Create token
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {secret && (
        <section aria-label="New token" className="ws-card">
          <p>Copy this token now. It won’t be shown again.</p>
          <code>{secret}</code>
          <Copy text={secret} label="Copy token" />
          <button onClick={() => setIssued(undefined)}>Done</button>
        </section>
      )}
      <ul className="ws-card">
        {tokens
          ?.filter((t) => !t.revoked_at)
          .map((t) => (
            <li className="ws-task ws-line ws-wrap" key={t.id}>
              <span>{t.name}</span>
              <span className="badge">{t.scope}</span>
              <button
                disabled={busy}
                onClick={() => {
                  setTarget(t);
                  dialog.current?.showModal();
                }}
              >
                Revoke
              </button>
            </li>
          ))}
      </ul>
      <dialog
        ref={dialog}
        aria-label="Revoke token"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <p>
          Revoke “{target?.name}”? Clients using this token will lose access.
        </p>
        <button onClick={() => dialog.current?.close()}>Cancel</button>
        <button onClick={() => void revoke()}>Revoke token</button>
      </dialog>
      <h2 className="group-title">MCP client setup</h2>
      <div role="tablist" aria-label="MCP client" className="segment">
        {(Object.keys(clients) as Client[]).map((key) => (
          <button
            role="tab"
            aria-selected={key === client}
            key={key}
            onClick={() => setClient(key)}
          >
            {clients[key]}
          </button>
        ))}
      </div>
      <div role="tabpanel" aria-label={clients[client]}>
        {text ? (
          <>
            <p>
              Replace YOUR_TASKFLOW_TOKEN in your client with your API token.
            </p>
            <pre>{text}</pre>
            <Copy key={client} text={text} label="Copy configuration" />
          </>
        ) : config === undefined ? (
          "Loading…"
        ) : (
          <p role="alert">Configuration unavailable.</p>
        )}
      </div>
    </section>
  );
}
