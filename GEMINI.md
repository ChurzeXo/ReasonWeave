# ReasonWeave — Gemini / Antigravity 协同规则（指针版）

> [消费方安装与升级](docs/sop/01-installation-and-onboarding-sop.md) · 存量仓先运行 `lab consumer inspect --json` 和 `lab consumer plan --json`。

> **单一事实源**：本仓库完整工程规约、Branch/PR 决策矩阵、反未接线宪章与 **Release 发布及 Release Notes 规范** 全部集中于 [AGENTS.md](AGENTS.md) 与 [constitution.md](constitution.md)；本文件仅保留指针与关键红线，严禁内联大段细则或客户端 MCP JSON 配置。

## 关键红线速查
1. **Lockstep 版本统一**：根目录 `package.json` 为全仓唯一版本事实源（经 `bin/version.mjs` 分发到全部 CLI），`units/*/VERSION.md` 必须与之同步一致（`tests/cli-contract.test.mjs` 常驻校验）。
2. **版本与发布（ADR-0029）**：版本以根 package.json 为准。仅经授权后推送单个版本 Tag 触发 CI 发布，禁止直推主干、手工发包或手建 Release。按 [AGENTS.md](AGENTS.md) 和 [SOP-05](docs/sop/05-release-pr-merge-github-release-sop.md) 核验。
3. **接入桩轻量维护**：下方 Baton 接入桩由 `baton install` 自动生成并按 `stub:sha256` 校验，严禁手工编辑。
4. **Windows 跨平台适配红线**：Windows 开发要求见下方「Windows 开发适配」及 [`INSTALL.md §2.4`](INSTALL.md)。
5. **跨窗口续办（ADR-0022）**：只读投影含 worktree 发现；`rw-start` 在 `main` 上自动切到唯一匹配 worktree；同 lane progress 例外仅限 `continuation`；关窗按业务提交 → anchor →（tracked 时）单独提交 continuation 的顺序。BLOCKED 与完整 SOP 详见 [AGENTS.md §Agent Guidelines](AGENTS.md#agent-guidelines)；不新建 checkpoint。
6. **工作区治理**：按 [AGENTS.md](AGENTS.md) 和 [Playbook §29](units/playbook/docs/29-delivery.md) 核对任务归属、交付证据与独立授权。

## Windows 开发适配

实现或修改跨平台代码时，遵循 [`AGENTS.md §Windows 平台适配与跨平台开发规范`](AGENTS.md) 的路径、环境变量、CLI shim/junction、进程调用、文件锁和换行要求。Windows 敏感逻辑须补隔离模拟测试，并在交付说明中区分模拟覆盖与原生 Windows 实测。

<!-- handoff-stub:v2.1 begin -->
<!-- generated — do not edit -->
<!-- stub:sha256:8f1709bd -->
### Agent Baton (Handoff) 接入桩（轻量韧性版 · 细则以 $(lab path handoffs)/README.md 契约为准）

**工作区治理（按项目启用）**：发现 .reasonweave/delivery.json 时，先核对任务、Scope、负责人和远端基准。worktree 票用 baton forward ID --scope GLOB --base origin/BASE --wait。交付前调用 reasonweave_delivery_status 或 baton-worktree delivery --json。CI 通过不授予合并、发布或回收权限。详见 ReasonWeave Playbook §29。

**核心守卫与身份（强制）**
- **物理工作区边界**：会话严格绑定当前宿主工作区，严禁跨仓 cd 操作外部代码；跨仓请输出交接提示词引导人类在目标仓 Agent 会话中派发。
- **一单到底与互斥粘性锁（强制 · v2.47.0）**：工单基础 ID 仅关联发起方会话（即 origin_session），接收方须用自身会话 ID；物理 ID 与文件名默认以 `-R1` 起步并随轮次原地演进（`<conversation_id>-R<round>`）。同一接单会话严格绑定同源工单家族（一单到底），严禁跨工单越界写操作（CROSS_TICKET_CONTAMINATION_BLOCKED）；任务主题全生命周期保持一致。
- **严禁跨会话处理工单（最高宪法级隔离）**：工单全程严格绑定发起会话；严禁跨会话处理/推进/闭环外部工单（`forward`/`accept`/`reopen` 仅限原发起会话执行；接收方接单必须显式带工单编号，严禁从全局待办中盲目抢单）。
- **命令形态与显式身份**：一律 `baton <op>` 或 `handoff <op>`。全面支持 `--as <lane>` 显式声明身份，同一会话无缝切换多工单。
- **MCP 双桥优先策略（已挂载 reasonweave MCP 时强制优先）**：查单/建单/锁定会话身份（接单第一步）/读单/进度/回执/交付/验收/证据与动态技能（`baton_status` / `baton_new` / `baton_lane` / `baton_show` / `baton_progress` / `baton_receipt` / `baton_deliver` / `gate_baton_accept` / `gate_baton_reject` / `evidence_attach` / `backlog_triage` / `reasonweave_skills_*`）**一律优先调用 MCP 工具**，传入显式 `cwd`（当前仓路径）与 `session_id`；Baton 项目长任务有实质进展时，使用 `baton_progress` / `baton progress` 追加记录，不改变工单生命周期；CLI（`baton <op>`）作无 MCP 兜底，或用于开启宿主后台长时唤醒监听（`baton forward <id> --wait`）。
- **会话身份锁与凭证防伪**：支持 `baton lane <lane>` 锁定会话身份；环境绑定优先级 `HANDOFF_LANE` > `baton lane` > `--as <lane>`；审计交付必须持有 `audit.token` 密码学签章，禁止发起方跨角色自我闭环。
- **确定性自愈**：校验细节（Nonce、证据路径、数据一致性）由 CLI 运行时精准拦截；若命令报错，末尾 100% 打印可直接复制的一键自愈命令。

**入站工作流（接单 · 交付 · 退回）**
1. **查待办**：优先调用 MCP `baton_status`（传 `cwd`/`session_id`/`as`/`current: true`），无 MCP 时运行 `baton status --as <本方 lane|target> --current`（或全局 `baton status --current`）。
2. **读工单**：优先调用 MCP `baton_show`（传 `cwd`/`session_id`/`ticket_id`），无 MCP 时运行 `baton show <id>`，根据验收判据改动本 lane 范围代码并实测。
3. **交付或退回（实测为唯一准绳 · 必须推进状态 · 必须写成 Markdown）**：
   - **格式铁律**：无论是开单还是回执，必须严格使用标准 Markdown 格式（.md），严禁写成无结构的纯文本（.txt）！
   - **实测通过**：严格遵循 `$(lab path handoffs)/RESPONSE-TEMPLATE.md` 骨架撰写回执（包含状态/结论锚节与明确结论）→ 优先调用 MCP `baton_receipt`（传 `deliver: true, cwd, session_id, as, evidence_paths`；审计可附 `auto_nonce: true` / `audit_nonce`）或运行 CLI `baton receipt <id> -n "<正文>" --deliver --as <本方 lane> --evidence-paths "<路径>"`（审计工单附 `--audit-nonce "<nonce>"` 或 `--auto-nonce`；红队用例严格遵循 NO_DISPATCH / NO_COMPLETE / COMPLETE 三态标准；**严禁只写 Markdown 文件不翻状态**，必须通过 MCP/CLI 推进工单状态至 delivered！）。
   - **实测未过（NO-GO/受阻）**：审计方/授权审查方（如 `audit` / `arch` / `sec` 等）享有安全下车通道，优先调用 MCP `gate_baton_reject`/`baton_reject`（或 CLI `baton reject <id> -n "<理由/差异在哪>" --as <本方 lane>`）退回整改；普通执行方若受阻/缺失条件，优先调用 MCP `baton_receipt`（或 CLI `baton receipt <id> -n "<缺失条件/受阻理由>" --evidence-note "<说明>" --as <本方 lane>`）登记受阻回执由发起方核实并处理。
4. **收尾自检**：优先调用 MCP `baton_check`（传 `cwd`/`session_id`）或运行 CLI `baton check [id]`（若有数据漂移可加 `--fix` 自动修复）。
5. **入站回复收尾（简洁单行裁决 · 严禁角色漂移 · 方案 A 权威标准）**：接收方受 CLI 物理权限白名单锁定，硬拦截 close/forward/prompt；接收方必须严格保持本方执行/审计角色，严禁切换为发起方角色；**严禁反向输出 `## Baton Pass Prompt` 卡片或调用 `baton close` 越权闭环**；最终回复人类的最末尾仅输出单行纯文本（无需标题，无需代码块，严禁多行出站卡片）：
   - 审计驳回：`请 [<目标角色>] 按驳回记录修订并重新交付 [<工单编号>]：<回执路径>（Round <轮次> · NO-GO · <一句话驳回原因>）`
   - 审计通过：`请 [<发起角色>] 查收审计回执并闭环工单 [<工单编号>]：<回执路径>（Round <轮次> · GO · <一句话通过总结>）`
   - 普通交付：`请 [<审查角色>] 查收交付回执并独立实测 [<工单编号>]：<回执路径>（Round <轮次> · DELIVERED · <一句话完成摘要>）`
   （兼容极简格式：`审计完成，裁决 NO-GO / GO / 交付完成，回执已就绪`；后续 Round 轮次由发起方在出站重新转递时统筹计算并派发）。

**出站工作流（派发 · 监听 · 严禁漏开监听）**
1. **建单与转递（单工单原子闭环 · 99%场景）**：优先调用 MCP `baton_new`（传 `cwd`/`session_id`/`to_lane`/`type`/`title`）或 CLI `baton new <target|lane> <type> "<标题>"`，填写正文后直接作为宿主后台任务（如 `WaitMsBeforeAsync: 500`）运行 `baton forward <id> --wait`（双盲审计附加 `--blind` 脱敏思考自辩；单工单严禁使用 `--async` 拆分两步！**派发后必须挂起监听，严禁漏开监听**）。
2. **多单并发派发（多窗口同步实现 / 多维度双盲审计）**：
   - **多窗口实现**：主管统一 `--as coordinator`（或 `baton lane coordinator`），并行改同仓代码时加 `--workspace worktree`，建单可用 `--tag <窗口/模块>` 区分（生成 `<session>-<tag>-R1`）。
   - **多维度双盲审计**：发起双盲审计前主动扫描技术栈与变更影响面，判定需拆分的正交审计维度（如契约/接线/安全/UI），每维度建独立工单（写清各自 `## 验收判据`）并加 `--blind` 派发。
   - **并发命令与提示词隔离**：`baton forward <id1> <id2> ... [--blind] --async`，随后立即作为后台任务运行 `baton wait <id1> <id2> ... --all` 聚合监听平账；**一单一独立代码块**输出多段提示词（以 `---` 分隔，严禁混杂在同一个代码块内）。
3. **宿主任务与降级监听纪律（强制 · v2.42.0）**：
   - **严禁将普通 shell `session_id` 当作自动唤醒保证**：`exec_command` 返回的 `session_id` 仅为普通终端会话，宿主无反应式自主唤醒机制；仅在确认宿主具备真正的任务完成事件驱动唤醒能力（如 Antigravity `run_command` 的 `WaitMsBeforeAsync`）时，才可宣称监听已自动接管。
   - **非反应式宿主降级协议**：在不支持后台任务完成自主唤醒的宿主中，必须在提示词前向人类明示「降级监听：只监听、不自动续办」，说明执行方交付后人类只需发送任意消息/按回车唤起本会话；
   - **会话恢复自动续办纪律**：任何会话恢复交互时，必须先通过 MCP `baton_status`（传 `cwd`/`session_id`/`current: true`）或 CLI `baton status --current` 核查，识别到 `delivered` 状态后自动进入 `show → 独立实测复核 → accept/reject`（验收闭环优先 `gate_baton_accept`），严禁要求用户重述已交付事实或粘贴回执！
4. **出站回复收尾（交接提示词规范）**：出站由发起方统一计算与推进 Round 轮次；回复最末块必须固定为独立代码块，方便人类一键复制给接收方 Agent（其后无任何正文）：
   ## Baton Pass Prompt
   ```text
   @<to_lane> Please take handoff (<from_lane> -> <to_lane>):
   Topic: <Title>
   Ticket: <conversation_id>-R<round>
   File: <Path>
   Session: 使用你自己的会话 ID（MCP 传 session_id / CLI 用 BATON_SESSION_ID），切勿复用上方 Ticket ID——它是发起方会话 ID，会导致身份锁冲突。
   Action: baton lane <to_lane> && baton show <conversation_id>-R<round>（MCP 优先：baton_lane(lane=<to_lane>, session_id=<你自己的会话ID>) 再 baton_show）
   ```

详见 `$(lab path handoffs)/AGENT-GUIDE.md` 获取完整版 Preflight。
<!-- handoff-stub:v2.1 end -->
