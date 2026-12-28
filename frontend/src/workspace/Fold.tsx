import { ChevronRight } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

type FoldState = "open" | "opening" | "closing" | "closed";

export function Fold({
  open,
  instant = false,
  children,
}: {
  open: boolean;
  instant?: boolean;
  children: ReactNode;
}) {
  const [state, setState] = useState<FoldState>(open ? "open" : "closed");
  if (open && instant && state !== "open") setState("open");
  else if (open !== (state === "open" || state === "opening")) {
    setState(open ? "opening" : "closing");
  }

  useEffect(() => {
    if (state !== "opening" && state !== "closing") return;
    // Settle even when CSS animations are skipped (reduced motion / jsdom).
    const timer = window.setTimeout(() => {
      setState(open ? "open" : "closed");
    }, 260);
    return () => window.clearTimeout(timer);
  }, [state, open]);

  if (state === "closed") return null;
  return (
    <div
      className={`fold ${state}`}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) setState(open ? "open" : "closed");
      }}
    >
      <div>{children}</div>
    </div>
  );
}

export function RowFold({
  label,
  open,
  instant,
  onToggle,
  children,
}: {
  label: string;
  open: boolean;
  instant?: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <>
      <button
        type="button"
        className={`row fold-row${open ? " open" : ""}`}
        aria-expanded={open}
        onClick={onToggle}
      >
        <div className="row-inner">
          <span>{label}</span>
          <span className="chev" aria-hidden="true">
            <ChevronRight size={18} />
          </span>
        </div>
      </button>
      <Fold open={open} instant={instant}>
        {children}
      </Fold>
    </>
  );
}
