# Tasks

## 1. 数据模型与用户 Handle 底座

- [x] 1.1 新增 `migrations/000029_shared_folders.up.sql` 与 `.down.sql`：为 `users` 新增唯一小写 `handle` 并回填存量用户，创建 `folder_members`、`folder_invitations`、`task_assignees` 三张表，并将 `next_order` 外键调整为 `(user_id, task_id)`；验证：在测试 PostgreSQL 执行 up/down/up 迁移并运行 `go test ./migrations/... ./test/workspace/...` 通过（建议提交：`feat(db): add shared folders, invitations, assignees and user handle migration`）
- [x] 1.2 在 `internal/domain/account`、`internal/application/account` 与 `internal/interfaces/http/account` 接入 `users.handle` 注册默认生成、唯一性校验与账户设置修改（冲突返回 409），并补齐账户单测；验证：`go test -race ./internal/domain/account/... ./internal/application/account/...` 通过（建议提交：`feat(account): support unique user handle generation and update`）
- [x] 1.3 在 `internal/domain/workspace` 定义共享角色（`owner`/`editor`/`viewer`）、邀请状态、成员与指派值对象及校验函数，并补充领域单元测试；验证：`go test -race ./internal/domain/workspace/...` 通过（建议提交：`feat(workspace): add shared folder domain types and role rules`）

## 2. 文件夹共享权限、邀请流与成员管理 API

- [x] 2.1 在 `internal/infra/persistence/workspace` 实现事务内权限解析器 `ResolveFolderAccess`（递归查共享根、禁止嵌套共享、跨 Owner 边界拦截）并补齐真实 PG 单测；验证：`go test -race ./test/workspace/... -run TestFolderAccess` 通过（建议提交：`feat(workspace): add shared subtree access resolver and guardrails`）
- [x] 2.2 在 `internal/infra/persistence/workspace` 与 `internal/application/workspace` 实现邀请链接创建、重置、撤销、公开预览与接受加入（仅存 SHA-256 哈希，过期/撤销/达上限返回对应状态）及集成测试；验证：`go test -race ./test/workspace/... -run TestFolderInvitation` 通过（建议提交：`feat(workspace): implement folder invitation lifecycle and acceptance`）
- [x] 2.3 实现成员列表查询、角色变更（`editor`/`viewer`）、Owner 移除成员与协作者主动退出（事务内清理 `task_assignees` 与待发提醒）及集成测试；验证：`go test -race ./test/workspace/... -run TestFolderMembers` 通过（建议提交：`feat(workspace): support folder member role update, removal and leave`）
- [x] 2.4 在 `internal/interfaces/http/workspace` 与 `internal/interfaces/http/router/router.go` 注册 `/v1/folders/:id/sharing`、`/v1/folders/:id/invitations`、`/v1/folders/:id/members/:userId`、`/v1/folders/:id/leave` 与 `/v1/invitations/:token(/accept)` HTTP 处理器并补齐路由鉴权测试；验证：`go test -race ./internal/interfaces/http/workspace/... ./test/workspace/...` 通过（建议提交：`feat(http): expose shared folder and invitation REST endpoints`）

## 3. 跨成员同步、`deliveries` 裁剪与指派联动

- [x] 3.1 改造 `POST /v1/mutations` 支持 `set_task_assignees`、多 `owner_id` 按字典序获取 `pg_advisory_xact_lock`、跨 Owner 移动/建依赖拦截与 `viewer` 只读 403 拦截，并补齐并发无死锁测试；验证：`go test -race ./test/workspace/... -run TestSharedMutations` 通过（建议提交：`feat(sync): add multi-owner locking, assignee mutation and role checks`）
- [x] 3.2 实现按可见成员裁剪 `effects` 写入 `deliveries(user_id, seq, clipped_effects)`、多用户 SSE `Wake` 扇出，以及成员移除/退出时的 `access_revoked` 增量下发与 `POST /v1/undo/:seq` 失权拦截；验证：`go test -race ./test/workspace/... -run TestDeliveriesClipping` 通过（建议提交：`feat(sync): clip deliveries per member and emit access_revoked events`）
- [x] 3.3 扩展 `GET /v1/snapshot` 与 `GET /v1/changes` 返回共享子树、成员列表、当前用户角色、`owner_handle` 与 `assignees`，并调整 `next_order` 读写按 `user_id` 隔离；验证：`go test -race ./test/workspace/... -run TestSharedSnapshotAndChanges` 通过（建议提交：`feat(sync): include shared subtrees and assignees in snapshot and changes`）

