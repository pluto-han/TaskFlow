import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { DEFAULT_WORKSPACE_PREFS } from "../../src/workspace/dag";
import { NextView } from "../../src/workspace/NextView";
import { SchedulePanel } from "../../src/workspace/SchedulePanel";
import { Sidebar } from "../../src/workspace/Sidebar";
import { WorkspaceProvider } from "../../src/workspace/store";

vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({
    authorize: (fn: CallableFunction) => fn({ csrfToken: "test" }),
  }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

const today = "2026-12-29";
const snapshot = {
  seq: 1,
  timezone: "UTC",
  prefs: DEFAULT_WORKSPACE_PREFS,
  prefs_version: 1,
  folders: {
    f1: {
      id: "f1",
      parent_id: "",
      name: "Launch",
      color: "#1B7A52",
      icon: "rocket",
      description: "",
      sort_mode: "manual",
      sort_key: "a0",
      archived: false,
      hidden_from_next: false,
      pinned: true,
      version: 1,
    },
  },
  next_order: {},
  edges: [{ before_id: "t1", after_id: "t2" }],
  tasks: {
    t1: {
      id: "t1",
      folder_id: "f1",
      title: "Draft release notes",
      description: "",
      sort_key: "a0",
      status: "open",
      start_date: "",
      due_from: "",
      due: today,
      paused: false,
      archived: false,
      number: 1,
      created_at: 1,
      version: 1,
      estimate_min: 60,
      scheduled_date: today,
      scheduled_start_min: 600,
      scheduled_duration_min: 60,
    },
    t2: {
      id: "t2",
      folder_id: "f1",
      title: "Publish release",
      description: "",
      sort_key: "a1",
      status: "open",
      start_date: "",
      due_from: "",
      due: today,
      paused: false,
      archived: false,
      number: 2,
      created_at: 2,
      version: 1,
      estimate_min: 30,
      scheduled_date: today,
      scheduled_start_min: 660,
      scheduled_duration_min: 30,
    },
  },
};

it("synchronizes task completion across Sidebar counts, NextView unlock, and SchedulePanel status", async () => {
  vi.stubGlobal("EventSource", undefined);
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json(snapshot))
    .mockResolvedValueOnce(
      Response.json({
        seq: 2,
        actor: "You",
        effects: {
          before: {
            folders: {},
            tasks: { t1: snapshot.tasks.t1 },
            edges: [],
            next_order: {},
            timezone: "",
          },
          after: {
            folders: {},
            tasks: {
              t1: {
                ...snapshot.tasks.t1,
                status: "done",
                completed_at: Date.UTC(2026, 11, 29, 10, 0, 0),
                version: 2,
              },
            },
            edges: [],
            next_order: {},
            timezone: "",
          },
        },
      }),
    );
  vi.stubGlobal("fetch", fetchMock);

  const { container } = render(
    <MemoryRouter initialEntries={["/next"]}>
      <WorkspaceProvider>
        <Sidebar onOpenCommandPalette={vi.fn()} selectedTaskId="" />
        <NextView selectedId="" onSelect={vi.fn()} query="" />
        <SchedulePanel days={[today]} onSelect={vi.fn()} />
      </WorkspaceProvider>
    </MemoryRouter>,
  );

  // Initially t1 is ready (1/2 in Sidebar Launch count), t2 is waiting in SchedulePanel
  expect(await screen.findByText("1/2")).toBeVisible();
  expect(container.querySelector(".sched-block.waiting")).not.toBeNull();

  // Complete t1 in NextView
  fireEvent.click(screen.getByLabelText("Complete Draft release notes"));

  // Cross-view sync: Launch count updates to 1/1 (t2 unlocked and ready), SchedulePanel t1 becomes done & t2 ready
  await waitFor(() => {
    expect(screen.getByText("1/1")).toBeVisible();
    expect(container.querySelector(".sched-block.done")).not.toBeNull();
    expect(container.querySelector(".sched-block.waiting")).toBeNull();
  });
});
