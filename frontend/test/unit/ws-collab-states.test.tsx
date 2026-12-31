import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../../src/auth/AuthProvider";
import { DetailPane } from "../../src/workspace/DetailPane";
import { FolderListView } from "../../src/workspace/FolderListView";
import { NextView } from "../../src/workspace/NextView";
import { UndoSnackbar } from "../../src/workspace/UndoSnackbar";
import { WorkspaceProvider } from "../../src/workspace/store";
import type { WorkspaceBoard } from "../../src/workspace/dag";
import type { WorkspaceStorageDriver } from "../../src/workspace/storage/driver";

function makeCollabBoard(): WorkspaceBoard {
  return {
    folders: {
      viewerFolder: {
        id: "viewerFolder",
        parent_id: "",
        name: "Q4 Roadmap",
        color: "#0f766e",
        icon: "folder",
        description: "",
        sort_mode: "manual",
        sort_key: "a0",
        archived: false,
        hidden_from_next: false,
        version: 1,
        role: "viewer",
        owner_id: "u-alex",
        owner_handle: "alex",
        share_root_id: "viewerFolder",
        members: [
          { user_id: "u-alex", handle: "alex", role: "owner", assigned_count: 1 },
          { user_id: "u-maya", handle: "maya", role: "viewer", assigned_count: 0 },
        ],
      },
      sharedEdit: {
        id: "sharedEdit",
        parent_id: "",
        name: "Ship v1.0",
        color: "#1b7a52",
        icon: "folder",
        description: "",
        sort_mode: "manual",
        sort_key: "a1",
        archived: false,
        hidden_from_next: false,
        version: 1,
        role: "editor",
        owner_id: "u-alex",
        owner_handle: "alex",
        share_root_id: "sharedEdit",
        members: [
          { user_id: "u-alex", handle: "alex", role: "owner", assigned_count: 1 },
          { user_id: "u-maya", handle: "maya", role: "editor", assigned_count: 1 },
        ],
      },
    },
    tasks: {
      tViewer: {
        id: "tViewer",
        folder_id: "viewerFolder",
        title: "Read-only milestone",
        description: "Cannot edit this",
        sort_key: "a0",
        status: "open",
        start_date: "",
        due_from: "",
        due: "",
        paused: false,
        archived: false,
        number: 7,
        created_at: 1000,
        version: 1,
        owner_id: "u-alex",
        owner_handle: "alex",
        share_root_id: "viewerFolder",
        role: "viewer",
        assignees: ["u-alex"],
      },
      tAssignedMe: {
        id: "tAssignedMe",
        folder_id: "sharedEdit",
        title: "Draft release notes",
        description: "",
        sort_key: "a0",
        status: "open",
        start_date: "",
        due_from: "",
        due: "",
        paused: false,
        archived: false,
        number: 12,
        created_at: 2000,
        version: 1,
        owner_id: "u-alex",
        owner_handle: "alex",
        share_root_id: "sharedEdit",
        role: "editor",
        assignees: ["u-maya"],
      },
      tOther: {
        id: "tOther",
        folder_id: "sharedEdit",
        title: "Deploy prod build",
        description: "",
        sort_key: "a1",
        status: "open",
        start_date: "",
        due_from: "",
        due: "",
        paused: false,
        archived: false,
        number: 13,
        created_at: 1500,
        version: 1,
        owner_id: "u-alex",
        owner_handle: "alex",
        share_root_id: "sharedEdit",
        role: "editor",
        assignees: ["u-alex"],
      },
    },
    next_order: {},
    edges: [],
    timezone: "UTC",
  };
}

