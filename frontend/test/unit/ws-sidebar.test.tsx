import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import { Sidebar } from "../../src/workspace/Sidebar";

const mutate = vi.fn().mockResolvedValue(true);
vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({ user: { email: "alex@example.com" } }),
}));
vi.mock("../../src/workspace/store", () => ({
  useWorkspace: () => ({
    board: {
      folders: {
        f: { id: "f", name: "Ship", parent_id: "", sort_key: "a0" },
        g: { id: "g", name: "Ops", parent_id: "f", sort_key: "a0" },
      },
      tasks: {
        a: { id: "a", folder_id: "f", status: "open" },
        b: { id: "b", folder_id: "g", status: "open" },
        c: { folder_id: "g", status: "done" },
      },
    },
    view: {
      summary: { a: { status: "waiting" }, b: { status: "ready" } },
      next_tasks: ["b"],
    },
    seq: 7,
    syncState: "synced",
    mutate,
  }),
}));
function setup(path = "/next") {
  const onSearch = vi.fn();
  render(
    <MemoryRouter initialEntries={[path]}>
      <Sidebar onCollapse={vi.fn()} onSearch={onSearch} />
    </MemoryRouter>,
  );
  return onSearch;
}
it("includes descendants in counts while individual branches or all are collapsed", () => {
  setup();
  expect(screen.getByText("Ship")).toHaveTextContent("1/2");
  expect(screen.getByText("Ops")).toHaveTextContent("1/1");
  fireEvent.click(screen.getByLabelText("Collapse Ship"));
  expect(screen.queryByText("Ops")).toBeNull();
  expect(screen.getByText("Ship")).toHaveTextContent("1/2");
  fireEvent.click(screen.getByLabelText("Expand Ship"));
  fireEvent.click(screen.getByText("Collapse all"));
  expect(screen.queryByText("Ops")).toBeNull();
  fireEvent.click(screen.getByText("Expand all"));
  expect(screen.getByText("Ops")).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("Synced · seq #7");
});
it("forwards search text immediately", () => {
  const search = setup();
  fireEvent.change(screen.getByRole("searchbox"), {
    target: { value: "plan" },
  });
  expect(search).toHaveBeenCalledWith("plan");
});
it("creates a folder inside the current folder", async () => {
  setup("/folders/f");
  fireEvent.click(screen.getByText("New folder"));
  fireEvent.change(screen.getByLabelText("Folder name"), {
    target: { value: " Docs " },
  });
  fireEvent.click(screen.getByLabelText("Create folder"));
  await waitFor(() =>
    expect(screen.queryByLabelText("Folder name")).toBeNull(),
  );
  expect(mutate).toHaveBeenCalledWith(
    [
      {
        type: "create_folder",
        folder: expect.objectContaining({
          name: "Docs",
          parent_id: "f",
          sort_key: "a1",
        }),
      },
    ],
    "Created Docs",
  );
});
