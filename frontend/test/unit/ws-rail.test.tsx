import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceProvider } from "../../src/workspace/store";
import { FolderListView } from "../../src/workspace/FolderListView";
vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({ authorize: (fn: CallableFunction) => fn({}) }),
}));
afterEach(() => vi.unstubAllGlobals());
async function setup(ids: string, edges: string[], width = 1200) {
  vi.stubGlobal("innerWidth", width);
  vi.stubGlobal("EventSource", undefined);
  const tasks = Object.fromEntries(
    [...ids].map((id, i) => [
      id,
      {
        id,
        title: id,
        folder_id: "",
        sort_key: "a" + i,
        status: "open",
        due: "",
        start_date: "",
      },
    ]),
  );
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        Response.json({
          seq: 0,
          tasks,
          edges: edges.map(([before_id, after_id]) => ({
            before_id,
            after_id,
          })),
          folders: {},
          next_order: {},
          timezone: "UTC",
        }),
      ),
  );
  const change = vi.fn(),
    select = vi.fn();
  const { container } = render(
    <MemoryRouter>
      <WorkspaceProvider>
        <FolderListView folderId="" onSelect={select} onViewChange={change} />
      </WorkspaceProvider>
    </MemoryRouter>,
  );
  await screen.findByText("A");
  return {
    change,
    select,
    paths: [...container.querySelectorAll(".ws-rail path")],
  };
}
it("orders by dependency before sort key, bends branches and merges, and colors ready sources", async () => {
  const { paths, select } = await setup("DCBA", ["AB", "AC", "BD", "CD"]);
  expect(
    screen.getAllByLabelText(/^Complete /).map((b) => b.ariaLabel),
  ).toEqual(["Complete A", "Complete C", "Complete B", "Complete D"]);
  expect(paths).toHaveLength(4);
  expect(
    paths.filter((p) => p.getAttribute("d")?.includes("C")).length,
  ).toBeGreaterThanOrEqual(2);
  expect(
    paths.filter((p) => p.getAttribute("stroke") === "var(--primary)"),
  ).toHaveLength(2);
  fireEvent.click(screen.getByText("B"));
  expect(select).toHaveBeenCalledWith("B");
});
it.each([
  [390, "ABCDEF", ["AD", "BE", "CF"]],
  [1200, "ABCDEFGHIJ", ["AF", "BG", "CH", "DI", "EJ"]],
] as const)(
  "falls back to circles and offers Graph at %i",
  async (width, ids, edges) => {
    const { paths, change } = await setup(ids, [...edges], width);
    expect(paths).toHaveLength(0);
    expect(screen.getAllByLabelText(/^Complete /)).toHaveLength(ids.length);
    fireEvent.click(screen.getByText(/dependencies in Graph/));
    expect(change).toHaveBeenCalledWith("graph");
  },
);
it("fits four independent lanes on desktop", async () => {
  expect(
    (await setup("ABCDEFGH", ["AE", "BF", "CG", "DH"])).paths,
  ).toHaveLength(4);
});

it("places standalone tasks above the DAG flow ordered newest-created first", async () => {
  vi.stubGlobal("innerWidth", 1200);
  vi.stubGlobal("EventSource", undefined);
  const tasks = {
    p1: {
      id: "p1",
      title: "Plan release",
      folder_id: "ship",
      sort_key: "a0",
      status: "open",
      due: "",
      start_date: "",
      created_at: 100,
      number: 1,
    },
    s1: {
      id: "s1",
      title: "Older standalone",
      folder_id: "ship",
      sort_key: "a1",
      status: "open",
      due: "",
      start_date: "",
      created_at: 200,
      number: 2,
    },
    p2: {
      id: "p2",
      title: "Launch",
      folder_id: "ship",
      sort_key: "a2",
      status: "open",
      due: "",
      start_date: "",
      created_at: 150,
      number: 3,
    },
    s2: {
      id: "s2",
      title: "Newer standalone",
      folder_id: "ship",
      sort_key: "a3",
      status: "open",
      due: "",
      start_date: "",
      created_at: 300,
      number: 4,
    },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      Response.json({
        seq: 0,
        tasks,
        edges: [{ before_id: "p1", after_id: "p2" }],
        folders: { ship: { id: "ship", name: "Ship v1.0", parent_id: "", sort_key: "a0" } },
        next_order: {},
        timezone: "UTC",
      }),
    ),
  );
  render(
    <MemoryRouter>
      <WorkspaceProvider>
        <FolderListView folderId="ship" onSelect={vi.fn()} onViewChange={vi.fn()} />
      </WorkspaceProvider>
    </MemoryRouter>,
  );
  await screen.findByText("Plan release");
  expect(
    screen.getAllByLabelText(/^Complete /).map((b) => b.ariaLabel),
  ).toEqual([
    "Complete Newer standalone",
    "Complete Older standalone",
    "Complete Plan release",
    "Complete Launch",
  ]);
});
