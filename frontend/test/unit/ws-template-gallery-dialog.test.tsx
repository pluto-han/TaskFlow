import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  createIndexedDBDriver,
  createMemoryRecordStore,
} from "../../src/workspace/storage/indexeddb";
import { WorkspaceProvider } from "../../src/workspace/store";
import { TemplateGalleryDialog } from "../../src/workspace/TemplateGalleryDialog";

vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({
    storageMode: "local",
    authorize: vi.fn(),
  }),
}));

describe("TemplateGalleryDialog", () => {
  it("previews concrete dates without T-3d offsets and instantiates a full DAG folder in one transaction", async () => {
    const driver = createIndexedDBDriver({
      store: createMemoryRecordStore(),
      requestPersistence: async () => true,
    });
    const onClose = vi.fn();
    const onInstantiated = vi.fn();

    render(
      <WorkspaceProvider driver={driver}>
        <TemplateGalleryDialog
          open
          onClose={onClose}
          onInstantiated={onInstantiated}
        />
      </WorkspaceProvider>,
    );

    const targetDateInput = await screen.findByLabelText("Target date");
    fireEvent.change(targetDateInput, { target: { value: "2026-02-15" } });
    fireEvent.change(screen.getByLabelText("New folder name"), {
      target: { value: "Release v1.2" },
    });

    // Shows concrete dates (Feb 12 .. Feb 15) and NO T-3d offset codes or links count
    expect(screen.getByText("Feb 12")).toBeVisible();
    expect(screen.getByText("Feb 15")).toBeVisible();
    expect(screen.queryByText(/T-3d/)).toBeNull();
    expect(screen.queryByText(/links/i)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Create 4 tasks" }));

    await waitFor(() => expect(onInstantiated).toHaveBeenCalledTimes(1));
    expect(onClose).toHaveBeenCalledTimes(1);

    const snap = await driver.loadSnapshot();
    const createdFolderId = onInstantiated.mock.calls[0][0] as string;
    expect(snap.board.folders[createdFolderId].name).toBe("Release v1.2");
    const tasks = Object.values(snap.board.tasks).filter(
      (t) => t.folder_id === createdFolderId,
    );
    expect(tasks).toHaveLength(4);
    expect(snap.board.edges).toHaveLength(3);
  });
});
