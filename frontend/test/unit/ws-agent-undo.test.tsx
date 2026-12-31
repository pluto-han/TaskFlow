import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useWorkspace, WorkspaceProvider } from "../../src/workspace/store";
import { DoneView } from "../../src/workspace/DoneView";
import { UndoSnackbar } from "../../src/workspace/UndoSnackbar";
import { AgentSettingsView } from "../../src/workspace/AgentSettingsView";

vi.mock("../../src/auth/AuthProvider", () => {
  const authorize = (fn: CallableFunction) => fn({ csrfToken: "test" });
  return { useAuth: () => ({ authorize }) };
});
afterEach(() => vi.unstubAllGlobals());
const empty = {
  timezone: "UTC",
  tasks: {},
  folders: {},
  edges: [],
  next_order: {},
};
const task = {
  id: "a",
  title: "Launch",
  number: 3,
  status: "done",
  version: 2,
  due: "",
};
const board = { ...empty, tasks: { a: task } };
const batch = {
  seq: 2,
  actor: "Claude Code",
  created_at: 1700000000000,
  undo_of_seq: 0,
  effects: { before: empty, after: board },
};
function setup() {
  vi.stubGlobal("EventSource", undefined);
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ ...empty, seq: 1 }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
it("lists completed tasks and attributed history with undo references", async () => {
  const fetch = setup();
  fetch
    .mockReset()
    .mockResolvedValueOnce(Response.json({ ...board, seq: 3 }))
    .mockResolvedValueOnce(
      Response.json({
        batches: [{ ...batch, seq: 3, actor: "", undo_of_seq: 2 }, batch],
      }),
    );
  const select = vi.fn();
  render(
    <WorkspaceProvider>
      <DoneView onSelect={select} />
    </WorkspaceProvider>,
  );
  await screen.findByText("November 2023 · 1 completed");
  fireEvent.click(screen.getByText("Launch"));
  expect(select).toHaveBeenCalledWith("a");
  expect(fetch.mock.calls[1][0]).toBe("/api/v1/history?limit=100");
  fireEvent.click(screen.getByRole("button", { name: "Activity & Undo" }));
  const activity = within(
    await screen.findByRole("region", { name: "Recent activity" }),
  );
  expect(await activity.findByText("by Claude Code")).toBeVisible();
  expect(activity.getByText("by You")).toBeVisible();
  expect(activity.getByText("Undo of #2")).toBeVisible();
  expect(activity.getAllByText('Created "Launch"')).toHaveLength(2);
  expect(activity.getAllByText("Undo")).toHaveLength(2);
  fetch
    .mockResolvedValueOnce(
      Response.json({
        ...batch,
        seq: 4,
        effects: { before: board, after: empty },
      }),
    )
    .mockResolvedValueOnce(Response.json({ batches: [] }));
  fireEvent.click(activity.getAllByText("Undo")[1]);
  await activity.findByText("No recent activity.");
  expect(fetch.mock.calls[2][0]).toBe("/api/v1/undo/2");
});
function Action() {
  const { loadExamplePlan, seq } = useWorkspace();
  return (
    <>
      <button onClick={() => void loadExamplePlan()}>Load {seq}</button>
      <UndoSnackbar />
    </>
  );
}
it.each([false, true])(
  "undoes the attributed batch, refreshing only for conflict=%s",
  async (conflict) => {
    const fetch = setup();
    fetch
      .mockResolvedValueOnce(Response.json(batch))
      .mockResolvedValueOnce(
        conflict
          ? Response.json({ error: { code: "UNDO_CONFLICT" } }, { status: 409 })
          : Response.json({
              ...batch,
              seq: 3,
              effects: { before: board, after: empty },
            }),
      )
      .mockResolvedValueOnce(Response.json({ ...empty, seq: 4 }));
    render(
      <WorkspaceProvider>
        <Action />
      </WorkspaceProvider>,
    );
    fireEvent.click(await screen.findByText("Load 1"));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Loaded Ship v1.0 · by Claude Code",
    );
    fireEvent.click(screen.getByText("Undo"));
    await screen.findByText(conflict ? "Load 4" : "Load 3");
    expect(fetch.mock.calls[2][0]).toBe("/api/v1/undo/2");
    if (conflict) {
      expect(screen.getByRole("alert")).toHaveTextContent("Cannot undo");
      expect(fetch.mock.calls[3][0]).toBe("/api/v1/snapshot");
      fireEvent.click(screen.getByLabelText("Dismiss conflict"));
      expect(screen.queryByRole("alert")).toBeNull();
    }
    expect(fetch).toHaveBeenCalledTimes(conflict ? 4 : 3);
    expect(screen.queryByText("Undo")).toBeNull();
  },
);
it.each([
  ["CONFLICT", 409, "The workspace has changed.", false],
  ["NETWORK_ERROR", 0, "We could not reach the server.", false],
  ["CYCLE_DETECTED", 409, "This dependency would create a cycle.", false],
  ["CYCLE_DETECTED", 409, "", true],
] as const)(
  "handles general write error %s with suppressCycle=%s",
  async (code, status, expected, suppressCycle) => {
    const fetch = setup();
    if (status === 0) fetch.mockRejectedValueOnce(new TypeError("offline"));
    else {
      fetch.mockResolvedValueOnce(
        Response.json({ error: { code } }, { status }),
      );
      if (code === "CONFLICT")
        fetch.mockResolvedValueOnce(Response.json({ ...empty, seq: 2 }));
    }
    function WriteAction() {
      const { loadExamplePlan } = useWorkspace();
      return (
        <>
          <button onClick={() => void loadExamplePlan()}>Trigger</button>
          <UndoSnackbar suppressCycle={suppressCycle} />
        </>
      );
    }
    render(
      <WorkspaceProvider>
        <WriteAction />
      </WorkspaceProvider>,
    );
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByText("Trigger"));
    const expectedCalls = code === "CONFLICT" ? 3 : 2;
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(expectedCalls));
    if (suppressCycle) {
      expect(screen.queryByRole("alert")).toBeNull();
    } else {
      expect(await screen.findByRole("alert")).toHaveTextContent(expected);
      fireEvent.click(screen.getByLabelText("Dismiss error"));
      expect(screen.queryByRole("alert")).toBeNull();
    }
  },
);
const token = {
  id: "t",
  name: "Assistant",
  scope: "write",
  secret: "tf_example-only",
};
function agent() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ tokens: [] }))
    .mockResolvedValueOnce(
      Response.json({
        claude_desktop: { args: ["Authorization: Bearer YOUR_TASKFLOW_TOKEN"] },
        claude_code: {
          command:
            'claude mcp add --transport http taskflow https://tasks.example/mcp --header "Authorization: Bearer ' +
            token.secret +
            '"',
        },
        cursor: { headers: { Authorization: "Bearer " + token.secret } },
        codex: {
          http_headers: { Authorization: "Bearer YOUR_TASKFLOW_TOKEN" },
        },
      }),
    )
    .mockResolvedValueOnce(Response.json(token))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetch);
  render(<AgentSettingsView />);
  return { writeText, fetch };
}
it("creates a scoped token, shows the secret once and confirms revocation", async () => {
  const { fetch, writeText } = agent();
  await screen.findByText(/Replace YOUR/);
  fireEvent.change(screen.getByLabelText("Token name"), {
    target: { value: "Assistant" },
  });
  fireEvent.change(screen.getByLabelText("Scope"), {
    target: { value: "write" },
  });
  fireEvent.click(screen.getByText("Create token"));
  expect(await screen.findByText(token.secret)).toBeVisible();
  expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({
    name: "Assistant",
    scope: "write",
  });
  expect(screen.getByRole("list")).not.toHaveTextContent("tf_");
  fireEvent.click(screen.getByText("Copy token"));
  await screen.findByText("Copied");
  expect(writeText).toHaveBeenCalledWith(token.secret);
  fireEvent.click(screen.getByText("Done"));
  expect(document.body).not.toHaveTextContent("tf_");
  fireEvent.click(screen.getByText("Revoke"));
  expect(fetch).toHaveBeenCalledTimes(3);
  fireEvent.click(within(screen.getByRole("dialog")).getByText("Revoke token"));
  await waitFor(() => expect(screen.queryByRole("listitem")).toBeNull());
  expect(fetch).toHaveBeenLastCalledWith(
    "/api/v1/tokens/t",
    expect.objectContaining({ method: "DELETE" }),
  );
});
it("copies each client configuration with only the placeholder", async () => {
  const { writeText } = agent();
  await screen.findByText(/Replace YOUR/);
  for (const [client, key] of [
    ["Claude Desktop", "args"],
    ["Cursor", "headers"],
    ["Codex", "http_headers"],
  ]) {
    fireEvent.click(screen.getByRole("tab", { name: client }));
    expect(screen.getByRole("tabpanel")).not.toHaveTextContent("tf_");
    fireEvent.click(screen.getByText("Copy configuration"));
    await screen.findByText("Copied");
    const copied = writeText.mock.calls.at(-1)![0];
    expect(JSON.parse(copied)).toHaveProperty(key);
    expect(copied).toContain("YOUR_TASKFLOW_TOKEN");
    expect(copied).not.toContain("tf_");
  }
  fireEvent.click(screen.getByRole("tab", { name: "Claude Code" }));
  expect(screen.getByRole("tabpanel")).not.toHaveTextContent("tf_");
  fireEvent.click(screen.getByText("Copy configuration"));
  await screen.findByText("Copied");
  const claudeCode = writeText.mock.calls.at(-1)![0];
  expect(claudeCode).toBe(
    'claude mcp add --transport http taskflow https://tasks.example/mcp --header "Authorization: Bearer YOUR_TASKFLOW_TOKEN"',
  );
  expect(claudeCode).not.toContain("tf_");
});
it("removes the one-time panel when its token is revoked", async () => {
  agent();
  await screen.findByText(/Replace YOUR/);
  fireEvent.change(screen.getByLabelText("Token name"), {
    target: { value: "Assistant" },
  });
  fireEvent.click(screen.getByText("Create token"));
  await screen.findByText(token.secret);
  fireEvent.click(screen.getByText("Revoke"));
  fireEvent.click(within(screen.getByRole("dialog")).getByText("Revoke token"));
  await waitFor(() =>
    expect(document.body).not.toHaveTextContent(token.secret),
  );
});
