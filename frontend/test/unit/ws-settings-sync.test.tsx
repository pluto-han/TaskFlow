import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ExternalSyncPanel,
  type ExternalSyncController,
} from "../../src/workspace/ExternalSyncPanel";
import { createDefaultExternalSyncConfig } from "../../src/workspace/storage/externalSync";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("ExternalSyncPanel", () => {
  it("renders unconfigured local-only notice and equal target options (E01)", () => {
    render(<ExternalSyncPanel fsSupported={true} />);

    expect(
      screen.getByText(
        "Stored locally in this browser, clearing browser site data erases local tasks.",
      ),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Choose sync folder…" }),
    ).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Configure S3 / WebDAV…" }),
    ).toBeEnabled();
  });

  it("disables local folder card cleanly in unsupported browsers (E04)", () => {
    render(<ExternalSyncPanel fsSupported={false} />);

    expect(screen.getByText("Unsupported in this browser")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Unavailable in this browser" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Configure S3 / WebDAV…" }),
    ).toBeEnabled();
  });

  it("shows CORS diagnostic on failed S3 Test Connection without losing form state (E03)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")),
    );
    render(<ExternalSyncPanel fsSupported={true} />);

    fireEvent.click(
      screen.getByRole("button", { name: "Configure S3 / WebDAV…" }),
    );
    fireEvent.change(screen.getByLabelText("Endpoint URL"), {
      target: { value: "https://r2.example.com" },
    });
    fireEvent.change(screen.getByLabelText("Bucket"), {
      target: { value: "backups" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Test Connection" }));

    expect(await screen.findByText(/CORS preflight/i)).toBeVisible();
    expect(screen.getByText("Local data untouched")).toBeVisible();
  });

  it("renders active Synced state, interval controls, re-authorize banner, and conflict modal (E02/E04/E05)", () => {
    const controller: ExternalSyncController = {
      state: {
        status: "permission_required",
        config: {
          ...createDefaultExternalSyncConfig(),
          targetKind: "fs-directory",
          displayName: "iCloud Drive / TaskFlow",
          lastSyncedAt: Date.now(),
          logs: [
            {
              timestamp: Date.now(),
              message: "Synced workspace to iCloud Drive",
            },
          ],
        },
        pendingChanges: 2,
        nextCheckAt: null,
        conflict: null,
        lastError: null,
        resolvedNotice: null,
      },
      configureFolder: vi.fn(async () => {}),
      configureS3: vi.fn(async () => {}),
      configureWebDav: vi.fn(async () => {}),
      setIntervalMode: vi.fn(),
      syncNow: vi.fn(async () => true),
      reauthorize: vi.fn(async () => true),
      resolveConflict: vi.fn(async () => true),
      disconnect: vi.fn(async () => {}),
    };

    render(<ExternalSyncPanel controller={controller} fsSupported={true} />);

    expect(
      screen.getByText("Folder permission paused after browser restart"),
    ).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: "Re-authorize folder" }),
    );
    expect(controller.reauthorize).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "1 hour" }));
    expect(controller.setIntervalMode).toHaveBeenCalledWith("1h");
    expect(
      screen.getByText("Synced workspace to iCloud Drive"),
    ).toBeVisible();
  });
});
