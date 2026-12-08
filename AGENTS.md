# ReasonWeave — Agent Engineering Toolkit

## Overview
本仓库是可复用的 Agent / AI 辅助工程能力库（ReasonWeave，原 lab-agent-toolkit），为软件项目提供正交、可插拔的研发纪律机件与规范。

## Repository Layout (ZSpec / AEF v1.0)
```
constitution.md      最高宪法（单一事实源、门禁原则、无感兼容）
group/               全局事实层
  ├── product/       产品意图 (intent.md)
  ├── architecture/  拓扑依赖图 (dependency-graph.md)
  └── contracts/     打包与分发契约 (npm-packaging.md)
units/               独立工程单元（各模块自治上下文）
  ├── handoffs/      跨仓/仓内工作流交接中枢与 CLI 引擎
  ├── preflight/     仓库不变量探针与提交门禁
  ├── review-gate/   SAST 扫描与代码质量防线
  ├── adr/           架构决策记录机制与模板
  ├── spec-guard/    全局架构漂移与规约守卫 (P3' 对账矩阵)
  ├── backlog/       待办捕获制度与模板
  ├── worktree/      基于 Git Worktree 的物理目录隔离调度引擎
  ├── orphan/        全局死代码与孤儿资产清道夫公共单元 (Core + Adapters)
  ├── skills/        微观工程原子技能库与上下文零污染切片引擎 (TDD/Debug/Verification/Brainstorming)
  ├── mcp-server/    ReasonWeave MCP 2.0 智能体工程协议服务器 (Dual-Bridge / Task Bridge / Elicitation)
  └── playbook/      Agent Engineering Framework 方法论全集
specs/               Spec Kit 规划与实施产物
docs/                辅助文档与待办 (docs/backlogs/)
<module> (symlinks)  根目录向后兼容软链接，无缝保障已有消费项目
```

## Isolation & Unit 规则
1. **Unit 自治**：各 Unit 独立维护自身的 `VERSION.md`、`CHANGELOG.md` 及核心规范。
2. **禁止破坏根目录兼容层**：根目录下的软链接（`handoffs`、`preflight`、`skills` 等）必须保持完好，确保现有消费方不中断。
3. **运行态与能力库严格分离**：`units/handoffs/` 内的交接票据与回执属于本地使用记录，严禁进入 git 跟踪或打包发布。

## 多 Unit Git 分支管理与隔离纪律（Multi-Unit Git Branching & Isolation Protocol）
1. **主干与保护策略（Trunk-Based / Protected Main）**：
   - `main` 为权威单一事实源（SSOT）与发布主干，所有发包（`npm publish`）与正式 tag 必须且仅能基于 `main` 分支构建；
   - 严禁在未经门禁（`npm test`、`lab doctor`、Anti-Orphan 增量检查）检验前向 `main` 强推（`--force`）未经验证的代码。
2. **Agent 自主分支与 PR 决策矩阵（Agent Branch & PR Decision Matrix · 核心自主权律）**：
   Agent 在着手改动前，必须自主评估任务性质与爆炸半径，按下表选择分支流转策略：
   | 变更场景 | 判定特征 | 决策策略 | 工作流范式 |
   |---|---|---|---|
   | **A. 微小原子改动 (Local Fast-Path)** | 纯单 Unit 内部非破坏性实现、文档勘误、新增单元测试，或影响面封闭的即时修补 | **本地快速提交 + PR/MR 合流** | 可复用稳定主工作区而不强制新建 Worktree；提交前切到任务分支并本地提交，远端 `main` 禁止直推，须经 PR/MR 与项目门禁后合流。 |
   | **B. 单 Unit 中型特性 / 缺陷重构** | 新增 CLI 命令/子命令、复杂 FSM 状态流转改动、需跨会话或多轮交互打磨的单 Unit 逻辑 | **开特性分支 + 独立 PR** | `git checkout -b feat/<unit>/<desc>` $\to$ 开发与单测 $\to$ 运行门禁 $\to$ `git push origin <branch>` $\to$ 呈批 PR（或通过 `gh pr create` 发起审查）。 |
   | **C. 跨 Unit 联动 / 破坏性架构演进** | 同时修改 $\ge 2$ 个 Unit、改动 `constitution.md`、修改公共 CLI 契约（`package.json bin`）、或升级全局协议基线 | **强制开特性分支 + 双盲审计工单 / 架构 PR** | `git checkout -b arch/<scope>/<desc>` $\to$ 按 Unit 拆解原子 commit $\to$ 开设 `to_lane: audit` 审计工单/PR 呈批人类与对端实测。 |
   | **D. 并发工单 / 耗时压测 / 实验性探索** | 多会话并发处理不同工单、长链路排错、或需对比多个方案的性能与退化基线 | **强制物理 Worktree 隔离** | `baton-worktree allocate <ticket-id>` $\to$ 独立目录与独立分支 $\to$ 交付验收后 `baton-worktree prune <ticket-id>` 安全回收。 |
