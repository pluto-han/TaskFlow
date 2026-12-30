import { useEffect, useRef, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { useAuth } from "../auth/AuthProvider";
import { BrandMark } from "../components/BrandMark";
import { useWorkspaceTheme } from "../workspace/theme";

export function PublicLayout({
  navigation,
  children,
}: {
  navigation?: ReactNode;
  children?: ReactNode;
}) {
  useWorkspaceTheme();
  const { user } = useAuth();
  const main = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  useEffect(() => {
    main.current?.focus();
  }, [pathname]);
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to main content
      </a>
      <div className="shell public-shell">
        {(navigation || user) && (
          <header className="topbar">
            <Link className="brand" to="/today" aria-label="TaskFlow home">
              <span className="brand-mark" aria-hidden="true">
                <BrandMark size={28} />
              </span>
              <span>TaskFlow</span>
            </Link>
            {navigation ??
              (user && (
                <nav className="app-nav" aria-label="Main navigation">
                  <NavLink to="/today">Workspace</NavLink>
                  <NavLink to="/workspace/settings">Settings</NavLink>
                </nav>
              ))}
          </header>
        )}
        <main id="main" className="main" ref={main} tabIndex={-1}>
          {!navigation && !user && (
            <div className="auth-brand-head">
              <Link className="brand" to="/today" aria-label="TaskFlow home">
                <span className="brand-mark" aria-hidden="true">
                  <BrandMark size={28} />
                </span>
                <span>TaskFlow</span>
              </Link>
            </div>
          )}
          {children ?? <Outlet />}
        </main>
      </div>
    </>
  );
}
