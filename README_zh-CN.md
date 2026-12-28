[English](README.md) | **简体中文**

# TaskFlow

TaskFlow 是一款基于 Go、PostgreSQL 与 React 构建的可自托管任务管理与 DAG 依赖工作区，集成依赖拓扑视图、实时同步、AI Agent / MCP 工具接入、今日计划、共享项目、循环任务与 Discord 频道提醒。

[使用 TaskFlow](https://taskflow.hancongzhang.com) · [本地运行](#本地运行) · [反馈问题](https://github.com/pluto-han/TaskFlow/issues)

## 功能

**DAG 工作区。** 提供 **Next**（由依赖图实时派生的可执行队列，支持展开下游链路）、嵌套 **Folders**（多轨贝塞尔依赖轨道与可交互 ELK **Graph**，含连线模式与成环检测）、**Calendar**（月 / 周 / 年视图）以及全宽 **Done** 日志页（12 周节奏热力图与可撤销的活动抽屉）。变更通过 SSE（`/api/v1/sync`）实时同步。

**字体与主题基调。** 在严格 CSP（`default-src 'self'`）下完全本地自托管 `PT Root UI VF` 与 `JetBrains Mono Variable`；内置 4 套中性色阶工作区基调（**Graphite Studio**、**Nordic Paper**、**Cobalt Ink**、**Swiss Daylight**），支持浅色、深色与跟随系统。

**Agent 与 MCP 集成。** 在 **Settings → Developer → Agent & MCP** 中创建带作用域的 API Token，并一键复制 Claude Desktop、Cursor 与 Codex 配置。后端提供无状态 Streamable HTTP `/mcp` 端点及 20 个统一工具，支持读写文件夹、任务、依赖与操作历史，并带操作者归因与一键 Undo。

**今日计划与协作。** 保留 **Today** 每日计划（按 Europe/Amsterdam 划分，自动适配夏令时）、**Projects** 共享项目与成员邀请、**Recurring tasks** 循环任务预览/暂停以及可选的 **Discord 频道提醒**。

## 开始使用

打开 [TaskFlow](https://taskflow.hancongzhang.com)，注册账号后即可在 **Next** 开始使用，也可在 **Settings → Data & starter plan** 一键载入 **Ship v1.0** 示例计划，或直接导入/导出 Todoist CSV/JSON 与 TaskFlow JSON 备份。

任务数据保存在账号中。会话在刷新页面与多标签页间最长保持 24 小时有效，退出登录会使服务端会话失效。

## Discord 提醒

在账号集成设置中绑定 Discord 频道，并为需要的循环任务开启提醒。到期任务创建后，机器人会向目标频道发送提醒并 @ 绑定的 Discord 用户。

绑定前需将 TaskFlow 机器人安装至你的 Discord 服务器。在集成页面生成一次性绑定码，并在目标频道执行 `/taskflow bind`。你需要拥有频道管理权限，机器人需要查看频道与发送消息权限。提醒中的任务标题对该频道所有可读成员可见。

## 本地运行

本地运行需要 Docker、Docker Compose v2、Python 3 与 OpenSSL。Docker 会一并构建 Go 后端与 React 前端，无需在宿主机另行安装 Go 或 Node.js。

```bash
git clone https://github.com/pluto-han/TaskFlow.git
cd TaskFlow
python3 scripts/init_local_stack.py
docker compose -f compose.production.yaml build
docker compose -f compose.production.yaml up -d --wait --wait-timeout 180
```

启动后打开 [https://localhost:8443](https://localhost:8443) 注册账号。本地脚本生成的测试证书仅用于本地环境；如需浏览器信任，可将 `.local/stack/ca.crt` 导入系统或测试浏览器的受信任根证书颁发机构。

初始化脚本仅需在首次安装时运行。请妥善保留 `.local/stack` 目录（内含现有数据库凭据）。任务数据保存在 Docker 数据卷中，重启容器不会丢失。

该本地配置默认关闭循环任务自动生成、Discord 消息发送与 Redis 缓存；相关配置与校验命令见 [compose.production.yaml](compose.production.yaml) 和 [Makefile](Makefile)。

## 反馈与开发

遇到问题或希望提议新功能，欢迎[提交 Issue](https://github.com/pluto-han/TaskFlow/issues)，并附上复现步骤、预期行为与实际结果。也欢迎提交 Pull Request。
