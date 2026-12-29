import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { expect, it, vi } from "vitest";
import { Sidebar } from "../../src/workspace/Sidebar";

const mutate = vi.fn().mockResolvedValue(true);
const todayIso = new Intl.DateTimeFormat("sv-SE", { timeZone: "UTC" }).format(
  new Date(),
);
vi.mock("../../src/workspace/store", () => ({
  useWorkspace: () => ({
    board: {
      timezone: "UTC",
      folders: {
        f: {
          id: "f",
          name: "Ship",
          parent_id: "",
          sort_key: "a0",
          pinned: false,
          version: 1,
        },
        p: {
          id: "p",
          name: "Pinned Project",
          parent_id: "",
          sort_key: "a9",
          pinned: true,
          version: 1,
        },
        g: {
          id: "g",
          name: "Ops",
          parent_id: "f",
          sort_key: "a0",
          pinned: false,
          version: 1,
        },
      },
      tasks: {
        inbox1: {
          id: "inbox1",
          folder_id: "",
          sort_key: "a0",
          status: "open",
          due: todayIso,
        },
        a: { id: "a", folder_id: "f", sort_key: "a2", status: "open" },
        b: { id: "b", folder_id: "g", status: "open" },
        c: { id: "c", folder_id: "g", status: "done" },
      },
    },
    view: {
      summary: {
        inbox1: { status: "ready", effective_deadline: todayIso },
        a: { status: "waiting", effective_deadline: "" },
        b: { status: "ready", effective_deadline: "" },
      },
      next_tasks: ["inbox1", "b"],
    },
    seq: 7,
    syncState: "synced",
    mutate,
  }),
}));

function setup(path = "/today") {
  const onOpenCommandPalette = vi.fn();
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="*"
          element={
            <>
              <Sidebar onOpenCommandPalette={onOpenCommandPalette} />
              <div data-testid="route-probe" />
            </>
          }
        />
        <Route path="/history" element={<h1>History Route</h1>} />
      </Routes>
    </MemoryRouter>,
  );
  return onOpenCommandPalette;
}

it("renders Today (with 3-dot History menu), Calendar, pinned folders first, and Settings footer", () => {
  const openPalette = setup("/today");
  expect(screen.getByRole("link", { name: /Today/ })).toHaveTextContent("2");
  expect(screen.queryByRole("link", { name: /^Next/ })).toBeNull();
  expect(screen.getByRole("link", { name: /Calendar/ })).toBeVisible();
  expect(screen.getByRole("link", { name: /Settings/ })).toBeVisible();
  expect(screen.queryByRole("link", { name: /Inbox/ })).toBeNull();
  expect(screen.queryByRole("searchbox")).toBeNull();

  const folderLinks = screen
    .getAllByRole("link")
    .filter((a) => a.getAttribute("href")?.startsWith("/folders/"));
  expect(folderLinks.map((a) => a.getAttribute("href"))).toEqual([
    "/folders/p",
    "/folders/f",
    "/folders/g",
  ]);
  expect(screen.getByRole("link", { name: /Ship/ })).toHaveTextContent("1/2");
  expect(screen.getByRole("link", { name: /Ops/ })).toHaveTextContent("1/1");
  expect(screen.getByRole("link", { name: /Ship/ })).not.toHaveClass("on");

  fireEvent.click(screen.getByLabelText("Open command palette"));
  expect(openPalette).toHaveBeenCalledOnce();

  fireEvent.click(screen.getByLabelText("Collapse all"));
  expect(screen.queryByText("Ops")).toBeNull();
  fireEvent.click(screen.getByLabelText("Expand all"));
  expect(screen.getByText("Ops")).toBeVisible();

  fireEvent.click(screen.getByLabelText("Today options"));
  const histItem = screen.getByRole("menuitem", { name: /History/ });
  expect(histItem).toHaveTextContent("G H");
  fireEvent.click(histItem);
  expect(screen.getByRole("heading", { name: "History Route" })).toBeVisible();
});

it("offers 5-item folder context menu via right-click or button with Pin to top and creates a subfolder", async () => {
  setup("/folders/f");
  fireEvent.contextMenu(screen.getByRole("link", { name: /Ship/ }));
  expect(
    screen.getAllByRole("menuitem").map((m) => m.textContent),
  ).toEqual([
    "Pin to top",
    "Rename folder",
    "Color and icon",
    "New subfolder",
    "Delete folder…",
  ]);

  fireEvent.click(screen.getByRole("menuitem", { name: "Pin to top" }));
  await waitFor(() =>
    expect(mutate).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          type: "update_folder",
          folder: expect.objectContaining({ id: "f", pinned: true }),
        }),
      ],
      "Pinned Ship",
    ),
  );

  fireEvent.click(screen.getByLabelText("New folder"));
  fireEvent.change(screen.getByLabelText("Folder name"), {
    target: { value: " Docs " },
  });
  fireEvent.click(screen.getByLabelText("Create folder"));
  await waitFor(() =>
    expect(screen.queryByLabelText("Folder name")).toBeNull(),
  );
});

it("moves a dragged task into a folder on drop", async () => {
  mutate.mockClear();
  setup("/inbox");
  const shipLink = screen.getByRole("link", { name: /Ship/ });
  const row = shipLink.closest(".sb-tree-row")!;
  const dataTransfer = {
    types: ["application/x-taskflow-task-id"],
    dropEffect: "none",
    getData: (mime: string) =>
      mime === "application/x-taskflow-task-id" ? "inbox1" : "",
  };
  fireEvent.dragOver(row, { dataTransfer });
  expect(row).toHaveClass("drop-target");
  fireEvent.drop(row, { dataTransfer });
  await waitFor(() =>
    expect(mutate).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          type: "update_task",
          task: expect.objectContaining({
            id: "inbox1",
            folder_id: "f",
            sort_key: "a3",
          }),
        }),
      ],
      expect.stringMatching(/Moved/),
    ),
  );
});
