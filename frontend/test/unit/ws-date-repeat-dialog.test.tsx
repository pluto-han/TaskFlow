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
});
