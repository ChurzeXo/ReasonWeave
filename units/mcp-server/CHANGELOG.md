# CHANGELOG: units/mcp-server

All notable changes to this unit will be documented in this file.

## [2.26.0] - 2026-12-27

### Added & Changed
- 压缩 `SESSION_PROP.description` 与 `CWD_PROP.description`，全量 29 工具 Schema 缩减 37.7%（42.4KB → 26.4KB）。
- 新增 `--profile <full|core>` 及 `REASONWEAVE_MCP_PROFILE=core` 精简档（8 个高频工具，Schema 9.5KB，-77.7%）。
- `baton_show` 新增可选 `as`、`baton_receipt` 新增可选 `check`，减少多轮工具调用往返。
- MCP JSON 返回体改为紧凑序列化（移除 `null, 2` 缩进），新增 `Test 24` 预算回归守卫。

## [2.17.3] - 2026-12-15

### Added
- MCP `baton_new` 新增可选 `body`，无 shell 拼接地透传至 Handoffs CLI，在建单时一次写入 Markdown 正文。

## [Unreleased]

### Fixed
- ADR-0022 P1 回归测试将 fixture 的 `stale_days` 显式设为 30，避免 fixture 日期（2026-12-05）随真实时间越过 14 天阈值后把 continuation 误折叠，导致全量测试随时间漂移失败；不改变生产默认阈值。

## [2.17.1] - 2026-12-13

- 消费方检查支持大型 CLI 报告，子进程输出不完整时返回阻断。

## [2.17.0] - 2026-12-13

- 发现和消费方调用返回同一实例及清单摘要，检测旧进程。

## [2.16.1] - 2026-12-13

- 文档更新。补齐消费方工具与 ADR 匹配入口，按实际宿主发现工具。

## [2.16.0] - 2026-12-13

- Expose reasonweave_consumer_verify for host-pinned online verification.

## [2.15.0] - 2026-12-13

- Report registration and disk identity separately in tools/list metadata.

## [2.14.0] - 2026-12-13

- Expose read-only reasonweave_consumer_inspect with explicit cwd and session_id.

## [2.13.0] - 2026-12-13

- read-only delivery status bridge.

## [2.11.8] - 2026-12-12

### Fixed
- `evidence_query` 路径边界比较遵循平台路径语义，兼容 Windows 大小写与盘符差异并继续拦截目录遍历、兄弟路径及异盘访问。

## [2.10.0] - 2026-12-09

### Changed & Fixed
- **并行异步投影加速**：`src/core/session-projection.mjs` 并行异步化重构（投影耗时 557ms → 37.8ms），新增 7 项状态机属性测试（`tests/rw-invariants.property.test.mjs`）。
- **Linked Worktree `.handoffs` 主仓回退**：修复 `resolveHubDir` 在 linked worktree 中未回退至主工作树 `.handoffs/handoffs` 导致 `reasonweave_session_brief` / `lab board` 误判 `BLOCKED` 的问题，新增 3 条回归单测（`tests/session-projection-worktree.test.mjs`）。

## [2.8.2] - 2026-12-07

### Added
- `reasonweave_session_brief` 升级为 schema `v5`，`sources.git.worktrees` 只读列出 `git worktree list --porcelain` 的 `{ path, branch, head }`，供 `rw-start` 自动发现隔离工作区。

## [2.8.0] - 2026-12-07

