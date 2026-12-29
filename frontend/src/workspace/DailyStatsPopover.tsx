import { useEffect, useRef, useState } from "react";
import { BarChart3 } from "lucide-react";
import { resolveWorkspacePrefs } from "./dag";
import { useWorkspace } from "./store";
import { workspaceDate } from "./shortSyntax";
import { formatDurationShort, summarizeDailyStats } from "./timeGrid";

export function DailyStatsPopover({ date }: { date?: string }) {
  const { board } = useWorkspace();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const today = date || workspaceDate(board.timezone);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const prefs = resolveWorkspacePrefs(board.prefs);
  const stats = summarizeDailyStats(
    board,
    today,
    prefs.work_start_min / 60,
    prefs.work_end_min / 60,
  );

  return (
    <div className="daily-stats-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`icon-btn sm${open ? " active" : ""}`}
        aria-label="Daily summary"
        title="Daily summary"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <BarChart3 size={15} />
      </button>
      {open && (
        <div
          className="daily-stats-popover"
          role="dialog"
          aria-label="Daily summary"
        >
          <div className="ds-head">Daily summary</div>
          <dl className="ds-grid">
            <div className="ds-row">
              <dt>Remaining</dt>
              <dd>
                <strong>{formatDurationShort(stats.remainingMin)}</strong>
                <span>{stats.remainingCount} tasks</span>
              </dd>
            </div>
            <div className="ds-row">
              <dt>Completed</dt>
              <dd>
                <strong>{formatDurationShort(stats.completedMin)}</strong>
                <span>{stats.completedCount} tasks</span>
              </dd>
            </div>
            <div className="ds-row">
              <dt>Free</dt>
              <dd>
                <strong>{formatDurationShort(stats.freeMin)}</strong>
                <span>until {stats.workEndLabel}</span>
              </dd>
            </div>
          </dl>
        </div>
      )}
    </div>
  );
}
