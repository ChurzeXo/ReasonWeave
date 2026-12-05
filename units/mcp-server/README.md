# units/mcp-server — ReasonWeave MCP 2.0 智能体工程协议服务器

**版本**: Lockstep (动态读取根目录 `package.json`，见 [`VERSION.md`](VERSION.md))  
**定位**: 将 ReasonWeave 研发纪律机件（Baton、Skills、Review-Gate、Orphan、Backlog、ADR）无缝桥接为标准 MCP 2.0 服务的适配引擎。  
**关联合约**: ADR-0021 (ReasonWeave Dual-Bridge 架构与 MCP 2.0 演进)

---

## 1. 为什么需要 units/mcp-server？

ReasonWeave 坚持 **CLI 为体，MCP 为翼（Dual-Bridge Invariant）**：
- **CLI 物理门禁不可动摇**：本地 Git Hooks 门禁与 Node CLI 保障在无 UI 环境与 CI 环境下的确定性；
- **MCP 协议赋予无感交互**：借助 MCP 2.0 的 **Tasks、Skills over MCP、Elicitation、File Uploads**，让 Claude Code、Antigravity、Cursor、WorkBuddy 等现代 AI 客户端获得：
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
│   └── bridges/                  # 各 Unit 的工程桥梁 (25 项工具)
│       ├── task-bridge.mjs       # Baton 工单生命周期 ↔ MCP Tools & Tasks 映射
│       ├── skills-bridge.mjs     # units/skills ↔ Skills over MCP 动态下发
│       ├── gate-bridge.mjs       # Elicitation 交互门禁 (accept / reject / cancel / orphan clean)
│       ├── evidence-bridge.mjs   # E1 客观证据直传与局部切片检索
│       ├── backlog-bridge.mjs    # docs/backlogs/ 待办捕获、就绪队列与交互式批量拍板
│       ├── session-brief-bridge.mjs # ADR-0022 跨窗口只读投影（cwd + lane 必填）
│       └── adr-bridge.mjs        # 按改动文件召回相关 ADR 不变量
└── tests/
    └── mcp-server.test.mjs       # 隔离沙箱集成测试套件
```

---

## 4. MCP 工具清单与使用要点（25 项工具 · 7 大 Bridge）

> 全局单实例挂载（不传固定 `--cwd`）时，建议**所有涉及仓库与会话的工具**均显式传入 `cwd`（目标仓绝对路径）和 `session_id`（当前对话 ID）。

| Bridge | 工具名 | 用途说明 | 关键参数 / 权限 |
|---|---|---|---|
| **Task** | `baton_status` | 查看工单流转状态与待办 | `cwd`, `session_id`, `as`, `current`, `active`, `json`（只读） |
| **Task** | `baton_new` | 新建工程工单并锚定会话 | `to_lane`, `type`, `title`, `from_lane`, `workspace`, `profile` |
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
| **Session** | `reasonweave_session_brief` | 跨窗口冷启动只读投影（schema `v2`）：backlog ready + lane 内工单（continuation 含 `breakpoint_summary`）+ Git 增量；失败显式 `BLOCKED` | `cwd`, `lane` 必填；`session_id`, `all_lanes`, `limit` 可选（只读）。CLI 等价：`lab board --lane <lane>`（同源 `src/core/session-projection.mjs`，BLOCKED 非零退出） |
| **Backlog** | `backlog_triage` | 带 Elicitation 确认的批量拍板（采纳/延后/废弃/转工单） | `backlog_id`, `decision`, `confirmed`, `elicitation_id`, `notes` |
| **Skills** | `reasonweave_skills_list` | 列出 4 项微观工程原子技能摘要 | 无（只读） |
| **Skills** | `reasonweave_skills_get` | 按需动态拉取指定原子技能完整 Playbook | `name`（只读） |

> **升级提示**：升级 `reasonweave` 后，请重启 / Refresh 宿主客户端内的 MCP 服务进程，使客户端重新拉取最新 25 项工具的 Schema。
