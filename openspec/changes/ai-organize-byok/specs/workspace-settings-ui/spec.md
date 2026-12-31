# Spec Delta

## ADDED Requirements

### Requirement: Settings → Data & Integrations 下新增 AI & Models 分组（AI01 & AI02）
系统 SHALL 在 `/workspace/settings` 的 `Data & Integrations` 导航组下新增 `AI & Models` 分组（支持 URL `?tab=ai` 寻址，与 `Import & Export`、`Notifications` 并列），沿用 `232px` 单层导航栏与 `760px` 居中内容区规范。该页面 SHALL 提供服务商切换（`OpenAI`、`DeepSeek`、`Qwen`、`Ollama`、`Custom`）、`Base URL`、`API Key`（脱敏显示与替换）、`Text model`、`Vision model`、`Test connection`、`Save changes` / `Remove config`、Ollama 本地内网阻塞告警（`AI02`）以及 `Defaults` 开关区（`Detect task dependencies`、`Suggest dates and estimates`、`Workspace context`）。

#### Scenario: 通过 URL 与侧栏切换进入 AI & Models 设置页
- **WHEN** 用户在 `/workspace/settings` 点击 `Data & Integrations` 下的 `AI & Models` 或直接访问 `/workspace/settings?tab=ai`
- **THEN** 侧栏高亮 `AI & Models`，主标题显示 `AI & Models`，内容区完整渲染模型配置与默认行为卡片（对齐 `design/main.pen` `AI01` 与 `AI02`）
