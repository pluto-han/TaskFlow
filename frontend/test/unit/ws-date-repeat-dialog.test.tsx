import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DateRepeatDialog } from "../../src/workspace/DateRepeatDialog";

describe("DateRepeatDialog (Within period)", () => {
  it("renders Within period preset last and previews current & next 2 windows", () => {
    const onSave = vi.fn();
    render(
      <DateRepeatDialog
        open
        initialDate="2025-12-31"
        todayIso="2025-12-31"
        weekStart="monday"
        onSave={onSave}
        onClose={vi.fn()}
      />,
    );

    const presetGroup = screen.getByRole("group", { name: "Repeat presets" });
    const buttons = Array.from(presetGroup.querySelectorAll("button")).map(
      (b) => b.textContent,
    );
    expect(buttons).toEqual([
      "Weekdays",
      "Biweekly",
      "End of month",
      "Within period",
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Within period" }));
    expect(screen.getByText("Dec 29 – Jan 4")).toBeInTheDocument();
    expect(screen.getByText("Jan 5 – Jan 11")).toBeInTheDocument();
    expect(screen.getByText("Jan 12 – Jan 18")).toBeInTheDocument();

    fireEvent.change(
      screen.getByLabelText("Target completions per period"),
      { target: { value: "3" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(onSave).toHaveBeenCalledWith({
      date: "2026-01-04",
      rule: {
        kind: "within_period",
        period: "week",
        target_count: 3,
        progress: 0,
        reminder_time: "09:00",
        from: "due",
      },
    });
  });

  it("renders quick dates and fixed Monthly repeat preview with month-end clamping (C28a)", () => {
    const onSave = vi.fn();
    render(
      <DateRepeatDialog
        open
        initialDate="2026-12-31"
        initialRule={{ kind: "monthly", from: "due" }}
        todayIso="2026-12-28"
        weekStart="monday"
        onSave={onSave}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Today" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tomorrow" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Next Monday" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Dec 31")).toBeInTheDocument();
    expect(screen.getByText("Jan 31")).toBeInTheDocument();
    expect(screen.getByText("Feb 28")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith({
      date: "2026-12-31",
      rule: {
        kind: "monthly",
        from: "due",
      },
    });
  });

  it("shows overdue badge, Done date toggle, and Repeat until date input (C28b)", () => {
    const onSave = vi.fn();
    render(
      <DateRepeatDialog
        open
        initialDate="2026-12-23"
        initialRule={{ kind: "monthly", from: "due" }}
        todayIso="2026-12-28"
        weekStart="monday"
        onSave={onSave}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText("5d overdue")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Done date" }));
    fireEvent.click(screen.getByRole("button", { name: "On date" }));
    fireEvent.change(screen.getByLabelText("Repeat until date"), {
      target: { value: "2027-06-30" },
    });

    expect(screen.getByText("Dec 23 (overdue)")).toBeInTheDocument();
    expect(screen.getByText("Jan 28")).toBeInTheDocument();
    expect(screen.getByText("Feb 28")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith({
      date: "2026-12-23",
      rule: {
        kind: "monthly",
        from: "done",
        until: "2027-06-30",
      },
    });
  });

  it("keeps Due date empty by default when initialDate is blank", () => {
    const onSave = vi.fn();
    render(
      <DateRepeatDialog
        open
        initialDate=""
        todayIso="2026-12-28"
        weekStart="monday"
        onSave={onSave}
        onClose={vi.fn()}
      />,
    );

    const dueInput = screen.getByLabelText("Due date") as HTMLInputElement;
    expect(dueInput.value).toBe("");

    fireEvent.click(screen.getByRole("button", { name: "Weekdays" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith({
      date: "",
      rule: {
        kind: "weekdays",
        from: "due",
      },
    });
  });
});
