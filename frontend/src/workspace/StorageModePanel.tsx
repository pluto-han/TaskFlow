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
import { generateUUID } from "../lib/uuid";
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
  const { login, logout, authorize } = useAuth();
  const isLocal = storageMode === "local";
  const remoteConfig = getRemoteServerConfig();
  const defaultServerUrl =
    remoteConfig?.origin ?? import.meta.env.VITE_DEFAULT_SERVER_URL ?? "";

  const [connectOpen, setConnectOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "register">("signin");
  const [customServerOpen, setCustomServerOpen] = useState(false);
  const [switchLocalOpen, setSwitchLocalOpen] = useState(false);
  const [serverUrl, setServerUrl] = useState(defaultServerUrl);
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
      const trimmedEmail = email.trim();
      const targetOrigin = (customServerOpen ? serverUrl : defaultServerUrl).trim();
      if (targetOrigin) {
        const origin = normalizeServerOrigin(targetOrigin);
        if (authMode === "register") {
          await api.remoteRegister(origin, {
            email: trimmedEmail,
            password,
          });
        }
        const auth = await api.tokenLogin(origin, {
          email: trimmedEmail,
          password,
        });
        setRemoteServerConfig({ origin, bearerToken: auth.token });
      } else {
        clearRemoteServerConfig();
        if (authMode === "register") {
          await api.register({ email: trimmedEmail, password });
        }
        await login({ email: trimmedEmail, password });
      }

      if (uploadLocal && hasLocalData) {
        const remoteSnap = await dagApi.snapshot();
        try {
          const ops = parseTaskFlowImport(exportWorkspaceJSON(board), remoteSnap);
          if (targetOrigin) {
            await dagApi.mutate({ csrfToken: "" }, generateUUID(), ops);
          } else {
            await authorize((credentials) =>
              dagApi.mutate(credentials, generateUUID(), ops),
            );
          }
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
          <h3 className="ws-sync-card-title">Multi-device sync</h3>
          <p className="ws-sync-card-sub">
            {isLocal
              ? "Need to sync your tasks across multiple devices in real time? Sign in to a TaskFlow server."
              : remoteConfig
                ? `Signed in · Syncing with ${remoteConfig.origin}`
                : "Signed in · Syncing with this TaskFlow server."}
          </p>
        </div>
        {!isLocal && <span className="ws-sync-pill synced">Signed in</span>}
      </div>

      {isLocal ? (
        !connectOpen ? (
          <div className="ws-sync-actions">
            <button
              type="button"
              className="ws-sync-btn primary"
              onClick={() => setConnectOpen(true)}
            >
              Sign in to sync
            </button>
          </div>
        ) : (
          <form
            className="ws-sync-stack"
            style={{ gap: 10 }}
            onSubmit={(e) => void handleConnectRemote(e)}
          >
            <div className="ws-sync-seg" role="tablist" aria-label="Account mode">
              <button
                type="button"
                role="tab"
                aria-selected={authMode === "signin"}
                className={authMode === "signin" ? "active" : ""}
                onClick={() => {
                  setAuthMode("signin");
                  setError("");
                }}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authMode === "register"}
                className={authMode === "register" ? "active" : ""}
                onClick={() => {
                  setAuthMode("register");
                  setError("");
                }}
              >
                Create account
              </button>
            </div>
            <div className="ws-sync-form-grid">
              <div className="ws-sync-field">
                <label htmlFor="storage-email">Email</label>
                <input
                  id="storage-email"
                  type="email"
                  required
                  autoComplete="email"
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
                  minLength={authMode === "register" ? 8 : undefined}
                  autoComplete={
                    authMode === "register"
                      ? "new-password"
                      : "current-password"
                  }
                  placeholder={
                    authMode === "register" ? "At least 8 characters" : undefined
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            </div>
            {customServerOpen && (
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
            )}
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
            <div
              className="ws-sync-card-head"
              style={{ flexWrap: "wrap", gap: 8 }}
            >
              <button
                type="button"
                className="ws-sync-btn outline"
                onClick={() => setCustomServerOpen((v) => !v)}
              >
                {customServerOpen
                  ? "Hide self-hosted server"
                  : "Use a self-hosted server"}
              </button>
              <div className="ws-sync-actions">
                <button
                  type="button"
                  className="ws-sync-btn secondary"
                  disabled={busy}
                  onClick={() => {
                    setConnectOpen(false);
                    setAuthMode("signin");
                    setCustomServerOpen(false);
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
                  {busy
                    ? authMode === "register"
                      ? "Creating account…"
                      : "Signing in…"
                    : authMode === "register"
                      ? "Create account"
                      : "Sign in"}
                </button>
              </div>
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
            Sign out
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
            Keep a local copy of my tasks in this browser after signing out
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
              {busy ? "Signing out…" : "Confirm sign out"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
