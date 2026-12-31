import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useLocation } from "react-router";
import { api, errorMessage } from "../api/client";
import { useAuth } from "../auth/AuthProvider";
import { returnTarget } from "../auth/navigation";
import { validate, type FieldErrors } from "../auth/validation";

export function AuthPage({ register = false }: { register?: boolean }) {
  const auth = useAuth();
  const navigate = useNavigate();
  const params = new URLSearchParams(useLocation().search);
  const destination = returnTarget(
    params.get("redirect") ?? params.get("returnTo"),
  );
  const suffix =
    destination === "/today"
      ? ""
      : `?redirect=${encodeURIComponent(destination)}`;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [registered, setRegistered] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const pending = useRef<AbortController | null>(null);
  const locked = useRef(false);
  useEffect(() => () => pending.current?.abort(), []);
  if (auth.storageMode === "local" || auth.user)
    return <Navigate to={destination} replace />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (locked.current) return;
    const fields = validate(email, password, register ? confirm : undefined);
    setErrors(fields);
    setError("");
    const first = Object.keys(fields)[0];
    if (first) {
      form.current
        ?.querySelector<HTMLInputElement>(`[name="${first}"]`)
        ?.focus();
      return;
    }
    locked.current = true;
    setSubmitting(true);
    const controller = new AbortController();
    pending.current = controller;
    try {
      if (register) {
        await api.register(
          { email: email.trim(), password },
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setRegistered(true);
          setPassword("");
          setConfirm("");
        }
      } else {
        await auth.login({ email: email.trim(), password }, controller.signal);
        if (!controller.signal.aborted)
          navigate(destination, { replace: true });
      }
    } catch (err) {
      if (!controller.signal.aborted) setError(errorMessage(err));
    } finally {
      if (!controller.signal.aborted) {
        locked.current = false;
        setSubmitting(false);
      }
    }
  }

  return (
    <div className="auth-layout">
      <section className="auth-card" aria-labelledby="auth-heading">
        <h1 id="auth-heading">{register ? "Create account" : "Sign in"}</h1>

        {registered ? (
          <>
            <div className="notice" role="status">
              Account created.
            </div>
            <Link className="button primary wide" to={"/login" + suffix}>
              Continue to sign in
            </Link>
          </>
        ) : (
          <>
            {auth.notice && (
              <div className="notice" role="status">
                {auth.notice}
              </div>
            )}
            {error && (
              <div className="notice error" role="alert">
                {error}
              </div>
            )}
            <form
              ref={form}
              onSubmit={(event) => void submit(event)}
              noValidate
              aria-busy={submitting}
            >
              <div className="field">
                <label htmlFor="email">Email address</label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  disabled={submitting}
                  aria-invalid={!!errors.email}
                  aria-describedby={errors.email ? "email-error" : undefined}
                />
                {errors.email && (
                  <p className="field-error" id="email-error">
                    {errors.email}
                  </p>
                )}
              </div>
              <div className="field">
                <div className="field-head">
                  <label htmlFor="password">Password</label>
                  {!register && (
                    <Link className="auth-forgot" to="/forgot-password">
                      Forgot password?
                    </Link>
                  )}
                </div>
                <input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete={register ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  disabled={submitting}
                  aria-invalid={!!errors.password}
                  aria-describedby={
                    errors.password ? "password-error" : undefined
                  }
                />
                {errors.password && (
                  <p className="field-error" id="password-error">
                    {errors.password}
                  </p>
                )}
              </div>
              {register && (
                <div className="field">
                  <label htmlFor="confirm">Confirm password</label>
                  <input
                    id="confirm"
                    name="confirm"
                    type="password"
                    autoComplete="new-password"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    required
                    disabled={submitting}
                    aria-invalid={!!errors.confirm}
                    aria-describedby={
                      errors.confirm ? "confirm-error" : undefined
                    }
                  />
                  {errors.confirm && (
                    <p className="field-error" id="confirm-error">
                      {errors.confirm}
                    </p>
                  )}
                </div>
              )}
              <button
                className="button primary wide"
                disabled={submitting}
                type="submit"
              >
                {submitting
                  ? register
                    ? "Creating account…"
                    : "Signing in…"
                  : register
                    ? "Create account"
                    : "Sign in"}
              </button>
            </form>
          </>
        )}
      </section>
      {!registered && (
        <p className="auth-switch">
          <span>
            {register ? "Already have an account? " : "Don't have an account? "}
          </span>
          <Link to={(register ? "/login" : "/register") + suffix}>
            {register ? "Sign in" : "Create account"}
          </Link>
        </p>
      )}
    </div>
  );
}
