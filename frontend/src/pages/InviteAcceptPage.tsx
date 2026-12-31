import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Folder, Link2Off, Users } from "lucide-react";
import { ApiError, errorMessage } from "../api/client";
import { sharingApi, type InvitationPreview } from "../api/sharing";
import { useAuth } from "../auth/AuthProvider";
import "../styles/ws-sharing.css";

export function InviteAcceptPage() {
  const { token = "" } = useParams();
  const auth = useAuth();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState("");
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    if (!token) {
      setExpired(true);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setExpired(false);
    sharingApi
      .previewInvitation(token, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setPreview(data);
        if (data.status !== "valid") {
          setExpired(true);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (
          err instanceof ApiError &&
          (err.status === 404 ||
            err.status === 410 ||
            err.code === "NOT_FOUND" ||
            err.code === "INVITATION_EXPIRED" ||
            err.code === "INVITATION_REVOKED")
        ) {
          setExpired(true);
        } else {
          setError(errorMessage(err));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [token]);

  async function handleJoin() {
    if (joining || !token) return;
    setJoining(true);
    setError("");
    try {
      const result = await auth.authorize((credentials) =>
        sharingApi.acceptInvitation(credentials, token),
      );
      navigate(`/folders/${result.folder_id}`, { replace: true });
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.status === 404 || err.status === 410)
      ) {
        setExpired(true);
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setJoining(false);
    }
  }

  if (loading) {
    return (
      <section className="invite-card" aria-busy="true">
        <div className="invite-card-head">
          <span className="invite-folder-badge" aria-hidden="true">
            <Folder size={20} />
          </span>
          <div>
            <h1>Checking invite link…</h1>
            <p className="invite-subtitle" role="status">
              Loading folder details…
            </p>
          </div>
        </div>
      </section>
    );
  }

  if (expired || !preview || preview.status !== "valid") {
    return (
      <section className="invite-card" aria-labelledby="invite-expired-heading">
        <div className="invite-card-head">
          <span className="invite-folder-badge expired" aria-hidden="true">
            <Link2Off size={20} />
          </span>
          <div>
            <h1 id="invite-expired-heading">Invite link expired</h1>
            <p className="invite-subtitle">
              Ask the folder owner for a new link.
            </p>
          </div>
        </div>
        {error && (
          <div className="notice error" role="alert">
            {error}
          </div>
        )}
        <div className="invite-actions">
          <Link className="button primary wide" to="/today">
            Back to Workspace
          </Link>
        </div>
      </section>
    );
  }

  const redirectParam = encodeURIComponent(`/invite/${token}`);
  const roleLabel = preview.role === "editor" ? "Editor" : "Viewer";
  const signedIn = Boolean(auth.user);

  return (
    <section className="invite-card" aria-labelledby="invite-heading">
      <div className="invite-card-head">
        <span className="invite-folder-badge" aria-hidden="true">
          <Folder size={20} />
        </span>
        <div>
          <h1 id="invite-heading">{preview.folder_name}</h1>
          <p className="invite-subtitle">
            Invited by @{preview.owner_handle}
          </p>
        </div>
      </div>

      <div className="invite-meta-grid">
        <span className="invite-meta-pill">Role: {roleLabel}</span>
        <span className="invite-meta-pill">
          <Users size={12} aria-hidden="true" />
          {preview.member_count}{" "}
          {preview.member_count === 1 ? "member" : "members"}
        </span>
        <span className="invite-meta-pill">
          {preview.task_count} {preview.task_count === 1 ? "task" : "tasks"}
        </span>
      </div>

      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}

      <div className="invite-actions">
        {signedIn ? (
          <>
            <button
              type="button"
              className="button primary wide"
              disabled={joining}
              onClick={() => void handleJoin()}
            >
              {joining ? "Joining…" : "Join Folder"}
            </button>
            <Link className="invite-secondary-btn" to="/today">
              Back to Workspace
            </Link>
          </>
        ) : (
          <>
            <Link
              className="button primary wide"
              to={`/login?redirect=${redirectParam}`}
            >
              Sign in to join
            </Link>
            <Link
              className="invite-secondary-btn"
              to={`/register?redirect=${redirectParam}`}
            >
              Create account
            </Link>
          </>
        )}
      </div>
    </section>
  );
}
