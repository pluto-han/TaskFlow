import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createIndexedDBDriver, createMemoryRecordStore } from "../../src/workspace/storage/indexeddb";
import { WorkspaceProvider } from "../../src/workspace/store";
import { TemplateSaveDialog } from "../../src/workspace/TemplateSaveDialog";

vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({
    storageMode: "local",
    authorize: vi.fn(),
  }),
}));

describe("TemplateSaveDialog", () => {
  it("saves a folder DAG template with relative offsets and Include task details toggle", async () => {
    const driver = createIndexedDBDriver({
      store: createMemoryRecordStore(),
      requestPersistence: async () => true,
    });
    const fId = "11111111-1111-4111-8111-111111111101";
    const t1 = "11111111-1111-4111-8111-111111111111";
    const t2 = "11111111-1111-4111-8111-111111111112";
    await driver.applyMutations(crypto.randomUUID(), [
      { type: "create_folder", folder: { id: fId, name: "TaskFlow v1.0" } },
      {
        type: "create_task",
        task: {
          id: t1,
          folder_id: fId,
          title: "Verify migration",
          description: "Run rollback check",
          estimate_min: 45,
          due: "2026-01-10",
        },
      },
      {
        type: "create_task",
        task: {
          id: t2,
          folder_id: fId,
          title: "Publish release notes",
          due: "2026-01-13",
        },
      },
      { type: "add_dependency", edge: { before_id: t1, after_id: t2 } },
    ]);

    const onClose = vi.fn();
    render(
      <WorkspaceProvider driver={driver}>
        <TemplateSaveDialog folderId={fId} onClose={onClose} />
      </WorkspaceProvider>,
    );

    expect(await screen.findByText("2 tasks")).toBeVisible();
    expect(screen.getByText("T-3d")).toBeVisible();
    expect(screen.getByText("T+0d")).toBeVisible();

    fireEvent.change(screen.getByLabelText("Template name"), {
      target: { value: "Software Release (vX.Y)" },
    });
    fireEvent.click(screen.getByLabelText("Include task details"));
    fireEvent.click(screen.getByRole("button", { name: "Save template" }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    const saved = await driver.listTemplates!();
    expect(saved).toHaveLength(1);
    expect(saved[0].name).toBe("Software Release (vX.Y)");
    expect(saved[0].tasks[0].description).toBeUndefined();
    expect(saved[0].edges).toEqual([{ before_key: "t1", after_key: "t2" }]);
  });
});
