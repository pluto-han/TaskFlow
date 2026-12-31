import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../../src/auth/AuthProvider";
import { sharingApi } from "../../src/api/sharing";
import { FolderListView } from "../../src/workspace/FolderListView";
import { Sidebar } from "../../src/workspace/Sidebar";
import { WorkspaceProvider } from "../../src/workspace/store";
import type { WorkspaceBoard } from "../../src/workspace/dag";
import type { WorkspaceStorageDriver } from "../../src/workspace/storage/driver";

function makeBoard(): WorkspaceBoard {
  return {
    folders: {
      own1: {
        id: "own1",
        parent_id: "",
        name: "Ship v1.0",
        color: "#1b7a52",
        icon: "folder",
        description: "",
        sort_mode: "manual",
        sort_key: "a0",
        archived: false,
        hidden_from_next: false,
        version: 1,
        role: "owner",
        owner_id: "u-alex",
        owner_handle: "alex",
        share_root_id: "own1",
        members: [
          { user_id: "u-alex", handle: "alex", role: "owner", assigned_count: 1 },
          { user_id: "u-maya", handle: "maya", role: "editor", assigned_count: 2 },
        ],
      },
      sh1: {
        id: "sh1",
        parent_id: "",
        name: "Design System",
        color: "#4f46e5",
        icon: "folder",
        description: "",
        sort_mode: "manual",
        sort_key: "a1",
        archived: false,
        hidden_from_next: false,
        version: 1,
        role: "editor",
        owner_id: "u-maya",
        owner_handle: "maya",
        share_root_id: "sh1",
        members: [
          { user_id: "u-maya", handle: "maya", role: "owner", assigned_count: 0 },
          { user_id: "u-alex", handle: "alex", role: "editor", assigned_count: 1 },
        ],
      },
    },
    tasks: {
      t1: {
        id: "t1",
        folder_id: "sh1",
        title: "Review token scale",
        description: "",
        sort_key: "a0",
        status: "open",
        start_date: "",
        due_from: "",
        due: "",
        paused: false,
        archived: false,
        number: 12,
        created_at: 1000,
        version: 1,
        owner_id: "u-maya",
        owner_handle: "maya",
        share_root_id: "sh1",
        role: "editor",
        assignees: ["u-alex"],
      },
    },
    next_order: {},
    edges: [],
    timezone: "UTC",
  };
}

function makeDriver(mode: "remote" | "local", board: WorkspaceBoard): WorkspaceStorageDriver {
  return {
    mode,
    loadSnapshot: vi.fn().mockResolvedValue({ seq: 1, board }),
    loadChanges: vi.fn().mockResolvedValue({ seq: 1, batches: [], has_more: false }),
    applyMutations: vi.fn().mockResolvedValue({
      seq: 2,
      actor: "alex",
      created_at: Date.now(),
      effects: {
        before: { tasks: {}, folders: {}, next_order: {}, edges: [] },
        after: { tasks: {}, folders: {}, next_order: {}, edges: [] },
      },
    }),
    undo: vi.fn(),
    loadHistory: vi.fn().mockResolvedValue([]),
    loadExamplePlan: vi.fn(),
  };
}

describe("Shared folders UI (5.2)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          user: { id: "u-alex", email: "alex@example.com", handle: "alex", status: "active" },
          csrf_token: "a".repeat(43),
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
  });

  it("shows Shared with me in sidebar, Share dialog, and remove member confirmation in remote mode", async () => {
    vi.spyOn(sharingApi, "getSharing").mockResolvedValue({
      folder_id: "own1",
      role: "owner",
      members: [
        { user_id: "u-alex", handle: "alex", role: "owner", assigned_count: 1 },
        { user_id: "u-maya", handle: "maya", role: "editor", assigned_count: 2 },
      ],
    });
    const removeSpy = vi.spyOn(sharingApi, "removeMember").mockResolvedValue(undefined);
    const driver = makeDriver("remote", makeBoard());

    render(
      <MemoryRouter initialEntries={["/folders/own1"]}>
        <AuthProvider storageMode="remote">
          <WorkspaceProvider driver={driver}>
            <Sidebar />
            <Routes>
              <Route
                path="/folders/:folderId"
                element={
                  <FolderListView
                    folderId="own1"
                    onSelect={vi.fn()}
                    onViewChange={vi.fn()}
                  />
                }
              />
            </Routes>
          </WorkspaceProvider>
        </AuthProvider>
      </MemoryRouter>,
    );

    await screen.findByText("Shared with me");
    expect(screen.getByText("@maya")).toBeTruthy();

    const shareBtn = await screen.findByRole("button", { name: /^Share$/i });
    fireEvent.click(shareBtn);

    await screen.findByText(/Share “Ship v1\.0”/);
    const removeBtn = await screen.findByRole("button", { name: "Remove @maya" });
    fireEvent.click(removeBtn);

    await screen.findByText("Remove @maya?");
    expect(screen.getByText(/2 assigned tasks will become unassigned/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Remove member" }));
    await waitFor(() => {
      expect(removeSpy).toHaveBeenCalledWith(
        expect.objectContaining({ csrfToken: "a".repeat(43) }),
        "own1",
        "u-maya",
      );
    });
  });

  it("opens Leave confirmation with assigned task count and calls leaveFolder", async () => {
    const leaveSpy = vi.spyOn(sharingApi, "leaveFolder").mockResolvedValue(undefined);
    const driver = makeDriver("remote", makeBoard());

    render(
      <MemoryRouter initialEntries={["/folders/sh1"]}>
        <AuthProvider storageMode="remote">
          <WorkspaceProvider driver={driver}>
            <Routes>
              <Route
                path="/folders/:folderId"
                element={
                  <FolderListView
                    folderId="sh1"
                    onSelect={vi.fn()}
                    onViewChange={vi.fn()}
                  />
                }
              />
              <Route path="/today" element={<div>Today Route</div>} />
            </Routes>
          </WorkspaceProvider>
        </AuthProvider>
      </MemoryRouter>,
    );

    const leaveBtn = await screen.findByRole("button", { name: /^Leave$/i });
    fireEvent.click(leaveBtn);

    await screen.findByText(/Leave “Design System”\?/);
    expect(screen.getByText(/1 assigned task will become unassigned/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Leave folder" }));
    await waitFor(() => {
      expect(leaveSpy).toHaveBeenCalledWith(
        expect.objectContaining({ csrfToken: "a".repeat(43) }),
        "sh1",
      );
    });
    await screen.findByText("Today Route");
  });

  it("hides Shared with me and Share controls in local unauthenticated mode", async () => {
    const driver = makeDriver("local", makeBoard());

    render(
      <MemoryRouter initialEntries={["/folders/own1"]}>
        <AuthProvider storageMode="local">
          <WorkspaceProvider driver={driver}>
            <Sidebar />
            <FolderListView
              folderId="own1"
              onSelect={vi.fn()}
              onViewChange={vi.fn()}
            />
          </WorkspaceProvider>
        </AuthProvider>
      </MemoryRouter>,
    );

    await screen.findByRole("heading", { name: "Ship v1.0" });
    expect(screen.queryByText("Shared with me")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Share$/i })).toBeNull();
  });
});
