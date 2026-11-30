# ADR-0020: 多 Unit Git 分支管理、工作区物理隔离与提交原子性纪律

- **状态**: Accepted (🔒 Frozen)
- **提出者**: Agent & Human Architecture Team
- **生效日期**: 2026-11-30
- **涉及模块**: 全局事实层, `constitution`, `units/worktree`, `units/playbook`, 全体 Unit

---

## 1. 背景与上下文 (Context)

ReasonWeave (AEF 2.0) 作为一个多 Unit（包含 `handoffs`, `orphan`, `spec-guard`, `review-gate`, `worktree`, `skills`, `preflight`, `adr`, `backlog`, `playbook`）正交解耦的能力库，每个 Unit 保持自治（独立维护 `VERSION.md` 与 `CHANGELOG.md`）。

然而，随着多 Agent 并发作业、跨端工单流转以及持续集成测试的深入，过往依赖主干简单提交的方式暴露出明显的治理缺口：
1. **多 Unit 提交杂糅 (Cross-Unit Entanglement)**：一次提交同时修改了多个 Unit 的代码，破坏了单一 Unit 的自治发布、回滚隔离与责任追踪。
2. **游离与无序分支 (Orphan Branches)**：分支命名缺乏统一 Unit 领域归属（例如 `dev`, `fix1`），导致人类与审计 Agent 无法静态识别分支的爆炸半径与责任主体。
3. **工作区状态污染 (Ambient Workspace Contamination)**：多任务并行时，在同一物理工作区内频繁执行 `git checkout`，导致单测临时文件、`node_modules` 软链与未跟踪的工单票据相互脏污。
4. **主干保护缺失 (Unverified Trunk Merges)**：未经门禁全绿核验或绕过 Fast Gate 合流，破坏主干单一事实源（SSOT）的绝对可用性。

---

## 2. 核心架构决策 (Decisions)

### 2.1 主干与发布权威性 (Protected Trunk SSOT)
- `main` 为仓库唯一权威事实源与发布主干。
- **发布铁律**：所有 npm 发包（`npm publish`）和正式 Git Release Tag 必须且仅能基于 `main` 构建，严禁在特性分支直接发布。
- **保护原则**：严禁在未通过全量门禁（`npm test` 100% 绿灯、`lab doctor` 正常、Anti-Orphan L1/L2 增量零孤儿）前向 `main` 强推（`--force`）未经验证的代码。

### 2.2 确定性分支命名规范 (Unit-Scoped Branch Naming)
基于 `main` 派生任何特性分支时，必须严格遵循统一的 `type/unit-scope/short-desc` 三段式命名：
- **单 Unit 特性开发**：`feat/<unit>/<short-desc>`（如 `feat/handoffs/session-affinity-lock`）
- **单 Unit 缺陷修复**：`fix/<unit>/<short-desc>`（如 `fix/orphan/ast-parser-cache`）
- **架构与基础设施**：`arch/<unit>/<desc>` 或 `infra/<unit>/<desc>`（如 `arch/spec-guard/overlay-matrix`）
- **工单隔离分支**：`ticket/<ticket-id>`（由 `baton-worktree allocate` 自动派生并追踪）
- **禁止项**：严禁全大写、下划线混用或无 Unit 范围的游离命名（如 `test`, `dev`, `fix_bug`）。

### 2.3 Agent 自主分支与 PR 决策矩阵 (Agent Branch & PR Decision Matrix)
Agent 必须根据任务的客观爆炸半径与协作复杂度，自主判断工作流模式，杜绝无脑直推或滥用分支：
1. **Trunk Fast-Path（直推主干）**：纯单 Unit 内部非破坏性实现、文档勘误、新增单元测试、或人类即时明确指令且影响面封闭在单文件/单模块时，允许直接在 `main` 本地开发，经本地全绿门禁后原子 commit 推送；
2. **Feature Branch & PR（开分支提 PR）**：单 Unit 新增 CLI 命令/子命令、复杂 FSM 状态机变更、跨多轮交互打磨的功能，必须开 `feat/<unit>/<desc>` 分支，并向人类发起 PR；
3. **Architecture PR / Audit Handoff（架构 PR / 审计工单）**：跨 $\ge 2$ 个 Unit 联动、修改宪法级文件或公共分发契约时，强制开 `arch/<scope>/<desc>` 分支，按 Unit 拆分原子提交，并开设双盲审计工单（`to_lane: audit`）呈批；
4. **Worktree Isolation（物理 Worktree 隔离）**：并发任务、耗时压测与长链路排错，强制使用 `baton-worktree allocate` 物理沙箱。

### 2.4 基于 Worktree 的物理目录并发隔离 (Physical Worktree Isolation)
- 当发生以下情况时，**必须**使用 Git Worktree 进行物理隔离：
  1. 同时处理多个工单或多任务并发开发；
  2. 运行耗时的全量回归单测或压力测试；
  3. 跨 Unit、跨版本进行对比排查。
- 推荐使用能力库内置引擎：`baton-worktree allocate <ticket-id>` 或 `git worktree add .worktrees/<branch> <branch>`。
- 任务闭环后必须执行回收（`baton-worktree prune <ticket-id>`），严禁残留废弃工作树。

### 2.5 Unit 提交原子性与 Commit 规范 (Atomic Commits per Unit)
- 单次提交严格遵循 Conventional Commits：`<type>(<unit>): <description>`。
- **严禁跨 Unit 杂糅提交**：如果一次大型任务涉及多个 Unit，必须按 Unit 边界解耦为若干原子 commit；每个 commit 仅改动单个 Unit，并在同一次提交中同步维护该 Unit 的测试、`CHANGELOG.md` 及 `VERSION.md`。

### 2.6 PR 提交规范与合流门禁 (PR Submission & Pre-Merge Invariant)
特性分支在准备合入 `main` 前必须通过 PR（Pull Request）形式流转，PR 描述必须提供四项确定性证明：
1. **明确 Unit 归属与上下文**：关联具体工单编号、ADR 或需求意图；
2. **爆炸半径量化**：运行 `code-review-graph impact` 静态评估，确认改动局限在目标 Unit 内部；
3. **环境探针完好**：运行 `node bin/lab.mjs doctor` 确保各 CLI 路径及兼容性完好；
4. **全仓回归全绿与接线核验**：附 `npm test` 全绿日志，并确认 Fast Gate 挂载有效，严禁携带未接线孤儿资产进入主干。

---

## 3. 影响与收益 (Consequences)

- **正向收益**：
  - 杜绝多 Unit 改动在 Git 提交历史中相互缠绕，回滚与追溯清晰可控；
  - 彻底规避工作区频繁切换分支引起的缓存破坏与跨会话污染；
  - 规范了分支命名与合流门禁，为多 Agent 自主协同提供了确定性的 Git 行为准则。
- **成本与约束**：
  - Agent 在跨 Unit 改造时必须有意识地按 Unit 分步提交，不能一次性 `git commit -a`；
  - 涉及多任务时需要通过 `baton-worktree` 创建隔离目录并安全回收。