### Changed (ADR-0022 跨窗口闭环改造)
- `reasonweave_session_brief` schema `v3` → `v4`（`src/core/session-projection.mjs`、`session-brief-bridge.mjs` 与 `lab board` 同源升级）：
  - **多分支 `anchor_commit` 精准隔离**：优先匹配 `type=continuation` 且 `branch === currentBranch` 的工单（同分支多单按最近更新确定性选取并告警）；无 `branch` 字段的历史工单仅作带告警回退；严禁拿其他分支的 `anchor_commit` 执行 `merge-base --is-ancestor` 导致跨分支误 `BLOCKED`；新增 `sources.git.anchor_ticket_id`。
  - **默认精简高信噪比投影（`compact: true`）**：`backlog` 默认按优先级返回 Top N（`backlog_limit=10`，只带 `id/title/priority/type/status` 及 `truncated` 标记）；`handoffs` 优先展示当前分支 `continuation` 与 `delivered` 活跃工单，将超期陈旧工单（默认 `stale_days=14`）折叠为 `stale_count`、其他分支 `continuation` 折叠为 `other_branch_count`；传 `full=true`（CLI `--full`）按需返回全量。
  - **已锁定约束只读投影**：新增 `extractLockedConstraints`，从 `continuation` 工单的 `## 已锁定约束` / `## Locked Constraints` 只读抽取最多 3 行非空正文至 `locked_constraints[]`，不写状态、不另建平行数据库。

## [2.5.3] - 2026-12-06

### Fixed
- `baton_lane` 移除 `lane` 字段硬编码 `enum: ['impl', 'audit', 'arch']`，恢复对 `coordinator` 及 `.handoff-hub.json` 自定义 lane 的支持；`baton_new` 投影元数据的默认 `from_lane` 与 CLI `impl -> coordinator` 推导对齐。
- `baton_cancel` / `gate_baton_cancel` 暴露 `keep_worktree` 与 `archive` 参数；`baton_archive` 暴露 `prune_worktree` 与 `keep_worktree` 参数。

## [2.5.1] - 2026-12-06

### Added (ADR-0023)
- 新增 `baton_progress` MCP 写工具，透传 Baton 的仓内 append-only 进度更新，沿用 `cwd` / `session_id` 身份门禁；不写 MCP Tasks 镜像或第二状态库。
- `reasonweave_session_brief` schema `v2` → `v3`：开放工单增加最新结构化 progress 摘要（状态、摘要、下一步、证据路径、否决方案）；仍只读投影，不改变 ticket SSOT。
- `reasonweave_session_brief/v3` 将 `delivered` 纳入活动工单投影，使新窗口能识别尚待发起方独立验收的交付；`closed` 终态仍排除。
- 为 MCP `2026-07-28` 无握手客户端实现 `server/discover` 与 SEP-2640 Skills 扩展发现/读取：现代请求按自身 `_meta` 无状态处理，并响应扩展能力、`skills/list`、`skills/get`、`resources/list`、`resources/read` 和 URI 化带摘要/字节数的完整资源清单；旧版 `initialize` 仍最高协商到 `2025-11-25`，原兼容工具不变。定向协议测试验证服务端能力，不代表任何特定宿主已加载该 Skill。
- 工具数 25 → 26；Skills 列表描述不再硬编码旧技能数。

### Changed (ADR-0024)
- MCP Skills Bridge 契约测试要求发现目录中的 `rw-audit` 与 `rw-audit-matrix`；生产桥继续通过 Skills catalog 动态发现技能，无新增专用路由或状态。

## [2.5.0] - 2026-12-05

### Fixed (session_id 契约与宿主身份映射)
- 修复 Codex 未注入 `BATON_SESSION_ID` 时调用 `baton_status` 等工具报 `InvalidParams: session_id is required ... The host did not inject BATON_SESSION_ID` 的问题：原 `assertSessionId` 只识别 `BATON_SESSION_ID`，未归一化 Codex 注入的 `CODEX_THREAD_ID` / `CODEX_SESSION_ID`（以及 WorkBuddy/Claude/Cursor 等宿主别名）。
- 根因两点（两者都有）：① **schema 契约不一致**——`session_id` 在 JSON Schema 中声明为可选（`baton_lane` 甚至单列 `required: ['session_id']`，其余 14 个不列），但描述与运行时都要求必填，调用方按 Schema 省略后即被运行时拒绝；② **宿主环境变量映射缺失**——MCP 适配层只认 `BATON_SESSION_ID`，未对齐 CLI `units/handoffs` 的 `KNOWN_SESSION_ENV_KEYS`。
- 采用「宿主适配层归一化」统一契约：`assertSessionId` 优先级 = 显式参数 > 受信任宿主变量链（对齐 CLI `KNOWN_SESSION_ENV_KEYS`，含 `CODEX_THREAD_ID`）> 通用兜底（`TERM_SESSION_ID` / `SESSION_ID`）> `BAGGAGE`；宿主专属变量互不一致时冲突 fail-closed；缺失 / 空值 / 冲突一律拒绝，绝不静默降级 `ppid-*`。
- `session_id` 传 `null` 现视为「显式传入但非字符串」被拒（原被当作「未提供」回退环境，语义收紧）。
- `baton_lane` 移除 `required: ['session_id']`，与其余 14 个会话亲和工具统一为「可选 + 宿主回退」契约（schema 与运行时一致）。

