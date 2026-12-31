import type { FolderMember } from "./dag";

const AVATAR_PALETTE = [
  "#1b7a52", // green
  "#4f46e5", // indigo
  "#b45309", // amber
  "#0f766e", // teal
  "#6d28d9", // violet
  "#be123c", // rose
  "#0369a1", // sky
  "#475569", // slate
];

export function avatarColor(handle: string): string {
  const key = handle.trim().toLowerCase() || "u";
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

export function avatarInitial(handle: string): string {
  const clean = handle.replace(/^@/, "").trim();
  return clean ? clean[0].toUpperCase() : "?";
}

export function MemberAvatar({
  handle,
  size = 24,
  className = "",
}: {
  handle: string;
  size?: number;
  className?: string;
}) {
  const normalized = handle.replace(/^@/, "");
  return (
    <span
      className={`ws-avatar${className ? ` ${className}` : ""}`}
      style={{
        width: size,
        height: size,
        fontSize: Math.max(9, Math.round(size * 0.44)),
        backgroundColor: avatarColor(normalized),
      }}
      title={`@${normalized}`}
      aria-label={`@${normalized}`}
    >
      {avatarInitial(normalized)}
    </span>
  );
}

export function AvatarStack({
  members,
  max = 4,
  size = 24,
  onClick,
  ariaLabel = "Folder members",
}: {
  members: Array<Pick<FolderMember, "user_id" | "handle">>;
  max?: number;
  size?: number;
  onClick?: () => void;
  ariaLabel?: string;
}) {
  if (!members.length) return null;
  const visible = members.slice(0, max);
  const overflow = members.length - visible.length;
  const content = (
    <>
      {visible.map((m) => (
        <MemberAvatar key={m.user_id} handle={m.handle} size={size} />
      ))}
      {overflow > 0 && (
        <span
          className="ws-avatar ws-avatar-more"
          style={{
            width: size,
            height: size,
            fontSize: Math.max(9, Math.round(size * 0.4)),
          }}
        >
          +{overflow}
        </span>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        className="ws-avatar-stack interactive"
        aria-label={ariaLabel}
        onClick={onClick}
      >
        {content}
      </button>
    );
  }

  return (
    <div className="ws-avatar-stack" aria-label={ariaLabel}>
      {content}
    </div>
  );
}