describe("Shared collaboration UI states (5.4)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          user: { id: "u-maya", email: "maya@example.com", handle: "maya", status: "active" },
          csrf_token: "c".repeat(43),
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
  });

  it("renders Viewer read-only mode (SF07) hiding write controls in FolderListView and DetailPane", async () => {
    const board = makeCollabBoard();
    const driver: WorkspaceStorageDriver = {
      mode: "remote",
      loadSnapshot: vi.fn().mockResolvedValue({ seq: 1, board }),
      loadChanges: vi.fn().mockResolvedValue({ seq: 1, batches: [], has_more: false }),
      applyMutations: vi.fn(),
      undo: vi.fn(),
      loadHistory: vi.fn().mockResolvedValue([]),
      loadExamplePlan: vi.fn(),
    };

    render(
      <MemoryRouter initialEntries={["/folders/viewerFolder"]}>
        <AuthProvider storageMode="remote">
          <WorkspaceProvider driver={driver}>
            <FolderListView
              folderId="viewerFolder"
              selectedId="tViewer"
              onSelect={vi.fn()}
              onViewChange={vi.fn()}
              onQuickAdd={vi.fn()}
            />
            <DetailPane taskId="tViewer" onClose={vi.fn()} onSelect={vi.fn()} />
          </WorkspaceProvider>
        </AuthProvider>
      </MemoryRouter>,
    );

    await screen.findByText("View only");
    expect(screen.queryByRole("button", { name: "New task" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Share$/i })).toBeNull();
    expect(screen.getByRole("button", { name: /^Leave$/i })).toBeTruthy();

    // DetailPane hides bottom action bar and prerequisite/follow-up adders
    expect(screen.queryByRole("button", { name: "Complete" })).toBeNull();
    expect(screen.queryByText("Prerequisite")).toBeNull();
    const check = screen.getByRole("button", { name: "Complete Read-only milestone" });
    expect((check as HTMLButtonElement).disabled).toBe(true);
  });

  it("filters Today by '1 assigned to me' and updates task assignees via DetailPane picker (SF08)", async () => {
    const board = makeCollabBoard();
    const applyMutations = vi.fn().mockResolvedValue({
      seq: 2,
      actor: "maya",
      created_at: Date.now(),
      effects: {
        before: { tasks: {}, folders: {}, next_order: {}, edges: [] },
        after: {
          tasks: {
            tAssignedMe: { ...board.tasks.tAssignedMe, assignees: ["u-maya", "u-alex"], version: 2 },
          },
          folders: {},
          next_order: {},
          edges: [],
        },
      },
    });
    const driver: WorkspaceStorageDriver = {
      mode: "remote",
      loadSnapshot: vi.fn().mockResolvedValue({ seq: 1, board }),
      loadChanges: vi.fn().mockResolvedValue({ seq: 1, batches: [], has_more: false }),
      applyMutations,
      undo: vi.fn(),
      loadHistory: vi.fn().mockResolvedValue([]),
      loadExamplePlan: vi.fn(),
    };

    render(
      <MemoryRouter initialEntries={["/today"]}>
        <AuthProvider storageMode="remote">
          <WorkspaceProvider driver={driver}>
            <NextView title="Today" selectedId="tAssignedMe" onSelect={vi.fn()} />
            <DetailPane taskId="tAssignedMe" onClose={vi.fn()} onSelect={vi.fn()} />
          </WorkspaceProvider>
        </AuthProvider>
      </MemoryRouter>,
    );

    const pill = await screen.findByRole("button", { name: "1 assigned to me" });
    expect(screen.getByText("@alex#12")).toBeTruthy();
    expect(screen.getByText("Deploy prod build")).toBeTruthy();

    fireEvent.click(pill);
    expect(screen.queryByText("Deploy prod build")).toBeNull();
    expect(screen.getAllByText("Draft release notes").length).toBeGreaterThanOrEqual(1);

    // Open Assignee picker in DetailPane and add @alex
    const assigneeBtn = screen.getByRole("button", { name: "Assignee" });
    fireEvent.click(assigneeBtn);
    const alexOpt = await screen.findByRole("menuitem", { name: /@alex/ });
    fireEvent.click(alexOpt);

    await waitFor(() => {
      expect(applyMutations).toHaveBeenCalledWith(
        expect.any(String),
        [
          {
            type: "set_task_assignees",
            task_id: "tAssignedMe",
            assignee_ids: ["u-maya", "u-alex"],
          },
        ],
      );
    });
  });

  it("shows access removed dark toast when access_revoked event arrives (SF10)", async () => {
    const board = makeCollabBoard();
    let wakeFn: ((seq: number) => void) | undefined;
    const driver: WorkspaceStorageDriver = {
      mode: "remote",
      loadSnapshot: vi.fn().mockResolvedValue({ seq: 1, board }),
      loadChanges: vi.fn().mockResolvedValue({
        seq: 2,
        has_more: false,
        batches: [
          {
            seq: 2,
            actor: "alex",
            created_at: Date.now(),
            effects: {
              before: { tasks: {}, folders: {}, next_order: {}, edges: [] },
              after: { tasks: {}, folders: {}, next_order: {}, edges: [] },
            },
            events: [
              {
                type: "access_revoked",
                folder_id: "sharedEdit",
                folder_ids: ["sharedEdit"],
                task_ids: ["tAssignedMe", "tOther"],
              },
            ],
          },
        ],
      }),
      subscribe: (onWake) => {
        wakeFn = onWake;
        return () => {};
      },
      applyMutations: vi.fn(),
      undo: vi.fn(),
      loadHistory: vi.fn().mockResolvedValue([]),
      loadExamplePlan: vi.fn(),
    };

    render(
      <MemoryRouter initialEntries={["/folders/sharedEdit"]}>
        <AuthProvider storageMode="remote">
          <WorkspaceProvider driver={driver}>
            <Routes>
              <Route path="/folders/:folderId" element={<UndoSnackbar />} />
            </Routes>
          </WorkspaceProvider>
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(wakeFn).toBeDefined());
    wakeFn!(2);

    await screen.findByText('Access to "Ship v1.0" was removed.');
  });
});