3. **多 Unit 并发特性分支命名规范（Branch Naming Convention）**：
   - 跨 Unit 或多 Agent 并发开发时，必须基于 `main` 创建特性分支，分支严格按 `type/unit-scope/short-desc` 格式命名：
     - 单 Unit 特性：`feat/handoffs/session-ticket-affinity`、`fix/orphan/ast-parser-cache`
     - 架构/基础设施：`arch/spec-guard/overlay-matrix`、`infra/worktree/scheduler-lock`
     - 临时工单隔离：`ticket/<ticket-id>`（由 `baton-worktree allocate` 自动派生）
   - **禁止全大写、下划线混用或无 Unit 归属的游离分支**（如 `test1`, `dev`, `fix_bug`）。
4. **并发工作区物理隔离（Physical Worktree Isolation）**：
   - 涉及多任务、耗时单测重跑或跨 Unit 对比开发时，必须优先使用 Git Worktree 进行物理目录隔离（`baton-worktree allocate <ticket-id>` 或 `git worktree add .worktrees/<branch> <branch>`）；
   - 严禁在同一工作区内频繁 `git checkout` 导致 `node_modules`、运行态缓存或未提交改动交叉脏污。
5. **提交原子性与 Commit 规范（Atomic Commits per Unit）**：
   - 单次提交必须遵循 Conventional Commits：`<type>(<unit>): <description>`，如 `feat(handoffs): ...`、`fix(orphan): ...`、`chore(release): ...`；
   - **严禁多 Unit 杂糅提交（No Cross-Unit Entanglement）**：若一次任务涉及多个 Unit，必须按 Unit 边界拆分为独立的原子 commit，各自完成对应 Unit 的测试并同步维护该 Unit 的 `CHANGELOG.md` 与 `VERSION.md`。
6. **PR 提交与合流门禁（PR Submission & Merge Invariant）**：
   - 当任务需发起 PR（场景 B、C）或合入主干前，PR 描述必须包含：
     1. **归属 Unit** 与关联 ADR / Issue / 工单号；
     2. **改动动机与影响面**：附 `code-review-graph impact` 评估结论，证明改动未逸出所属 Unit；
     3. **客观验证证据 (E1)**：附 `npm test` 与 `node bin/lab.mjs doctor` 全绿输出；
     4. **接线证明**：确认 Fast Gate 挂载有效，严禁携带未接线孤儿资产合入主干。

## Key Documents
- `constitution.md` — 仓库最高宪法（修改须人类审核）
- `group/product/intent.md` — 产品意图
- `group/architecture/dependency-graph.md` — 依赖关系与发布节奏
- `group/contracts/npm-packaging.md` — NPM 打包与发布契约
- `docs/codegraph-readiness-check.md` — 代码探索语义索引就绪检查
- `docs/code-review-graph-guide.md` — 变更审查与爆炸半径分析指南
- `$(lab path mcp-server)/README.md` — MCP 2.0 客户端挂载配置与 Dual-Bridge 接入规范（`AGENTS.md` 与接入桩遵循轻量化原则，不内联客户端 JSON 配置）

