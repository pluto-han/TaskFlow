import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceProvider, useWorkspace } from "../../src/workspace/store";
import type { WorkspaceStorageDriver } from "../../src/workspace/storage/driver";
import { ApiError } from "../../src/api/client";
import { DEFAULT_WORKSPACE_PREFS } from "../../src/workspace/dag";

vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({
    authorize: (fn: CallableFunction) => fn({ csrfToken: "test" }),
  }),
}));
const empty = {
  timezone: "",
  folders: {},
  tasks: {},
  edges: [],
  next_order: {},
};
const a = {
  id: "a",
  title: "Plan",
  status: "open",
  due: "",
  start_date: "",
  sort_key: "a0",
  version: 1,
};
const b = { ...a, id: "b", title: "Launch" };
const snapshot = {
  ...empty,
  timezone: "UTC",
  seq: 1,
  tasks: { a, b },
  edges: [{ before_id: "a", after_id: "b" }],
};
const batch = (seq: number, task: typeof a) => ({
  seq,
  actor: "Claude Code",
  effects: { before: empty, after: { ...empty, tasks: { [task.id]: task } } },
});
const fetchMock = vi.fn();
let stream: EventTarget;
async function setup() {
  stream = new EventTarget();
  vi.stubGlobal(
    "EventSource",
    class {
      constructor() {
        return Object.assign(stream, { close: vi.fn() });
      }
    },
  );
  vi.stubGlobal(
    "fetch",
    fetchMock.mockReset().mockResolvedValueOnce(Response.json(snapshot)),
  );
  const { result } = renderHook(useWorkspace, { wrapper: WorkspaceProvider });
  await waitFor(() => expect(result.current.seq).toBe(1));
  return result;
}
function wake(seq: number) {
  stream.dispatchEvent(
    new MessageEvent("wake", { data: JSON.stringify({ seq }) }),
  );
}
afterEach(() => vi.unstubAllGlobals());

