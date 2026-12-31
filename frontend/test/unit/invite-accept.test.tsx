import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../../src/auth/AuthProvider";
import { returnTarget } from "../../src/auth/navigation";
import { sharingApi } from "../../src/api/sharing";
import { InviteAcceptPage } from "../../src/pages/InviteAcceptPage";

describe("InviteAcceptPage (SF04-SF06)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("allows valid /invite/:token as redirect target", () => {
    expect(returnTarget("/invite/abc_123-XYZ")).toBe("/invite/abc_123-XYZ");
    expect(returnTarget("https://evil.example/invite/abc")).toBe("/today");
  });

  it("renders SF04 for signed-in user and joins folder on click", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          user: { id: "u-maya", email: "maya@example.com", handle: "maya", status: "active" },
          csrf_token: "b".repeat(43),
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.spyOn(sharingApi, "previewInvitation").mockResolvedValue({
      status: "valid",
      folder_name: "Ship v1.0",
      owner_handle: "alex",
      owner_name: "Alex",
      role: "editor",
      member_count: 3,
      task_count: 5,
    });
    const acceptSpy = vi
      .spyOn(sharingApi, "acceptInvitation")
      .mockResolvedValue({ folder_id: "folder-123" });

    render(
      <MemoryRouter initialEntries={["/invite/tok-valid"]}>
        <AuthProvider storageMode="remote">
          <Routes>
            <Route path="/invite/:token" element={<InviteAcceptPage />} />
            <Route
              path="/folders/:folderId"
              element={<div>Joined Folder View</div>}
            />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    await screen.findByRole("heading", { name: "Ship v1.0" });
    expect(screen.getByText("Invited by @alex")).toBeTruthy();
    expect(screen.getByText("Role: Editor")).toBeTruthy();
    expect(screen.getByText("3 members")).toBeTruthy();
    expect(screen.getByText("5 tasks")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Join Folder" }));
    await waitFor(() => {
      expect(acceptSpy).toHaveBeenCalledWith(
        expect.objectContaining({ csrfToken: "b".repeat(43) }),
        "tok-valid",
      );
    });
    await screen.findByText("Joined Folder View");
  });

  it("renders SF05 for signed-out user with Sign in to join redirect link", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ code: "UNAUTHORIZED" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.spyOn(sharingApi, "previewInvitation").mockResolvedValue({
      status: "valid",
      folder_name: "Ship v1.0",
      owner_handle: "alex",
      owner_name: "Alex",
      role: "viewer",
      member_count: 2,
      task_count: 4,
    });

    render(
      <MemoryRouter initialEntries={["/invite/tok-guest"]}>
        <AuthProvider storageMode="remote">
          <Routes>
            <Route path="/invite/:token" element={<InviteAcceptPage />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    await screen.findByRole("heading", { name: "Ship v1.0" });
    const signInLink = screen.getByRole("link", { name: "Sign in to join" });
    expect(signInLink.getAttribute("href")).toBe(
      "/login?redirect=%2Finvite%2Ftok-guest",
    );
    const registerLink = screen.getByRole("link", { name: "Create account" });
    expect(registerLink.getAttribute("href")).toBe(
      "/register?redirect=%2Finvite%2Ftok-guest",
    );
  });

  it("renders SF06 for expired or revoked invite link", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ code: "UNAUTHORIZED" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.spyOn(sharingApi, "previewInvitation").mockResolvedValue({
      status: "expired",
      folder_name: "Ship v1.0",
      owner_handle: "alex",
      owner_name: "Alex",
      role: "editor",
      member_count: 2,
      task_count: 4,
    });

    render(
      <MemoryRouter initialEntries={["/invite/tok-expired"]}>
        <AuthProvider storageMode="remote">
          <Routes>
            <Route path="/invite/:token" element={<InviteAcceptPage />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    await screen.findByRole("heading", { name: "Invite link expired" });
    expect(
      screen.getByText("Ask the folder owner for a new link."),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Back to Workspace" }).getAttribute("href"),
    ).toBe("/today");
  });
});