## Agent Guidelines
- 读取上下文顺序：**本文件 → `constitution.md` → 目标 Unit 的 `AGENTS.md` 与 `README.md`**。
- 对任一 Unit 的改动，必须在该 Unit 内完成更新、测试并更新对应的 `CHANGELOG.md`；版本号统一以根目录 `package.json`（通过 `bin/version.mjs`）为 Lockstep 单一事实源，各 Unit 的 `VERSION.md` 同步保持与 `package.json` 一致。
- 修改脚本文件（`*.sh` / `*.mjs`）必须保持 POSIX 兼容性或纯 Node 原生模块依赖。
- 未经请求不得随意引入重量级第三方依赖。
- **改源不改造实例（SSOT 核心铁律）**：动任何“种子/默认值/派生镜像/配置”前，必须先确认单一事实源（SSOT）；严禁绕过源直接在库中敲裸 UPDATE 或就地 patch 物化副本，任何源的修改必须与迁移同步脚本/重物化在同一 commit 提交。
- **全 CLI 物理契约对齐律（CLI Contract Invariant · ADR-0013）**：所有 CLI 工具入口（`package.json` `bin`）必须提供 `--version` / `-v` / `--help` / `-h` 并以 Exit 0 退出；版本号统一通过 `bin/version.mjs` 动态解析自根目录 `package.json`（Lockstep SSOT），各 Unit `VERSION.md` 同步对齐，严禁手写静态版本字面量；由 `tests/cli-contract.test.mjs` 门禁常驻核验。
- **单测零环境寄生与沙箱隔离律（Hermetic Testing Sandbox · ADR-0013）**：单测严禁在宿主仓直接写操作或依赖宿主 ambient 状态；涉及文件/Git/Hub 操作必须强制使用 `createTestRepo()` 在 `os.tmpdir()` 创建独立沙箱并在 `finally` 阶段可靠清场；运行前必须清洗宿主注入的外部会话环境变量；脚本路径解析统一使用 `import.meta.url`。
- **结构化输出优先与单事实提取（Structured Output Protocol · ADR-0013）**：程序间交互必须优先使用 `--json`；纯文本解析严禁使用 `[a-f0-9\-]+` 等极易发生贪婪截断的简陋正则，统一使用权威提取函数（`extractTicketId`）。
- **产物同构与防御性探针（Schema Invariance & Defensive Probe · ADR-0013）**：多执行引擎（原生 vs 降级）工具的产物必须输出一致的顶层控制元数据（`engine`, `fallback`, `version`）；环境探针（`lab doctor`）严禁盲目吞没异常，必须明确区分物理文件缺失、进程超时与 PATH 未配置。
- **变更影响面与客观证据律（Blast Radius & Evidence Grounding · E1）**：进行大型重构、跨模块改动或交割审计（`to_lane: audit`）时，严禁口头猜测或凭借裸 grep 妄断“无下游影响”；推荐调用 `code-review-graph impact`（或 MCP 工具）量化变动爆炸半径与关联单测覆盖，产出客观 E1 级静态证据附入工单回执（详见 `docs/code-review-graph-guide.md`）。
- **跨窗口断点与开窗/关窗纪律（ADR-0022）**：冷启动只读投影（`reasonweave_session_brief`）聚合 backlog、指定 lane 工单及 Git（含只读 `sources.git.worktrees`），不写状态、不新建 checkpoint/第二事实源；续办特性且 IDE 当前在 `main` 时，按 `rw-start` 检查 worktree 并对唯一匹配项改用其 `cwd`，多候选才询问。断点只写既有 `continuation`；仅 `type=continuation` 且 `from_lane=to_lane` 允许同 lane 会话追加 progress，task/bug/audit 等仍受跨角色自我闭环门禁约束。关窗先提交业务代码，再 `baton anchor --commit HEAD`；若 `.handoffs/` 受 Git 跟踪，再单独提交 continuation 文件并确认工作树干净，之后不得重跑 anchor。开窗按 `anchor..HEAD` 确认增量。无 anchor 的最近提交仅为有限预览；anchor 不可达或任一必需源失败 / `partial=true` 时 `verdict=BLOCKED` 并停止声明边界。按 `session-window-sop` 执行，不做自动循环引擎。
- **多工作区四锁治理（ADR-0027）**：并行/长任务必须独立 Worktree；新建工作区时登记负责人、Scope、基准和期限。提交前运行 worktree Scope 与主干写保护检查；Codex、WorkBuddy、Antigravity 使用各自的 PreToolUse 适配器检查被覆盖的原生文件写入工具。Hook 需在客户端实际加载并完成要求的信任审阅后才算启用；Bash / `run_command` 等任意 Shell 写入及未识别 MCP 工具必须如实登记旁路。GitHub `main` 保护必须读取远端 Ruleset 验证，文档声明不算证据。四锁流程与消费方接入边界见 `units/playbook/docs/24-workspace-management-four-locks.md`。
- **目标驱动长任务（ADR-0023 Proposed 试点）**：仅在本试点窗口按需采用，ADR 接受前不作为所有消费项目的强制规约。多步目标先写清结果、验收条件与项目边界，并复用项目现有 Issue / Baton 作为 SSOT；不另建并行 Goal 状态库。Baton 进度只追加 `in_progress|blocked`，不得替代交付与验收状态；连续三轮未减少核心阻断时重评路径或明确阻断。新窗口先核验仓库和证据再续办。
- **文档与规约联动对齐律（Doc-Code Synchronization Invariant）**：严禁代码演进但文档与规则滞后；提交前必须自主对照「变更触发矩阵」判定并联动更新：
  1. **动版本 / Unit / 接入桩** $\to$ 联动 `VERSION.md`、`CHANGELOG.md`，运行 `baton install` 幂等刷新全载体（`AGENTS.md`、`CLAUDE.md`、`GEMINI.md`、`README.md`），同步对齐 `INSTALL.md`、`使用说明.md`、`README.md` 与 `docs/CONSUMER-PROMPTS.md` 预期版本字面量；
  2. **动 CLI 入口 / 参数 / 退出码** $\to$ 联动 `INSTALL.md`（CLI 矩阵与前置体检）、`使用说明.md`（命令速查与用法实战）、`README.md` 及 `tests/cli-contract.test.mjs` 门禁；
  3. **动架构决策 / 研发纪律 / 门禁防线** $\to$ 必立项 ADR，提炼核心不可违背铁律注入 `AGENTS.md` / `CLAUDE.md` 的 `## Agent Guidelines`，并在 `units/playbook/docs/` 沉淀对应方法论；
  4. **纯内部实现重构（外部契约、版本号与 CLI 未变）** $\to$ 仅更新 Unit 内部 `CHANGELOG.md` 与测试用例，**严禁**随意篡改全局安装与使用文档制造无意义噪音。