it("shows unlocks before confirmation and merges authoritative effects", async () => {
  const ws = await setup();
  let resolve!: (response: Response) => void;
  fetchMock.mockReturnValueOnce(
    new Promise<Response>((r) => {
      resolve = r;
    }),
  );
  const task = { ...ws.current.board.tasks.a, status: "done" as const };
  let pending!: Promise<boolean>;
  await act(async () => {
    pending = ws.current.mutate(
      [{ type: "update_task", task }],
      "Completed Plan",
    );
  });
  expect(ws.current.view.next_tasks).toEqual(["b"]);
  expect(ws.current.unlockedIds.has("b")).toBe(true);
  expect(ws.current.seq).toBe(1);
  expect(fetchMock.mock.calls[1][1].headers.get("X-CSRF-Token")).toBe("test");
  await act(async () => {
    wake(2);
    resolve(Response.json(batch(2, { ...task, version: 3 })));
    await pending;
  });
  expect(ws.current.board.tasks.a.version).toBe(3);
  expect(ws.current.undoToast).toMatchObject({
    seq: 2,
    label: "Completed Plan",
  });
  expect(ws.current.unlockedIds.has("b")).toBe(true);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
it("rolls back a rejected mutation and preserves the cycle path", async () => {
  const ws = await setup();
  fetchMock.mockResolvedValueOnce(
    Response.json(
      { error: { code: "CYCLE_DETECTED", cycle_path: ["a", "b"] } },
      { status: 400 },
    ),
  );
  await act(async () => {
    await ws.current.mutate([{ type: "delete_task", task: { id: "a" } }]);
  });
  expect(ws.current.view.next_tasks).toEqual(["a"]);
  expect(ws.current.lastError).toBeInstanceOf(ApiError);
  expect(ws.current.lastError?.cyclePath).toEqual(["a", "b"]);
});
it("pages through wake changes and attributes each task", async () => {
  const ws = await setup();
  fetchMock
    .mockResolvedValueOnce(
      Response.json({
        batches: [batch(2, { ...a, title: "Changed" })],
        has_more: true,
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ batches: [batch(3, b)], has_more: false }),
    );
  wake(3);
  await waitFor(() => expect(ws.current.seq).toBe(3));
  expect(fetchMock.mock.calls.slice(1).map((call) => call[0])).toEqual([
    "/api/v1/changes?since=1&limit=100",
    "/api/v1/changes?since=2&limit=100",
  ]);
  expect(ws.current.taskActors).toEqual({ a: "Claude Code", b: "Claude Code" });
  expect(ws.current.board.tasks.a.title).toBe("Changed");
});
it("replaces an expired cursor with a fresh snapshot", async () => {
  const ws = await setup();
  fetchMock
    .mockResolvedValueOnce(
      Response.json({ error: { code: "RESYNC_REQUIRED" } }, { status: 410 }),
    )
    .mockResolvedValueOnce(Response.json({ ...snapshot, seq: 8 }));
  wake(8);
  await waitFor(() => expect(ws.current.seq).toBe(8));
  expect(ws.current.syncState).toBe("synced");
  expect(fetchMock.mock.calls[2][0]).toBe("/api/v1/snapshot");
});
it("retains undo conflict details after refreshing", async () => {
  const ws = await setup();
  fetchMock
    .mockResolvedValueOnce(
      Response.json({ error: { code: "UNDO_CONFLICT" } }, { status: 409 }),
    )
    .mockResolvedValueOnce(Response.json({ ...snapshot, seq: 3 }));
  await act(async () => {
    await ws.current.undo(1);
  });
  expect(ws.current.seq).toBe(3);
  expect(ws.current.lastError?.code).toBe("UNDO_CONFLICT");
});
it("tracks per-write success across queued mutations", async () => {
  const ws = await setup();
  fetchMock
    .mockResolvedValueOnce(
      Response.json({ error: { code: "CYCLE_DETECTED" } }, { status: 409 }),
    )
    .mockResolvedValueOnce(Response.json(batch(2, { ...a, title: "Updated" })));
  let results: boolean[] = [];
  await act(async () => {
    results = await Promise.all([
      ws.current.mutate(
        [{ type: "add_dependency", edge: { before_id: "b", after_id: "a" } }],
        "Invalid edge",
      ),
      ws.current.mutate(
        [
          {
            type: "update_task",
            task: { ...ws.current.board.tasks.a, title: "Updated" },
          },
        ],
        "Renamed",
      ),
    ]);
  });
  expect(results).toEqual([false, true]);
  expect(ws.current.lastError).toBeNull();
  expect(ws.current.board.tasks.a.title).toBe("Updated");
});

it("runs entirely through an injected WorkspaceStorageDriver without network calls", async () => {
  const fetchSpy = vi.fn();
  vi.stubGlobal("fetch", fetchSpy);
  vi.stubGlobal("EventSource", undefined);

  const localTask = {
    id: "t-local",
    folder_id: "",
    title: "Offline task",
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
    completed_at: 0,
    version: 1,
  };
  const emptyBoard = {
    folders: {},
    tasks: {},
    edges: [],
    next_order: {},
    timezone: "UTC",
    prefs: DEFAULT_WORKSPACE_PREFS,
    prefs_version: 0,
  };
  const historyBatch = {
    id: "b-1",
    seq: 2,
    actor: "You",
    created_at: 2000,
    undo_of_seq: 0,
    effects: {
      before: emptyBoard,
      after: {
        ...emptyBoard,
        tasks: { [localTask.id]: { ...localTask, status: "done" as const, version: 2 } },
      },
    },
  };
  const driver: WorkspaceStorageDriver = {
    mode: "local",
    loadSnapshot: vi.fn(async () => ({
      seq: 1,
      board: { ...emptyBoard, tasks: { [localTask.id]: localTask } },
    })),
    applyMutations: vi.fn(async () => historyBatch),
    undo: vi.fn(async () => ({
      id: "b-undo",
      seq: 3,
      actor: "You",
      created_at: 3000,
      undo_of_seq: 2,
      effects: {
        before: historyBatch.effects.after,
        after: { ...emptyBoard, tasks: { [localTask.id]: { ...localTask, version: 3 } } },
      },
    })),
    loadHistory: vi.fn(async () => [historyBatch]),
    loadExamplePlan: vi.fn(async () => historyBatch),
  };

  const wrapper = ({ children }: { children: ReactNode }) => (
    <WorkspaceProvider driver={driver}>{children}</WorkspaceProvider>
  );
  const { result } = renderHook(useWorkspace, { wrapper });
  await waitFor(() => expect(result.current.syncState).toBe("synced"));

  expect(result.current.storageMode).toBe("local");
  expect(result.current.board.tasks["t-local"].title).toBe("Offline task");

  await act(async () => {
    await result.current.mutate(
      [{ type: "update_task", task: { ...localTask, status: "done" } }],
      "Completed Offline task",
    );
  });
  expect(result.current.seq).toBe(2);
  expect(result.current.board.tasks["t-local"].status).toBe("done");

  const history = await result.current.loadHistory(50);
  expect(history).toEqual([historyBatch]);
  expect(driver.loadHistory).toHaveBeenCalledWith(50);

  await act(async () => {
    await result.current.undo(2);
  });
  expect(result.current.seq).toBe(3);
  expect(result.current.board.tasks["t-local"].status).toBe("open");
  expect(fetchSpy).not.toHaveBeenCalled();
});
