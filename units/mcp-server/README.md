# units/mcp-server — ReasonWeave MCP 2.0 智能体工程协议服务器

> [v2.17.2 接入与验收](../../docs/consumer-candidate.md)

> [消费方安装与升级](../../docs/sop/01-installation-and-onboarding-sop.md) · 存量仓先运行 `lab consumer inspect --json` 和 `lab consumer plan --json`。升级后从实际客户端核对 `tools/list`。

**版本**: Lockstep (动态读取根目录 `package.json`，见 [`VERSION.md`](VERSION.md))  
**定位**: 将 ReasonWeave 研发纪律机件（Baton、Skills、Review-Gate、Orphan、Backlog、ADR）桥接为 MCP 服务的适配引擎。
**关联合约**: ADR-0021 (ReasonWeave Dual-Bridge 架构与 MCP 2.0 演进)

---

## 1. 为什么需要 units/mcp-server？

ReasonWeave 坚持 **CLI 为体，MCP 为翼（Dual-Bridge Invariant）**：
- **CLI 物理门禁不可动摇**：本地 Git Hooks 门禁与 Node CLI 保障在无 UI 环境与 CI 环境下的确定性；
- **MCP 协议赋予无感交互**：借助 MCP Tasks、ReasonWeave Skills Bridge、Elicitation 与 File Uploads，让 Claude Code、Antigravity、Cursor、WorkBuddy 等现代 AI 客户端获得：
  1. **异步长任务不卡顿（Task Bridge）**：工单派发与流转原生转化为 MCP Tasks，客户端不再死锁，告别 Tier-2 假唤醒；
  2. **微观技能动态下发（Skills Bridge）**：SOP 与原子技能按需加载，无需在消费仓根目录堆放冗余的静态接入桩；
  3. **高危动作协议级确认（Gate Bridge）**：通过 Elicitation 阻断式弹出确认表单，根除 Agent 口头伪造与自审闭环；
  4. **客观证据无损流转（Evidence Bridge）**：大型构建日志与 SAST 报告直传挂载并按需切片检索，彻底解决上下文膨胀；
  5. **待办交互批量拍板（Backlog Bridge）**：通过交互卡片一键采纳、延后、废弃或转工单。

---

## 2. 安装、客户端挂载与 CLI 使用指南

### 2.1 前置准备（二选一）

- **方式 A（推荐）：全局安装 / `npm link` 后直接使用 `rw-mcp`**
  ```bash
  # 在线 NPM 标准全局安装（推荐）
  npm install -g reasonweave
  # 或在 lab 源码根目录执行
  npm link
  ```
- **方式 B（免全局安装）：直接通过 Node 路径启动**
  若当前机器未做全局 `npm install -g` / `npm link`，可直接使用 `node` 运行本单元入口脚本 `units/mcp-server/mcp-server.mjs`。

### 2.2 AI 客户端 MCP 配置示例（Stdio）

以下配置适用于 Claude Code、Cursor、Antigravity、WorkBuddy / CodeBuddy 及 Claude Desktop 等支持标准 `stdio` MCP 的客户端：

- **Claude Code CLI 一键注册**：
  ```bash
  # 用户级挂载（推荐，需先完成方式 A 全局安装/link）
  claude mcp add reasonweave -s user -- rw-mcp start
  ```

- **通用 `.mcp.json` / `.cursor/mcp.json` / 客户端 `mcpServers` 配置**：
  ```json
  {
    "mcpServers": {
      "reasonweave": {
        "command": "rw-mcp",
        "args": ["start", "--cwd", "/path/to/your-project"]
      }
    }
  }
  ```
  > **提示**：
  > - 若未全局挂载 `rw-mcp`，将 `"command"` 改为 `"node"`，`"args"` 改为 `["/path/to/lab/units/mcp-server/mcp-server.mjs", "start", "--cwd", "/path/to/your-project"]`。
  > - 若宿主客户端拉起 MCP 子进程时的工作目录本身即为目标项目根目录，可省略 `"--cwd", "/path/to/your-project"` 参数（默认使用 `process.cwd()`）。

