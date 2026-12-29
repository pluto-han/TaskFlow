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

it("renders 44px LaunchBar, 232px sidebar, and 380px right slot at 1440px without storing defaults on mount", () => {
  const write = vi.spyOn(Storage.prototype, "setItem");
  mount(1440, "Detail");
  const nav = screen.getByRole("navigation", { name: "Primary navigation" });
  expect(
    within(nav)
      .getAllByRole("link")
      .map((a) => a.getAttribute("href")),
  ).toEqual(["/next", "/next", "/calendar", "/done", "/agent", "/workspace/settings"]);
  expect(screen.getByLabelText("Task details")).toHaveStyle({ width: "380px" });
  expect(write).not.toHaveBeenCalled();

  fireEvent.click(screen.getByLabelText("Collapse sidebar"));
  expect(screen.queryByText("Tree collapse")).toBeNull();
  expect(JSON.parse(localStorage.getItem("tf-shell-state") ?? "{}")).toMatchObject({
    treeCollapsed: true,
  });
  fireEvent.click(screen.getByLabelText("Open sidebar"));
  expect(screen.getByText("Tree collapse").parentElement).toHaveStyle({
    width: "232px",
  });
});

it("dynamically transitions from 1440px single right slot to 1920px dual panes on resize", () => {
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

  vi.stubGlobal("innerWidth", 1920);
  fireEvent(window, new Event("resize"));
  expect(screen.getByLabelText("Task details")).toHaveStyle({ width: "380px" });
  expect(screen.getByLabelText("Today schedule")).toHaveStyle({ width: "380px" });
  expect(screen.queryByRole("tablist", { name: "Right panel mode" })).toBeNull();
});

it("switches back to Details when detailKey changes while viewing Schedule", () => {
  vi.stubGlobal("innerWidth", 1440);
  const { rerender } = render(
    <MemoryRouter>
      <WorkspaceShell
        sidebar={() => <div>Tree</div>}
        detail="Task A"
        detailKey="t1"
        schedule="Schedule body"
      >
        Main
      </WorkspaceShell>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("tab", { name: "Schedule" }));
  expect(screen.getByRole("tab", { name: "Schedule" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  rerender(
    <MemoryRouter>
      <WorkspaceShell
        sidebar={() => <div>Tree</div>}
        detail="Task B"
        detailKey="t2"
        schedule="Schedule body"
      >
        Main
      </WorkspaceShell>
    </MemoryRouter>,
  );
  expect(screen.getByRole("tab", { name: "Details" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(screen.getByText("Task B")).toBeVisible();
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
