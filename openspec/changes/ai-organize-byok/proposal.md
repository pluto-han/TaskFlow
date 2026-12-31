# Proposal

## Why

TaskFlow 已通过 `/mcp` 打通外部 AI Agent（Claude Code / Cursor / Codex）协作，但用户在应用内面对杂乱的会议纪要、聊天记录或白板截图时，仍需手动逐条拆解任务、填日期、设优先级与建立 DAG 先后依赖。参考 NextTodo 的应用内「AI 整理」设计，需要为 TaskFlow 增加 BYOK（自带模型 API Key 或本地 Ollama）的多模态结构化整理能力，让用户直接复用现有的 `apply` 预检、DAG 环检测与一键撤销机制。

## What Changes

- **新增 Settings → AI & Models 配置能力（BYOK）**：
  - 在 `Settings → Data & Integrations` 下新增 `AI & Models` 标签页（对齐 [main.pen](file:///home/pluto/projects/github/TaskFlow/design/main.pen) 第 11 页 `AI01`、`AI02`），支持预设服务商（`OpenAI`、`DeepSeek`、`Qwen`、`Ollama`、`Custom`）、Base URL、API Key（服务端 `TASKFLOW_SECRET_KEY` AES-256-GCM 加密存储，界面仅回显脱敏掩码）、Text/Vision 模型配置、`Test connection` 连通性测试及默认整理选项。
  - 后端出站调用默认拦截环回与私网地址防 SSRF；自托管部署可通过环境变量 `TASKFLOW_AI_ALLOW_PRIVATE_NETWORK=true` 显式放行本机/局域网 Ollama。
- **新增 Quick-Add → AI Organize 多模态整理与 DAG 预览流**：
  - 在 Quick-Add 弹窗底部工具栏新增 `AI Organize` 入口按钮（对齐 `AI03`），点击后进入 `AI Organize` 弹窗（对齐 `AI04`），支持多行文本输入及截图/照片粘贴与上传（Vision）。
  - 后端通过 OpenAI 兼容 Chat Completions 接口结合当前工作区上下文生成结构化任务与依赖草案，并自动经 `apply(dry_run: true)` 做 DAG 环检测与字段校验（优先级严格使用 `high` / `medium` / `low`）。
  - 前端展示可勾选的预览确认页（对齐 `AI05`），用户确认后原子写入工作区并记录 `actor = "ai-organize"`，完成后展示带 `Undo` 的悬浮提示条（对齐 `AI06`）。
- **明确不做**：
  - 不提供任务详情页 `Break down` 子步骤拆解卡片；
  - 不提供多轮对话式 AI 聊天框，也不允许 AI 生成或执行 `delete` / `drop` 等破坏性操作；
  - 不引入平台代付计费（纯 BYOK）。

## Capabilities

### New Capabilities
- `ai-organize`: 用户级 BYOK 模型配置（含加密存储、连接测试与 SSRF/Ollama 内网策略）、多模态（文本 + Vision 截图）任务拆解接口、基于 `apply(dry_run: true)` 的 DAG 预览确认及可撤销批量写入。

### Modified Capabilities
- `workspace-settings-ui`: 在 `Settings → Data & Integrations` 导航组下新增 `AI & Models` 设置页（支持 `?tab=ai` 寻址，与现有 `Import & Export`、`Notifications` 并列）。

## Impact

- **数据库与迁移**：新增 `migrations/000030_ai_organize_config.{up,down}.sql`（`user_ai_configs` 表存储加密凭证、模型与默认偏好）。
- **后端 Go 模块**：
  - 新增 `internal/infra/config/ai.go`（`TASKFLOW_SECRET_KEY`、`TASKFLOW_AI_ALLOW_PRIVATE_NETWORK`）；
  - 新增 `internal/infra/ai/`（AES-256-GCM 凭证加解密、防 SSRF HTTP Client、OpenAI 兼容 Chat Completions/Vision 客户端）；
  - 新增 `internal/application/aiorganize/`、`internal/infra/persistence/aiorganize/`、`internal/interfaces/http/aiorganize/`，复用 `internal/application/agenttools` 的 `apply` 预检与写入能力；
  - 更新 `internal/interfaces/http/router/router.go`、`cmd/api/main.go`、`api/openapi.json` 及 `deploy/nginx.conf`（为 `/api/v1/ai/organize` 单独放宽请求体上限至 `8m` 与读超时至 `90s`）。
- **前端模块**：
  - 更新 `frontend/src/workspace/WorkspaceSettingsView.tsx`、新增 `frontend/src/workspace/settings/AiSettingsTab.tsx`；
  - 更新 `frontend/src/workspace/QuickAddModal.tsx`（增加 `AI Organize` 入口按钮）；
  - 新增 `frontend/src/workspace/AiOrganizeModal.tsx`（输入 + Vision 附件 + DAG 预览勾选确认 + 应用与 Undo Toast）；
  - 更新 `frontend/src/api/` 与单元测试及 pixelmatch 视觉回归验证。
