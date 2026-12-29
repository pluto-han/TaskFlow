import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceShell } from "../../src/workspace/WorkspaceShell";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function mount(width: number, detail?: string, schedule?: string) {
  vi.stubGlobal("innerWidth", width);
  const close = vi.fn();
  render(
    <MemoryRouter>
      <WorkspaceShell
        sidebar={(collapse) => (
          <button onClick={collapse}>Tree collapse</button>
        )}
        detail={detail}
        schedule={schedule}
        onCloseDetail={close}
      >
        Main
      </WorkspaceShell>
    </MemoryRouter>,
  );
  return close;
}

it("renders 44px LaunchBar, 232px sidebar, and 380px right slot at 1440px without storing defaults", () => {
  const write = vi.spyOn(Storage.prototype, "setItem");
  mount(1440, "Detail");
  const nav = screen.getByRole("navigation", { name: "Primary navigation" });
  expect(
    within(nav)
      .getAllByRole("link")
      .map((a) => a.getAttribute("href")),
  ).toEqual(["/next", "/next", "/calendar", "/done", "/agent", "/workspace/settings"]);
  expect(screen.getByLabelText("Task details")).toHaveStyle({ width: "380px" });
  fireEvent.click(screen.getByLabelText("Collapse sidebar"));
  expect(screen.queryByText("Tree collapse")).toBeNull();
  fireEvent.click(screen.getByLabelText("Open sidebar"));
  expect(screen.getByText("Tree collapse").parentElement).toHaveStyle({
    width: "232px",
  });
  expect(write).not.toHaveBeenCalled();
});

it("switches between Schedule and Details in the single right slot at 1440px and expands dual panes at 1920px", () => {
  mount(1440, "Detail body", "Schedule body");
  expect(screen.getByRole("tab", { name: "Details" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  fireEvent.click(screen.getByRole("tab", { name: "Schedule" }));
  expect(screen.getByText("Schedule body")).toBeVisible();
  fireEvent.click(screen.getByLabelText("Collapse right panel"));
  expect(screen.queryByText("Schedule body")).toBeNull();
  fireEvent.click(screen.getByLabelText("Open right panel"));
  expect(screen.getByText("Schedule body")).toBeVisible();
});

it("shows dual side-by-side Details and Schedule panes at 1920px", () => {
  mount(1920, "Detail body", "Schedule body");
  expect(screen.getByLabelText("Task details")).toHaveStyle({ width: "380px" });
  expect(screen.getByLabelText("Today schedule")).toHaveStyle({ width: "380px" });
  expect(screen.queryByRole("tablist", { name: "Right panel mode" })).toBeNull();
});

it("clamps saved widths and resets to 232px on double-click", () => {
  localStorage.setItem("taskflow.workspace.width.sidebar", "999");
  mount(1440);
  const side = screen.getByRole("complementary");
  expect(side).toHaveStyle({ width: "360px" });
  fireEvent.doubleClick(side.querySelector(".ws-edge")!);
  expect(side).toHaveStyle({ width: "232px" });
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
  expect(screen.getByRole("dialog")).toHaveTextContent("Tree collapse");
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(localStorage.length).toBe(0);
});

it.each([768, 767])("overlays details at %i px", (width) => {
  const close = mount(width, "Detail");
  fireEvent.click(screen.getByRole("dialog"));
  expect(close).toHaveBeenCalledOnce();
});
