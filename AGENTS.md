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