## Windows 平台适配与跨平台开发规范（Windows Compatibility & Shim Protocol）
1. **CLI Shim 兼容与安装免权限**：
   - 必须同时兼容 `npm install -g reasonweave` / `npm link` 生成的相对变量 shim（`.cmd` 中的 `%dp0%` / `%~dp0`、`.ps1` / POSIX shell shim 中的 `$basedir` / `$PSScriptRoot`）与 `baton link` 生成的脚本，严禁假定 shim 文本必然包含字面绝对路径；
   - 解析相对 shim 目标路径时，必须调用 `fs.realpathSync` 穿透 `npm link` 在 Windows 下生成的 directory junction / symlink；
   - `baton doctor` / `baton link --check` 必须复用 `inspectShimStatus` / `resolvesToEngine` 验真实际内容与 `PATH` 命中顺序，严禁仅凭 `fs.existsSync(pCmd)` 输出假绿灯；
   - 禁止依赖 Windows 管理员权限、Developer Mode 符号链接或 POSIX `chmod`（参见 `scripts/postinstall.mjs` 的 `win32` 跳过守卫）。
2. **路径、大小写与换行符归一化**：
   - Windows 下盘符、`PATH` 条目与 `USERPROFILE`/`HOME` 存在大小写与末尾斜杠差异，路径集合与前缀判定须经规范化且大小写不敏感比对（禁止用原始 `String.includes` / `startsWith`）；
   - 工单 frontmatter 解析、正则锚点与文档指纹校验（`inspectStubDrift`）必须原生兼容 `CRLF (\r\n)` 与 `LF (\n)`。
