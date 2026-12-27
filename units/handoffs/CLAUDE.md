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
