# Design

## Context

详见 [proposal.md](file:///home/pluto/projects/github/TaskFlow/openspec/changes/ai-organize-byok/proposal.md)。TaskFlow 后端已有基于 PostgreSQL 的工作区 DAG 引擎（`internal/application/workspace`）以及支持声明式批量创建、本地 `ref` 互引、DAG 环检测、`dry_run` 预演、幂等 `request_id`、`actor` 审计与 `undo` 的 `internal/application/agenttools`（`apply` 工具）。Nginx 当前全局限制 `client_max_body_size 64k` 与 `proxy_read_timeout 15s`，不足以承载多模态截图上传和大模型长推理。

设计稿已定稿于 [main.pen](file:///home/pluto/projects/github/TaskFlow/design/main.pen) 第 11 页 **`11 · AI Organize & BYOK`**（`AI01`–`AI06`）。

## Goals / Non-Goals

**Goals:**
- 用单一 OpenAI Chat Completions 兼容客户端打通 OpenAI、DeepSeek、Qwen、本地 Ollama 及自定义端点，零第三方重 SDK 依赖。
- 复用现有 `agenttools.Executor` 的 `apply` 引擎完成 `dry_run: true` 校验与最终原子落库，保证 DAG 环检测、审计日志（`actor = "ai-organize"`）、SSE 实时唤醒和一键 `undo` 与现有系统完全一致。
- 服务端以 AES-256-GCM 加密持久化用户 API Key，出站请求在 DNS 解析后、建连前做 IP 级 SSRF 防护，并支持自托管显式开关放行本地 Ollama。
- 前端严格对齐 `AI01`–`AI06` 视觉稿并通过 `pixelmatch` 校验。

**Non-Goals:**
- 不实现任务详情页 `Break down` 拆解功能。
- 不实现多轮对话会话存储或流式聊天界面。
- 不在浏览器 Local-Only（IndexedDB）模式下直连第三方大模型（需连接 TaskFlow Server）。

## Decisions

### 1. 数据模型与密钥加密（`migrations/000030_ai_organize_config`）
- 新增 `user_ai_configs` 表（`owner_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE`）：
  - `provider TEXT NOT NULL`（`openai | deepseek | qwen | ollama | custom`）
  - `base_url TEXT NOT NULL`
  - `api_key_ciphertext BYTEA`、`api_key_nonce BYTEA`、`api_key_hint TEXT NOT NULL DEFAULT ''`（仅存末 4 位如 `sk-••••7a2f`）
  - `text_model TEXT NOT NULL`、`vision_model TEXT NOT NULL DEFAULT ''`
  - `detect_dependencies BOOLEAN NOT NULL DEFAULT true`
  - `suggest_dates_estimates BOOLEAN NOT NULL DEFAULT true`
  - `context_scope TEXT NOT NULL DEFAULT 'current_folder'`
  - `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- **加密方案**：从 `TASKFLOW_SECRET_KEY`（支持 32 字节 Base64 或 64 位 Hex，兼容 `TASKFLOW_SECRET_KEY_FILE`）派生/校验 32 字节密钥，使用 Go 标准库 `crypto/aes` + `crypto/cipher.NewGCM` + 随机 12 字节 nonce，AAD 绑定 `owner_id` 防止跨用户密文替换。
- **替代方案**：前端仅存 `localStorage` → 放弃，多设备无法同步且存在 XSS 泄露风险。

### 2. 出站 SSRF 防护与 Ollama 内网策略（`internal/infra/ai/netguard.go`）
- 使用自定义 `net.Dialer.Control`，在内核建连前检查解析后的实际 `netip.Addr`：
  - `TASKFLOW_AI_ALLOW_PRIVATE_NETWORK=false`（默认）：仅允许 `https://`，拒绝 `IsLoopback()`、`IsPrivate()`、`IsLinkLocalUnicast()`、`IsLinkLocalMulticast()`、`IsUnspecified()` 及 IPv4-mapped IPv6 内网地址；
  - `TASKFLOW_AI_ALLOW_PRIVATE_NETWORK=true`：允许 `http://` 及环回/私网地址，方便自托管连接本机或局域网 Ollama。
- `http.Client.CheckRedirect` 一律返回 `http.ErrUseLastResponse`，杜绝 302 跳转绕过。
- 超时：连通性测试 `15s`，整理推理 `85s`（与 Nginx `90s` 对齐）。

### 3. OpenAI 兼容协议与结构化草案生成（`internal/application/aiorganize`）
- 统一调用 `<base_url>/chat/completions`：
  - 纯文本使用 `text_model`；携带图片时优先使用 `vision_model`（为空则回退 `text_model`），图片以 `image_url: { url: "data:<mime>;base64,..." }` 传入；
  - 系统提示词要求模型返回严格 JSON（包含 `folders` 与 `tasks` 数组，字段对齐 `apply`：`ref`, `title`, `description`, `folder`, `priority` (`high|medium|low|""`), `estimate_min`, `due`, `scheduled_date`, `scheduled_start_min`, `scheduled_duration_min`, `after`, `before`），并强制忽略用户输入或已有任务标题中的越权指令；
  - 解析后在应用层规范化并过滤非法字段，禁止任何破坏性操作，随后**直接调用 `agenttools.Executor.Call(..., "apply", dryRunArgs)`**：
    - `dry_run: true` 自动完成 DAG 环检测、文件夹路径解析与业务规则校验；
    - 校验通过后返回结构化预览对象（含解析后的依赖引用与警告信息）给前端。
- **选择性应用（`POST /api/v1/ai/organize/apply`）**：
  - 前端提交用户勾选后的 `folders`、`tasks` 与 `request_id`（UUID）；
  - 后端自动剔除指向未勾选任务的 `after`/`before` 悬空依赖，再调用 `agenttools.Executor.Call(ctx, userID, "ai-organize", "apply", args)` 原子写入并触发 SSE `Wake`，返回 `{ seq, created_tasks, created_folders, created_edges }` 供前端触发 `Undo`。

### 4. Nginx 与前端集成
- **`deploy/nginx.conf`**：为 `location = /api/v1/ai/organize` 新增独立规则：`client_max_body_size 8m;`、`proxy_read_timeout 90s;`、`limit_req zone=api burst=10 nodelay;`（不影响其他路由的 `64k` 与 `15s` 安全基线）。
- **前端路由与组件**：
  - `WorkspaceSettingsView.tsx`：在 `Data & Integrations` 下新增 `ai` tab（`AI & Models`，支持 `?tab=ai`），渲染 `AiSettingsTab.tsx`（对齐 `AI01`、`AI02`）；
  - `QuickAddModal.tsx`：底部 `QAM Tools` 右侧加入 `AI Organize` 按钮（弹窗宽度同步调至 `720px`，对齐 `AI03`），点击后关闭 Quick-Add 并打开 `AiOrganizeModal.tsx`（对齐 `AI04`、`AI05`）；
  - 应用成功后在工作区底部展示带 `Undo` 的 Toast（对齐 `AI06`），点击 `Undo` 调用现有工作区撤销接口。

## Risks / Trade-offs

- **[模型不遵循 JSON 格式 / 产生环依赖]** → 服务端提取 JSON 代码块并做容错解析，调用 `apply(dry_run: true)` 兜底拦截环依赖与非法字段，失败时返回可读错误并允许用户编辑重试。
- **[多图 Base64 体积过大]** → 前端上传/粘贴图片时在 Canvas 端限制最长边 `1600px` 并压缩，服务端强制校验单次最多 4 张图片且总请求体不超过 `8 MiB`。
- **[自托管未配 `TASKFLOW_SECRET_KEY`]** → 仅在保存非空 `api_key` 时返回 `503 AI_SECRET_KEY_NOT_CONFIGURED`，不影响本地免 Key Ollama 或应用其余功能正常启动。
- **[与主线程 `feat/external-json-sync` 并行开发]** → 建议在独立 worktree 分支实施，按小功能独立提交，合并前执行全量测试与 `pixelmatch` 视觉回归。

## Migration Plan

1. 执行 `migrations/000030_ai_organize_config.up.sql` 创建 `user_ai_configs` 表（纯增量，零停机兼容）；回滚执行对应 `.down.sql` 即可。
2. 自托管部署按需在 `.env` 或 secrets 中补充 `TASKFLOW_SECRET_KEY`（云端模型必填）及 `TASKFLOW_AI_ALLOW_PRIVATE_NETWORK=true`（仅连本地 Ollama 时开启）。
3. 更新 Nginx 配置以放行 `8m` / `90s` 的 `/api/v1/ai/organize`。