### 2.3 CLI 命令与安装验真

```bash
# 查看支持的 MCP 工具、动态技能与协议能力（安装后推荐先跑一次验真）
rw-mcp inspect --cwd /path/to/your-project
# 或
lab mcp inspect

# 手动在 stdio 上启动 MCP 2.0 Server
lab mcp start
# 或直接通过二进制入口
rw-mcp start

# 契约帮助与版本查询 (遵循 ADR-0013)
rw-mcp --help
rw-mcp --version
```

---

## 3. 架构设计 (Dual-Bridge 全能力)

```
units/mcp-server/
├── VERSION.md                    # 与根目录 package.json 对齐的 Lockstep 版本号
├── CHANGELOG.md                  # 模块变更记录
├── README.md                     # 本说明文档
├── AGENTS.md                     # 面向 Agent 的开发与接入规范
├── mcp-server.mjs                # 核心 CLI 入口与 stdio 服务端入口
├── src/
│   ├── core/                     # 轻量级原生 JSON-RPC 2.0 / MCP 协议内核
│   │   ├── protocol.mjs          # MCP 协议常量、请求解析与响应编码
│   │   ├── server.mjs            # StdioServer 实现，支持 Tools / Tasks / Skills / Elicitation
│   │   └── elicitation-helper.mjs# Elicitation 交互授权核验与闭环辅助
│   └── bridges/                  # 各 Unit 的工程桥梁
│       ├── task-bridge.mjs       # Baton 工单生命周期 ↔ MCP Tools & Tasks 映射
│       ├── skills-bridge.mjs     # units/skills ↔ ReasonWeave Skills Bridge 动态下发
│       ├── gate-bridge.mjs       # Elicitation 交互门禁 (accept / reject / cancel / orphan clean)
│       ├── evidence-bridge.mjs   # E1 客观证据直传与局部切片检索
│       ├── backlog-bridge.mjs    # docs/backlogs/ 待办捕获、就绪队列与交互式批量拍板
│       ├── session-brief-bridge.mjs # ADR-0022 跨窗口只读投影（cwd + lane 必填）
│       └── adr-bridge.mjs        # 按改动文件召回相关 ADR 不变量
└── tests/
    └── mcp-server.test.mjs       # 隔离沙箱集成测试套件
```

---

## 4. MCP 工具清单与使用要点

> 全局单实例挂载（不传固定 `--cwd`）时，建议**所有涉及仓库与会话的工具**均显式传入 `cwd`（目标仓绝对路径）和 `session_id`（当前对话 ID）。