## 4. Agent Tools 与 MCP `@owner#N` 跨空间适配

- [x] 4.1 扩展 `internal/application/agenttools/resolver.go` 支持 `@handle#N` 任务引用与 `@handle/folder/sub` 文件夹路径解析，保持无前缀 `#N` 仅命中自有实体并补齐边界单测；验证：`go test -race ./internal/application/agenttools/... -run TestResolveCrossOwner` 通过（建议提交：`feat(mcp): parse @owner#N and @owner/path cross-owner references`）
- [ ] 4.2 在 `internal/application/agenttools` 全部写工具叠加 `folder_members.role == editor` 校验（拦截 `viewer` 含 `apply dry_run`），并在读工具输出中对非本人任务标注 `@owner#N` 与 `assignees`；验证：`go test -race ./internal/application/agenttools/... ./test/workspace/... -run TestAgentShared` 通过（建议提交：`feat(mcp): enforce shared folder roles and render @owner#N assignees`）

## 5. 前端协作界面与状态机（对齐 `main.pen` SF01–SF10）

- [ ] 5.1 扩展前端工作区类型、API 客户端（`frontend/src/api/sharing.ts`）与同步 Store，接入共享子树、成员、`assignees` 与 `access_revoked` 增量清理；验证：`npm --prefix frontend run typecheck && npm --prefix frontend test` 通过（建议提交：`feat(ui): extend workspace store and API client for shared folders`）
- [ ] 5.2 实现侧栏 `Shared with me` 分组、文件夹顶栏成员头像栈与 `Share` 弹窗（`SF01`/`SF02`）及移除成员/退出共享二次确认弹窗（`SF03`/`SF09`），本地未登录模式自动隐藏共享入口；验证：`npm --prefix frontend run typecheck && npm --prefix frontend test -- sharing` 通过（建议提交：`feat(ui): add Shared with me sidebar, Share dialog and member confirmations`）
- [ ] 5.3 实现 `/invite/:token` 邀请接受页（`SF04` 已登录加入、`SF05` 未登录引导登录回跳、`SF06` 过期/撤销兜底）并接入登录页 `?redirect=` 回跳；验证：`npm --prefix frontend run typecheck && npm --prefix frontend test -- invite` 通过（建议提交：`feat(ui): add invite acceptance page for valid, signed-out and expired states`）
- [ ] 5.4 实现 Viewer 只读态（`SF07`）、`Today` 视图 `X assigned to me` 筛选与右栏 `Details` 成员 `Assignee` 选择器（`SF08`），以及实时失权 `Folder unavailable` 页面与底部深色 Toast（`SF10`）；验证：`npm --prefix frontend run typecheck && npm --prefix frontend run lint && npm --prefix frontend run build` 全绿（建议提交：`feat(ui): add viewer read-only mode, assignee picker and access revoked state`）

## 6. 全链路集成与回归验收

- [ ] 6.1 运行全量后端架构检查、真实 PG 协作测试与前端构建/单测，对照 `design/main.pen` 第 10 页（`SF01`–`SF10`）完成端到端交互核验；验证：`go test -race ./... && npm --prefix frontend run typecheck && npm --prefix frontend run lint && npm --prefix frontend test && npm --prefix frontend run build` 全绿（建议提交：`test(collab): verify end-to-end shared folders sync, MCP and UI flows`）
