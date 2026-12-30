import { useState, type FormEvent } from "react";
import {
  api,
  clearRemoteServerConfig,
  errorMessage,
  getRemoteServerConfig,
  normalizeServerOrigin,
  setRemoteServerConfig,
} from "../api/client";
import { dagApi } from "../api/dag";
import { useAuth } from "../auth/AuthProvider";
import { exportWorkspaceJSON, ImportError, parseTaskFlowImport } from "./importExport";
import { createIndexedDBDriver } from "./storage/indexeddb";
import { setStorageMode } from "./storage/mode";
import { useWorkspace } from "./store";
import "../styles/ws-external-sync.css";

export function StorageModePanel({
  onModeChanged,
}: {
  onModeChanged?: (next: "local" | "remote") => void;
}) {
  const { board, storageMode } = useWorkspace();
  const { logout } = useAuth();
  const isLocal = storageMode === "local";
  const remoteConfig = getRemoteServerConfig();

  const [connectOpen, setConnectOpen] = useState(false);
  const [switchLocalOpen, setSwitchLocalOpen] = useState(false);
  const [serverUrl, setServerUrl] = useState(remoteConfig?.origin ?? "");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [uploadLocal, setUploadLocal] = useState(true);
  const [keepLocalCopy, setKeepLocalCopy] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const hasLocalData =
    Object.keys(board.tasks).length > 0 ||
    Object.keys(board.folders).length > 0;

  async function handleConnectRemote(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const origin = normalizeServerOrigin(serverUrl);
      const auth = await api.tokenLogin(origin, {
        email: email.trim(),
        password,
      });
      setRemoteServerConfig({ origin, bearerToken: auth.token });

      if (uploadLocal && hasLocalData) {
        const remoteSnap = await dagApi.snapshot();
        try {
          const ops = parseTaskFlowImport(exportWorkspaceJSON(board), remoteSnap);
          await dagApi.mutate({ csrfToken: "" }, crypto.randomUUID(), ops);
        } catch (err) {
          if (!(err instanceof ImportError)) throw err;
        }
      }

      setStorageMode("remote");
      if (onModeChanged) {
        onModeChanged("remote");
      } else {
        window.location.reload();
      }
    } catch (err) {
      clearRemoteServerConfig();
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSwitchToLocal() {
    setError("");
    setBusy(true);
    try {
      if (keepLocalCopy) {
        const localDriver = createIndexedDBDriver();
        await localDriver.replaceBoard(board);
      }
      await logout().catch(() => undefined);
      clearRemoteServerConfig();
      setStorageMode("local");
      if (onModeChanged) {
        onModeChanged("local");
      } else {
        window.location.reload();
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ws-sync-card">
      <div className="ws-sync-card-head">
        <div>
          <h3 className="ws-sync-card-title">Storage &amp; Sync Mode</h3>
          <p className="ws-sync-card-sub">
            {isLocal
              ? "Currently using Web Local-Only storage in this browser."
              : remoteConfig
                ? `Connected to ${remoteConfig.origin}`
                : "Connected to this TaskFlow server."}
          </p>
        </div>
        <span className={`ws-sync-pill ${isLocal ? "" : "synced"}`}>
          {isLocal ? "Local-Only" : "Server Sync"}
        </span>
      </div>

      {isLocal ? (
        !connectOpen ? (
          <div className="ws-sync-actions">
            <button
              type="button"
              className="ws-sync-btn primary"
              onClick={() => setConnectOpen(true)}
            >
              Enable Cloud Sync
            </button>
          </div>
        ) : (
          <form
            className="ws-sync-stack"
            style={{ gap: 10 }}
            onSubmit={(e) => void handleConnectRemote(e)}
          >
            <div className="ws-sync-field">
              <label htmlFor="storage-server-url">Server URL</label>
              <input
                id="storage-server-url"
                type="url"
                required
                placeholder="https://tasks.example.com"
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
              />
            </div>
            <div className="ws-sync-form-grid">
              <div className="ws-sync-field">
                <label htmlFor="storage-email">Email</label>
                <input
                  id="storage-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="ws-sync-field">
                <label htmlFor="storage-password">Password</label>
                <input
                  id="storage-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            </div>
            {hasLocalData && (
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 12,
                  color: "var(--on-surface, #141517)",
                }}
              >
                <input
                  type="checkbox"
                  checked={uploadLocal}
                  onChange={(e) => setUploadLocal(e.target.checked)}
                />
                Upload and merge my current local tasks into this account
              </label>
            )}
            {error && (
              <p className="ws-alert error" role="alert" style={{ margin: 0 }}>
                {error}
              </p>
            )}
            <div className="ws-sync-actions">
              <button
                type="button"
                className="ws-sync-btn secondary"
                disabled={busy}
                onClick={() => {
                  setConnectOpen(false);
                  setError("");
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="ws-sync-btn primary"
                disabled={busy}
              >
                {busy ? "Connecting…" : "Sign in & Connect"}
              </button>
            </div>
          </form>
        )
      ) : !switchLocalOpen ? (
        <div className="ws-sync-actions">
          <button
            type="button"
            className="ws-sync-btn secondary"
            onClick={() => setSwitchLocalOpen(true)}
          >
            Switch to Local-Only mode
          </button>
        </div>
      ) : (
        <div className="ws-sync-stack" style={{ gap: 10 }}>
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              fontSize: 12,
              color: "var(--on-surface, #141517)",
            }}
          >
            <input
              type="checkbox"
              checked={keepLocalCopy}
              onChange={(e) => setKeepLocalCopy(e.target.checked)}
            />
            Keep a local copy of my current workspace in this browser
          </label>
          {error && (
            <p className="ws-alert error" role="alert" style={{ margin: 0 }}>
              {error}
            </p>
          )}
          <div className="ws-sync-actions">
            <button
              type="button"
              className="ws-sync-btn secondary"
              disabled={busy}
              onClick={() => {
                setSwitchLocalOpen(false);
                setError("");
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="ws-sync-btn primary"
              disabled={busy}
              onClick={() => void handleSwitchToLocal()}
            >
              {busy ? "Switching…" : "Confirm switch to Local-Only"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