### Added
- `tests/mcp-server.test.mjs` 新增会话身份归一化回归：宿主变量链优先级、冲突 fail-closed、WorkBuddy 同值多别名、通用兜底、`BAGGAGE` 解析与规范化；端到端验证 Codex 注入 `CODEX_THREAD_ID` 时 `baton_status` 放行且归一化后作为 `origin_session` 透传到新建工单。既有 session 测试统一经 `withSessionEnv` 夹具隔离宿主环境，杜绝 WorkBuddy/Codex 注入的会话变量污染「缺失→拒绝」断言。

### Added (ADR-0022 P3)
- 新增 CLI 等价入口 `lab board`（`units/mcp-server/bin/board-cli.mjs`，主入口已注册）：与 MCP 投影共用 `src/core/session-projection.mjs` 单一实现；`--lane` 必填，`--cwd/--json/--all-lanes/--limit` 可选；BLOCKED 非零退出码（CLI 通道），缺参退出码 2。INSTALL.md / 使用说明.md / README.md 命令矩阵同步。

### Fixed (ADR-0013 · 发布前 CLI 契约对齐)
- `lab board`（`board-cli.mjs`）`--version`/`--help` 原硬编码 `const VERSION = '2.4.0'`，违反 ADR-0013「严禁手写静态版本字面量」；改为 `readToolkitVersion()` 动态解析根 `package.json`，与其余 CLI 统一 Lockstep 版本来源。

### Changed (ADR-0022 P2 · schema v2)
- `reasonweave_session_brief` schema `v1` → `v2`：`sources.handoffs.tickets[]` 新增 `breakpoint_summary`，从 `continuation` 工单的 `## 断点摘要`（兼容 `## 断点` / `## Resume Summary`）只读抽取最多 3 行正文；非 continuation 工单为空串。不写状态、不改 SSOT。

### Added (ADR-0022 P1)
- 新增只读工具 `backlog_ready`：复用 `lab backlog ready --json` 的依赖解析，输出结构化就绪/阻塞队列；CLI 调用失败时显式 `status: BLOCKED`。
- 新增只读工具 `reasonweave_session_brief`：必填 `cwd` + `lane`，聚合 backlog ready、指定 lane 的 handoff/continuation、Git 增量（支持 continuation `anchor_commit` 的 `anchor..HEAD`，无 anchor 仅作有限预览）；结构化 `sources` / `partial` / `warnings` / `verdict`，任一必需源失败即 `BLOCKED`，不写状态、不认领工单。
- 工具总数 23 → 25；README 工具清单与沙箱回归测试同步更新。

## [2.4.0] - 2026-12-03

### Added
- 新增只读工具 `adr_match`（`src/bridges/adr-bridge.mjs`），支持按改动文件路径（默认 `git diff --name-only`）召回 Frozen ADR 及 `H-1..H-n` 不变量摘要（工具总数 23 项）。

## [2.3.2] - 2026-12-02

### Fixed
- `src/core/bridge-utils.mjs` 新增 `isSameExecutablePath()` 并在 `mcp-server.mjs` `isDirectExecution()` 中接入：统一对 Windows 盘符/路径大小写及正反斜杠做归一化后再比对入口路径，防止 Windows 下盘符或目录大小写差异导致 `rw-mcp` 直接启动静默退出。

## [2.3.0] - 2026-12-02

