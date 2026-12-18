# ReasonWeave — Agent Engineering Toolkit

> [消费方安装与升级](docs/sop/01-installation-and-onboarding-sop.md) · 存量仓先运行 `lab consumer inspect --json` 和 `lab consumer plan --json`。全局升级须单独授权。`lab sync-consumers` 只读。验签使用仓外固定策略，静态审查复用不授权执行。

> 阅读顺序：**本文件 → `constitution.md` → 目标 Unit `AGENTS.md` / `README.md`**。

## 核心指针（Key Documents）
- `constitution.md` — 仓库最高宪法（修改须人类审核）
- `group/product/intent.md` · `group/architecture/dependency-graph.md` · `group/contracts/npm-packaging.md` — 产品意图、拓扑与发包契约
- `docs/codegraph-readiness-check.md` · `docs/code-review-graph-guide.md` — 代码探索与爆炸半径评估指南
- `$(lab path mcp-server)/README.md` — MCP 2.0 挂载与 Dual-Bridge 规范（严禁在规则文件内联客户端 JSON）
- `units/playbook/docs/26-agents-md-authoring-and-evolution.md` · `27-agent-docs-audit-and-ablation.md` — Agent 文档编写与消融审计手册

## 不可违背红线（Agent Guidelines）
- **Unit 自治与兼容层**：各 Unit 独立维护 `VERSION.md` / `CHANGELOG.md`；严禁破坏根目录兼容软链接（`handoffs`、`preflight`、`skills` 等）；`units/handoffs/` 运行态票据与 `.worktrees/` 严禁入库或打包。
- **SSOT 与 Lockstep 版本**：改源不改造实例；根目录 `package.json` 是唯一版本源（经 `bin/version.mjs` 分发），全部 11 个 `units/*/VERSION.md` 同步对齐；脚本保持 POSIX 或纯 Node 原生依赖，禁随意引入重依赖。
- **CLI 契约与沙箱单测（ADR-0013）**：全部 `package.json bin` 必须支持 `--version/-v` 与 `--help/-h`（Exit 0，由 `tests/cli-contract.test.mjs` 常驻核验）；单测严禁写宿主仓，须在 `os.tmpdir()` 隔离并在 `finally` 清场；程序交互优先 `--json`，多引擎产物保持 `engine/fallback/version` 同构，探针禁吞异常。
- **客观证据（E1）**：大型重构、跨模块改动或 `to_lane: audit` 交割须附 `code-review-graph impact` 与实测命令输出，严禁口头臆断无下游影响。
- **跨窗口续办（ADR-0022）**：冷启动先调 `reasonweave_session_brief`（只读聚合 backlog/handoffs/git worktrees，不建第二 checkpoint）；续办特性且当前在 `main` 时按 `rw-start` 切到唯一匹配 worktree；同 lane progress 仅限 `type=continuation`；关窗顺序为「业务提交 → `baton anchor --commit HEAD` →（tracked 时）单独提交 continuation」；anchor 不可达或 `partial=true` 时 `verdict=BLOCKED` 停机。
- **多工作区四锁（ADR-0027）**：并行/长任务必用独立 Worktree 并登记负责人、Scope、基准与期限；提交前跑 Scope 与主干写保护检查；客户端 PreToolUse Hook 须审阅信任后方算启用，Shell/未识别 MCP 旁路如实登记；`main` 保护以远端 Ruleset 为准（细则见 `units/playbook/docs/24-workspace-management-four-locks.md`）。新 ADR 先 `lab adr reserve` 占号，撞号门禁阻断（ADR-0026）。
- **目标驱动长任务（ADR-0023 Proposed 试点）**：仅试点窗口按需采用，复用既有 Issue/Baton 作 SSOT；`progress` 仅追加 `in_progress|blocked`，连续三轮未减核心阻断须重评或报阻断。
- **Doc-Code 联动对齐**：动版本/接入桩须联动 `VERSION.md`/`CHANGELOG.md`/`README.md`/`INSTALL.md`/`使用说明.md`/`docs/CONSUMER-PROMPTS.md`；动 CLI 须联动文档与 `tests/cli-contract.test.mjs`；动架构纪律必立 ADR 并沉淀 Playbook；纯内部重构禁制造全局文档噪音。

## 自主工作区与交付核验

- 按 [Playbook §29](units/playbook/docs/29-delivery.md) 核对同一任务的 Baton、Scope、工作树和远端。归属不明时暂停。独立工作树不得接管正式运行时。
- 在研发授权内自主测试、原子提交、推送本人任务分支、创建或更新草稿 PR、跟踪并修复 CI。写操作超时先查远端，禁止盲重试。
- 项目显式启用策略后按 §29 分配与续期。核对最新 HEAD、真实门禁日志和独立签章。证据不全不得报告就绪，合并与发布分别授权，回收条件不明时保留现场。

## Git 分支、Worktree 与提交纪律（T12 / ADR-0020）
1. **Protected Main**：`main` 为唯一 SSOT 与发布主干，禁直推与强推；所有变更须经任务分支与 PR/MR 合流。
2. **分支决策与命名**：按 `<type>/<unit>/<desc>` 命名（如 `feat/handoffs/...`, `arch/skills/...`，工单隔离 `ticket/<id>`），禁游离分支；跨 ≥2 个 Unit 或改宪法/公共契约强制开 `arch/*` 分支并按 Unit 拆原子 commit + 审计/架构 PR；并发或耗时验证强制用 `baton-worktree allocate` 隔离。
3. **原子提交与 PR 门禁**：遵循 Conventional Commits `<type>(<unit>): <desc>`，严禁多 Unit 杂糅提交；PR 须附归属 Unit/ADR、影响面评估、`npm test` / `lab doctor` 实证及接线证明。

