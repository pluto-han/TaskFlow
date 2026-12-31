# Tasks

## 1. 后端基础设施与配置（Codex 6.3 Medium）

- [x] 1.1 新增 `migrations/000030_ai_organize_config.{up,down}.sql` 创建 `user_ai_configs` 表（含 `provider`、`base_url`、`api_key_ciphertext`、`api_key_nonce`、`api_key_hint`、`text_model`、`vision_model` 及整理默认项）。验证：执行迁移检查脚本或 `go test ./migrations/...`；建议提交：`feat(ai): add user_ai_configs migration`
- [x] 1.2 新增 `internal/infra/config/ai.go` 解析 `TASKFLOW_SECRET_KEY`（支持 Base64/Hex 及 `TASKFLOW_SECRET_KEY_FILE`）与 `TASKFLOW_AI_ALLOW_PRIVATE_NETWORK`，并补充配置加载单测。验证：`go test -v ./internal/infra/config/...`；建议提交：`feat(ai): add AI secret key and private network config`
- [ ] 1.3 新增 `internal/infra/ai/crypto.go` 实现 AES-256-GCM（AAD 绑定 `owner_id`）凭证加解密与脱敏掩码生成，补充加解密与篡改拒绝单测。验证：`go test -v ./internal/infra/ai/...`；建议提交：`feat(ai): add AES-256-GCM API key cipher`
- [ ] 1.4 新增 `internal/infra/ai/netguard.go` 实现 DNS 解析后 IP 级 SSRF 防护与重定向禁用（默认阻断环回/私网/链路本地与非 HTTPS，开启 `TASKFLOW_AI_ALLOW_PRIVATE_NETWORK` 时放行 Ollama），补充网段与协议拦截单测。验证：`go test -v ./internal/infra/ai/...`；建议提交：`feat(ai): add outbound SSRF guard with Ollama local allowlist`
- [ ] 1.5 新增 `internal/infra/ai/client.go` 实现 OpenAI 兼容 Chat Completions 客户端（支持纯文本、Vision `image_url` base64 多图及最小连通性探测 `TestConnection`），补充 httptest 单测。验证：`go test -v ./internal/infra/ai/...`；建议提交：`feat(ai): add OpenAI-compatible chat and vision client`

## 2. 后端应用服务与 HTTP 接口（Codex 6.3 Medium）

- [ ] 2.1 新增 `internal/infra/persistence/aiorganize/postgres.go` 实现 `user_ai_configs` 的读取、Upsert 与删除仓储，并补充存储层测试。验证：`go test -v ./internal/infra/persistence/aiorganize/...`；建议提交：`feat(ai): add postgres repository for user AI configs`
- [ ] 2.2 新增 `internal/application/aiorganize/service.go` 实现模型配置管理（含未配置主密钥返回 `AI_SECRET_KEY_NOT_CONFIGURED`、脱敏回显、连通性测试）与单元测试。验证：`go test -v ./internal/application/aiorganize/...`；建议提交：`feat(ai): add AI config management and connection test service`
- [ ] 2.3 在 `internal/application/aiorganize/` 实现 `Organize`（构造目标目录上下文、调用模型生成 JSON 草案、规范化 `high`/`medium`/`low` 优先级、过滤破坏性动作并经 `agenttools` `apply(dry_run: true)` 校验 DAG 无环）与 `Apply`（剔除未勾选任务的悬空依赖、以 `actor = "ai-organize"` 原子落库并返回 `seq`），补充完整单测。验证：`go test -v ./internal/application/aiorganize/...`；建议提交：`feat(ai): add AI organize dry-run preview and selective apply service`
- [ ] 2.4 新增 `internal/interfaces/http/aiorganize/handler.go` 暴露 `GET/PUT/DELETE /v1/ai/config`、`POST /v1/ai/config/test`、`POST /v1/ai/organize`（限制最多 4 张图且请求体上限 `8 MiB`）与 `POST /v1/ai/organize/apply`，接入 `router.go`、`cmd/api/main.go`、`api/openapi.json` 及 `deploy/nginx.conf`（为 `/api/v1/ai/organize` 配置 `client_max_body_size 8m` 与 `proxy_read_timeout 90s`），补充 HTTP 测试。验证：`go test -v ./internal/interfaces/http/aiorganize/... ./internal/interfaces/http/router/...`；建议提交：`feat(ai): expose AI config and organize HTTP routes with nginx limits`

## 3. 前端设置页与 AI Organize 交互流（Neon Medium）

- [ ] 3.1 更新 `frontend/src/api/` 新增 AI 配置、连通性测试、多模态整理与选择性应用 API 客户端与 TypeScript 类型。验证：`cd frontend && npm run typecheck`；建议提交：`feat(web-ai): add AI config and organize API client`
- [ ] 3.2 新增 `frontend/src/workspace/settings/AiSettingsTab.tsx` 并在 `WorkspaceSettingsView.tsx` 的 `Data & Integrations` 导航组下挂载 `AI & Models`（`?tab=ai`，严格对齐 `design/main.pen` `AI01`、`AI02`，含 Local-Only 降级提示与 Ollama 内网阻塞告警），补充组件单测。验证：`cd frontend && npm test -- ws-ai-settings`；建议提交：`feat(web-ai): add Settings AI & Models tab`
- [ ] 3.3 更新 `frontend/src/workspace/QuickAddModal.tsx` 将弹窗宽度调整为 `720px` 并在底部工具栏 `Repeat` 右侧新增 `AI Organize` 入口按钮（对齐 `AI03`，不在工作区顶栏添加按钮），更新 Quick-Add 单元测试。验证：`cd frontend && npm test -- ws-quick-add`；建议提交：`feat(web-ai): add AI Organize entry button in Quick-Add modal`
- [ ] 3.4 新增 `frontend/src/workspace/AiOrganizeModal.tsx` 实现文本 + 粘贴/拖拽图片（Vision，Canvas 压缩限 `1600px`）输入视图（对齐 `AI04`）与 `Review plan` 勾选确认视图（对齐 `AI05`，`High` 红 / `Medium` 琥珀 / `Low` 蓝 `#EEF4FF`/`#2563EB`），补充交互单测。验证：`cd frontend && npm test -- ws-ai-organize`；建议提交：`feat(web-ai): add AI Organize multimodal input and DAG preview modal`
- [ ] 3.5 将 `AiOrganizeModal` 接入工作区壳层，应用成功后关闭弹窗、刷新/同步看板并展示 `Added N tasks` + `Undo` 悬浮提示条（对齐 `AI06`，点击 `Undo` 基于 `seq` 整批撤销），补充撤销集成单测。验证：`cd frontend && npm test -- ws-ai-organize`；建议提交：`feat(web-ai): wire AI Organize apply flow and undo toast`

## 4. 全量验证与 Pixelmatch 视觉匹配

- [ ] 4.1 针对 `design/main.pen` 第 11 页 `AI01`–`AI06` 导出参考图并执行 `pixelmatch` 页面精确匹配验证，修复所有视觉偏差；同时跑通全量 Go 测试与前端 `typecheck` / `eslint --max-warnings=0` / `npm test`。验证：后端 `go test ./...`、前端 `npm run typecheck && npm run lint && npm test` 与 `pixelmatch` 对比报告达标；建议提交：`test(web-ai): add pixelmatch visual regression checks for AI01-AI06`