### Added
- `baton_new`（`src/bridges/task-bridge.mjs`）新增可选 `tag` 与 `id_format` 参数透传，支持多窗口/多维度工单生成 `<session_id>-<tag>-R1` 语义化 ID。

## [2.2.0] - 2026-12-02

### Added
- `tests/mcp-server.test.mjs` 新增 `cwd` schema 校验断言（确认全部 `baton_*` / `gate_*` 工具在 `tools/list` 中均暴露 `cwd` 属性），并新增 Test 20 双会话模型回归用例：显式断言 `origin_session` 与 `receiver_session` 互换时的硬拦截（接收方误传发起方 `session_id` 交回执被拒、接收方误调 `gate_baton_accept` 自闭环被拒），并验证接收方使用自身 `session_id` 完整走通 `baton_lane → baton_show → gate_baton_reject → baton_receipt → baton_check`。

## [2.1.6] - 2026-12-02

### Changed
- **SESSION_PROP 收口为单一事实源**：`session_id` schema 定义从 `task-bridge.mjs`（11 工具）与 `gate-bridge.mjs`（3 工具）各自的本地副本，收口到 `core/bridge-utils.mjs` 的共享导出（含 `minLength: 1` / `pattern: ^\S` / 防复用工单 ID 指引文案）；`baton_lane` 的内联定义同样复用共享常量。一处修改、15 个会话亲和工具同时生效（`gate_orphan_clean` 桥接 lab-orphan，不属此类）。
- **集中式运行时硬拦截（根治静默降级）**：`buildBatonEnv()` 统一调用新增的 `assertSessionId()`——显式传入空串 / 全空白 / 非字符串 → 抛 `SessionIdError` 拒绝（不再静默忽略）；未传入且宿主无 `BATON_SESSION_ID` 注入 → 拒绝（不再让 CLI 兜底成 `ppid-*` 假会话）；宿主显式注入时保留合法回退。因 MCP `tools/call` 不执行 JSON Schema 校验，这是唯一真正生效的拦截层。
- `core/server.mjs` · `tools/call` 异常分支对 `SessionIdError`（`code: INVALID_SESSION_ID`）返回干净的 `InvalidParams` 指引文本，不带堆栈噪音；其余异常行为不变。
- `baton_lane` handler 内的前置空值校验移除（由 `buildBatonEnv` 集中执行，避免双份文案漂移）；`tools/call` 对该工具的错误响应语义不变。

### Added
- `tests/mcp-server.test.mjs` 新增 3 个回归用例：① 缺失/空串/全空白/非字符串 `session_id` 被 `baton_status` / `baton_lane` / `gate_baton_accept` 统一拒绝且错误为干净 `InvalidParams` 指引；② `tools/list` 中全部带 `session_id` 的桥接工具（≥14 个）schema 均带 `minLength`/`pattern` 与「严禁复用工单」指引；③ 宿主注入 `BATON_SESSION_ID` 时未传参数可合法回退。原有 `baton_status` 用例补显式 `session_id`（旧可选契约已废止）。

### Migration Notes（破坏性契约变更 · MCP 参数收紧）
- MCP 侧 `session_id` 从可选收紧为**必填**（宿主已注入 `BATON_SESSION_ID` 的部署不受影响）。一直按文档「显式传 `session_id`」操作的消费方 Agent **零感知**；漏传的调用将从「静默回退 CLI 会话」变为收到明确 `InvalidParams` 错误指引——这是预期行为，不是回归。
- 工具名、工具数（22）、annotations、桩指纹（`stub:sha256:347996c6`，本版未动 `STUB_BODY`）均不变。

## [2.1.5] - 2026-12-02

