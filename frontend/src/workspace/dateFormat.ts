import { plusDays } from "./shortSyntax";

export interface SmartDateDisplay {
  label: string;
  clock: boolean;
  tone?: "overdue" | "today";
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function parseDatePart(dateIso: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return null;
  const d = new Date(`${dateIso}T00:00:00Z`);
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== dateIso) {
    return null;
  }
  return d;
}

/**
 * Formats an ISO date (`YYYY-MM-DD`) or datetime (`YYYY-MM-DDTHH:mm`) relative to `todayIso`:
 * - Today + time -> `17:00` (clock=true, tone="today")
 * - Today (date only) -> `Today` (clock=true, tone="today")
 * - Tomorrow -> `Tomorrow` (or `Tomorrow 17:00`, clock=true)
 * - Later this Mon–Sun week -> weekday abbreviation `Wed` (or `Wed 17:00`)
 * - Next week+ or overdue -> short date `Jan 5` (or `Jan 5 17:00`), overdue tone if before `todayIso`
 */
export function formatSmartDate(
  iso: string,
  todayIso: string,
  options?: { isOpen?: boolean },
): SmartDateDisplay | null {
  const trimmed = iso.trim();
  if (!trimmed) return null;

  const datePart = trimmed.slice(0, 10);
  const rawTime = trimmed.length > 10 ? trimmed.slice(11, 16) : "";
  const timePart = rawTime && rawTime !== "24:00" && rawTime !== "00:00" ? rawTime : "";

  const target = parseDatePart(datePart);
  const today = parseDatePart(todayIso);
  if (!target || !today) {
    return { label: trimmed.replace("T", " "), clock: Boolean(timePart) };
  }

  const isOpen = options?.isOpen ?? true;
  const diffDays = Math.round(
    (target.getTime() - today.getTime()) / 86_400_000,
  );

  if (diffDays === 0) {
    return {
      label: timePart || "Today",
      clock: true,
      tone: isOpen ? "today" : undefined,
    };
  }

  if (diffDays === 1 && datePart === plusDays(todayIso, 1)) {
    return {
      label: timePart ? `Tomorrow ${timePart}` : "Tomorrow",
      clock: true,
    };
  }

  // Remaining days of the current Mon–Sun week (Mon=1..Sun=7)
  const todayDow = today.getUTCDay() === 0 ? 7 : today.getUTCDay();
  const daysUntilSunday = 7 - todayDow;
  if (diffDays >= 2 && diffDays <= daysUntilSunday) {
    const weekday = WEEKDAYS[target.getUTCDay()];
    return {
      label: timePart ? `${weekday} ${timePart}` : weekday,
      clock: Boolean(timePart),
    };
  }

  const shortDate = `${MONTHS[target.getUTCMonth()]} ${target.getUTCDate()}`;
  return {
    label: timePart ? `${shortDate} ${timePart}` : shortDate,
    clock: Boolean(timePart),
    tone: isOpen && diffDays < 0 ? "overdue" : undefined,
  };
}
