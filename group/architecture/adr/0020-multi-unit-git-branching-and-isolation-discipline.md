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

### 2.3 基于 Worktree 的物理目录并发隔离 (Physical Worktree Isolation)
- 当发生以下情况时，**必须**使用 Git Worktree 进行物理隔离：
  1. 同时处理多个工单或多任务并发开发；
  2. 运行耗时的全量回归单测或压力测试；
  3. 跨 Unit、跨版本进行对比排查。
- 推荐使用能力库内置引擎：`baton-worktree allocate <ticket-id>` 或 `git worktree add .worktrees/<branch> <branch>`。
- 任务闭环后必须执行回收（`baton-worktree prune <ticket-id>`），严禁残留废弃工作树。

### 2.4 Unit 提交原子性与 Commit 规范 (Atomic Commits per Unit)
- 单次提交严格遵循 Conventional Commits：`<type>(<unit>): <description>`。
- **严禁跨 Unit 杂糅提交**：如果一次大型任务涉及多个 Unit，必须按 Unit 边界解耦为若干原子 commit；每个 commit 仅改动单个 Unit，并在同一次提交中同步维护该 Unit 的测试、`CHANGELOG.md` 及 `VERSION.md`。

### 2.5 合流审查与爆炸半径门禁 (Merge & Pre-merge Invariant)
特性分支在合入 `main` 前必须完成四大客观证据门禁：
1. **爆炸半径量化**：运行 `code-review-graph impact`（或 MCP 工具）确认改动仅局限在目标 Unit 内部；
2. **环境探针完好**：运行 `node bin/lab.mjs doctor` 确保各 CLI 路径及兼容性完好；
3. **全仓回归全绿**：运行 `npm test` 保证全量套件 100% 通过；
4. **接线门禁有效**：确认 Fast Gate 挂载有效，严禁携带未接线孤儿资产进入主干。

---

## 3. 影响与收益 (Consequences)

- **正向收益**：
  - 杜绝多 Unit 改动在 Git 提交历史中相互缠绕，回滚与追溯清晰可控；
  - 彻底规避工作区频繁切换分支引起的缓存破坏与跨会话污染；
  - 规范了分支命名与合流门禁，为多 Agent 自主协同提供了确定性的 Git 行为准则。
- **成本与约束**：
  - Agent 在跨 Unit 改造时必须有意识地按 Unit 分步提交，不能一次性 `git commit -a`；
  - 涉及多任务时需要通过 `baton-worktree` 创建隔离目录并安全回收。