### Changed
- `task-bridge.mjs` · `baton_lane` 参数校验加固：`session_id` 改为必填（`minLength: 1` / `pattern: ^\S` / handler 对空值返回明确 `InvalidParams`），`lane` 补 `enum: [impl, audit, arch]`，`lane` + `clear` 同时传入时输出歧义提示（clear 优先语义不变）。工具名、annotations、`IDEMPOTENT_WRITE_LOCAL` 保持不变。
- `mcp-server.mjs` · `inspect` 补齐每工具 `inputSchema` 与 `annotations` 输出，兑现帮助文案与 README/CONSUMER-PROMPTS 的承诺；汇总行 `Tools (22 项), ... Skills (4 项)` 不变。
- 版本随全仓 Lockstep 同步 2.1.4 → 2.1.5；其余 2.1.3 / 2.1.4 变更发生在 handoffs 单元，详见 `units/handoffs/CHANGELOG.md`。

## [2.1.2] - 2026-12-01

### Added
- `task-bridge.mjs` 注册 `baton_lane` MCP 工具（第 12 个 Task Bridge 工具）：支持 `session_id` / `lane` / `clear` / `json` 参数，透传 CLI `lane` 子命令，补齐派单提示 `Action: baton lane <to_lane>` 在 MCP 侧的可执行路径；
- `tests/mcp-server.test.mjs` 工具数断言 21 → 22，新增 Test 19 端到端验证 `baton_lane` 锁定 audit → 结构化回读 → clear 复位全流程。

## [2.1.0] - 2026-12-01

### Added & Changed
- `task-bridge.mjs` 新增 `baton_cancel` 与 `baton_archive` MCP 工具，并在 `baton_receipt` / `baton_deliver` 补齐 `force_ticket` 参数（与 CLI `--force-ticket` 对称）；
- `gate-bridge.mjs` 新增受 Elicitation 门禁保护的 `gate_baton_cancel` 工具，作废成功后同步更新 MCP Task 状态为 `cancelled`；
- 精细化全部 21 项工具描述与参数提示，明确 `baton_*` vs `gate_baton_*` 交互分工与 `baton_archive` 二选一入参要求，并在 `units/mcp-server/README.md` 补充 §4 完整 21 项工具与权限速查表；
- `tests/mcp-server.test.mjs` 更新全量工具清单断言（21 个工具）并新增 `gate_baton_cancel` + `baton_archive` 端到端沙箱回归测试。

## [2.0.0] - 2026-12-01

### Changed
- **全仓 Lockstep 版本收口**：随 ReasonWeave 2.0 统一版本策略，版本号收口至根目录 `package.json`（`v2.0.0`，通过 `bin/version.mjs` 动态解析，`units/mcp-server/VERSION.md` 同步为 `2.0.0`）。

## [0.2.4] - 2026-12-01

### Added
- 在 `server.mjs` 与 `bridge-utils.mjs` 新增标准 MCP 2025 `ToolAnnotations` 支持，为全部 18 个工具准确声明 `readOnlyHint`、`destructiveHint`、`idempotentHint` 与 `openWorldHint`（6 个纯只读工具标注 `readOnlyHint: true`，`gate_orphan_clean` 标注 `destructiveHint: true`），降低宿主客户端对只读工具的审批摩擦；
- 新增 Test 17 核验全部 18 个工具的 `annotations` 元数据契约。

## [0.2.3] - 2026-12-01

### Added
- 抽取共享底层桥接辅助 `src/core/bridge-utils.mjs`（`resolveBridgeCwd`、`buildBatonEnv`、`extractTicketIdFromOutput`、`resolveUnitBinary`、`execUnitCli`），消除 `task-bridge` 与 `gate-bridge` 重复调度逻辑；
- 全部 4 个可写/工作区依赖内部 Bridge（`task-bridge`、`gate-bridge`、`evidence-bridge`、`backlog-bridge`）全面支持显式 `cwd` 参数，全局单实例 MCP 模式下无需重启即可安全操作任意消费方仓库；
- `task-bridge` 与 `gate-bridge` 补齐 `session_id` 会话隔离透传（`BATON_SESSION_ID`）、`baton_new`（`workspace` / `profile` / `id_format`）、`baton_forward`（`force_session`）、`baton_receipt` / `baton_deliver`（`audit_nonce` / `auto_nonce` / `evidence_commits` / `evidence_repo` / `evidence_note` / `needs_change` / `force_session`）及 `v2.47.0+` `-R1 .. -RN` 工单 ID 提取；
- `resolveUnitBinary` 支持从安装包自身 `units/` 目录兜底定位 `handoff.mjs` 与 `lab-orphan.mjs`，彻底消除 GUI 客户端缺少 `PATH` 导致的找不到二进制问题；
- 新增跨工作区全局 MCP 模式、`-R1` 后缀提取、`auto_nonce`、Elicitation 闭环与 T6 跨会话防越权端到端回归测试。

