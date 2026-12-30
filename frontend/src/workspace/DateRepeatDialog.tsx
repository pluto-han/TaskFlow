import { useEffect, useRef, useState } from "react";
import { Bell, CalendarClock, Repeat, X } from "lucide-react";
import {
  computePeriodWindow,
  formatWindowRange,
  nextPeriodWindows,
  type RepeatPeriodUnit,
  type RepeatRule,
  type WeekStart,
} from "./repeat";

export interface DateRepeatDialogProps {
  open: boolean;
  initialDate: string;
  initialRule?: RepeatRule;
  todayIso: string;
  weekStart?: WeekStart;
  onSave: (result: { date: string; rule: RepeatRule }) => void;
  onClose: () => void;
}

const PRESETS: Array<{ id: RepeatRule["kind"]; label: string }> = [
  { id: "weekdays", label: "Weekdays" },
  { id: "biweekly", label: "Biweekly" },
  { id: "end_of_month", label: "End of month" },
  { id: "within_period", label: "Within period" },
];

export function DateRepeatDialog({
  open,
  initialDate,
  initialRule,
  todayIso,
  weekStart = "monday",
  onSave,
  onClose,
}: DateRepeatDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [date, setDate] = useState(initialDate);
  const [kind, setKind] = useState<RepeatRule["kind"]>(
    initialRule?.kind ?? "none",
  );
  const [period, setPeriod] = useState<RepeatPeriodUnit>(
    initialRule?.kind === "within_period" ? initialRule.period : "week",
  );
  const [targetCount, setTargetCount] = useState<number>(
    initialRule?.kind === "within_period" ? initialRule.target_count : 1,
  );
  const [reminderTime, setReminderTime] = useState<string>(
    initialRule?.kind === "within_period"
      ? (initialRule.reminder_time ?? "09:00")
      : "09:00",
  );

  useEffect(() => {
    if (open) {
      setDate(initialDate);
      setKind(initialRule?.kind ?? "none");
      if (initialRule?.kind === "within_period") {
        setPeriod(initialRule.period);
        setTargetCount(initialRule.target_count || 1);
        setReminderTime(initialRule.reminder_time ?? "09:00");
      } else {
        setPeriod("week");
        setTargetCount(1);
        setReminderTime("09:00");
      }
      if (ref.current && !ref.current.open) {
        if (typeof ref.current.showModal === "function") {
          ref.current.showModal();
        } else {
          ref.current.setAttribute("open", "");
        }
      }
    } else if (ref.current?.open) {
      ref.current.close();
    }
  }, [open, initialDate, initialRule]);

  if (!open) return null;

  const anchorDate = (date || todayIso).slice(0, 10);
  const currentWin = computePeriodWindow(anchorDate, period, weekStart);
  const upcomingWins = nextPeriodWindows(currentWin, period, weekStart, 2);
  const weekLabel =
    weekStart === "sunday" ? "Each week (Sun – Sat)" : "Each week (Mon – Sun)";

  function buildRule(): RepeatRule {
    if (kind === "within_period") {
      return {
        kind: "within_period",
        period,
        target_count: Math.max(1, Math.min(31, targetCount)),
        progress:
          initialRule?.kind === "within_period" ? (initialRule.progress ?? 0) : 0,
        reminder_time: reminderTime || "09:00",
        from: "due",
      };
    }
    if (kind === "none") return { kind: "none" };
    return { kind } as RepeatRule;
  }

  function handleSave() {
    const rule = buildRule();
    const effectiveDate =
      rule.kind === "within_period" ? currentWin.window_end : date;
    onSave({ date: effectiveDate, rule });
  }

  return (
    <dialog
      ref={ref}
      className="modal date-repeat-dlg"
      aria-label="Date and repeat"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="drd-head">
        <div className="drd-title">
          <CalendarClock size={16} />
          <span>Date &amp; Repeat</span>
        </div>
        <button
          type="button"
          className="icon-btn sm"
          aria-label="Close"
          onClick={onClose}
        >
          <X size={15} />
        </button>
      </div>

      <div className="drd-body">
        <label className="drd-field">
          <span>Due date</span>
          <input
            type="date"
            aria-label="Due date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>

        <label className="drd-field">
          <span>
            <Repeat size={13} /> Repeat
          </span>
          <select
            aria-label="Repeat rule"
            value={kind}
            onChange={(e) => setKind(e.target.value as RepeatRule["kind"])}
          >
            <option value="none">Does not repeat</option>
            <option value="daily">Daily</option>
            <option value="weekdays">Weekdays</option>
            <option value="weekly">Weekly</option>
            <option value="biweekly">Biweekly</option>
            <option value="monthly">Monthly</option>
            <option value="end_of_month">End of month</option>
            <option value="within_period">Within period (flexible)</option>
          </select>
        </label>

        <div className="drd-presets" role="group" aria-label="Repeat presets">
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`chip${kind === preset.id ? " on" : ""}`}
              onClick={() => setKind(preset.id)}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {kind === "within_period" && (
          <div className="drd-within-card">
            <div className="drd-row-2">
              <label className="drd-field">
                <span>Period</span>
                <select
                  aria-label="Repeat period"
                  value={period}
                  onChange={(e) =>
                    setPeriod(e.target.value as RepeatPeriodUnit)
                  }
                >
                  <option value="week">{weekLabel}</option>
                  <option value="month">Each month</option>
                  <option value="quarter">Each quarter</option>
                </select>
              </label>

              <label className="drd-field">
                <span>Target</span>
                <div className="drd-stepper">
                  <input
                    type="number"
                    min={1}
                    max={31}
                    aria-label="Target completions per period"
                    value={targetCount}
                    onChange={(e) =>
                      setTargetCount(
                        Math.max(1, Math.min(31, Number(e.target.value) || 1)),
                      )
                    }
                  />
                  <span className="drd-unit">
                    {targetCount === 1 ? "time" : "times"}
                  </span>
                </div>
              </label>
            </div>

            <div className="drd-reminder">
              <Bell size={13} />
              <span>Last day of period ·</span>
              <input
                type="time"
                aria-label="Reminder time"
                value={reminderTime}
                onChange={(e) => setReminderTime(e.target.value)}
              />
            </div>

            <div className="drd-windows">
              <div className="drd-windows-label">Current &amp; next windows</div>
              <div className="drd-windows-list">
                <span className="drd-win-pill current">
                  {formatWindowRange(currentWin)}
                </span>
                {upcomingWins.map((w) => (
                  <span key={w.window_start} className="drd-win-pill">
                    {formatWindowRange(w)}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="drd-foot">
        <button
          type="button"
          className="text-btn"
          onClick={() => onSave({ date: "", rule: { kind: "none" } })}
        >
          Clear
        </button>
        <div className="drd-foot-right">
          <button type="button" className="text-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="filled-btn" onClick={handleSave}>
            Save
          </button>
        </div>
      </div>
    </dialog>
  );
}
