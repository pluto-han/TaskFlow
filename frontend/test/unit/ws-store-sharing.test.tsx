import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sharingApi } from "../../src/api/sharing";
import { WorkspaceProvider, useWorkspace } from "../../src/workspace/store";

vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({
    authorize: (fn: CallableFunction) => fn({ csrfToken: "csrf-test-token" }),
    storageMode: "remote",
    user: { id: "u-maya", email: "maya@studio.dev" },
  }),
}));

const emptyBoard = {
  timezone: "UTC",
  folders: {},
  tasks: {},
  edges: [],
  next_order: {},
};

const sharedFolder = {
  id: "f-ship",
  parent_id: "",
  name: "Ship v1.0",
  color: "",
  icon: "",
  description: "",
  sort_mode: "manual" as const,
  sort_key: "a0",
  archived: false,
  hidden_from_next: false,
  version: 1,
  owner_id: "u-alex",
  owner_handle: "alex",
  share_root_id: "f-ship",
  role: "editor" as const,
  members: [
    { user_id: "u-alex", handle: "alex", role: "owner" as const, assigned_count: 1 },
    { user_id: "u-maya", handle: "maya", role: "editor" as const, assigned_count: 1 },
  ],
};

const sharedSubfolder = {
  id: "f-sub",
  parent_id: "f-ship",
  name: "QA",
  color: "",
  icon: "",
  description: "",
  sort_mode: "manual" as const,
  sort_key: "a0",
  archived: false,
  hidden_from_next: false,
  version: 1,
  owner_id: "u-alex",
  owner_handle: "alex",
  share_root_id: "f-ship",
  role: "editor" as const,
};

const task1 = {
  id: "t-1",
  folder_id: "f-ship",
  title: "Plan release",
  description: "",
  sort_key: "a0",
  status: "open" as const,
  start_date: "",
  due_from: "",
  due: "",
  paused: false,
  archived: false,
  number: 12,
  created_at: 1000,
  version: 1,
  owner_id: "u-alex",
  owner_handle: "alex",
  share_root_id: "f-ship",
  role: "editor" as const,
  assignees: ["u-maya"],
};

const task2 = {
  ...task1,
  id: "t-2",
  folder_id: "f-sub",
  title: "Verify QA",
  number: 13,
  assignees: [],
};

const ownTask = {
  id: "t-own",
  folder_id: "",
  title: "Personal note",
  description: "",
  sort_key: "a0",
  status: "open" as const,
  start_date: "",
  due_from: "",
  due: "",
  paused: false,
  archived: false,
  number: 1,
  created_at: 1000,
  version: 1,
};

afterEach(() => vi.unstubAllGlobals());

describe("sharingApi", () => {
  it("calls sharing endpoints and handles 204 empty responses cleanly", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          folder_id: "f-ship",
          role: "owner",
          members: sharedFolder.members,
        }),
      )
      .mockResolvedValueOnce(
        Response.json(
          {
            invitation: {
              role: "editor",
              expires_at: 9999999,
              max_uses: null,
              use_count: 0,
            },
            invite_url: "https://taskflow.app/invite/abc123",
          },
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        Response.json({
          status: "valid",
          folder_name: "Ship v1.0",
          owner_handle: "alex",
          owner_name: "Alex Rivera",
          role: "editor",
          member_count: 3,
          task_count: 14,
        }),
      )
      .mockResolvedValueOnce(Response.json({ folder_id: "f-ship" }))
      .mockResolvedValueOnce(Response.json({ handle: "maya" }))
      .mockResolvedValueOnce(Response.json({ handle: "maya_chen" }));

    vi.stubGlobal("fetch", fetchMock);
    const auth = { csrfToken: "csrf-test-token" };

    const info = await sharingApi.getSharing("f-ship");
    expect(info.members).toHaveLength(2);

    const created = await sharingApi.createInvitation(auth, "f-ship", {
      role: "editor",
    });
    expect(created.invite_url).toBe("https://taskflow.app/invite/abc123");

    await expect(sharingApi.revokeInvitation(auth, "f-ship")).resolves.toBeUndefined();
    await expect(
      sharingApi.updateMemberRole(auth, "f-ship", "u-maya", "viewer"),
    ).resolves.toBeUndefined();
    await expect(
      sharingApi.removeMember(auth, "f-ship", "u-maya"),
    ).resolves.toBeUndefined();
    await expect(sharingApi.leaveFolder(auth, "f-ship")).resolves.toBeUndefined();

    const preview = await sharingApi.previewInvitation("abc123");
    expect(preview.status).toBe("valid");
    expect(preview.folder_name).toBe("Ship v1.0");

    const accepted = await sharingApi.acceptInvitation(auth, "abc123");
    expect(accepted.folder_id).toBe("f-ship");

    expect((await sharingApi.getHandle()).handle).toBe("maya");
    expect((await sharingApi.updateHandle(auth, "maya_chen")).handle).toBe(
      "maya_chen",
    );

    expect(fetchMock.mock.calls.map((c) => [c[0], c[1].method])).toEqual([
      ["/api/v1/folders/f-ship/sharing", "GET"],
      ["/api/v1/folders/f-ship/invitations", "POST"],
      ["/api/v1/folders/f-ship/invitations", "DELETE"],
      ["/api/v1/folders/f-ship/members/u-maya", "PATCH"],
      ["/api/v1/folders/f-ship/members/u-maya", "DELETE"],
      ["/api/v1/folders/f-ship/leave", "POST"],
      ["/api/v1/invitations/abc123", "GET"],
      ["/api/v1/invitations/abc123/accept", "POST"],
      ["/api/v1/account/handle", "GET"],
      ["/api/v1/account/handle", "PATCH"],
    ]);
  });
});

