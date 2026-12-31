import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AiSettingsTab } from "../../src/workspace/settings/AiSettingsTab";
import { aiApi, type AiConfigResponse } from "../../src/api/ai";

const mockAuthorize = vi.fn(async <T,>(fn: (auth: { token: string }) => Promise<T>) =>
  fn({ token: "test-token" }),
);

vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({
    authorize: mockAuthorize,
    storageMode: "server",
  }),
}));

const BASE_CONFIG: AiConfigResponse = {
  configured: true,
  has_api_key: true,
  api_key_hint: "sk-••••7a2f",
  private_network_allowed: false,
  provider: "deepseek",
  base_url: "https://api.deepseek.com/v1",
  text_model: "deepseek-chat",
  vision_model: "gpt-4o-mini",
  detect_dependencies: true,
  suggest_dates_estimates: true,
  context_scope: "current_folder",
};

describe("AiSettingsTab", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockAuthorize.mockClear();
  });

  it("renders configured provider with masked key and tests connection", async () => {
    vi.spyOn(aiApi, "getConfig").mockResolvedValue(BASE_CONFIG);
    const testSpy = vi
      .spyOn(aiApi, "testConfig")
      .mockResolvedValue({ ok: true, latency_ms: 310 });

    render(<AiSettingsTab />);

    expect(await screen.findByText("sk-••••7a2f")).toBeInTheDocument();
    expect(screen.getByDisplayValue("https://api.deepseek.com/v1")).toBeInTheDocument();
    expect(screen.getByDisplayValue("deepseek-chat")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Test connection" }));

    await waitFor(() =>
      expect(screen.getByText("Connected · 310ms")).toBeInTheDocument(),
    );
    expect(testSpy).toHaveBeenCalledTimes(1);
  });

  it("shows local network blocked warning for Ollama when private network is disabled", async () => {
    vi.spyOn(aiApi, "getConfig").mockResolvedValue({
      ...BASE_CONFIG,
      configured: false,
      has_api_key: false,
      api_key_hint: "",
    });

    render(<AiSettingsTab />);

    await screen.findByText("Not configured");
    fireEvent.click(screen.getByRole("radio", { name: "Ollama" }));

    expect(screen.getByText("Local access blocked")).toBeInTheDocument();
    expect(screen.getByText("Local network blocked")).toBeInTheDocument();
    expect(
      screen.getByText(/TASKFLOW_AI_ALLOW_PRIVATE_NETWORK=true/),
    ).toBeInTheDocument();
  });

  it("saves updated defaults and removes configuration", async () => {
    vi.spyOn(aiApi, "getConfig").mockResolvedValue(BASE_CONFIG);
    const saveSpy = vi.spyOn(aiApi, "saveConfig").mockResolvedValue({
      ...BASE_CONFIG,
      detect_dependencies: false,
    });
    const delSpy = vi.spyOn(aiApi, "deleteConfig").mockResolvedValue(undefined);

    render(<AiSettingsTab />);
    await screen.findByText("sk-••••7a2f");

    fireEvent.click(screen.getByRole("switch", { name: "Detect task dependencies" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(screen.getByText("AI configuration saved.")).toBeInTheDocument(),
    );
    expect(saveSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ detect_dependencies: false }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Remove config" }));
    await waitFor(() =>
      expect(screen.getByText("AI configuration removed.")).toBeInTheDocument(),
    );
    expect(delSpy).toHaveBeenCalledTimes(1);
  });
});
