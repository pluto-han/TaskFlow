import { useState } from "react";
import { CalendarClock, Hourglass, X } from "lucide-react";
import { addDaysIso } from "./dag";

export type CustomDeferMode = "days" | "block";

export interface CustomDeferPopoverProps {
  todayIso: string;
  initialMode?: CustomDeferMode;
  initialNote?: string;
  onDeferDays: (days: number, targetDate: string) => void;
  onBlock: (note: string) => void;
  onClose: () => void;
}

function formatPreviewDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (!Number.isFinite(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(d);
}

export function CustomDeferPopover({
  todayIso,
  initialMode = "days",
  initialNote = "",
  onDeferDays,
  onBlock,
  onClose,
}: CustomDeferPopoverProps) {
  const [mode, setMode] = useState<CustomDeferMode>(initialMode);
  const [daysInput, setDaysInput] = useState<string>("3");
  const [note, setNote] = useState<string>(initialNote);

  const parsedDays = Number.parseInt(daysInput, 10);
  const safeDays = Math.max(
    1,
    Math.min(365, Number.isFinite(parsedDays) ? parsedDays : 1),
  );
  const targetDate = addDaysIso(todayIso, safeDays);

  return (
    <div
      className="menu custom-defer-pop"
      role="dialog"
      aria-label="Custom defer"
      style={{ bottom: "calc(100% + 6px)", left: 0 }}
    >
      <div className="cdp-head">
        <span className="cdp-title">Custom defer</span>
        <button
          type="button"
          className="icon-btn sm"
          aria-label="Close custom defer"
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </div>

      <div className="cdp-section">
        <div className="cdp-label">Defer mode</div>
        <div className="cdp-modes" role="radiogroup" aria-label="Defer mode">
          <button
            type="button"
            role="radio"
            aria-checked={mode === "days"}
            className={`cdp-mode${mode === "days" ? " active" : ""}`}
            onClick={() => setMode("days")}
          >
            <CalendarClock size={14} />
            <span>Defer by days</span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={mode === "block"}
            className={`cdp-mode${mode === "block" ? " active" : ""}`}
            onClick={() => setMode("block")}
          >
            <Hourglass size={14} />
            <span>Block (until resumed)</span>
          </button>
        </div>
      </div>

      {mode === "days" ? (
        <div className="cdp-body">
          <label className="cdp-field">
            <span>Days</span>
            <input
              type="number"
              min={1}
              max={365}
              aria-label="Defer by days count"
              value={daysInput}
              onChange={(e) => setDaysInput(e.target.value)}
            />
          </label>
          <div className="cdp-preview">
            Starts on <strong>{formatPreviewDate(targetDate)}</strong>
          </div>
          <div className="cdp-actions">
            <button type="button" className="text-btn" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="filled-btn"
              onClick={() => onDeferDays(safeDays, targetDate)}
            >
              Defer task
            </button>
          </div>
        </div>
      ) : (
        <div className="cdp-body">
          <label className="cdp-field">
            <span>Note (optional)</span>
            <textarea
              rows={2}
              maxLength={500}
              aria-label="Block note"
              placeholder="e.g. Mentor reviewing PR #412"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div className="cdp-actions">
            <button type="button" className="text-btn" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="filled-btn"
              onClick={() => onBlock(note.trim())}
            >
              Block task
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