## Windows 平台适配与跨平台开发规范（细则见 `INSTALL.md §2.4`）
- **路径与环境**：用 `node:path`、`os.homedir()`、`os.tmpdir()` 和 `path.delimiter`；不可把 `:` 当作 Windows 路径列表分隔符，不可假设 `HOME`、`/tmp`、大小写敏感路径或 POSIX 分隔符。路径及 `PATH` 项比较前先规范化；Windows 路径比较按大小写不敏感处理。
- **CLI 与链接**：兼容 npm `.cmd`/`.ps1` shim 中的 `%dp0%`、`%~dp0`、`$basedir`、`$PSScriptRoot`，以及 `PATHEXT` 和 npm link junction。校验最终目标时穿透 junction（`fs.realpathSync`），复用 `inspectShimStatus`/`resolvesToEngine`；不得只凭 `existsSync` 判定成功，也不得依赖管理员权限或 POSIX `chmod`。
- **进程与文件 I/O**：优先使用 `process.execPath` 和 `spawn`/`execFile` 参数数组；需要 shell 脚本时明确要求并检测受支持的 shell（例如 Git Bash），不能默认 `/bin/sh`、`which`、`ln -sf` 或 `chmod` 可用。临时文件写入 `os.tmpdir()` 并在 `finally` 清理；对 Windows 上可能锁定的核心文件 I/O，按既有实现对 `EBUSY`/`EPERM` 做有界指数退避。
- **文本与验证**：解析器显式兼容 `CRLF`、`LF`（必要时统一换行后解析），不要假定 Git checkout 的 `core.autocrlf`。触及路径、shim/junction、文本解析或文件锁时，增加覆盖 Windows 盘符与路径列表分隔符、大小写、换行及失败传播的隔离模拟测试；报告实际验证的平台，模拟测试不得描述成原生 Windows 实测。

## Release 发布纪律（ADR-0025 Accepted）
- **完整流程与失败续办**：严格按 [SOP-05](docs/sop/05-release-pr-merge-github-release-sop.md) 与 [Playbook §25](units/playbook/docs/25-agent-autonomous-git-operations.md) 执行；推 `v*` tag 是唯一发版入口（ADR-0029），跨项目复用模板见 [docs/RELEASE-PIPELINE-PROMPT.md](docs/RELEASE-PIPELINE-PROMPT.md)；已有成品参考包时按 [落地配置提示词](docs/release-pipeline/LANDING-PROMPT.md) 配置，不要从零重写工作流与脚本。
- **授权与核验**：仅在干净 `main` 发版；用户委托交付终点后连续推进，OTP/安全密钥由用户在官方终端完成；分别独立核验 PR 合流、`main` commit、Git tag、`npm view reasonweave@X.Y.Z` / `dist-tags`、GitHub Release 与 `lab sync-consumers`，禁以一推多。
- **发版门禁与桩判定**：发版前必过 `npm test`、`npm pack --dry-run`、`baton link --check`；仅改 `STUB_BODY` 时才跑 `baton install` 刷新载体；Release Notes 须含「摘要与桩/MCP 影响、按 Unit 变更、E1 实测证据、注意事项」四段。
- **单一入口与强制核验（ADR-0029 Accepted）**：推送 `vX.Y.Z` tag 是正式发版唯一入口，工作流一次完成 test → 发包 → 建 Release → 核验；创建 Release 不再触发工作流。发布动作幂等，重跑不重复发包/建 Release。收尾必须执行 `lab release verify X.Y.Z`（CI 用 `--json`），五项缺一即非零退出，不得以「命令未抛异常」宣称发布完成。
- **自主识别发布方式（禁手工发版 · 祖先判据 · 补发前置）**：Agent 冷启动即须自主识别「推 `vX.Y.Z` tag 是唯一发版入口」，**严禁**手工 `npm publish` 或 `gh release create`——绕过测试门禁且与 CI 抢同版本；核验「发布提交已合入 main」用祖先判据 `git merge-base --is-ancestor`（合并策略无关），「变更经 PR 审查」由 branch protection（Require pull request）保证；`workflow_dispatch` 补发仅限「对应 tag 已推送且 `main` 的 `package.json` 仍是目标版本」，不得用于 main 已前进到下一版本时回填旧版本。

## 反未接线与反假接线宪章（ADR-0009 · 与 `CLAUDE.md` 等价）
> 权威出处：[ADR-0009](group/architecture/adr/0009-anti-orphan-deterministic-wiring-governance-and-federated-guardrails.md) · `units/playbook/docs/19-anti-orphan-vertical-slicing.md` · `units/orphan/README.md`（§5–§8）。
1. **垂直切片铁律**：新增原语、CLI 子命令、`export` 符号或路由必须在同一次提交完成「底层实现 → 注册表/Schema → 主入口可见」闭环，严禁水平单层交付。
2. **DoD 与三层正交判据**：单测通过不等于完成，须附接线证据；业务仓按 L1（静态双向零差集）→ L2（运行时非空与失败传播）→ L3（真机真实验签）分层落地。
3. **物理门禁**：本仓 Fast Gate 挂载于 `core.hooksPath=.githooks`（`10-review-gate` SAST + `15-worktree-scope` + `30-orphan-guard`）；被拦即自愈，**禁 `--no-verify`**（紧急豁免仅限 `SKIP_WIRING_GATE=1` 并补 Wiring Proof）。
4. **交割审计与呈批开单**：`to_lane: audit` 首查孤儿与接线，无生产调用者一律驳回；本任务断链当场修完，越界/历史断链附 `文件:行号` 与复现证据呈批人类决定是否 `baton new`。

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
