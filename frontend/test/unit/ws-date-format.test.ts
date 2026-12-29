import { describe, expect, it } from "vitest";
import { formatSmartDate } from "../../src/workspace/dateFormat";

describe("formatSmartDate", () => {
  // Monday 2026-12-28 -> Tue 29, Wed 30, Thu 31, Fri Jan 1, Sat Jan 2, Sun Jan 3, Mon Jan 4
  const monday = "2026-12-28";

  it("formats today with time as HH:mm with clock and today tone", () => {
    expect(formatSmartDate("2026-12-28T17:00", monday)).toEqual({
      label: "17:00",
      clock: true,
      tone: "today",
    });
  });

  it("formats today without time (or 24:00 sentinel) as Today", () => {
    expect(formatSmartDate("2026-12-28", monday)).toEqual({
      label: "Today",
      clock: true,
      tone: "today",
    });
    expect(formatSmartDate("2026-12-28T24:00", monday)).toEqual({
      label: "Today",
      clock: true,
      tone: "today",
    });
  });

  it("formats tomorrow with clock icon", () => {
    expect(formatSmartDate("2026-12-29", monday)).toEqual({
      label: "Tomorrow",
      clock: true,
    });
    expect(formatSmartDate("2026-12-29T09:30", monday)).toEqual({
      label: "Tomorrow 09:30",
      clock: true,
    });
  });

  it("formats remaining days in the current Mon–Sun week as weekday abbreviations across year boundary", () => {
    expect(formatSmartDate("2026-12-30", monday)).toEqual({
      label: "Wed",
      clock: false,
    });
    expect(formatSmartDate("2027-01-01", monday)).toEqual({
      label: "Fri",
      clock: false,
    });
    expect(formatSmartDate("2027-01-03", monday)).toEqual({
      label: "Sun",
      clock: false,
    });
  });

  it("formats next week and beyond as short Month Day", () => {
    expect(formatSmartDate("2027-01-04", monday)).toEqual({
      label: "Jan 4",
      clock: false,
    });
    expect(formatSmartDate("2027-01-05", monday)).toEqual({
      label: "Jan 5",
      clock: false,
    });
  });

  it("marks past open tasks as overdue and omits tone for done tasks", () => {
    expect(formatSmartDate("2026-12-27", monday)).toEqual({
      label: "Dec 27",
      clock: false,
      tone: "overdue",
    });
    expect(formatSmartDate("2026-12-27", monday, { isOpen: false })).toEqual({
      label: "Dec 27",
      clock: false,
      tone: undefined,
    });
  });

  it("handles Sunday as today without spilling into next week weekdays", () => {
    expect(formatSmartDate("2027-01-04", "2027-01-03")).toEqual({
      label: "Tomorrow",
      clock: true,
    });
    expect(formatSmartDate("2027-01-05", "2027-01-03")).toEqual({
      label: "Jan 5",
      clock: false,
    });
  });

  it("returns null for empty strings", () => {
    expect(formatSmartDate("", monday)).toBeNull();
  });
});
