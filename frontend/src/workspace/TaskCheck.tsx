import { useState, type CSSProperties } from "react";
import { Check, Pause, X } from "lucide-react";
import type { TaskSummary } from "./dag";

interface TaskCheckProps {
  status: TaskSummary["status"];
  label: string;
  size?: "md" | "lg";
  style?: CSSProperties;
  disabled?: boolean;
  onClick?: () => void;
}

export function TaskCheck({
  status,
  label,
  size = "md",
  style,
  disabled,
  onClick,
}: TaskCheckProps) {
  const [popping, setPopping] = useState(false);
  const iconSize = size === "lg" ? 16 : 13;
  const cls = [
    "check",
    status,
    size === "lg" && "lg",
    popping && "pop",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type="button"
      className={cls}
      data-status={status}
      style={style}
      disabled={disabled}
      aria-label={label}
      onClick={() => {
        setPopping(true);
        onClick?.();
      }}
      onAnimationEnd={() => setPopping(false)}
    >
      {status === "paused" ? (
        <Pause size={iconSize - 2} strokeWidth={2.4} />
      ) : status === "dropped" ? (
        <X size={iconSize} strokeWidth={2.5} />
      ) : status === "done" || status === "ready" ? (
        <Check size={iconSize} strokeWidth={2.75} />
      ) : null}
    </button>
  );
}
