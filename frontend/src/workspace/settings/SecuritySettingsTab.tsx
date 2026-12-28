import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Link } from "react-router";
import {
  accountApi,
  type SessionInfo,
  type SessionPage,
} from "../../api/account";
import { ApiError, errorMessage } from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import { validate, type FieldErrors } from "../../auth/validation";
import { PasswordFields } from "../../components/PasswordFields";
import { SettingsDialog } from "./SettingsDialog";

const formatSessionDate = (value: string) =>
  new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));

function PasswordChangeDialog({ close }: { close: () => void }) {
  const auth = useAuth();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [currentError, setCurrentError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const locked = useRef(false);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => () => pending.current?.abort(), []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (locked.current) return;
    const fields = validate("valid@example.com", password, confirm);
    setErrors(fields);
    setCurrentError(current ? "" : "Enter your current password.");
    setError("");
    const first = !current ? "current" : Object.keys(fields)[0];
    if (first) {
      form.current
        ?.querySelector<HTMLInputElement>(`[name="${first}"]`)
        ?.focus();
      return;
    }
    locked.current = true;
    setBusy(true);
    const controller = new AbortController();
    pending.current = controller;
    try {
      await auth.authorize((credentials) =>
        accountApi.changePassword(
          credentials,
          { current_password: current, new_password: password },
          controller.signal,
        ),
      );
      if (!controller.signal.aborted)
        auth.endSession(
          "Your password has been changed. Sign in again with your new password.",
        );
    } catch (err) {
      if (!controller.signal.aborted) {
        if (
          err instanceof ApiError &&
          err.code === "CURRENT_PASSWORD_INCORRECT"
        ) {
          setCurrentError(errorMessage(err));
          form.current
            ?.querySelector<HTMLInputElement>('[name="current"]')
            ?.focus();
        } else setError(errorMessage(err));
      }
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
        locked.current = false;
      }
    }
  }

  return (
    <SettingsDialog title="Change password" busy={busy} wide onClose={close}>
      <form
        ref={form}
        onSubmit={(event) => void submit(event)}
        noValidate
        aria-busy={busy}
      >
        <p>
          Changing your password signs you out of all sessions, including this
          one.
        </p>
        {error && (
          <p className="ws-alert error" role="alert">
            {error}
          </p>
        )}
        <div className="field">
          <label htmlFor="change-current">Current password</label>
          <input
            id="change-current"
            name="current"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            required
            disabled={busy}
            aria-invalid={!!currentError}
            aria-describedby={currentError ? "change-current-error" : undefined}
          />
          {currentError && (
            <p className="field-error" id="change-current-error">
              {currentError}
            </p>
          )}
        </div>
        <PasswordFields
          prefix="change"
          password={password}
          confirm={confirm}
          onPassword={setPassword}
          onConfirm={setConfirm}
          errors={errors}
          busy={busy}
        />
        <div className="dialog-actions split">
          <Link className="text-btn" to="/forgot-password">
            Forgot your password?
          </Link>
          <div className="ws-row-actions">
            <button
              type="button"
              className="text-btn"
              disabled={busy}
              onClick={close}
            >
              Cancel
            </button>
            <button className="filled-btn" type="submit" disabled={busy}>
              {busy ? "Updating…" : "Update password"}
            </button>
          </div>
        </div>
      </form>
    </SettingsDialog>
  );
}

