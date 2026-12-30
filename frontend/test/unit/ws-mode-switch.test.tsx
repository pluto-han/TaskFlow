import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearRemoteServerConfig,
  getRemoteServerConfig,
} from "../../src/api/client";
import { DEFAULT_WORKSPACE_PREFS } from "../../src/workspace/dag";
import { StorageModePanel } from "../../src/workspace/StorageModePanel";
import {
  clearStorageModeOverride,
  getStorageMode,
} from "../../src/workspace/storage/mode";

const loginMock = vi.fn(async () => {});
const logoutMock = vi.fn(async () => {});
let mockStorageMode: "local" | "remote" = "local";
const mockBoard = {
  folders: {},
  tasks: {
    "11111111-1111-4111-8111-111111111111": {
      id: "11111111-1111-4111-8111-111111111111",
      folder_id: "",
      title: "Migrate me",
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
    },
  },
  edges: [],
  next_order: {},
  timezone: "UTC",
  prefs: { ...DEFAULT_WORKSPACE_PREFS },
  prefs_version: 0,
};

vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({
    login: loginMock,
    logout: logoutMock,
  }),
}));

vi.mock("../../src/workspace/store", () => ({
  useWorkspace: () => ({
    board: mockBoard,
    storageMode: mockStorageMode,
  }),
}));

afterEach(() => {
  clearRemoteServerConfig();
  clearStorageModeOverride();
  logoutMock.mockReset();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("StorageModePanel", () => {
  it("switches from local mode to remote server, signs in with Bearer token, and uploads local tasks", async () => {
    mockStorageMode = "local";
    const fetchMock = vi
      .fn()
      // 1. POST /auth/login
      .mockResolvedValueOnce(
        Response.json({
          token: "bearer_tok_123",
          expires_at: "2027-01-01T00:00:00Z",
          user: { id: "u1", email: "alice@example.com" },
        }),
      )
      // 2. GET /v1/snapshot
      .mockResolvedValueOnce(
        Response.json({
          seq: 0,
          folders: {},
          tasks: {},
          edges: [],
          next_order: {},
          timezone: "UTC",
        }),
      )
      // 3. POST /v1/mutations
      .mockResolvedValueOnce(
        Response.json({
          id: "m1",
          seq: 1,
          actor: "You",
          created_at: 2000,
          undo_of_seq: 0,
          effects: {
            before: { folders: {}, tasks: {}, edges: [], next_order: {}, timezone: "" },
            after: mockBoard,
          },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const onModeChanged = vi.fn();
    render(<StorageModePanel onModeChanged={onModeChanged} />);

    fireEvent.click(screen.getByRole("button", { name: "Sign in to sync" }));
    expect(screen.queryByLabelText("Server URL")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Use a self-hosted server" }),
    );
    fireEvent.change(screen.getByLabelText("Server URL"), {
      target: { value: "https://tasks.example.com" },
    });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "alice@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "supersecretpassword" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(onModeChanged).toHaveBeenCalledWith("remote"));
    expect(getStorageMode()).toBe("remote");
    expect(getRemoteServerConfig()).toEqual({
      origin: "https://tasks.example.com",
      bearerToken: "bearer_tok_123",
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2][0]).toBe(
      "https://tasks.example.com/v1/mutations",
    );
  });

  it("switches safely from remote server mode back to local-only mode and disconnects session", async () => {
    mockStorageMode = "remote";
    const onModeChanged = vi.fn();
    render(<StorageModePanel onModeChanged={onModeChanged} />);

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm sign out" }));

    await waitFor(() => expect(onModeChanged).toHaveBeenCalledWith("local"));
    expect(logoutMock).toHaveBeenCalledTimes(1);
    expect(getStorageMode()).toBe("local");
    expect(getRemoteServerConfig()).toBeNull();
  });
});
