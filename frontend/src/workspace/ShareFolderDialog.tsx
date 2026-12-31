import { useEffect, useRef, useState } from "react";
import { Check, Copy, Link2, RefreshCw, Trash2, Users, X } from "lucide-react";
import { errorMessage } from "../api/client";
import {
  sharingApi,
  type FolderInvitation,
  type FolderMember,
  type ShareRole,
} from "../api/sharing";
import { useAuth } from "../auth/AuthProvider";
import {
  resolveFolderMembers,
  resolveShareRootFolder,
  type WorkspaceFolder,
} from "./dag";
import { MemberAvatar } from "./MemberAvatar";
import { useWorkspace } from "./store";

function formatExpiry(expiresAtMs: number): string {
  if (!expiresAtMs) return "No expiry";
  const d = new Date(expiresAtMs);
  if (!Number.isFinite(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(d);
}

export function ShareFolderDialog({
  folder,
  onClose,
}: {
  folder: WorkspaceFolder | null;
  onClose: () => void;
}) {
  const { board, refreshSnapshot } = useWorkspace();
  const { authorize } = useAuth();
  const dialogRef = useRef<HTMLDialogElement>(null);

  const shareRoot = folder
    ? (resolveShareRootFolder(board, folder.id) ?? folder)
    : null;
  const targetId = shareRoot?.id ?? "";
  const targetName = shareRoot?.name ?? folder?.name ?? "";

  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [role, setRole] = useState<ShareRole>("owner");
  const [members, setMembers] = useState<FolderMember[]>([]);
  const [invitation, setInvitation] = useState<FolderInvitation | null>(null);
  const [inviteUrl, setInviteUrl] = useState("");
  const [inviteRole, setInviteRole] = useState<"editor" | "viewer">("editor");
  const [expiresDays, setExpiresDays] = useState<number>(7);
  const [copied, setCopied] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<FolderMember | null>(null);

  useEffect(() => {
    const el = dialogRef.current;
    if (!folder || !el) return;
    if (!el.open) el.showModal();
    setError("");
    setInviteUrl("");
    setCopied(false);
    setConfirmRemove(null);
    setMembers(resolveFolderMembers(board, targetId));
    setRole(shareRoot?.role ?? "owner");

    const controller = new AbortController();
    setLoading(true);
    sharingApi
      .getSharing(targetId, controller.signal)
      .then((info) => {
        if (controller.signal.aborted) return;
        setRole(info.role);
        setMembers(info.members ?? []);
        setInvitation(info.invitation ?? null);
        if (info.invitation?.role) {
          setInviteRole(info.invitation.role);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(errorMessage(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [folder?.id, targetId]);

  if (!folder) return null;

  const isOwner = role === "owner";

  async function reloadSharing() {
    const info = await sharingApi.getSharing(targetId);
    setRole(info.role);
    setMembers(info.members ?? []);
    setInvitation(info.invitation ?? null);
  }

  async function handleCreateOrResetInvite() {
    if (busy) return;
    setBusy(true);
    setError("");
    setCopied(false);
    try {
      const res = await authorize((auth) =>
        sharingApi.createInvitation(auth, targetId, {
          role: inviteRole,
          expires_in_days: expiresDays,
        }),
      );
      setInvitation(res.invitation);
      setInviteUrl(res.invite_url);
      await refreshSnapshot();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeInvite() {
    if (busy) return;
    setBusy(true);
    setError("");
    setCopied(false);
    try {
      await authorize((auth) => sharingApi.revokeInvitation(auth, targetId));
      setInvitation(null);
      setInviteUrl("");
      await refreshSnapshot();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleCopy() {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy link to clipboard.");
    }
  }

  async function handleRoleChange(
    member: FolderMember,
    nextRole: "editor" | "viewer",
  ) {
    if (busy || member.role === nextRole) return;
    setBusy(true);
    setError("");
    try {
      await authorize((auth) =>
        sharingApi.updateMemberRole(auth, targetId, member.user_id, nextRole),
      );
      setMembers((prev) =>
        prev.map((m) =>
          m.user_id === member.user_id ? { ...m, role: nextRole } : m,
        ),
      );
      await refreshSnapshot();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmRemove() {
    if (!confirmRemove || busy) return;
    const target = confirmRemove;
    setBusy(true);
    setError("");
    try {
      await authorize((auth) =>
        sharingApi.removeMember(auth, targetId, target.user_id),
      );
      setConfirmRemove(null);
      await reloadSharing();
      await refreshSnapshot();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function closeDialog() {
    dialogRef.current?.close();
    onClose();
  }

  const assignedCount = confirmRemove?.assigned_count ?? 0;

  return (
    <dialog
      ref={dialogRef}
      className="ws-dialog ws-share-dialog"
      aria-labelledby="share-folder-title"
      onCancel={(e) => {
        e.preventDefault();
        closeDialog();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {confirmRemove ? (
        <div className="ws-share-confirm" data-testid="remove-member-confirm">
          <h2 id="share-folder-title">Remove @{confirmRemove.handle}?</h2>
          <p className="ws-share-confirm-copy">
            @{confirmRemove.handle} will immediately lose access to “
            {targetName}”.
            {assignedCount > 0
              ? ` Their ${assignedCount} assigned ${assignedCount === 1 ? "task" : "tasks"} will become unassigned.`
              : ""}
          </p>
          {error && (
            <p className="ws-share-error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button
              type="button"
              className="text-btn"
              disabled={busy}
              onClick={() => {
                setConfirmRemove(null);
                setError("");
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="filled-btn danger"
              disabled={busy}
              onClick={() => void handleConfirmRemove()}
            >
              {busy ? "Removing…" : "Remove member"}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="ws-share-head">
            <div className="ws-share-title-wrap">
              <Users size={16} aria-hidden="true" />
              <h2 id="share-folder-title">Share “{targetName}”</h2>
            </div>
            <button
              type="button"
              className="icon-btn sm"
              aria-label="Close share dialog"
              onClick={closeDialog}
            >
              <X size={16} />
            </button>
          </div>

          {error && (
            <p className="ws-share-error" role="alert">
              {error}
            </p>
          )}

          {isOwner && (
            <section className="ws-share-section" aria-label="Invite link">
              <div className="ws-share-section-head">
                <span className="ws-share-section-title">
                  <Link2 size={14} aria-hidden="true" />
                  Invite link
                </span>
                <div className="ws-share-link-controls">
                  <select
                    aria-label="Invite role"
                    className="ws-share-select"
                    value={inviteRole}
                    disabled={busy}
                    onChange={(e) =>
                      setInviteRole(e.target.value as "editor" | "viewer")
                    }
                  >
                    <option value="editor">Can edit</option>
                    <option value="viewer">Can view</option>
                  </select>
                  <select
                    aria-label="Invite expiry"
                    className="ws-share-select"
                    value={expiresDays}
                    disabled={busy}
                    onChange={(e) => setExpiresDays(Number(e.target.value))}
                  >
                    <option value={1}>1 day</option>
                    <option value={7}>7 days</option>
                    <option value={30}>30 days</option>
                  </select>
                </div>
              </div>

              {inviteUrl ? (
                <div className="ws-share-url-row">
                  <input
                    type="text"
                    readOnly
                    aria-label="Invite link URL"
                    className="ws-share-url-input"
                    value={inviteUrl}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                  <button
                    type="button"
                    className="filled-btn sm"
                    onClick={() => void handleCopy()}
                  >
                    {copied ? <Check size={13} /> : <Copy size={13} />}
                    {copied ? "Copied" : "Copy link"}
                  </button>
                </div>
              ) : invitation ? (
                <div className="ws-share-active-link">
                  <div className="ws-share-active-meta">
                    <span className="ws-share-active-badge">Active link</span>
                    <span>
                      {invitation.role === "editor" ? "Editor" : "Viewer"} ·
                      Expires {formatExpiry(invitation.expires_at)}
                    </span>
                  </div>
                  <div className="ws-share-active-actions">
                    <button
                      type="button"
                      className="text-btn sm"
                      disabled={busy}
                      onClick={() => void handleCreateOrResetInvite()}
                    >
                      <RefreshCw size={13} />
                      Reset link
                    </button>
                    <button
                      type="button"
                      className="text-btn sm danger-text"
                      disabled={busy}
                      onClick={() => void handleRevokeInvite()}
                    >
                      Revoke
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="filled-btn wide"
                  disabled={busy || loading}
                  onClick={() => void handleCreateOrResetInvite()}
                >
                  {busy ? "Creating link…" : "Create invite link"}
                </button>
              )}

              {inviteUrl && (
                <div className="ws-share-link-foot">
                  <span>
                    Save or share this link now. Resetting generates a new URL.
                  </span>
                  <div className="ws-share-active-actions">
                    <button
                      type="button"
                      className="text-btn sm"
                      disabled={busy}
                      onClick={() => void handleCreateOrResetInvite()}
                    >
                      <RefreshCw size={13} />
                      Reset link
                    </button>
                    <button
                      type="button"
                      className="text-btn sm danger-text"
                      disabled={busy}
                      onClick={() => void handleRevokeInvite()}
                    >
                      Revoke
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          <section className="ws-share-section" aria-label="Members">
            <div className="ws-share-section-head">
              <span className="ws-share-section-title">
                Members ({members.length})
              </span>
            </div>
            {loading && members.length === 0 ? (
              <p className="ws-share-empty" role="status">
                Loading members…
              </p>
            ) : (
              <ul className="ws-share-member-list">
                {members.map((member) => (
                  <li key={member.user_id} className="ws-share-member-row">
                    <MemberAvatar handle={member.handle} size={28} />
                    <div className="ws-share-member-info">
                      <span className="ws-share-member-handle">
                        @{member.handle}
                      </span>
                      {member.assigned_count > 0 && (
                        <span className="ws-share-member-sub">
                          {member.assigned_count} assigned{" "}
                          {member.assigned_count === 1 ? "task" : "tasks"}
                        </span>
                      )}
                    </div>
                    <div className="ws-share-member-actions">
                      {member.role === "owner" ? (
                        <span className="ws-role-pill owner">Owner</span>
                      ) : isOwner ? (
                        <>
                          <select
                            aria-label={`Role for @${member.handle}`}
                            className="ws-share-select"
                            value={member.role}
                            disabled={busy}
                            onChange={(e) =>
                              void handleRoleChange(
                                member,
                                e.target.value as "editor" | "viewer",
                              )
                            }
                          >
                            <option value="editor">Editor</option>
                            <option value="viewer">Viewer</option>
                          </select>
                          <button
                            type="button"
                            className="icon-btn sm danger-text"
                            aria-label={`Remove @${member.handle}`}
                            title={`Remove @${member.handle}`}
                            disabled={busy}
                            onClick={() => setConfirmRemove(member)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </>
                      ) : (
                        <span className="ws-role-pill">
                          {member.role === "editor" ? "Editor" : "Viewer"}
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </dialog>
  );
}

export function LeaveFolderDialog({
  folder,
  assignedCount = 0,
  onClose,
  onLeft,
}: {
  folder: WorkspaceFolder | null;
  assignedCount?: number;
  onClose: () => void;
  onLeft: () => void;
}) {
  const { board, refreshSnapshot } = useWorkspace();
  const { authorize } = useAuth();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const shareRoot = folder
    ? (resolveShareRootFolder(board, folder.id) ?? folder)
    : null;
  const targetId = shareRoot?.id ?? "";
  const targetName = shareRoot?.name ?? folder?.name ?? "";

  useEffect(() => {
    const el = dialogRef.current;
    if (!folder || !el) return;
    setError("");
    if (!el.open) el.showModal();
  }, [folder?.id]);

  if (!folder) return null;

  function closeDialog() {
    dialogRef.current?.close();
    onClose();
  }

  async function confirmLeave() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await authorize((auth) => sharingApi.leaveFolder(auth, targetId));
      await refreshSnapshot();
      dialogRef.current?.close();
      onLeft();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="ws-dialog ws-leave-dialog"
      aria-labelledby="leave-folder-title"
      onCancel={(e) => {
        e.preventDefault();
        closeDialog();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <h2 id="leave-folder-title">Leave “{targetName}”?</h2>
      <p className="ws-share-confirm-copy">
        You will lose access to “{targetName}” and all tasks inside it.
        {assignedCount > 0
          ? ` Your ${assignedCount} assigned ${assignedCount === 1 ? "task" : "tasks"} will become unassigned.`
          : ""}
      </p>
      {error && (
        <p className="ws-share-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <button
          type="button"
          className="text-btn"
          autoFocus
          disabled={busy}
          onClick={closeDialog}
        >
          Cancel
        </button>
        <button
          type="button"
          className="filled-btn danger"
          disabled={busy}
          onClick={() => void confirmLeave()}
        >
          {busy ? "Leaving…" : "Leave folder"}
        </button>
      </div>
    </dialog>
  );
}