export function SecuritySettingsTab() {
  const auth = useAuth();
  const { authorize } = auth;
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [page, setPage] = useState<SessionPage>({ items: [], next_cursor: "" });
  const [loading, setLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<SessionInfo | null>(null);
  const [revoking, setRevoking] = useState(false);
  const listRequest = useRef<AbortController | null>(null);
  const actionRequest = useRef<AbortController | null>(null);
  const locked = useRef(false);

  const loadSessions = useCallback(
    async (cursor = "") => {
      listRequest.current?.abort();
      const controller = new AbortController();
      listRequest.current = controller;
      setLoading(true);
      setSessionsError("");
      try {
        const value = await authorize((credentials) =>
          accountApi.sessions(credentials, cursor, controller.signal),
        );
        if (!controller.signal.aborted)
          setPage((old) =>
            cursor
              ? {
                  items: [...old.items, ...value.items],
                  next_cursor: value.next_cursor,
                }
              : value,
          );
      } catch (err) {
        if (!controller.signal.aborted) setSessionsError(errorMessage(err));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    },
    [authorize],
  );

  useEffect(() => {
    // Synchronize private session list with the server on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadSessions();
    return () => {
      listRequest.current?.abort();
      actionRequest.current?.abort();
    };
  }, [loadSessions]);

  async function revoke() {
    if (!selected || locked.current) return;
    locked.current = true;
    setRevoking(true);
    setSessionsError("");
    const controller = new AbortController();
    actionRequest.current = controller;
    try {
      await authorize((credentials) =>
        accountApi.revoke(credentials, selected.id, controller.signal),
      );
      if (controller.signal.aborted) return;
      if (selected.current)
        auth.endSession("This session has ended. Sign in again to continue.");
      else {
        setSelected(null);
        setNotice("Session signed out.");
        await loadSessions();
      }
    } catch (err) {
      if (!controller.signal.aborted) setSessionsError(errorMessage(err));
    } finally {
      if (!controller.signal.aborted) {
        setRevoking(false);
        locked.current = false;
      }
    }
  }

  return (
    <>
      <h3 className="group-title">
        <span>Password</span>
      </h3>
      <div className="group settings">
        <div className="row no-hover">
          <div className="row-inner" style={{ flexWrap: "wrap", gap: 12 }}>
            <span className="folder-main">
              <span className="row-name">Account password</span>
              <span className="folder-sub">
                Changing your password signs you out of all active sessions
              </span>
            </span>
            <button
              type="button"
              className="tonal-btn"
              onClick={() => setPasswordOpen(true)}
            >
              Change password
            </button>
          </div>
        </div>
      </div>

      {passwordOpen && (
        <PasswordChangeDialog close={() => setPasswordOpen(false)} />
      )}

      <h3 className="group-title">
        <span>Active sessions</span>
        <button
          type="button"
          className="text-btn"
          disabled={loading || revoking}
          onClick={() => void loadSessions()}
        >
          Refresh sessions
        </button>
      </h3>

      {notice && (
        <p className="ws-alert ok" role="status">
          {notice}
        </p>
      )}
      {sessionsError && !selected && (
        <p className="ws-alert error" role="alert">
          {sessionsError}
        </p>
      )}
      {loading && (
        <p className="ws-settings-hint" role="status" style={{ marginBottom: 8 }}>
          Loading sessions…
        </p>
      )}

      {page.items.length > 0 && (
        <ul className="group settings" aria-label="Active sessions">
          {page.items.map((item) => (
            <li className="row no-hover" key={item.id}>
              <div className="row-inner" style={{ flexWrap: "wrap", gap: 12 }}>
                <span className="folder-main">
                  <span
                    style={{
                      display: "inline-flex",
                      flexWrap: "wrap",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <span className="row-name">
                      {item.current
                        ? "This browser"
                        : item.credential_kind === "browser"
                          ? "Browser session"
                          : "API session"}
                    </span>
                    {item.current && (
                      <span className="pill ready">Current session</span>
                    )}
                  </span>
                  <span className="folder-sub">
                    Signed in {formatSessionDate(item.created_at)}
                  </span>
                  <span className="folder-sub">
                    Expires {formatSessionDate(item.expires_at)}
                  </span>
                </span>
                <button
                  type="button"
                  className="text-btn danger-text"
                  disabled={revoking}
                  onClick={() => {
                    setSelected(item);
                    setSessionsError("");
                  }}
                  aria-label={
                    item.current
                      ? "End current session"
                      : `End session signed in ${formatSessionDate(item.created_at)}`
                  }
                >
                  Sign out
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {!loading && !sessionsError && page.items.length === 0 && (
        <p className="ws-settings-hint">No active sessions</p>
      )}

      {page.next_cursor && (
        <div style={{ marginTop: 12 }}>
          <button
            type="button"
            className="tonal-btn"
            disabled={loading || revoking}
            onClick={() => void loadSessions(page.next_cursor)}
          >
            Load more sessions
          </button>
        </div>
      )}

      {selected && (
        <SettingsDialog
          title={
            selected.current ? "End this session?" : "Sign out this session?"
          }
          busy={revoking}
          onClose={() => setSelected(null)}
        >
          <p>
            {selected.current
              ? "You will be signed out of this browser. Your tasks will remain saved."
              : "This session will lose access to your account. Your current browser and saved tasks will stay available."}
          </p>
          {sessionsError && (
            <p className="ws-alert error" role="alert">
              {sessionsError}
            </p>
          )}
          <div className="dialog-actions">
            <button
              type="button"
              className="text-btn"
              autoFocus
              disabled={revoking}
              onClick={() => setSelected(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="danger-btn"
              disabled={revoking}
              onClick={() => void revoke()}
            >
              {revoking ? "Signing out…" : "Confirm sign out"}
            </button>
          </div>
        </SettingsDialog>
      )}
    </>
  );
}