| Bridge | 工具名 | 用途说明 | 关键参数 / 权限 |
|---|---|---|---|
| **Task** | `baton_status` | 查看工单流转状态与待办 | `cwd`, `session_id`, `as`, `current`, `active`, `json`（只读） |
| **Task** | `baton_new` | 新建工程工单并锚定会话；可选 `body` 在 draft 创建时一次写入 Markdown 正文 | `to_lane`, `type`, `title`, `body`, `from_lane`, `workspace`, `profile` |
| **Task** | `baton_progress` | 向开放的仓内工单追加进度 / 阻断 / 证据与下一步，不改变 FSM | `ticket_id`, `as`, `state`, `summary`, `next`, `evidence_paths`, `rejected` |
| **Task** | `baton_show` | 读取工单摘要、判据与驳回流水（支持已归档工单） | `ticket_id`, `json`, `nonce`（只读） |
| **Task** | `baton_forward` | 转递工单并同步 MCP Task（长等待请配合 CLI `baton forward <id> --wait`） | `ticket_id`, `blind`, `round`, `as`, `force_session` |
| **Task** | `baton_receipt` | 登记回执草稿或一步直达交付（`deliver: true`） | `ticket_id`, `notes`, `evidence_paths`, `audit_nonce`, `auto_nonce`, `deliver`, `as` |
| **Task** | `baton_deliver` | 终态交付工单至 `delivered` | `ticket_id`, `evidence_paths`, `evidence_note`, `auto_nonce`, `as` |
| **Task** | `baton_accept` | 发起方验收并闭环至 `closed`（交互确认优先用 `gate_baton_accept`） | `ticket_id`, `notes`, `as`（仅发起方） |
| **Task** | `baton_reject` | 审查方或发起方驳回重做（交互确认优先用 `gate_baton_reject`） | `ticket_id`, `reason`, `as` |
| **Task** | `baton_cancel` | 发起方作废未闭环工单至 `cancelled`（交互确认优先用 `gate_baton_cancel`） | `ticket_id`, `reason`, `as`, `prune_worktree`（仅发起方） |
| **Task** | `baton_archive` | 将终态（`closed`/`cancelled`）工单及回执迁入 `archive/YYYY-MM/` | `ticket_id` 或 `older_than` 至少其一, `status`, `dry_run` |
| **Task** | `baton_check` | 体检状态机强一致性与证据合法性（支持 `--fix`） | `ticket_id`, `fix` |
| **Task** | `baton_lane` | 锁定/查看当前会话 Baton 身份（接单第一步，派单提示 `Action: baton lane <lane>` 的 MCP 等价路径） | `session_id`, `lane`, `clear`, `json` |
| **Gate** | `gate_baton_accept` | 带 Elicitation 确认门禁的工单闭环（防自审自结） | `ticket_id`, `notes`, `confirmed`, `elicitation_id`, `as` |
| **Gate** | `gate_baton_reject` | 带 Elicitation 确认门禁的工单驳回 | `ticket_id`, `reason`, `confirmed`, `elicitation_id`, `as` |
| **Gate** | `gate_baton_cancel` | 带 Elicitation 确认门禁的工单作废 | `ticket_id`, `reason`, `confirmed`, `elicitation_id`, `as`, `prune_worktree` |
| **Gate** | `gate_orphan_clean` | 带 Elicitation 清单确认的孤儿代码清理（默认 `dry_run: true`） | `confirmed`, `dry_run`, `symbols`, `candidates_file` |
| **Evidence** | `evidence_attach` | 将长日志/SAST 报告直传落盘 `.handoffs/evidence/` 并返回轻量哈希 | `title`, `content`, `ticket_id`, `format` |
| **Evidence** | `evidence_query` | 按关键词或行号切片读取已挂载证据（防上下文膨胀） | `path`, `keyword`, `start_line`, `max_lines`（只读） |
| **Backlog** | `backlog_list` | 列出 `docs/backlogs/` 活决策与待办条目 | `filter_status`（只读） |
| **Backlog** | `backlog_ready` | 原子就绪队列：无未完成前置依赖的可开工项（复用 backlog CLI 依赖解析） | `cwd`（只读） |
| **Session** | `reasonweave_session_brief` | 跨窗口冷启动只读投影（schema `v5`）：默认精简高信噪比模式（backlog Top N + 当前分支 `continuation` 优先 + 折叠陈旧/其他分支工单），按分支精准匹配 `anchor_commit`，只读抽取断点与锁定约束，并在 `sources.git.worktrees` 提供 `{ path, branch, head }` 列表供自动发现隔离工作区；必需来源失败显式 `BLOCKED` | `cwd`, `lane` 必填；`session_id`, `all_lanes`, `limit`, `full`, `backlog_limit`, `stale_days` 可选（只读）。CLI 等价：`lab board --lane <lane> [--full] [--backlog-limit <n>]`（同源 `src/core/session-projection.mjs`，BLOCKED 非零退出） |
| **Backlog** | `backlog_triage` | 带 Elicitation 确认的批量拍板（采纳/延后/废弃/转工单） | `backlog_id`, `decision`, `confirmed`, `elicitation_id`, `notes` |
| **Skills** | `reasonweave_skills_list` | 列出官方微观工程原子技能摘要（兼容 Bridge） | 无（只读） |
| **Skills** | `reasonweave_skills_get` | 按需动态拉取指定原子技能完整 Playbook | `name`（只读） |
| **Consumer** | `reasonweave_consumer_inspect` | 只读检查项目接入 | `cwd`, `session_id` |
| **Consumer** | `reasonweave_delivery_status` | 只读查询交付状态 | `cwd`, `session_id` |
| **Consumer** | `reasonweave_consumer_verify` | 使用宿主策略在线验签，私仓试验支持 | `cwd`, `session_id` |
| **ADR** | `adr_match` | 匹配相关决策记录 | `cwd`, `paths`, `limit`, `include_accepted` |

