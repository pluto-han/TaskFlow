import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { graphLayout } from "../../src/workspace/graphLayout";
import { GraphView } from "../../src/workspace/GraphView";
import { WorkspaceProvider } from "../../src/workspace/store";
vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({ authorize: (fn: CallableFunction) => fn({}) }),
}));
afterEach(() => vi.unstubAllGlobals());
it.each([true, false])(
  "lays out connected bands and cubic curves across=%s",
  async (across) => {
    const { at, paths, bands } = await graphLayout(
      ["A", "B", "C", "D"],
      [
        ["A", "B"],
        ["C", "D"],
      ],
      across,
      390,
    );
    const axis = across ? "x" : "y";
    expect(at.get("B")![axis]).toBeGreaterThan(at.get("A")![axis]);
    expect(paths.get("A>B")).toMatch(/^M.* C/);
    expect(bands).toHaveLength(2);
  },
);
const edge = { before_id: "A", after_id: "B" };
const empty = {
  seq: 0,
  tasks: {},
  folders: {},
  edges: [],
  next_order: {},
  timezone: "UTC",
};
async function setup(cycle = false) {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("EventSource", undefined);
  const tasks = Object.fromEntries(
    ["A", "B", "C"].map((id, i) => [
      id,
      { id, title: id, number: i + 1, status: "open", folder_id: "", due: "" },
    ]),
  );
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ ...empty, tasks, edges: cycle ? [edge] : [] }),
    )
    .mockResolvedValueOnce(
      cycle
        ? Response.json(
            { error: { code: "CYCLE_DETECTED", cycle_path: ["B", "A", "B"] } },
            { status: 409 },
          )
        : Response.json({
            seq: 1,
            effects: { before: empty, after: { ...empty, edges: [edge] } },
          }),
    );
  vi.stubGlobal("fetch", fetch);
  const select = vi.fn();
  const { container } = render(
    <WorkspaceProvider>
      <GraphView folderId="" onSelect={select} onViewChange={vi.fn()} />
    </WorkspaceProvider>,
  );
  await screen.findByText("A");
  return { fetch, select, container };
}
it("links two nodes, highlights lineage and offers to remove an edge", async () => {
  const { fetch, select, container } = await setup();
  fireEvent.click(screen.getByText("Link"));
  fireEvent.click(screen.getByText("A"));
  expect(screen.getByRole("status")).toHaveTextContent('after "A"');
  fireEvent.click(screen.getByText("B"));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(JSON.parse(fetch.mock.calls[1][1].body).ops).toEqual([
    { type: "add_dependency", edge },
  ]);
  await waitFor(() =>
    expect(container.querySelector(".react-flow__edge-path")).toBeTruthy(),
  );
  fireEvent.click(screen.getByText("B"));
  expect(select).toHaveBeenCalledWith("B");
  expect(container.querySelectorAll(".ws-lit")).toHaveLength(2);
  fireEvent.click(container.querySelector(".react-flow__edge-path")!);
  expect(screen.getByRole("dialog")).toHaveTextContent("Remove dependency");
});
it("keeps the graph and prerequisite after a cycle error", async () => {
  await setup(true);
  const b = screen.getByText("B");
  fireEvent.click(screen.getByText("Link"));
  fireEvent.click(b);
  fireEvent.click(screen.getByText("A"));
  expect(await screen.findByRole("dialog")).toHaveTextContent(
    "#2 B → #1 A → #2 B",
  );
  fireEvent.click(screen.getByText("Close"));
  expect(screen.getByText("B")).toBe(b);
  expect(screen.getByRole("status")).toHaveTextContent('after "B"');
});
it("toggles link mode with K and consumes Escape before outer listeners", async () => {
  await setup();
  const outer = vi.fn();
  window.addEventListener("keydown", outer);
  try {
    const linkButton = screen.getByRole("button", { name: "Link" });
    expect(linkButton).toHaveAttribute("aria-pressed", "false");
    fireEvent.keyDown(document.body, { key: "k" });
    expect(linkButton).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Select prerequisite task",
    );
    outer.mockClear();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(linkButton).toHaveAttribute("aria-pressed", "false");
    expect(outer).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(outer).toHaveBeenCalledOnce();
    fireEvent.keyDown(document.body, { key: "K" });
    expect(linkButton).toHaveAttribute("aria-pressed", "true");
    fireEvent.keyDown(document.body, { key: "k" });
    expect(linkButton).toHaveAttribute("aria-pressed", "false");
  } finally {
    window.removeEventListener("keydown", outer);
  }
});
