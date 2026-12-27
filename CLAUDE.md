# ReasonWeave — Claude Code 协同规则（指针版）

> [消费方安装与升级](docs/sop/01-installation-and-onboarding-sop.md) · 存量仓先运行 `lab consumer inspect --json` 和 `lab consumer plan --json`。

> **单一事实源**：本仓库完整工程规约、Git 分支/Worktree 纪律、Windows 适配、Release 流程与反未接线宪章全部集中于 [AGENTS.md](AGENTS.md) 与 [constitution.md](constitution.md)；本文件仅保留指针与关键红线，严禁复制整段细则或硬编码本机路径。

## 关键红线速查
1. **反未接线与物理门禁（ADR-0009 · 与 `AGENTS.md` 等价）**：新增原语/子命令/导出必须在同一次提交完成「实现 → 注册 → 主入口可见」垂直切片；本仓 Fast Gate 挂载于 `core.hooksPath=.githooks`（`10-review-gate` + `15-worktree-scope` + `30-orphan-guard`），**禁止 `--no-verify`**，审计首查孤儿接线。
2. **多 Unit 分支、Worktree 与原子提交（T12 / ADR-0020 / ADR-0027）**：`main` 禁止直推强推；特性分支按 `<type>/<unit>/<desc>` 命名；并发/长任务强制独立 Worktree 并登记 Scope；严禁跨 Unit 杂糅提交，各 Unit 同步维护 `CHANGELOG.md`。
3. **版本与发布（ADR-0029）**：版本以根 package.json 为准。仅经授权后推送单个版本 Tag 触发 CI 发布，禁止直推主干、手工发包或手建 Release。按 [AGENTS.md](AGENTS.md) 和 [SOP-05](docs/sop/05-release-pr-merge-github-release-sop.md) 核验。
4. **Windows 跨平台红线**：兼容相对变量 shim（`%dp0%`/`$basedir`）与 `realpathSync` junction 穿透，路径大小写与 `CRLF/LF` 归一化，核心 I/O 退避重试防 `EBUSY/EPERM`（细则见 `AGENTS.md` 与 `INSTALL.md §2.4`）。
5. **跨窗口续办与接入桩（ADR-0022）**：冷启动先调 `reasonweave_session_brief`，`main` 上续办特性自动切到唯一匹配 worktree；下方 Baton 接入桩由 `baton install` 生成并按 `stub:sha256` 校验，严禁手工编辑。
6. **工作区治理**：按 [AGENTS.md](AGENTS.md) 和 [Playbook §29](units/playbook/docs/29-delivery.md) 核对任务归属、交付证据与独立授权。

<!-- handoff-stub:v2.1 begin -->
<!-- generated — do not edit -->
<!-- stub:sha256:b100cdce -->
### Agent Baton (Handoff) 接入桩（精简路由版 · 完整细则见 $(lab path handoffs)/AGENT-GUIDE.md）

**工作区治理（按项目启用）**：发现 `.reasonweave/delivery.json` 时，先核对任务、Scope、负责人与远端基准；worktree 票用 `baton forward ID --scope GLOB --base origin/BASE --wait`；交付前调用 `reasonweave_delivery_status` 或 `baton-worktree delivery --json`；CI 通过不授予合并、发布或回收权限（见 Playbook §29）。

**核心守卫（强制）**
- **边界与隔离**：严禁跨仓 cd 改代码（跨仓输出交接提示词）；严禁跨会话推进/闭环外部工单；接收方使用自身 `session_id`（禁复用工单 ID），一单到底（`-R1` 起原地演进），命令统一 `baton <op> --as <lane>`。
- **MCP 优先**：已挂载 `reasonweave` MCP 时优先调用 MCP（显式传 `cwd`/`session_id`；推荐 `--profile core` 精简模式；`baton_show(as)` 可顺带绑定身份，`baton_receipt(deliver:true, check:true)` 可一步交付并自检）；CLI 用于无 MCP 兜底或后台 `baton forward <id> --wait`；报错按末尾自愈命令执行。

**入站（接单 → 实测 → 交付/退回）**
1. `baton_status` / `baton_show` 读单 → 改范围代码并实测 → 必须用 Markdown（`.md`）写回执并推状态：通过调 `baton_receipt(deliver:true, check:true)`（审计附 `auto_nonce:true`），未过调 `gate_baton_reject` / `baton_reject`，受阻登草稿回执。
2. **收尾单行裁决（禁越权关单或反向发卡）**：末尾仅输出单行纯文本，如 `请 [<角色>] 查收回执 [<工单编号>]：<回执路径>（Round <N> · GO/NO-GO/DELIVERED · <一句话摘要>）`。

**出站（派发 → 必开监听 → 交接卡）**
1. 单单 `baton_new` + 宿主后台运行 `baton forward <id> --wait [--blind]`（禁拆 `--async`）；多单并发 `baton forward <ids> --async` + 后台 `baton wait <ids> --all`（一单一独立代码块）；非反应式宿主须明示「降级监听」，恢复会话先查 `baton_status`。
2. 回复最末块固定输出（其后无正文）：
   ## Baton Pass Prompt
   ```text
   @<to_lane> Please take handoff (<from_lane> -> <to_lane>):
   Topic: <Title>
   Ticket: <conversation_id>-R<round>
   File: <Path>
   Session: 使用你自己的会话 ID（切勿复用上方 Ticket ID）
   Action: baton_show(ticket_id="<conversation_id>-R<round>", as="<to_lane>", session_id="<你的会话ID>") 或 baton lane <to_lane> && baton show <conversation_id>-R<round>
   ```
<!-- handoff-stub:v2.1 end -->