> **升级提示**：升级 `reasonweave` 后，请重启 / Refresh 宿主客户端内的 MCP 服务进程，使客户端重新拉取最新工具的 Schema。

> **Skills 兼容边界（ADR-0023）**：MCP `2026-07-28` 是无握手现代协议：客户端先用 `server/discover` 发现 `supportedVersions` 与能力，然后每个请求自带 `_meta`；旧协议仍通过 `initialize` 协商至 `2025-11-25`。现代发现结果声明 `io.modelcontextprotocol/skills` 扩展，并提供 URI 化完整资源清单、SHA-256 摘要/字节数、`skills/list`、`skills/get` 和 `resources/read`；旧版继续保留 `reasonweave_skills_list/get` 与旧 `skills/list/get` 路由。当前打包技能使用简单 YAML 标量 frontmatter；不支持的 frontmatter 语法或符号链接资源会 fail-closed，不发布不完整清单。原生扩展只提供可发现、可读取的 Skill 资源，宿主仍须按自己的加载与审批流程实际激活技能；`resources/read` 单独不能证明 Agent 已将内容作为 Skill 加载。SEP-2640 的扩展生命周期仍为 Beta；官方客户端矩阵当前将 ChatGPT 标为 Partial，且未单列 Codex Desktop，因此不能承诺任一未实测客户端会发现或激活 Skill，也不能承诺出现 `/rw-start` 命令。Codex 本地明确入口为 `$rw-start` 或 `/skills` 选择器。参考 [扩展规范](https://modelcontextprotocol.io/extensions/skills/overview)、[SEP-2640](https://modelcontextprotocol.io/seps/2640-skills-extension)、[客户端矩阵](https://modelcontextprotocol.io/extensions/client-matrix) 与 [OpenAI Skills 文档](https://developers.openai.com/plugins/concepts/skills)。

---

## 5. 会话身份契约（session_id 与宿主映射）

> 治理目标：统一 Baton MCP 对调用方会话身份的契约，使 Antigravity、WorkBuddy、Codex、Claude Code、Cursor 等宿主能明确、可靠地传入当前 Agent 的真实会话 ID，同时保持缺失 / 空值 / 冲突时 fail-closed。

### 5.1 单一事实源与优先级

所有 15 个会话亲和工具（12 个 `baton_*` + 3 个 `gate_baton_*`）的 `session_id` 语义由 `src/core/bridge-utils.mjs` 的 `SESSION_PROP` 与 `assertSessionId()` 统一决定，**schema 与运行时一致**（session_id 在 JSON Schema 中保持可选，因为宿主环境变量是合法回退来源；描述明确给出前置优先级与 fail-closed 规则）。

运行时解析优先级（从高到低）：

1. **显式参数 `session_id`**：调用方显式传入，优先级最高；传入空串 / 全空白 / 非字符串一律拒绝（含 `null`）。
2. **受信任宿主专属会话变量链**（白名单即信任边界，顺序即优先级，见下）。
3. **通用兜底变量** `TERM_SESSION_ID` → `SESSION_ID`（低信任，仅宿主专属变量全空时生效）。
4. **W3C `BAGGAGE`** 中的 `codebuddy.session_id` / `workbuddy.session_id` / `session_id`。

缺失、空值或冲突时一律 **fail-closed**（返回 `InvalidParams`），**绝不静默降级到 `ppid-*`**；严禁把工单 ID、PPID/PID 或白名单之外的未知来源 ID 当作会话 ID。

### 5.2 受信任宿主会话变量链（白名单 + 优先级）

与 `units/handoffs` 的 `KNOWN_SESSION_ENV_KEYS` 对齐，并显式收录 Codex 注入的 `CODEX_THREAD_ID` / `CODEX_SESSION_ID`：

```
BATON_SESSION_ID
ANTIGRAVITY_CONVERSATION_ID
CURSOR_CONVERSATION_ID
CLAUDE_CONVERSATION_ID
CLAUDE_SESSION_ID
CODEX_SESSION_ID
CODEX_THREAD_ID
WORKBUDDY_CONVERSATION_ID
WORKBUDDY_SESSION_ID
CODEBUDDY_CONVERSATION_ID
CODEBUDDY_SESSION_ID
CODEBUDDY_SANDBOX_BROKER_SESSION_ID
WORKBUDDY_SANDBOX_BROKER_SESSION_ID
WINDSURF_CONVERSATION_ID
```

- **冲突 fail-closed**：若上述宿主专属变量中同时注入**多个互不一致**（规范化后不同）的值，视为身份冲突，返回 `InvalidParams`，不猜测、不取其一。
- **同值多别名不冲突**：WorkBuddy/CodeBuddy 常同时注入 `CLAUDE_SESSION_ID`、`CODEBUDDY_SESSION_ID`、`CODEBUDDY_SANDBOX_BROKER_SESSION_ID` 且值相同，视为同一身份，正常归一化。
- **通用兜底不与宿主专属冲突**：`TERM_SESSION_ID` / `SESSION_ID` 仅在宿主专属变量全空时才被采用，且不参与冲突检测（它们可能来自终端复用器等非 Agent 来源）。

### 5.3 各宿主实际注入情况（实测）

| 宿主 | 会话身份来源 | 是否注入 `BATON_SESSION_ID` |
|---|---|---|
| Antigravity | `ANTIGRAVITY_CONVERSATION_ID`（或 `BATON_SESSION_ID`） | 部分 |
| WorkBuddy / CodeBuddy | `CLAUDE_SESSION_ID` / `CODEBUDDY_SESSION_ID` / `CODEBUDDY_SANDBOX_BROKER_SESSION_ID` / `BAGGAGE`（同值） | 否 |
| Codex | `CODEX_THREAD_ID` / `CODEX_SESSION_ID`（均对应当前 thread） | 否 |
| Claude Code / Cursor | `CLAUDE_SESSION_ID` / `CURSOR_CONVERSATION_ID` | 否 |

> 归一化后统一写入子进程 `BATON_SESSION_ID` 再透传 CLI，因此 CLI 侧的会话亲和 / 隔离门禁（T5/T6）不受宿主变量名差异影响。

### 5.4 边界与已知限制

- **身份参数正确 ≠ 宿主支持自动续办**：本契约只解决「会话身份可靠传递」；它**不**声称解决 Codex Desktop 的自动唤醒 / 自动续办问题——那是宿主后台任务能力（Tier-1 反应式唤醒 vs Tier-2 普通 shell），与 `session_id` 无关。
- 跨宿主会话隔离由 CLI 的 `origin_session` / `receiver_session` 门禁保障（T6），MCP 适配层只负责把正确的会话 ID 归一化透传，不自行判定越权。
reasonweave_delivery_status(cwd, session_id) delegates to packaged baton-worktree delivery --json. Read-only GitHub access, blocked evidence returns isError.

## Consumer inspection

Use reasonweave_consumer_inspect with cwd and session_id for the same static report as lab consumer inspect --json. No write tool is exposed.

Inspect tools/list result._meta["reasonweave/discovery"] for the running instance, package root, startup version, disk manifest version, registered names and SHA-256 of JSON.stringify(result.tools). Compare with the actual Host list and call both consumer and delivery tools. Missing metadata means unknown. Matching versions alone cannot identify a copy or prove Host availability.

### Consumer trust
reasonweave_consumer_verify(cwd, session_id) delegates to the packaged consumer verify command. This read-only tool contacts GitHub using host-pinned policy, returns isError on failure and cannot approve local execution. See docs/consumer-trust.md. Restart the isolated server and rediscover tools after upgrade.
