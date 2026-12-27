import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NextView } from "../../src/workspace/NextView";
import { WorkspaceProvider } from "../../src/workspace/store";

vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({
    authorize: (fn: CallableFunction) => fn({ csrfToken: "test" }),
  }),
}));
const empty = {
  timezone: "Pacific/Kiritimati",
  folders: {},
  tasks: {},
  next_order: {},
  edges: [],
  seq: 0,
};
function task(id: string, due = "") {
  return {
    id,
    title: id,
    description: "",
    status: "open",
    due,
    due_from: "",
    sort_key: "a0",
    start_date: "",
    version: 1,
    folder_id: "",
  };
}
const plan = {
  ...empty,
  tasks: { Plan: task("Plan"), Launch: task("Launch", "2026-12-28") },
  edges: [{ before_id: "Plan", after_id: "Launch" }],
};
const fetchMock = vi.fn();
function setup(snapshot: object) {
  vi.stubGlobal("EventSource", undefined);
  vi.stubGlobal(
    "fetch",
    fetchMock.mockReset().mockResolvedValueOnce(Response.json(snapshot)),
  );
  const select = vi.fn();
  render(
    <WorkspaceProvider>
      <NextView onSelect={select} />
    </WorkspaceProvider>,
  );
  return select;
}
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});
it("groups effective deadlines by the workspace calendar date", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-27T18:00Z"));
  setup({
    ...plan,
    tasks: {
      ...plan.tasks,
      Late: task("Late", "2026-12-27"),
      Future: task("Future", "2026-12-29"),
      Free: task("Free"),
    },
  });
  await screen.findByText("Plan");
  for (const [name, title] of [
    ["Overdue", "Late"],
    ["Today", "Plan"],
    ["Upcoming", "Future"],
    ["Anytime", "Free"],
  ]) {
    expect(
      within(screen.getByRole("region", { name })).getByText(title),
    ).toBeVisible();
  }
  expect(screen.getByText(/inherited/)).toBeVisible();
});
it("reveals downstream tasks on demand and selects one", async () => {
  const select = setup(plan);
  const toggle = await screen.findByLabelText("Downstream tasks for Plan");
  expect(localStorage.length).toBe(0);
  expect(screen.queryByText("Launch")).toBeNull();
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  fireEvent.click(screen.getByText("Launch"));
  expect(select).toHaveBeenCalledWith("Launch");
  fireEvent.click(toggle);
  expect(screen.queryByText("Launch")).toBeNull();
});
it("highlights a newly ready task before the completion request resolves", async () => {
  setup(plan);
  let resolve!: (r: Response) => void;
  fetchMock.mockReturnValueOnce(
    new Promise<Response>((r) => {
      resolve = r;
    }),
  );
  fireEvent.click(await screen.findByLabelText("Complete Plan"));
  expect((await screen.findByText("Launch")).closest(".ws-task")).toHaveClass(
    "unlocked",
  );
  expect(screen.queryByText("Plan")).toBeNull();
  const { ops } = JSON.parse(fetchMock.mock.calls[1][1].body);
  expect(ops[0]).toMatchObject({
    type: "update_task",
    expected_version: 1,
    task: { id: "Plan", status: "done" },
  });
  await act(async () =>
    resolve(
      Response.json({
        seq: 1,
        effects: {
          before: empty,
          after: { ...empty, tasks: { Plan: ops[0].task } },
        },
      }),
    ),
  );
  expect(screen.getByText("Launch")).toBeVisible();
});
it("loads the example plan from an empty workspace", async () => {
  setup(empty);
  fetchMock.mockResolvedValueOnce(
    Response.json({ seq: 1, effects: { before: empty, after: plan } }),
  );
  fireEvent.click(await screen.findByText('Load "Ship v1.0" example plan'));
  expect(await screen.findByText("Plan")).toBeVisible();
  expect(fetchMock).toHaveBeenLastCalledWith(
    "/api/v1/example-plan",
    expect.objectContaining({ method: "POST" }),
  );
});
