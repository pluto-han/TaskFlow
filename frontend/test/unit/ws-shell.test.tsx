import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceShell } from "../../src/workspace/WorkspaceShell";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});
function mount(width: number, detail?: string) {
  vi.stubGlobal("innerWidth", width);
  const close = vi.fn();
  render(
    <MemoryRouter>
      <WorkspaceShell
        sidebar={(collapse) => (
          <button onClick={collapse}>Collapse sidebar</button>
        )}
        detail={detail}
        onCloseDetail={close}
      >
        Main
      </WorkspaceShell>
    </MemoryRouter>,
  );
  return close;
}
it("collapses and restores the desktop sidebar without storing defaults", () => {
  const write = vi.spyOn(Storage.prototype, "setItem");
  mount(1280, "Detail");
  expect(screen.getByLabelText("Task details")).toHaveStyle({ width: "400px" });
  fireEvent.click(screen.getByText("Collapse sidebar"));
  expect(screen.queryByText("Collapse sidebar")).toBeNull();
  fireEvent.click(screen.getByLabelText("Open sidebar"));
  expect(screen.getByText("Collapse sidebar").parentElement).toHaveStyle({
    width: "272px",
  });
  expect(write).not.toHaveBeenCalled();
});
it("clamps saved widths and only resets on double-click", () => {
  localStorage.setItem("taskflow.workspace.width.sidebar", "999");
  mount(1280);
  const side = screen.getByRole("complementary");
  expect(side).toHaveStyle({ width: "400px" });
  fireEvent.doubleClick(side.querySelector(".ws-edge")!);
  expect(side).toHaveStyle({ width: "272px" });
  expect(localStorage.length).toBe(0);
});
it("opens a mobile drawer over five tabs and closes on Escape", () => {
  mount(390);
  expect(
    within(screen.getByRole("navigation"))
      .getAllByRole("link")
      .map((a) => a.textContent),
  ).toEqual(["Next", "Calendar", "Folders", "Done", "Settings"]);
  fireEvent.click(screen.getByLabelText("Open sidebar"));
  expect(screen.getByRole("dialog")).toHaveTextContent("Collapse sidebar");
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(localStorage.length).toBe(0);
});
it.each([768, 767])("overlays details at %i px", (width) => {
  const close = mount(width, "Detail");
  fireEvent.click(screen.getByRole("dialog"));
  expect(close).toHaveBeenCalledOnce();
});
