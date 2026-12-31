# Spec Delta

## Purpose

为 TaskFlow 提供应用内 BYOK（自带 API Key 或本地 Ollama）多模态「AI 整理」能力，支持用户安全配置 OpenAI 兼容模型、通过 Quick-Add 入口提交文本与截图、经 `apply(dry_run: true)` 预检生成无环 DAG 计划并逐项勾选确认后可撤销地原子写入工作区。

## ADDED Requirements

### Requirement: 用户级 BYOK 模型配置、加密存储与连通性测试
系统 SHALL 为每位登录用户提供独立的 AI 模型配置接口（`GET /api/v1/ai/config`、`PUT /api/v1/ai/config`、`DELETE /api/v1/ai/config`、`POST /api/v1/ai/config/test`），支持预设服务商（`openai`、`deepseek`、`qwen`、`ollama`、`custom`）、`base_url`、`api_key`（`ollama` 允许为空）、`text_model`、`vision_model`（可选）及整理默认项（`detect_dependencies`、`suggest_dates_estimates`、`context_scope`）。服务端 MUST 使用环境变量 `TASKFLOW_SECRET_KEY` 以 AES-256-GCM 加密存储 `api_key`，接口响应与日志中 NEVER 返回明文密钥，仅返回 `has_api_key` 与脱敏掩码（如 `sk-••••7a2f`）。

#### Scenario: 保存云端模型配置并脱敏回显
- **WHEN** 已登录用户在 `Settings → AI & Models` 选择 `DeepSeek`，填入 `base_url`、`api_key`、`text_model` 与 `vision_model` 并保存
- **THEN** 服务端加密存储 `api_key`，后续 `GET /api/v1/ai/config` 返回 `has_api_key: true` 与脱敏掩码，不包含明文密钥

#### Scenario: 未配置服务端主密钥时安全拒绝保存密钥
- **WHEN** 服务端未设置 `TASKFLOW_SECRET_KEY` 且用户提交非空 `api_key`
- **THEN** 服务端返回 `503 AI_SECRET_KEY_NOT_CONFIGURED`，不落库明文密钥

#### Scenario: 连通性测试返回延迟与明确错误分类
- **WHEN** 用户点击 `Test connection` 调用 `POST /api/v1/ai/config/test`
- **THEN** 服务端向目标 `base_url` 发起最小探测请求；成功时返回 `ok: true` 与耗时 `latency_ms`，鉴权失败、超时或不可达时返回可读错误码

### Requirement: 出站 SSRF 防护与本地 Ollama 内网放行开关
系统 SHALL 对所有发往用户配置 `base_url` 的 HTTP 请求执行 DNS 解析后 IP 校验并禁止自动跟随 HTTP 重定向。默认情况下系统 MUST 拒绝非 `https://` 协议以及任何环回（`127.0.0.0/8`、`::1`）、私网（`10/8`、`172.16/12`、`192.168/16`、`fc00::/7`）和链路本地地址（`169.254/16`、`fe80::/10`）。当且仅当服务端显式配置 `TASKFLOW_AI_ALLOW_PRIVATE_NETWORK=true` 时，系统 SHALL 允许访问 `http://` 与环回/私网地址以支持本机或局域网 Ollama，并在 `GET /api/v1/ai/config` 中返回 `private_network_allowed` 状态供前端展示提示。

#### Scenario: 默认阻止连接本机 Ollama 并提示配置项
- **WHEN** 服务端未开启 `TASKFLOW_AI_ALLOW_PRIVATE_NETWORK`，用户在 `Ollama` 配置 `http://127.0.0.1:11434/v1` 并触发测试或整理
- **THEN** 后端拒绝建连并返回 `400 AI_PRIVATE_NETWORK_BLOCKED`，前端在 `AI & Models` 卡片中展示 `Local network blocked` 告警与 `TASKFLOW_AI_ALLOW_PRIVATE_NETWORK=true` 提示

#### Scenario: 开启内网开关后允许访问局域网 Ollama
- **WHEN** 服务端设置 `TASKFLOW_AI_ALLOW_PRIVATE_NETWORK=true`
- **THEN** 后端允许请求 `http://127.0.0.1:11434/v1` 或局域网 Ollama 地址并正常返回模型响应

### Requirement: Quick-Add 入口与多模态（文本 + Vision 截图）结构化拆解
系统 SHALL 在 Quick-Add 弹窗底部工具栏提供 `AI Organize` 入口按钮（不在主工作区顶栏新增独立按钮），点击后打开 `AI Organize` 弹窗。用户 SHALL 可输入多行文本并可选粘贴或上传图片（PNG/JPEG/WebP，单次最多 4 张、总请求体受限于 `8 MiB`）。点击 `Organize` 调用 `POST /api/v1/ai/organize` 时，后端 SHALL 注入目标目录树与未完成任务摘要作为上下文（隔离在不可信数据区防提示注入），调用用户配置的模型生成结构化任务草案（支持标题、描述、目标文件夹、优先级 `high`/`medium`/`low`、预估耗时、截止日期、时间块及 `before`/`after` 依赖），并仅允许创建与依赖关联操作，NEVER 输出 `delete` 或 `drop`。

#### Scenario: 通过 Quick-Add 进入 AI Organize 并提交文字与截图
- **WHEN** 用户点击 `+` 打开 Quick-Add，点击底部 `AI Organize` 按钮，输入会议纪要并粘贴一张 PNG 截图后点击 `Organize`
- **THEN** 前端调用 `POST /api/v1/ai/organize` 携带文本、图片及当前目标目录，后端调用 `vision_model`（未填时回退 `text_model`）并返回经校验的结构化计划草案

#### Scenario: 优先级规范化与非法值防御
- **WHEN** 模型输出包含任务优先级
- **THEN** 系统仅接受 `high`、`medium`、`low`（或空字符串），前端预览徽标分别以红（`High`）、琥珀（`Medium`）、蓝（`Low`，`#EEF4FF` / `#2563EB`）呈现

### Requirement: DAG 预检预览、选择性勾选应用与一键撤销
`POST /api/v1/ai/organize` 在返回草案前 MUST 自动通过既有 `apply` 引擎执行 `dry_run: true` 校验（含 DAG 环检测、文件夹路径与字段边界校验），不产生任何持久化副作用。前端 SHALL 在 `Review plan` 视图逐条展示草案任务、元数据与 `↳ after ...` 依赖关系，允许用户勾选或取消勾选任意条目；点击 `Apply N tasks` 时仅提交已勾选任务及两端均被勾选的依赖边（`POST /api/v1/ai/organize/apply`），原子写入工作区并记录 `actor = "ai-organize"`，同时唤醒实时同步。写入成功后前端 SHALL 展示带 `Undo` 按钮的悬浮提示条（`Added N tasks`），点击 `Undo` 可基于返回的 `seq` 整批撤销。

#### Scenario: 勾选部分草案任务后原子应用并支持撤销
- **WHEN** 预览页返回 4 条任务，用户取消勾选第 4 条并点击 `Apply 3 tasks`
- **THEN** 后端仅原子写入前 3 条任务及其有效依赖边（记录 `actor = "ai-organize"`），返回批次 `seq`；前端关闭弹窗并显示 `Added 3 tasks` + `Undo` 提示条，点击 `Undo` 后 3 条任务与依赖整批回滚

#### Scenario: Web Local-Only 模式优雅降级
- **WHEN** 用户处于 Web Local-Only（IndexedDB）模式访问 `Settings → AI & Models` 或 Quick-Add
- **THEN** `AI & Models` 明确提示需要连接 TaskFlow Server，不触发无效后端请求
