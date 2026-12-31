import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { aiApi, type AiOrganizePreview } from "../../src/api/ai";
import { AiOrganizeModal } from "../../src/workspace/AiOrganizeModal";
import { WorkspaceProvider } from "../../src/workspace/store";

let mockStorageMode: "server" | "local" = "server";

vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({
    storageMode: mockStorageMode,
    authorize: (fn: (auth: { csrf: string }) => unknown) => fn({ csrf: "x" }),
  }),
}));

const PREVIEW: AiOrganizePreview = {
  folders: [],
  warnings: [],
  tasks: [
    {
      ref: "t1",
      title: "Finish OAuth PKCE migration",
      folder: "/Release v1.3",
      priority: "high",
      due: "2026-01-02",
      estimate_min: 45,
    },
    {
      ref: "t2",
      title: "Update nginx timeout to 90s for AI route",
      folder: "/Release v1.3",
      priority: "medium",
      due: "2026-01-02",
      estimate_min: 20,
      after: ["#14 API PR"],
    },
    {
      ref: "t3",
      title: "Draft v1.3 release notes",
      folder: "/Release v1.3",
      priority: "medium",
      due: "2026-01-03",
      estimate_min: 30,
      after: ["t2"],
    },
    {
      ref: "t4",
      title: "Tag and push v1.3 release build",
      folder: "/Release v1.3",
      priority: "low",
      due: "2026-01-05",
      estimate_min: 15,
      after: ["t3"],
    },
  ],
};

function renderModal(
  overrides: Partial<Parameters<typeof AiOrganizeModal>[0]> = {},
) {
  const onClose = overrides.onClose ?? vi.fn();
  const onApplied = overrides.onApplied ?? vi.fn();
  const onOpenSettings = overrides.onOpenSettings ?? vi.fn();

  vi.stubGlobal("EventSource", undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        seq: 1,
        timezone: "UTC",
        folders: {},
        tasks: {
          "existing-1": {
            id: "existing-1",
            folder_id: "",
            title: "Existing open task",
            description: "",
            sort_key: "a0",
            status: "open",
            priority: "",
            due: "",
            version: 1,
          },
        },
        edges: [],
        next_order: {},
      }),
    ),
  );

  render(
    <WorkspaceProvider>
      <AiOrganizeModal
        open
        defaultFolderPath="/Release v1.3"
        onClose={onClose}
        onApplied={onApplied}
        onOpenSettings={onOpenSettings}
        {...overrides}
      />
    </WorkspaceProvider>,
  );

  return { onClose, onApplied, onOpenSettings };
}

describe("AiOrganizeModal", () => {
  beforeEach(() => {
    mockStorageMode = "server";
    vi.restoreAllMocks();
  });

  it("organizes text and attached screenshot, renders DAG preview with Low blue badge, and selectively applies checked tasks", async () => {
    vi.spyOn(aiApi, "getConfig").mockResolvedValue({
      configured: true,
      provider: "deepseek",
      base_url: "https://api.deepseek.com/v1",
      has_api_key: true,
      api_key_hint: "sk-••••7a2f",
      text_model: "deepseek-chat",
      vision_model: "qwen-vl-max",
      detect_dependencies: true,
      suggest_dates_estimates: true,
      context_scope: "current_folder",
      private_network_allowed: false,
    });
    const organizeSpy = vi
      .spyOn(aiApi, "organize")
      .mockResolvedValue(PREVIEW);
    const applySpy = vi.spyOn(aiApi, "apply").mockResolvedValue({
      seq: 42,
      created_tasks: 3,
      created_folders: 0,
      created_edges: 2,
    });

    const { onApplied, onClose } = renderModal();

    expect(await screen.findByText("deepseek-chat")).toBeVisible();
    expect(screen.getByText("/Release v1.3")).toBeVisible();

    const textarea = screen.getByLabelText("Notes or tasks to organize");
    fireEvent.change(textarea, {
      target: { value: "Finish OAuth PKCE migration and release v1.3" },
    });

    // Attach an image via file input
    const fileInput = screen.getByLabelText("Upload images");
    const pngFile = new File(["fake-png"], "whiteboard-sync.png", {
      type: "image/png",
    });
    fireEvent.change(fileInput, { target: { files: [pngFile] } });

    expect(await screen.findByText("whiteboard-sync.png")).toBeVisible();
    // Vision model pill switches when image is attached
    expect(screen.getByText("qwen-vl-max")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: /Organize/i }));

    await waitFor(() => expect(organizeSpy).toHaveBeenCalledTimes(1));
    expect(organizeSpy.mock.calls[0][1]).toMatchObject({
      text: "Finish OAuth PKCE migration and release v1.3",
      folder: "/Release v1.3",
    });
    expect(organizeSpy.mock.calls[0][1].images).toHaveLength(1);

    // Review plan screen
    expect(await screen.findByText("Review plan")).toBeVisible();
    expect(screen.getByText("4 tasks · 3 deps")).toBeVisible();
    expect(screen.getByText("High")).toHaveClass("ws-ai-pill", "danger");
    expect(screen.getByText("Low")).toHaveClass("ws-ai-pill", "low");
    expect(
      screen.getByText("↳ after Update nginx timeout to 90s for AI route"),
    ).toBeVisible();

    // Uncheck the 4th task
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "Select Tag and push v1.3 release build",
      }),
    );
    expect(screen.getByText("3 of 4 selected")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Apply 3 tasks" }));

    await waitFor(() => expect(applySpy).toHaveBeenCalledTimes(1));
    expect(applySpy.mock.calls[0][1].tasks).toHaveLength(3);
    expect(applySpy.mock.calls[0][1].tasks.map((t) => t.ref)).toEqual([
      "t1",
      "t2",
      "t3",
    ]);
    expect(onApplied).toHaveBeenCalledWith({
      seq: 42,
      created_tasks: 3,
      created_folders: 0,
      created_edges: 2,
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows graceful degradation warning in Local-Only mode without calling backend", async () => {
    mockStorageMode = "local";
    const configSpy = vi.spyOn(aiApi, "getConfig");

    renderModal();

    expect(
      screen.getByText("AI Organize requires TaskFlow Server"),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: /Organize/i })).toBeDisabled();
    expect(configSpy).not.toHaveBeenCalled();
  });
});