## [0.2.2] - 2026-12-01

### Fixed
- 修复 `initialize` 返回的 `capabilities.tasks` 将 `list`/`cancel` 写成布尔值 `true` 导致 `@modelcontextprotocol/sdk` Zod `ServerTasksCapabilitySchema` 校验失败（`Invalid input`）的问题，修正为标准空对象 `{ list: {}, cancel: {} }`；
- 将扩展能力 `skills` / `elicitation` 移至标准 `capabilities.experimental` 下，避免严格客户端拒收非标准顶层 capability 键；
- 新增 `protocolVersion` 协商（支持 `2024-11-05` / `2025-03-26` / `2025-06-18` / `2025-11-25`）及空实现 `resources/list`、`resources/templates/list`、`prompts/list`，消除 Codex (`rmcp`) 启动探测 `-32601` 警告。

## [0.2.1] - 2026-12-01

### Fixed
- 修复 `mcp-server.mjs` 在全局安装（`npm install -g` / `npm link`）符号链接下因 `path.resolve(process.argv[1]) !== __filename` 导致直接执行静默退出的问题，改用 `fs.realpathSync` 兼容符号链接；
- 新增符号链接 CLI 执行回归测试。

## [0.2.0] - 2026-11-30

### Added
- **MCP 2.0 全能力双桥演进 (Phase 2 & Phase 3 · ADR-0021)**:
  - **Skills over MCP (Phase 2A)**:
    - 动态解析并暴露 `units/skills/catalog` 4 套官方原子技能（TDD, Debug, Verification, Brainstorming）；
    - 实现原生 `skills/list` 与 `skills/get` 原语，以及兼容工具 `reasonweave_skills_list`、`reasonweave_skills_get`；
  - **Gate Bridge (Phase 2B · Elicitation 门禁)**:
    - 实现 MCP Elicitation 协议级交互拦截与表单 Schema；
    - 为工单闭环（`gate_baton_accept`）、驳回（`gate_baton_reject`）与孤儿清理（`gate_orphan_clean`）挂载交互确认门禁；
  - **Evidence Bridge (Phase 3A · 客观证据直传)**:
    - 支持大测试日志、SAST 报告直传挂载工具 `evidence_attach`，计算 SHA-256 哈希凭据并落盘；
    - 提供轻量切片检索工具 `evidence_query`，避免原始大文件挤占对话上下文；
  - **Backlog Bridge (Phase 3B · 待办批量拍板)**:
    - 引入 `backlog_list` 与 `backlog_triage` MCP 工具，支持通过 Elicitation 表单进行批量采纳、延后、废弃或转工单。

## [0.1.0] - 2026-11-30

### Added
- **Initial MVI (Phase 1 · ADR-0021)**:
  - 轻量级原生 stdio MCP Server 内核（基于 Node 原生模块实现，零重度第三方依赖）；
  - **Task Bridge 原型**：打通与 `units/handoffs` 状态机的桥接，提供 `baton_forward`、`baton_status`、`baton_show`、`baton_receipt`、`baton_deliver`、`baton_accept`、`baton_reject`、`baton_wait` 等 MCP 工具；
  - 支持标准 JSON-RPC 2.0 协议以及 MCP `initialize`、`tools/list`、`tools/call`、`tasks/get`、`tasks/list` 原语；
  - 提供 CLI 入口与 `--version` / `--help` / `start` / `inspect` 命令，契约 100% 对齐 ADR-0013；
  - 隔离沙箱自动化单测套件 `units/mcp-server/tests/mcp-server.test.mjs`。