describe("workspace store shared folders", () => {
  function setupStore() {
    const stream = new EventTarget();
    vi.stubGlobal(
      "EventSource",
      class {
        constructor() {
          return Object.assign(stream, { close: vi.fn() });
        }
      },
    );
    const snapshot = {
      ...emptyBoard,
      seq: 1,
      folders: { "f-ship": sharedFolder, "f-sub": sharedSubfolder },
      tasks: { "t-1": task1, "t-2": task2, "t-own": ownTask },
      edges: [{ before_id: "t-1", after_id: "t-2" }],
      next_order: { "t-1": "a0", "t-own": "a1" },
    };
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(snapshot));
    vi.stubGlobal("fetch", fetchMock);
    const wake = (seq: number) =>
      stream.dispatchEvent(
        new MessageEvent("wake", { data: JSON.stringify({ seq }) }),
      );
    return { fetchMock, wake };
  }

  it("optimistically updates task assignees and commits server batch", async () => {
    const { fetchMock } = setupStore();
    const { result } = renderHook(useWorkspace, { wrapper: WorkspaceProvider });
    await waitFor(() => expect(result.current.seq).toBe(1));

    fetchMock.mockResolvedValueOnce(
      Response.json({
        id: "b-2",
        seq: 2,
        actor: "You",
        created_at: 2000,
        undo_of_seq: 0,
        effects: {
          before: { ...emptyBoard, tasks: { "t-1": task1 } },
          after: {
            ...emptyBoard,
            tasks: { "t-1": { ...task1, assignees: ["u-alex"], version: 2 } },
          },
        },
      }),
    );

    await act(async () => {
      await result.current.mutate(
        [
          {
            type: "set_task_assignees",
            task_id: "t-1",
            assignee_ids: ["u-alex"],
          },
        ],
        "Updated assignee",
      );
    });

    expect(result.current.board.tasks["t-1"].assignees).toEqual(["u-alex"]);
    expect(result.current.seq).toBe(2);
  });

  it("cleans up folders, tasks, edges, next_order and records toast on access_revoked", async () => {
    const { fetchMock, wake } = setupStore();
    const { result } = renderHook(useWorkspace, { wrapper: WorkspaceProvider });
    await waitFor(() => expect(result.current.seq).toBe(1));

    fetchMock.mockResolvedValueOnce(
      Response.json({
        seq: 2,
        latest_seq: 2,
        has_more: false,
        batches: [
          {
            id: "b-revoke",
            seq: 2,
            actor: "@alex",
            created_at: 3000,
            undo_of_seq: 0,
            effects: { before: emptyBoard, after: emptyBoard },
            events: [
              {
                type: "access_revoked",
                folder_id: "f-ship",
                folder_ids: ["f-ship", "f-sub"],
                task_ids: ["t-1", "t-2"],
              },
            ],
          },
        ],
      }),
    );

    wake(2);
    await waitFor(() => expect(result.current.seq).toBe(2));

    expect(result.current.board.folders["f-ship"]).toBeUndefined();
    expect(result.current.board.folders["f-sub"]).toBeUndefined();
    expect(result.current.board.tasks["t-1"]).toBeUndefined();
    expect(result.current.board.tasks["t-2"]).toBeUndefined();
    expect(result.current.board.tasks["t-own"]).toBeDefined();
    expect(result.current.board.edges).toEqual([]);
    expect(result.current.board.next_order).toEqual({ "t-own": "a1" });
    expect(result.current.revokedToast).toEqual({
      folderId: "f-ship",
      folderName: "Ship v1.0",
    });
    expect(result.current.revokedFolders["f-ship"]?.folderName).toBe("Ship v1.0");
    expect(result.current.revokedFolders["f-sub"]?.folderName).toBe("Ship v1.0");

    act(() => {
      result.current.dismissRevokedToast();
    });
    expect(result.current.revokedToast).toBeNull();
  });

  it("increments sharingVersion on member events", async () => {
    const { fetchMock, wake } = setupStore();
    const { result } = renderHook(useWorkspace, { wrapper: WorkspaceProvider });
    await waitFor(() => expect(result.current.seq).toBe(1));
    expect(result.current.sharingVersion).toBe(0);

    fetchMock.mockResolvedValueOnce(
      Response.json({
        seq: 2,
        latest_seq: 2,
        has_more: false,
        batches: [
          {
            id: "b-mem",
            seq: 2,
            actor: "@alex",
            created_at: 4000,
            undo_of_seq: 0,
            effects: { before: emptyBoard, after: emptyBoard },
            events: [
              {
                type: "member_joined",
                folder_id: "f-ship",
                user_id: "u-liam",
              },
            ],
          },
        ],
      }),
    );

    wake(2);
    await waitFor(() => expect(result.current.seq).toBe(2));
    expect(result.current.sharingVersion).toBe(1);
  });
});
