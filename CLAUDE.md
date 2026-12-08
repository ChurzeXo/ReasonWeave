---

## 全局 AI 行为规约：全栈“反未接线与反假接线”（Anti-Orphan & Anti-Fake-Wiring）确定性交付宪章

> **权威出处**：遵循 [ADR-0009](file:///Users/churze/Documents/lab/group/architecture/adr/0009-anti-orphan-deterministic-wiring-governance-and-federated-guardrails.md)、`$(lab path playbook)/docs/19-anti-orphan-vertical-slicing.md` 与 `$(lab path orphan)/README.md`（§5–§8）。
> **核心铁律**：拒绝依赖 AI 自觉（Prompt 祈祷），建立机器可验证的物理级确定性门禁；严禁底层能力已实现但上层未接线或假接线。

### 1. 垂直切片铁律（Vertical Slicing Rule）
- **禁止水平分层交付**：严禁只编写底层 Executor 函数、API 接口、数据模型或独立 UI 组件而不接入主调用链。
- **端到端原子提交**：任何新增的原语（Primitive）、工具能力、路由或页面，必须在同一次变更中完成全链路闭环：`底层实现 -> 注册表/Schema/路由声明 -> 上层调度器/Planner/主导航入口`。

### 2. 完成定义（DoD）与三层正交判据
- 仅通过底层函数的单元测试（Unit Test）**绝对不视为任务完成**，必须同步提供**接线验证（Wiring Verification）**。
- 业务仓按三层正交解耦落地：L1（静态双向拓扑零差集，禁追逐无穷表达式/反射黑名单，反射归 OpenGrep SAST）→ L2（唯一 `.venv` 运行时非空产出 + 失败传播 + `--verify-mutations`，接入 CI 与 `preflight.conf` `RECONCILE_CMD`）→ L3（真机/外设产出非对称 Ed25519 + 新鲜度硬门限）。

### 3. 交割与自主呈批开单契约（Handoff & Audit Protocol）
- 在多窗口或跨 Agent 异步交割任务时，审计方（`to_lane: audit`）代码审查的第一道防线为“孤儿与接线检查（Orphan Check）”：凡新增的导出函数、Struct、View 或 Page 未在主入口调用树中被引用，一律直接打回（Reject），禁止合并。
- 发现本任务新引入断链当场修完复测；发现越界/历史/跨端断链禁静默跳过或越界硬改，须附 `文件:行号` + L1/L2 复现证据，主动询问人类是否执行 `baton new` 开单整改。

### 4. 物理门禁（Physical Gate，与 `AGENTS.md` 同名章节等价）
- 本仓 Fast Gate 挂载于 `.git/hooks/pre-commit`（软链至 `$HOME/dev-templates/hooks/pre-commit-node`，SSOT 为 `units/orphan/templates/wiring/pre-commit-node.sh.template`），提交时自动执行 `node --check` + `lab-orphan check-diff --staged`。
- 被拦截时按输出的「缺失清单 + 修复动作」自愈，**禁止用 `--no-verify` 绕过**；紧急豁免仅限 `SKIP_WIRING_GATE=1`，且需在回执/PR 补交 Wiring Proof。

### 5. 多 Unit Git 分支管理与隔离纪律（Multi-Unit Git Branching & Isolation Protocol）
- **主干保护（Trunk SSOT · ADR-0027）**：`main` 为权威 SSOT 与发布主干，发包与正式 Tag 仅基于 `main` 构建；远端 `main` 所有变更必须经 PR/MR，禁止直推与强推。微小任务可保留本地快速提交路径，但须通过 PR/MR 合流。
- **Agent 自主分支与 PR 决策矩阵**：
  1. **微小单 Unit 改动 / 文档勘误** $\to$ 可复用现有主工作区，但提交前切到任务分支；本地门禁通过后经 PR/MR 合流；
  2. **中型特性 / CLI 变更 / 复杂逻辑** $\to$ 必须开特性分支 `feat/<unit>/<desc>`，提 PR 审查合入；
  3. **跨 $\ge 2$ 个 Unit / 破坏性架构改动** $\to$ 强制特性分支 `arch/<scope>/<desc>`，按 Unit 拆分原子 commit，并发起双盲审计工单（`to_lane: audit`）/ 架构 PR；
  4. **并发任务 / 耗时验证** $\to$ 强制 `baton-worktree allocate <id>` 物理隔离目录与分支。
- **分支命名规范**：基于 `main` 开特性分支，格式统一为 `<type>/<unit>/<desc>`（如 `feat/handoffs/session-ticket-affinity`、`fix/orphan/ast-parser-cache`，临时工单为 `ticket/<ticket-id>`）；严禁无 Unit 归属的游离分支。
- **并发 Worktree 物理隔离**：多任务、跨 Unit 对比或长链路单测开发，强制使用 `baton-worktree allocate <id>` 隔离工作区，严禁同一工作区切分支交叉污染 `node_modules` 与运行态缓存。
- **Unit 原子提交规范**：遵循 Conventional Commits：`<type>(<unit>): <desc>`，严禁单次 commit 杂糅多个 Unit，各 Unit 改动须同步维护对应 `CHANGELOG.md`（版本号按全仓 Lockstep 统一对齐 `package.json` 与各 Unit `VERSION.md`）。
- **PR 提交与合流前置门禁**：PR 必须声明所属 Unit、变更影响面（`code-review-graph impact`）、全绿单测证据（`npm test`）与 Anti-Orphan 接线核验。

### 6. Release 发布与版本纪律（权威细则见 `AGENTS.md §Release`）
- **Lockstep 单一事实源**：发版统一 bump 根目录 `package.json` `"version"`，同步对齐全部 11 个 `units/*/VERSION.md`（经 `tests/cli-contract.test.mjs` 强制校验），仅在有实质改动的 Unit 更新 `CHANGELOG.md`；联动对齐 `README.md`、`INSTALL.md`、`使用说明.md`、`docs/CONSUMER-PROMPTS.md`。
- **Agent 自主 Git 交付与发布（ADR-0025 Accepted）**：用户明确授权交付终点后，按 PR 与发布门禁连续推进；合并、发布须在授权范围内，OTP/安全密钥由用户输入。步骤和状态核验见 [SOP-05](docs/sop/05-release-pr-merge-github-release-sop.md) 与 [Playbook](units/playbook/docs/25-agent-autonomous-git-operations.md)。
- **接入桩按需刷新**：仅当改动 `STUB_BODY` 导致 `stub:sha256` 变化时才执行 `baton install` 刷新载体并提示消费方升级桩。
- **发布硬门禁与 Release Notes 规范**：干净 `main` 通过 `npm test` / `npm pack --dry-run` / `baton link --check` / `lab doctor` 后创建 tag 并精确推送；npm 发布后须显式基于同一 tag 创建 GitHub Release，再核验 npm 精确版本、dist-tag、Release 与消费方。步骤见 [SOP-05](docs/sop/05-release-pr-merge-github-release-sop.md)。Release Notes 须包含「摘要与迁移影响（桩/MCP 重载）」、「按 Unit 归类的实际变更」、「E1 实测证据」与「注意事项」。

### 7. Windows 平台适配红线（权威细则见 `AGENTS.md §Windows 平台适配与跨平台开发规范`）
- **Shim 与免权限兼容**：同时兼容 `npm install -g` / `npm link` 的相对变量 shim（`%dp0%` / `%~dp0` / `$basedir`）与 `baton link` 的 `.cmd` / `.ps1`；`resolvesToEngine` 须展开相对变量并经 `fs.realpathSync` 穿透 junction，`baton doctor` 严禁仅凭 `existsSync` 报假绿灯；禁止依赖管理员符号链接或 POSIX `chmod`。
- **路径 / 换行 / NTFS 文件锁**：`PATH` 与路径比对须大小写不敏感与分隔符归一化；解析器兼顾 `CRLF` / `LF`；文件读写走指数退避重试防 `EBUSY`/`EPERM`；相关改动须补齐 Windows 模拟单测。

## Agent Guidelines Extension

- **多工作区四锁治理（ADR-0027）**：并行/长任务必须独立 Worktree；新建工作区时登记负责人、Scope、基准和期限。提交前运行 worktree Scope 与主干写保护检查；Codex 写入前 Hook 需审阅并信任后才算启用；GitHub `main` 保护必须读取远端 Ruleset 验证，文档声明不算证据。四锁流程与消费方接入边界见 `units/playbook/docs/24-workspace-management-four-locks.md`。
- **目标驱动长任务（ADR-0023 Proposed 试点）**：仅在本试点窗口按需采用，ADR 接受前不作为所有消费项目的强制规约。多步目标先写清结果、验收条件与项目边界，并复用项目现有 Issue / Baton 作为 SSOT；不另建并行 Goal 状态库。Baton 进度只追加 `in_progress|blocked`，不得替代交付与验收状态；连续三轮未减少核心阻断时重评路径或明确阻断。新窗口先核验仓库和证据再续办。

<!-- handoff-stub:v2.1 begin -->
<!-- generated — do not edit -->
<!-- stub:sha256:a34afaba -->
### Agent Baton (Handoff) 接入桩（轻量韧性版 · 细则以 $(lab path handoffs)/README.md 契约为准）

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
