import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { accountApi, type EmailStatus } from "../../api/account";
import { ApiError, errorMessage } from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";

const formatDate = (value: string) =>
  new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));

export function AccountSettingsTab() {
  const auth = useAuth();
  const { authorize } = auth;
  const [copyMessage, setCopyMessage] = useState("");
  const [status, setStatus] = useState<EmailStatus | null>(null);
  const [emailError, setEmailError] = useState("");
  const [sent, setSent] = useState<number | null>(null);
  const [cooling, setCooling] = useState(false);
  const [sending, setSending] = useState(false);
  const emailRequest = useRef<AbortController | null>(null);
  const actionRequest = useRef<AbortController | null>(null);
  const locked = useRef(false);

  const loadEmail = useCallback(async () => {
    emailRequest.current?.abort();
    const controller = new AbortController();
    emailRequest.current = controller;
    try {
      const value = await authorize((credentials) =>
        accountApi.status(credentials, controller.signal),
      );
      if (!controller.signal.aborted) {
        setStatus(value);
        setEmailError("");
      }
    } catch (err) {
      if (!controller.signal.aborted) setEmailError(errorMessage(err));
    }
  }, [authorize]);

  useEffect(() => {
    // Synchronize email verification without loading unrelated settings.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadEmail();
    return () => {
      emailRequest.current?.abort();
      actionRequest.current?.abort();
    };
  }, [loadEmail]);

  useEffect(() => {
    if (sent === null) return;
    const timer = window.setTimeout(
      () => setCooling(false),
      Math.max(0, 60_000 - (Date.now() - sent)),
    );
    return () => window.clearTimeout(timer);
  }, [sent]);

  async function send() {
    if (locked.current) return;
    locked.current = true;
    setSending(true);
    setEmailError("");
    const controller = new AbortController();
    actionRequest.current = controller;
    try {
      await authorize((credentials) =>
        accountApi.verify(credentials, controller.signal),
      );
      if (!controller.signal.aborted) {
        setSent(Date.now());
        setCooling(true);
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setEmailError(errorMessage(err));
        if (err instanceof ApiError && err.code === "EMAIL_DISABLED")
          setStatus((old) => (old ? { ...old, enabled: false } : old));
      }
    } finally {
      if (!controller.signal.aborted) {
        setSending(false);
        locked.current = false;
      }
    }
  }

  if (!auth.user) return null;
  const user = auth.user;
  const badgeLabel = status
    ? status.verified_at
      ? "Verified"
      : "Not verified"
    : "Checking…";

  return (
    <>
      {auth.error && (
        <p className="ws-alert error" role="alert">
          {auth.error}
        </p>
      )}

      <div className="group settings">
        <div className="row no-hover">
          <div className="ws-settings-stack">
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <span className="folder-main">
                <span className="row-name">Email address</span>
                <span className="folder-sub">{user.email}</span>
              </span>
              <span
                className={`pill ${status?.verified_at ? "ready" : "paused"}`}
              >
                {badgeLabel}
              </span>
            </div>

            {emailError && (
              <div className="ws-alert error" role="alert">
                <span>{emailError}</span>
                {!status && (
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => void loadEmail()}
                  >
                    Try again
                  </button>
                )}
              </div>
            )}

            {!status && !emailError && (
              <p className="ws-settings-hint" role="status">
                Checking email verification…
              </p>
            )}

            {status && !status.enabled && (
              <p className="ws-settings-hint">Email delivery unavailable</p>
            )}

            <div className="ws-row-actions">
              {status && !status.verified_at && status.enabled && (
                <button
                  type="button"
                  className="tonal-btn"
                  disabled={sending || cooling}
                  onClick={() => void send()}
                >
                  {sending
                    ? "Requesting…"
                    : cooling
                      ? "Email requested"
                      : sent !== null
                        ? "Resend verification email"
                        : "Send verification email"}
                </button>
              )}
              {status && (
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => void loadEmail()}
                >
                  Refresh email status
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="row no-hover">
          <div className="row-inner" style={{ flexWrap: "wrap", gap: 12 }}>
            <span className="row-name">Member since</span>
            <span
              className="mono"
              style={{
                marginLeft: "auto",
                fontSize: 13,
                color: "var(--on-surface-variant)",
              }}
            >
              {formatDate(user.created_at)}
            </span>
          </div>
        </div>

        <div className="row no-hover">
          <div className="ws-settings-stack">
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <span className="row-name">Account ID</span>
              <code className="ws-inline-code">{user.id}</code>
            </div>
            <div className="ws-row-actions">
              <button
                type="button"
                className="tonal-btn"
                onClick={() =>
                  void navigator.clipboard
                    .writeText(user.id)
                    .then(() => setCopyMessage("Account ID copied"))
                    .catch(() =>
                      setCopyMessage(
                        "Copy failed. Select the account ID to copy.",
                      ),
                    )
                }
              >
                {copyMessage === "Account ID copied" ? (
                  <Check size={15} />
                ) : (
                  <Copy size={15} />
                )}
                Copy account ID
              </button>
              {copyMessage && (
                <span className="ws-settings-hint" role="status">
                  {copyMessage}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      <h3 className="group-title">
        <span>Session</span>
      </h3>
      <div className="group settings">
        <div className="row no-hover">
          <div className="row-inner" style={{ flexWrap: "wrap", gap: 12 }}>
            <span className="folder-main">
              <span className="row-name">Profile &amp; sign out</span>
              <span className="folder-sub">
                Refresh your account details or end this browser session
              </span>
            </span>
            <div className="ws-row-actions">
              <button
                type="button"
                className="tonal-btn"
                disabled={auth.busy}
                onClick={() => void auth.refresh()}
              >
                Refresh profile
              </button>
              <button
                type="button"
                className="danger-btn"
                disabled={auth.busy}
                onClick={() => void auth.logout()}
              >
                Sign out
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
