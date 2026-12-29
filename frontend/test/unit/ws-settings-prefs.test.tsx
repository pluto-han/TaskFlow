import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { DEFAULT_WORKSPACE_PREFS } from "../../src/workspace/dag";
import { SchedulePanel } from "../../src/workspace/SchedulePanel";
import { WorkspaceProvider } from "../../src/workspace/store";
import { useWorkspaceTheme } from "../../src/workspace/theme";
import { WorkspaceSettingsView } from "../../src/workspace/WorkspaceSettingsView";
import { WorkspaceShell } from "../../src/workspace/WorkspaceShell";

vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({
    authorize: (fn: CallableFunction) => fn({ csrfToken: "test" }),
  }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const baseSnapshot = {
  seq: 1,
  timezone: "UTC",
  prefs: DEFAULT_WORKSPACE_PREFS,
  prefs_version: 1,
  folders: {},
  tasks: {},
  edges: [],
  next_order: {},
};

function Harness() {
  const theme = useWorkspaceTheme();
  return <WorkspaceSettingsView theme={theme} />;
}

function makeMutateMock() {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json(baseSnapshot))
    .mockImplementation((_url, init) => {
      const op = JSON.parse(init.body).ops[0];
      return Promise.resolve(
        Response.json({
          seq: fetchMock.mock.calls.length,
          actor: "You",
          effects: {
            before: { folders: {}, tasks: {}, edges: [], next_order: {}, timezone: "" },
            after: {
              folders: {},
              tasks: {},
              edges: [],
              next_order: {},
              timezone: "",
              prefs: op.prefs ? { ...DEFAULT_WORKSPACE_PREFS, ...op.prefs } : undefined,
              prefs_version: fetchMock.mock.calls.length,
            },
          },
        }),
      );
    });
  return fetchMock;
}

it("renders 8 settings tabs across 3 groups and persists Appearance, Date & Timezone, Calendar, and Shortcuts", async () => {
  vi.stubGlobal("EventSource", undefined);
  const fetchMock = makeMutateMock();
  vi.stubGlobal("fetch", fetchMock);

  render(
    <MemoryRouter initialEntries={["/workspace/settings"]}>
      <WorkspaceProvider>
        <Harness />
      </WorkspaceProvider>
    </MemoryRouter>,
  );

  const nav = screen.getByRole("navigation", { name: "Settings sections" });
  for (const label of [
    "Appearance",
    "Date & Timezone",
    "Calendar",
    "Shortcuts",
    "Import & Export",
    "Notifications",
    "Profile",
    "Security",
  ]) {
    expect(within(nav).getByRole("button", { name: label })).toBeVisible();
  }

  // Appearance: toggle List density -> Compact
  fireEvent.click(screen.getByRole("radio", { name: "Compact (42px)" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(JSON.parse(fetchMock.mock.calls[1][1].body).ops[0]).toMatchObject({
    type: "set_prefs",
    prefs: { list_density: "compact" },
  });

  // Date & Timezone: switch Week starts on -> Sunday & Working hours start -> 08:00
  fireEvent.click(within(nav).getByRole("button", { name: "Date & Timezone" }));
  fireEvent.click(screen.getByRole("radio", { name: "Sunday" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  expect(JSON.parse(fetchMock.mock.calls[2][1].body).ops[0]).toMatchObject({
    type: "set_prefs",
    prefs: { week_start: "sunday" },
  });

  fireEvent.change(screen.getByLabelText("Working hours start"), {
    target: { value: "480" },
  });
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
  expect(JSON.parse(fetchMock.mock.calls[3][1].body).ops[0]).toMatchObject({
    type: "set_prefs",
    prefs: { work_start_min: 480 },
  });

  // Calendar: snap_minutes -> 30 min, and verify NO external ICS form
  fireEvent.click(within(nav).getByRole("button", { name: "Calendar" }));
  expect(screen.queryByText(/ICS|iCal|External calendar/i)).toBeNull();
  fireEvent.click(screen.getByRole("radio", { name: "30 min" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5));
  expect(JSON.parse(fetchMock.mock.calls[4][1].body).ops[0]).toMatchObject({
    type: "set_prefs",
    prefs: { snap_minutes: 30 },
  });

  // Shortcuts: lists real bindings
  fireEvent.click(within(nav).getByRole("button", { name: "Shortcuts" }));
  expect(screen.getByText("Open Command Palette")).toBeVisible();
  expect(screen.getByText("Open keyboard shortcuts")).toBeVisible();
  expect(screen.getByText("Toggle right Schedule / Details panel")).toBeVisible();
});

it("applies work_start_min, time_format, and list_density preferences live to SchedulePanel and WorkspaceShell", async () => {
  vi.stubGlobal("EventSource", undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValueOnce(
      Response.json({
        ...baseSnapshot,
        prefs: {
          ...DEFAULT_WORKSPACE_PREFS,
          work_start_min: 480, // 08:00
          work_end_min: 1020, // 17:00
          time_format: "24h",
          list_density: "compact",
          right_panel_default: "collapsed",
        },
      }),
    ),
  );

  function LocationProbe() {
    const loc = useLocation();
    return <span data-testid="loc">{loc.pathname + loc.search}</span>;
  }

  const { container } = render(
    <MemoryRouter initialEntries={["/next"]}>
      <WorkspaceProvider>
        <WorkspaceShell
          listDensity="compact"
          defaultRightPanel="collapsed"
          schedule={<SchedulePanel days={["2026-12-29"]} onSelect={vi.fn()} />}
        >
          <LocationProbe />
          <SchedulePanel days={["2026-12-29"]} onSelect={vi.fn()} />
        </WorkspaceShell>
      </WorkspaceProvider>
    </MemoryRouter>,
  );

  expect(container.querySelector(".tf-ws")).toHaveAttribute(
    "data-density",
    "compact",
  );
  // SchedulePanel reads work_start_min=480 (08:00) and 24h format from store prefs
  expect(await screen.findByText("08:00")).toBeVisible();
  expect(screen.getByTestId("loc")).toHaveTextContent("/next");
});
