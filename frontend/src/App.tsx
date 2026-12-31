import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import {
  Link,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import { AuthPage } from "./pages/AuthPage";
import { InviteAcceptPage } from "./pages/InviteAcceptPage";
import { RecoveryPage } from "./pages/RecoveryPage";
import type { AccountLink } from "./auth/capability";
import { PublicLayout } from "./layouts/PublicLayout";
import { CalmWorkspacePage } from "./workspace/CalmWorkspacePage";

const pageTitles: Record<string, string> = {
  "/": "Today",
  "/login": "Sign in",
  "/register": "Create account",
  "/forgot-password": "Recover account",
  "/reset-password": "Reset password",
  "/verify-email": "Verify email",
  "/today": "Today",
  "/next": "Next",
  "/inbox": "Next",
  "/calendar": "Calendar",
  "/folders": "Folders",
  "/history": "History",
  "/done": "History",
  "/agent": "Agent & MCP",
  "/workspace/settings": "Workspace settings",
};

function SessionGate({ children }: { children: ReactNode }) {
  const auth = useAuth();
  if (auth.startup !== "ready")
    return (
      <PublicLayout>
        <section
          className="profile"
          aria-labelledby="session-heading"
          aria-busy={auth.startup === "loading"}
        >
          <h1 id="session-heading">
            {auth.startup === "loading"
              ? "Checking your session…"
              : "Unable to restore your session"}
          </h1>
          {auth.startup === "loading" ? (
            <p role="status">Loading…</p>
          ) : (
            <>
              <p className="notice error" role="alert">
                {auth.error}
              </p>
              <button
                type="button"
                className="button primary"
                onClick={() => void auth.retry()}
              >
                Try again
              </button>
            </>
          )}
        </section>
      </PublicLayout>
    );
  return <Fragment key={auth.user?.id ?? "signed-out"}>{children}</Fragment>;
}

export function App({ accountLink }: { accountLink?: AccountLink }) {
  const [capability, setCapability] = useState(accountLink);
  const { pathname } = useLocation();
  const previousPath = useRef(pathname);
  useEffect(() => {
    if (previousPath.current !== pathname) {
      previousPath.current = pathname;
      // Discard in-memory capabilities when leaving their route, without storage.
      setCapability(undefined);
    }
  }, [pathname]);
  useEffect(() => {
    const title =
      pageTitles[pathname] ??
      (pathname.startsWith("/folders/")
        ? "Folders"
        : pathname.startsWith("/invite/")
          ? "Join folder"
          : "Page not found");
    document.title = `${title} · TaskFlow`;
  }, [pathname]);
  return (
    <AuthProvider>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route
            path="/forgot-password"
            element={
              <RecoveryPage key="request" mode="request" consumed={() => {}} />
            }
          />
          <Route
            path="/reset-password"
            element={
              <RecoveryPage
                key="reset"
                mode="reset"
                token={capability?.kind === "reset" ? capability.token : ""}
                consumed={() => setCapability(undefined)}
              />
            }
          />
          <Route
            path="/verify-email"
            element={
              <RecoveryPage
                key="verify"
                mode="verify"
                token={capability?.kind === "verify" ? capability.token : ""}
                consumed={() => setCapability(undefined)}
              />
            }
          />
        </Route>
        <Route
          element={
            <SessionGate>
              <Outlet />
            </SessionGate>
          }
        >
          <Route element={<PublicLayout />}>
            <Route path="/" element={<Navigate to="/today" replace />} />
            <Route path="/next" element={<Navigate to="/today" replace />} />
            <Route path="/done" element={<Navigate to="/history" replace />} />
            <Route path="/inbox" element={<Navigate to="/today" replace />} />
            <Route path="/login" element={<AuthPage key="login" />} />
            <Route
              path="/register"
              element={<AuthPage key="register" register />}
            />
            <Route path="/invite/:token" element={<InviteAcceptPage />} />
          </Route>
          <Route element={<CalmWorkspacePage />}>
            <Route path="/today" element={null} />
            <Route path="/calendar" element={null} />
            <Route path="/folders" element={null} />
            <Route path="/folders/:folderId" element={null} />
            <Route path="/history" element={null} />
            <Route path="/agent" element={null} />
            <Route path="/workspace/settings" element={null} />
          </Route>
          <Route element={<PublicLayout />}>
            <Route
              path="*"
              element={
                <section className="center">
                  <h1>Page not found</h1>

                  <Link className="button primary" to="/">
                    Back to home
                  </Link>
                </section>
              }
            />
          </Route>
        </Route>
      </Routes>
    </AuthProvider>
  );
}
