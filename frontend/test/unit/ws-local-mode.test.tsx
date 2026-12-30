import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/App";
import {
  clearStorageModeOverride,
  setStorageMode,
} from "../../src/workspace/storage/mode";

afterEach(() => {
  clearStorageModeOverride();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("Web local-only mode", () => {
  it("enters the workspace directly without login or /api network calls and persists mutations locally", async () => {
    setStorageMode("local");
    const fetchMock = vi.fn(() => {
      throw new Error("Unexpected network request in local mode");
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("EventSource", undefined);

    render(
      <MemoryRouter initialEntries={["/today"]}>
        <App />
      </MemoryRouter>,
    );

    // First-visit welcome dialog informs user about local browser storage
    expect(await screen.findByText("Using local browser storage")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(screen.queryByText("Using local browser storage")).toBeNull();

    // Directly enters workspace (header + button opens QuickAddModal without signing in)
    const addBtn = await screen.findByRole("button", { name: "New task" });
    expect(addBtn).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();

    // Create a task via Quick-Add Modal in local mode (due today so it shows in Today)
    fireEvent.click(addBtn);
    const input = await screen.findByLabelText("Task title");
    fireEvent.change(input, { target: { value: "Buy milk due:today" } });
    fireEvent.submit(input.closest("form")!);

    expect(await screen.findByText("Buy milk")).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows browser storage notice in Settings Data tab and server-required notices on account/MCP tabs", async () => {
    setStorageMode("local");
    const fetchMock = vi.fn(() => {
      throw new Error("Unexpected network request in local mode");
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("EventSource", undefined);

    render(
      <MemoryRouter initialEntries={["/workspace/settings?tab=data"]}>
        <App />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText(
        /Stored locally in this browser, clearing browser site data erases local tasks\./i,
      ),
    ).toBeVisible();

    // Navigate to Profile & Security tabs — should not trigger /api account calls
    fireEvent.click(screen.getByRole("button", { name: "Profile" }));
    expect(
      await screen.findByText(/No account required in Local-Only mode/i),
    ).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Security" }));
    expect(
      await screen.findByText(/Password & sessions require a TaskFlow server/i),
    ).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows server-required notice on /agent route without calling token endpoints", async () => {
    setStorageMode("local");
    const fetchMock = vi.fn(() => {
      throw new Error("Unexpected network request in local mode");
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("EventSource", undefined);

    render(
      <MemoryRouter initialEntries={["/agent"]}>
        <App />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText(/Agent & MCP requires a TaskFlow server/i),
    ).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("redirects /login straight to the workspace in local mode", async () => {
    setStorageMode("local");
    const fetchMock = vi.fn(() => {
      throw new Error("Unexpected network request in local mode");
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("EventSource", undefined);

    render(
      <MemoryRouter initialEntries={["/login?returnTo=%2Ftoday"]}>
        <App />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole("button", { name: "New task" }),
    ).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
