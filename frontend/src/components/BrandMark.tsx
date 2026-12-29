interface BrandMarkProps {
  size?: number;
  className?: string;
  decorative?: boolean;
}

/**
 * TaskFlow moss-green DAG branch brand mark, aligned 1:1 with design/main.pen (QcVRG).
 */
export function BrandMark({
  size = 28,
  className,
  decorative = true,
}: BrandMarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden={decorative || undefined}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : "TaskFlow"}
    >
      <rect width="64" height="64" rx="15" fill="var(--brand-mark-bg, var(--accent-primary, #1B7A52))" />
      <path
        d="M19.5 42V39C19.5 35.5 22.3 33 25.8 33H37"
        stroke="#FFFFFF"
        strokeOpacity="0.4"
        strokeWidth="4.6"
        strokeLinecap="round"
      />
      <path
        d="M19.5 44.2V23C19.5 19 22.5 16 26.5 16H41"
        stroke="#FFFFFF"
        strokeOpacity="0.95"
        strokeWidth="5.2"
        strokeLinecap="round"
      />
      <circle cx="45" cy="16" r="8.2" fill="#FFFFFF" />
      <circle cx="38.5" cy="33" r="4.8" fill="#FFFFFF" fillOpacity="0.65" />
      <circle
        cx="19.5"
        cy="48.5"
        r="3.6"
        fill="var(--brand-mark-bg, var(--accent-primary, #1B7A52))"
        stroke="#FFFFFF"
        strokeOpacity="0.75"
        strokeWidth="2.8"
      />
    </svg>
  );
}
