import { request } from "./client";
import type { BrowserAuth } from "./types";
import type { TaskPriority } from "../workspace/dag";

export type AiProvider = "openai" | "deepseek" | "qwen" | "ollama" | "custom";
export type AiContextScope = "current_folder" | "workspace" | "none";

export interface AiSettings {
  provider: AiProvider;
  base_url: string;
  text_model: string;
  vision_model: string;
  detect_dependencies: boolean;
  suggest_dates_estimates: boolean;
  context_scope: AiContextScope;
}

export interface AiConfigResponse extends AiSettings {
  configured: boolean;
  has_api_key: boolean;
  api_key_hint: string;
  private_network_allowed: boolean;
}

export interface AiConfigInput extends AiSettings {
  api_key?: string;
}

export interface AiConnectionTestResponse {
  ok: boolean;
  latency_ms: number;
}

export interface AiOrganizeFolder {
  path: string;
  description?: string;
}

export interface AiOrganizeTask {
  ref: string;
  title: string;
  description?: string;
  folder: string;
  priority: TaskPriority;
  estimate_min?: number;
  due?: string;
  scheduled_date?: string;
  scheduled_start_min?: number;
  scheduled_duration_min?: number;
  after?: string[];
  before?: string[];
}

export interface AiOrganizeRequest {
  text: string;
  images: string[];
  folder: string;
}

export interface AiOrganizePreview {
  folders: AiOrganizeFolder[];
  tasks: AiOrganizeTask[];
  warnings: string[];
}

export interface AiOrganizeApplyRequest {
  request_id: string;
  folders: AiOrganizeFolder[];
  tasks: AiOrganizeTask[];
}

export interface AiOrganizeApplyResponse {
  seq: number;
  created_tasks: number;
  created_folders: number;
  created_edges: number;
}

export const AI_PROVIDER_PRESETS: Record<
  AiProvider,
  { label: string; baseUrl: string; textModel: string; visionModel: string }
> = {
  openai: {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    textModel: "gpt-4o-mini",
    visionModel: "gpt-4o-mini",
  },
  deepseek: {
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    textModel: "deepseek-chat",
    visionModel: "",
  },
  qwen: {
    label: "Qwen",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    textModel: "qwen-plus",
    visionModel: "qwen-vl-max",
  },
  ollama: {
    label: "Ollama",
    baseUrl: "http://127.0.0.1:11434/v1",
    textModel: "qwen2.5:14b",
    visionModel: "qwen2.5vl:7b",
  },
  custom: {
    label: "Custom",
    baseUrl: "",
    textModel: "",
    visionModel: "",
  },
};

export const aiApi = {
  getConfig: () => request<AiConfigResponse>("/v1/ai/config", "GET"),
  saveConfig: (auth: BrowserAuth, input: AiConfigInput) =>
    request<AiConfigResponse>("/v1/ai/config", "PUT", input, auth),
  deleteConfig: (auth: BrowserAuth) =>
    request<void>("/v1/ai/config", "DELETE", undefined, auth),
  testConfig: (auth: BrowserAuth, input: AiConfigInput) =>
    request<AiConnectionTestResponse>("/v1/ai/config/test", "POST", input, auth),
  organize: (auth: BrowserAuth, input: AiOrganizeRequest) =>
    request<AiOrganizePreview>("/v1/ai/organize", "POST", input, auth),
  apply: (auth: BrowserAuth, input: AiOrganizeApplyRequest) =>
    request<AiOrganizeApplyResponse>(
      "/v1/ai/organize/apply",
      "POST",
      input,
      auth,
    ),
};
