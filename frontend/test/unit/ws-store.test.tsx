import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceProvider, useWorkspace } from "../../src/workspace/store";
import { ApiError } from "../../src/api/client";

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