3. **NTFS 文件锁与进程容错**：
   - 受杀毒软件与编辑器排他锁影响，Windows 下读写/重命名状态文件可能触发瞬时 `EBUSY` / `EPERM`，核心 I/O 须使用指数退避重试（`safeReadFileWithRetry` / `writeAtomic`）；
   - 严禁在核心源码或默认测试中硬编码 `/bin/sh`、`which`、`ln -sf` 等 POSIX 专用命令，须通过 Node 原生 API 或按 `process.platform === 'win32'` 分派（如 `where` / `PATHEXT`）。
4. **跨平台单测门禁**：
   - 凡涉及 CLI 探针、`PATH` 解析、文件系统或脚本生成逻辑的改动，须在 `node:test` 中补齐跨平台模拟用例（`.cmd` / `.ps1` / `%dp0%` / `$basedir` / 大小写差异 / 失效 shim 负向断言），避免仅在 macOS/Linux 绿灯而掩盖 Windows 回归。

## Release 发布与发布说明规范（Release Protocol · 强制）

### Agent 自主 Git 交付与发布（ADR-0025 Accepted）

- 用户明确委托交付目标后，Agent 连续完成必要的检查、原子提交、推送和 PR，不逐步索要“继续”；合并、正式 tag、npm 发布、GitHub Release 与消费方同步按用户授权终点执行。
- Agent 分别核验 PR 合流、`main` commit、Git tag、npm 精确版本/dist-tag、GitHub Release 和消费方同步状态，不以一个状态推断另一个，也不把已发出命令当作完成证据。
- OTP / 安全密钥 / 浏览器登录由用户在官方终端或客户端完成；禁止要求用户把验证码粘贴到聊天、伪造凭证或绕过保护规则。
- 详细步骤与失败续办见 [SOP-05](docs/sop/05-release-pr-merge-github-release-sop.md)；授权边界见 [ADR-0025](group/architecture/adr/0025-agent-autonomous-git-operations.md) 与 [Playbook](units/playbook/docs/25-agent-autonomous-git-operations.md)。
1. **发版前提与原子提交顺序**：
   - 必须且仅能在工作树干净的 `main` 分支执行发版。
   - 若涉及多个 Unit，必须遵循「**先共享底座（如 `bin/`），后业务 Unit，最后根文档与发布快照**」的原子 commit 顺序拆分提交；严禁跳过 `.githooks/pre-commit` 分发器（`10-review-gate` SAST 扫描 + `30-orphan-guard` 孤儿/接线对账）。
2. **Lockstep 版本与接入桩判定矩阵**：
   - **升版规则**：修订根目录 `package.json` `"version"`（单一事实源），同步更新全部 11 个 `units/*/VERSION.md` 首行至同版本号；**仅在实际发生变更的 Unit** 的 `CHANGELOG.md` 写入条目。
   - **接入桩规则（`stub:sha256`）**：若本轮修改了 `units/handoffs/handoff.mjs` 中的 `STUB_BODY_ZH` / `STUB_BODY_EN`，必须运行 `baton install` 刷新 `AGENTS.md` / `CLAUDE.md` / `GEMINI.md` / `README.md` 及全局载体；若未改 `STUB_BODY`，严禁制造无意义桩变更，应在发布说明中明示「消费方无需重刷接入桩」。
   - **文档快照联动**：同步更新 `README.md`、`INSTALL.md`、`使用说明.md`、`docs/CONSUMER-PROMPTS.md` 中的预期版本引用，确保 `tests/cli-contract.test.mjs` Doc-Code 对账 100% 通过。
3. **发版前客观门禁 (Pre-Release Gates)**：
   - 最终提交（或发布前最后一次代码修改）后必须实测全绿：
     - `npm test`（Exit 0：含环境体检、全 Unit 套件、CLI 对称契约、11 Unit Lockstep 对齐与 Doc-Code 对账）；
     - `npm pack --dry-run`（确认包名 `reasonweave-X.Y.Z.tgz`、`files` 白名单体积合理，且绝不含 `.handoffs/handoffs/`、`.handoffs/receipts/`、`.worktrees/` 等本地运行态数据）；
     - `baton link --check`（Exit 0：`package.json == VERSION.md == 引擎版本` 且全部载体 `stub:sha256` 一致）。
