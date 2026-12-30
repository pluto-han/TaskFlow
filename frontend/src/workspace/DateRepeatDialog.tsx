import { Fragment, useEffect, useRef, useState } from "react";
import { Bell, CalendarClock, Check, ChevronDown, Repeat, X } from "lucide-react";
import { addDaysIso } from "./dag";
import {
  computePeriodWindow,
  daysBetweenIso,
  fixedRepeatHelperText,
  formatShortDate,
  formatWindowRange,
  isFixedRepeatRule,
  nextMondayIso,
  nextPeriodWindows,
  previewFixedOccurrences,
  type FixedRepeatRule,
  type RepeatFrom,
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
  activeChannels?: ("discord" | "telegram")[];
  onConfigureChannels?: () => void;
  onSave: (result: { date: string; rule: RepeatRule }) => void;
  onClose: () => void;
}

const REPEAT_OPTIONS: Array<{ id: RepeatRule["kind"]; label: string }> = [
  { id: "none", label: "Does not repeat" },
  { id: "daily", label: "Daily" },
  { id: "weekdays", label: "Weekdays" },
  { id: "weekly", label: "Weekly" },
  { id: "biweekly", label: "Biweekly" },
  { id: "monthly", label: "Monthly" },
  { id: "end_of_month", label: "End of month" },
  { id: "within_period", label: "Within period (flexible)" },
];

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
  activeChannels,
  onConfigureChannels,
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
  const [repeatFrom, setRepeatFrom] = useState<RepeatFrom>(
    isFixedRepeatRule(initialRule) ? (initialRule.from ?? "due") : "due",
  );
  const [untilMode, setUntilMode] = useState<"forever" | "on_date">(
    isFixedRepeatRule(initialRule) && initialRule.until ? "on_date" : "forever",
  );
  const [untilDate, setUntilDate] = useState<string>(
    isFixedRepeatRule(initialRule) && initialRule.until ? initialRule.until : "",
  );
  const [openDropdown, setOpenDropdown] = useState<"repeat" | "period" | null>(
    null,
  );

  useEffect(() => {
    if (!openDropdown) return;
    function onDocDown(e: MouseEvent) {
      if (!(e.target as Element | null)?.closest("[data-drd-select]")) {
        setOpenDropdown(null);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpenDropdown(null);
      }
    }
    document.addEventListener("mousedown", onDocDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [openDropdown]);

  useEffect(() => {
    if (open) {
      setDate(initialDate);
      setKind(initialRule?.kind ?? "none");
      if (initialRule?.kind === "within_period") {
        setPeriod(initialRule.period);
        setTargetCount(initialRule.target_count || 1);
        setReminderTime(initialRule.reminder_time ?? "09:00");
        setRepeatFrom("due");
        setUntilMode("forever");
        setUntilDate("");
      } else if (isFixedRepeatRule(initialRule)) {
        setPeriod("week");
        setTargetCount(1);
        setReminderTime("09:00");
        setRepeatFrom(initialRule.from ?? "due");
        setUntilMode(initialRule.until ? "on_date" : "forever");
        setUntilDate(initialRule.until ?? "");
      } else {
        setPeriod("week");
        setTargetCount(1);
        setReminderTime("09:00");
        setRepeatFrom("due");
        setUntilMode("forever");
        setUntilDate("");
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

  const todayDay = todayIso.slice(0, 10);
  const anchorDate = (date || todayDay).slice(0, 10);
  const overdueDays = date ? Math.max(0, daysBetweenIso(date, todayDay)) : 0;
  const quickDates = [
    { label: "Today", iso: todayDay },
    { label: "Tomorrow", iso: addDaysIso(todayDay, 1) },
    { label: "Next Monday", iso: nextMondayIso(todayDay) },
  ];
  const currentWin = computePeriodWindow(anchorDate, period, weekStart);
  const upcomingWins = nextPeriodWindows(currentWin, period, weekStart, 2);
  const weekLabel =
    weekStart === "sunday" ? "Each week (Sun – Sat)" : "Each week (Mon – Sun)";

  const fixedRule: FixedRepeatRule | null =
    kind !== "none" && kind !== "within_period"
      ? ({
          kind,
          from: repeatFrom,
          ...(untilMode === "on_date" && untilDate ? { until: untilDate } : {}),
        } as FixedRepeatRule)
      : null;

  const fixedOccurrences = fixedRule
    ? previewFixedOccurrences(fixedRule, date, todayDay, 3)
    : [];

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
    const out: FixedRepeatRule = {
      kind,
      from: repeatFrom,
    } as FixedRepeatRule;
    if (untilMode === "on_date" && untilDate) {
      out.until = untilDate;
    }
    return out;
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
        <div className="drd-field">
          <div className="drd-label-row">
            <label htmlFor="drd-due-date">Due date</label>
            {overdueDays > 0 && (
              <span className="drd-overdue-pill">{overdueDays}d overdue</span>
            )}
          </div>
          <input
            id="drd-due-date"
            type="date"
            aria-label="Due date"
            className={`drd-date-input${overdueDays > 0 ? " overdue" : ""}`}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <div className="drd-quick-dates" role="group" aria-label="Quick dates">
            {quickDates.map((q) => (
              <button
                key={q.label}
                type="button"
                className={`drd-qchip${date === q.iso ? " on" : ""}`}
                onClick={() => setDate(q.iso)}
              >
                {q.label}
              </button>
            ))}
          </div>
        </div>

        <div className="drd-field">
          <span>
            <Repeat size={13} /> Repeat
          </span>
          <div className="drd-select-wrap" data-drd-select>
            <button
              type="button"
              className={`drd-select-btn${openDropdown === "repeat" ? " open" : ""}`}
              aria-label="Repeat rule"
              aria-haspopup="listbox"
              aria-expanded={openDropdown === "repeat"}
              onClick={() =>
                setOpenDropdown(openDropdown === "repeat" ? null : "repeat")
              }
            >
              <span>
                {REPEAT_OPTIONS.find((o) => o.id === kind)?.label ??
                  "Does not repeat"}
              </span>
              <ChevronDown size={14} className="drd-select-chev" />
            </button>
            {openDropdown === "repeat" && (
              <div
                className="menu drd-select-menu"
                role="listbox"
                aria-label="Repeat options"
              >
                {REPEAT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="option"
                    aria-selected={kind === opt.id}
                    className={`menu-item drd-opt${kind === opt.id ? " active" : ""}`}
                    onClick={() => {
                      setKind(opt.id);
                      setOpenDropdown(null);
                    }}
                  >
                    <span>{opt.label}</span>
                    {kind === opt.id && <Check size={14} />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="drd-field">
          <span>Common</span>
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
        </div>

        {fixedRule && (
          <div className="drd-fixed-card">
            <div className="drd-seg-row">
              <span className="drd-seg-label">Next time from</span>
              <div
                className="drd-seg"
                role="group"
                aria-label="Next time from"
              >
                <button
                  type="button"
                  className={`drd-seg-btn${repeatFrom === "due" ? " active" : ""}`}
                  aria-pressed={repeatFrom === "due"}
                  onClick={() => setRepeatFrom("due")}
                >
                  Due date
                </button>
                <button
                  type="button"
                  className={`drd-seg-btn${repeatFrom === "done" ? " active" : ""}`}
                  aria-pressed={repeatFrom === "done"}
                  onClick={() => setRepeatFrom("done")}
                >
                  Done date
                </button>
              </div>
            </div>

            <p className="drd-helper">
              {fixedRepeatHelperText(fixedRule, date, todayDay)}
            </p>

            <div className="drd-seg-row">
              <span className="drd-seg-label">Repeat until</span>
              <div className="drd-seg" role="group" aria-label="Repeat until">
                <button
                  type="button"
                  className={`drd-seg-btn${untilMode === "forever" ? " active" : ""}`}
                  aria-pressed={untilMode === "forever"}
                  onClick={() => setUntilMode("forever")}
                >
                  Forever
                </button>
                <button
                  type="button"
                  className={`drd-seg-btn${untilMode === "on_date" ? " active" : ""}`}
                  aria-pressed={untilMode === "on_date"}
                  onClick={() => {
                    setUntilMode("on_date");
                    if (!untilDate) setUntilDate(addDaysIso(anchorDate, 180));
                  }}
                >
                  On date
                </button>
              </div>
            </div>

            {untilMode === "on_date" && (
              <input
                type="date"
                aria-label="Repeat until date"
                className="drd-until-input"
                value={untilDate}
                onChange={(e) => setUntilDate(e.target.value)}
              />
            )}

            <div className="drd-occ-box">
              <div className="drd-occ-label">Next occurrences</div>
              <div className="drd-occ-list">
                {fixedOccurrences.map((occ, idx) => (
                  <Fragment key={`${occ.iso}-${idx}`}>
                    {idx > 0 && <span className="drd-occ-arrow">→</span>}
                    <span
                      className={`drd-occ-pill${
                        idx === 0
                          ? occ.overdue
                            ? " overdue"
                            : " current"
                          : ""
                      }`}
                    >
                      {formatShortDate(occ.iso)}
                      {idx === 0 && occ.overdue ? " (overdue)" : ""}
                    </span>
                  </Fragment>
                ))}
              </div>
            </div>
          </div>
        )}

        {kind === "within_period" && (
          <div className="drd-within-card">
            <div className="drd-row-2">
              <div className="drd-field">
                <span>Period</span>
                <div className="drd-select-wrap" data-drd-select>
                  <button
                    type="button"
                    className={`drd-select-btn${openDropdown === "period" ? " open" : ""}`}
                    aria-label="Repeat period"
                    aria-haspopup="listbox"
                    aria-expanded={openDropdown === "period"}
                    onClick={() =>
                      setOpenDropdown(
                        openDropdown === "period" ? null : "period",
                      )
                    }
                  >
                    <span>
                      {period === "week"
                        ? weekLabel
                        : period === "month"
                          ? "Each month"
                          : "Each quarter"}
                    </span>
                    <ChevronDown size={14} className="drd-select-chev" />
                  </button>
                  {openDropdown === "period" && (
                    <div
                      className="menu drd-select-menu"
                      role="listbox"
                      aria-label="Period options"
                    >
                      {(
                        [
                          ["week", weekLabel],
                          ["month", "Each month"],
                          ["quarter", "Each quarter"],
                        ] as Array<[RepeatPeriodUnit, string]>
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          role="option"
                          aria-selected={period === val}
                          className={`menu-item drd-opt${period === val ? " active" : ""}`}
                          onClick={() => {
                            setPeriod(val);
                            setOpenDropdown(null);
                          }}
                        >
                          <span>{label}</span>
                          {period === val && <Check size={14} />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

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
              <span>Last day of period</span>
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
        {activeChannels !== undefined && (
          <div
            className="drd-channels-bar"
            role="region"
            aria-label="Reminder channels"
          >
            <span className="drd-channels-list">
              <span>Delivering via</span>
              {activeChannels.length > 0 ? (
                activeChannels.map((ch) => (
                  <span key={ch} className={`pill ch-${ch}`}>
                    {ch === "telegram" ? "Telegram" : "Discord"}
                  </span>
                ))
              ) : (
                <span>No channel connected</span>
              )}
            </span>
            {onConfigureChannels ? (
              <button
                type="button"
                className="drd-channels-link"
                onClick={onConfigureChannels}
              >
                Configure →
              </button>
            ) : (
              <a
                href="/workspace/settings?tab=notifications"
                className="drd-channels-link"
              >
                Configure →
              </a>
            )}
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
