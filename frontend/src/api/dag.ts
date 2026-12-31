import { generateUUID } from "../lib/uuid";
import { getRemoteServerConfig, request } from "./client";
import type { BrowserAuth } from "./types";
import type {
  WorkspaceBoard,
  WorkspaceEdge,
  WorkspaceFolder,
  WorkspacePrefs,
  WorkspaceTask,
  WorkspaceTemplate,
  BoardView,
} from "../workspace/dag";

export type Operation = (
  | {
      type: "create_folder";
      folder: Pick<WorkspaceFolder, "id" | "name"> & Partial<WorkspaceFolder>;
    }
  | { type: "update_folder"; folder: WorkspaceFolder }
  | { type: "delete_folder"; folder: { id: string } }
  | {
      type: "create_task";
      task: Pick<WorkspaceTask, "id" | "title"> & Partial<WorkspaceTask>;
    }
  | { type: "update_task"; task: WorkspaceTask }
  | { type: "delete_task"; task: { id: string } }
  | { type: "add_dependency" | "remove_dependency"; edge: WorkspaceEdge }
  | { type: "set_next_order"; task: { id: string }; sort_key: string }
  | { type: "set_task_assignees"; task_id: string; assignee_ids: string[] }
  | { type: "set_timezone"; timezone: string }
  | { type: "set_prefs"; prefs: Partial<WorkspacePrefs> }
) & { expected_version?: number };

export type ShareEvent =
  | {
      type: "access_revoked";
      folder_id: string;
      folder_ids: string[];
      task_ids: string[];
    }
  | {
      type: "member_joined" | "member_updated" | "member_removed";
      folder_id: string;
      user_id: string;
    };

export interface Batch {
  id: string;
  seq: number;
  actor: string;
  created_at: number;
  undo_of_seq: number;
  effects: { before: WorkspaceBoard; after: WorkspaceBoard };
  events?: ShareEvent[];
}
export interface WorkspaceToken {
  id: string;
  name: string;
  scope: "read" | "write";
  created_at: number;
  last_used_at: number | null;
  revoked_at: number | null;
  expires_at: number | null;
}
type Config = Record<
  "claude_desktop" | "claude_code" | "cursor" | "codex",
  Record<string, unknown>
>;
type Changes = {
  seq: number;
  latest_seq: number;
  batches: Batch[];
  has_more: boolean;
};

export const dagApi = {
  snapshot: () =>
    request<WorkspaceBoard & BoardView & { seq: number }>(
      "/v1/snapshot",
      "GET",
    ),
  changes: (since: number, limit = 100) =>
    request<Changes>(`/v1/changes?since=${since}&limit=${limit}`, "GET"),
  mutate: (auth: BrowserAuth, id: string, ops: Operation[]) =>
    request<Batch>("/v1/mutations", "POST", { id, ops }, auth),
  undo: (auth: BrowserAuth, seq: number) =>
    request<Batch>(
      `/v1/undo/${seq}`,
      "POST",
      { id: generateUUID() },
      auth,
    ),
  history: (limit = 100) =>
    request<{ batches: Batch[] }>(`/v1/history?limit=${limit}`, "GET"),
  examplePlan: (auth: BrowserAuth) =>
    request<Batch>(
      "/v1/example-plan",
      "POST",
      { id: generateUUID() },
      auth,
    ),
  tokens: () => request<{ tokens: WorkspaceToken[] }>("/v1/tokens", "GET"),
  createToken: (
    auth: BrowserAuth,
    input: Pick<WorkspaceToken, "name" | "scope"> & { expires_at?: number },
  ) =>
    request<WorkspaceToken & { secret: string }>(
      "/v1/tokens",
      "POST",
      input,
      auth,
    ),
  revokeToken: (auth: BrowserAuth, id: string) =>
    request<void>(
      `/v1/tokens/${encodeURIComponent(id)}`,
      "DELETE",
      undefined,
      auth,
    ),
  mcpConfig: () => request<Config>("/v1/mcp/config", "GET"),
  listTemplates: () =>
    request<{ templates: WorkspaceTemplate[] }>("/v1/templates", "GET"),
  saveTemplate: (auth: BrowserAuth, template: WorkspaceTemplate) =>
    request<WorkspaceTemplate>("/v1/templates", "POST", template, auth),
  deleteTemplate: (auth: BrowserAuth, id: string) =>
    request<void>(
      `/v1/templates/${encodeURIComponent(id)}`,
      "DELETE",
      undefined,
      auth,
    ),
};

export function openSyncStream(
  onWake: (seq: number) => void,
  onState: (state: "synced" | "reconnecting") => void,
) {
  if (typeof EventSource === "undefined") return () => {};
  // Cross-origin Bearer mode cannot attach Authorization headers to EventSource;
  // report synced and let explicit mutations/refreshes drive updates.
  if (getRemoteServerConfig()) {
    onState("synced");
    return () => {};
  }
  let source: EventSource;
  let timer: number | undefined;
  let delay = 1000;
  function connect() {
    source = new EventSource("/api/v1/sync");
    source.onopen = () => {
      delay = 1000;
      onState("synced");
    };
    source.addEventListener("wake", (event) => {
      try {
        const { seq } = JSON.parse(event.data);
        if (Number.isSafeInteger(seq)) onWake(seq);
      } catch {
        /* Ignore malformed notifications. */
      }
    });
    source.onerror = () => {
      source.close();
      onState("reconnecting");
      timer = window.setTimeout(connect, delay);
      delay = Math.min(delay * 2, 30000);
    };
  }
  connect();
  return () => {
    window.clearTimeout(timer);
    source.close();
  };
}