4. **打 Tag、推仓、发布与收尾校验**：
   - 在干净 `main` 创建 `vX.Y.Z` annotated tag；分别推送 `main` 与精确 tag（`git push origin main`、`git push origin vX.Y.Z`），并核验远端 tag commit；随后 `npm publish --access public`，再以同一 tag 显式创建并核验 GitHub Release，最后按授权运行 `lab sync-consumers` 与 `lab doctor`。Git tag、npm 包和 GitHub Release 是三个独立对象，任一成功不代表其余已完成。
   - **诚实汇报传播状态**：`+ reasonweave@X.Y.Z` 表示 npm CLI 报告上传成功；仍须查询 `npm view reasonweave@X.Y.Z version` 与 `npm view reasonweave dist-tags --json`，并确认查询 registry。若结果滞后，记录确切输出并稍后复查；不得立即断言 CDN 延迟、虚报远端可见，也不得重复发布同一版本。
5. **Release Notes / Changelog 标准模板（四段结构）**：
   - **① 版本摘要与升级影响**：一句话说明版本主旨 + 明确标出「是否变动 `stub:sha256`（消费方是否需重跑 `baton install`）」与「MCP 客户端是否需 Refresh/Restart」。
   - **② 按 Unit 分类变更（Added / Changed / Fixed）**：仅陈述本轮实际落盘并验证过的模块、文件、CLI/MCP 工具能力，禁止泛化夸大。
   - **③ 客观验证证据 (E1)**：列明最终编辑后实测通过的命令与真实结果（如 `npm test` 退出码与关键通过数、`npm pack --dry-run` 包体积/文件数、`lab doctor` / `baton link --check` 输出）。
   - **④ 兼容与注意事项**：若存在行为变化或人工动作（如桌面端 MCP 重载、跳过手写全局记忆载体等），显式列出。

## 反未接线与反假接线宪章（Anti-Orphan & Anti-Fake-Wiring · 强制）

> 权威出处：[ADR-0009](group/architecture/adr/0009-anti-orphan-deterministic-wiring-governance-and-federated-guardrails.md) → `units/playbook/docs/19-anti-orphan-vertical-slicing.md` & `units/orphan/README.md`（§5–§8）。与 `CLAUDE.md` 同名章节等价，改一处须同步另一处。

1. **垂直切片铁律**：严禁水平单层交付。任何新增原语、CLI 子命令、`export` 符号或路由，必须在**同一次提交**内完成 `底层实现 → 注册表/Schema 声明 → 主入口可见（bin/lab.mjs、index.mjs、package.json bin）` 闭环。
2. **DoD 接线与三层正交判据**：单元测试通过**不等于**完成，必须附接线证据（"系统的哪个主入口现在能实际触发它"）。业务仓按三层正交解耦落地：L1（静态双向拓扑零差集，禁追逐无穷表达式/反射黑名单，反射归 OpenGrep SAST）→ L2（唯一 `.venv` 运行时非空产出 + 失败传播 + `--verify-mutations`，接入 CI 与 `preflight.conf` `RECONCILE_CMD`）→ L3（真机/外设产出非对称 Ed25519 + 新鲜度硬门限）。
3. **物理门禁**：本仓 Fast Gate 挂载于 `core.hooksPath=.githooks` 的 `.githooks/pre-commit` 分发器，依次执行 `.githooks/pre-commit.d/10-review-gate`（OpenGrep/Ruff SAST，基线外新 finding 拦截）与 `30-orphan-guard`（`lab-orphan check-diff --staged` 孤儿/接线对账）；被拦截时按输出的「缺失清单 + 修复动作」自愈，**禁止用 `--no-verify` 绕过**（紧急豁免仅限 `SKIP_WIRING_GATE=1`，且需在回执/PR 补交 Wiring Proof）。
4. **交割审计与自主呈批开单**：审计方（`to_lane: audit`）第一道防线为孤儿与接线检查，新增导出无生产调用者一律驳回。发现本任务新引入断链当场修完复测；发现越界/历史/跨端断链禁静默跳过或越界硬改，须附 `文件:行号` + L1/L2 复现证据，主动询问人类是否执行 `baton new` 开单整改。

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
