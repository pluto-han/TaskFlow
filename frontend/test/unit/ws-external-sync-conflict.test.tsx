import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ExternalSyncConflictDialog } from "../../src/workspace/ExternalSyncConflictDialog";

describe("ExternalSyncConflictDialog", () => {
  const conflict = {
    localEditedAt: Date.now() - 2 * 60_000,
    localTaskCount: 25,
    remoteEditedAt: Date.now() - 6 * 60_000,
    remoteTaskCount: 26,
    localJson: "{}",
    remoteJson: "{}",
  };

  it("renders human-friendly local vs backup comparison and fires all 3 decisions", () => {
    const onResolve = vi.fn();
    render(
      <ExternalSyncConflictDialog
        conflict={conflict}
        onResolve={onResolve}
      />,
    );

    expect(screen.getByText("Backup file has newer changes")).toBeVisible();
    expect(screen.getByText("This browser")).toBeVisible();
    expect(screen.getByText("Backup file")).toBeVisible();
    expect(screen.getByText("25 tasks")).toBeVisible();
    expect(screen.getByText("26 tasks")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Use backup" }));
    expect(onResolve).toHaveBeenLastCalledWith("use_backup");

    fireEvent.click(screen.getByRole("button", { name: "Save copy" }));
    expect(onResolve).toHaveBeenLastCalledWith("save_copy");

    fireEvent.click(screen.getByRole("button", { name: "Overwrite" }));
    expect(onResolve).toHaveBeenLastCalledWith("overwrite");
  });
});
