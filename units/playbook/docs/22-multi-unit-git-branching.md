# 22. 多 Unit Git 分支管理与隔离纪律 (Multi-Unit Git Branching & Isolation Protocol)

## 概述
ReasonWeave 作为微内核 + 多 Unit 架构的能力库，工程单元具有高度的自治性。为了避免多 Agent 并发开发、多任务交接以及频繁版本发布时的分支混乱与历史交叉污染，本规范定义了标准化的 Git 工作流。

---

## 1. 主干与保护策略（Trunk-Based Development）

1. **权威单一事实源（SSOT）**：
   - `main` 分支是全生态的单一事实源；
   - 所有的正式 Tag、npm 发布（`npm publish`）均在 `main` 分支执行；
   - 生产环境或消费方拉取的基线必须对应 `main` 分支的构建结果。
2. **免受污染保护**：
   - 禁止在未经本地或 CI 门禁（`npm test` 100% 绿灯、`node bin/lab.mjs doctor` 正常、Anti-Orphan 增量检查通过）验证前向 `main` 强推或直接合入未成熟改动。

---

## 2. Agent 自主分支与 PR 决策判定树（Branch & PR Decision Matrix）

Agent 在开始任何代码修改前，**必须自主对照判定树选择执行路径**，杜绝无脑直推或滥用分支：

```mermaid
flowchart TD
    Start["收到工程任务 / 需求"] --> CheckCross{"是否涉及跨 >=2 个 Unit 或修改宪法/分发契约？"}
    CheckCross -- 是 --> ArchBranch["强制开分支: arch/<scope>/<desc><br>拆分原子 Commit + 开设双盲审计工单/PR"]
    CheckCross -- 否 --> CheckSize{"是否涉及新增 CLI 命令、复杂 FSM 或多轮交互？"}
    CheckSize -- 是 --> FeatBranch["开特性分支: feat/<unit>/<desc><br>本地开发自测 -> 呈批 PR 合流"]
    CheckSize -- 否 --> CheckParallel{"是否属于并发多任务 / 耗时压测 / 方案对比？"}
    CheckParallel -- 是 --> WorktreeAlloc["强制 Git Worktree 物理隔离:<br>baton-worktree allocate <id>"]
    CheckParallel -- 否 --> FastPath["主干快速通道 (Trunk Fast-Path):<br>单 Unit 内部非破坏性实现 / 文档勘误<br>测试全绿后直接原子 commit 并推送 main"]
```

### 决策矩阵详细说明：
1. **主干快速通道 (Trunk Fast-Path)**：
   - **适用**：单 Unit 内部实现微调、文档勘误、新增单元测试、或人类明确指示的即时修补；
   - **执行**：在 `main` 编写测试与代码 $\to$ Fast Gate 检查 $\to$ `npm test` 绿灯 $\to$ 原子提交推送。
2. **特性分支与独立 PR (Feature Branch & PR)**：
   - **适用**：新增 CLI 入口、重大状态机改造、涉及 API 签名变更等中型任务；
   - **执行**：`git checkout -b feat/<unit>/<desc>` $\to$ 开发与单测 $\to$ 呈批 PR（或通过 `gh pr create`）。
3. **架构分支与双盲审计 (Architecture PR / Audit Handoff)**：
   - **适用**：修改 `constitution.md`、触及公共分发协议、或 $\ge 2$ 个 Unit 协同改造；
   - **执行**：`git checkout -b arch/<scope>/<desc>` $\to$ 按 Unit 拆分为独立原子 commit $\to$ 开设 `to_lane: audit` 审计工单与 PR。
4. **并发物理隔离 (Worktree Isolation)**：
   - **适用**：多个工单并发推进、耗时性能基线重跑；
   - **执行**：`baton-worktree allocate <ticket-id>` 隔离工作区。

---

## 3. 特性分支命名契约（Branch Naming Convention）

所有新功能开发、重构或缺陷排查必须从最新的 `main` 派生独立特性分支。分支名称必须包含**变更类型**、**所属 Unit** 与**极简动宾描述**：

```text
<type>/<unit-scope>/<short-desc>
```

### 规范列表：
| 分支模式 | 适用场景 | 示例 |
|---|---|---|
| `feat/<unit>/<desc>` | 某个特定 Unit 的新增能力 | `feat/handoffs/session-ticket-affinity` |
| `fix/<unit>/<desc>` | 某个特定 Unit 的缺陷修复 | `fix/orphan/ast-parser-cache` |
| `arch/<unit>/<desc>` | 涉及跨模块或全局架构演进 | `arch/spec-guard/overlay-matrix` |
| `infra/<unit>/<desc>` | 脚本、工具链、CI/CD 调整 | `infra/worktree/scheduler-lock` |
| `ticket/<ticket-id>` | 临时工单、自动化任务运行隔离 | `ticket/TEST-PROJECT-20261130-1010` |

> 🚫 **禁止命名**：游离分支、无归属名称（如 `test`, `dev`, `my_branch`, `fix_bug`）。

---

## 3. 并发工作区物理隔离（Git Worktree Isolation）

在多工单并发执行或对比排查时，严禁在同一个工作区内随意 `git checkout`，以免导致单测临时文件、`node_modules` 软链与状态日志污染。

### 最佳实践流程：
```bash
# 1. 为目标工单分配独立物理隔离目录
baton-worktree allocate <ticket-id>

# 2. 进入隔离工作区进行开发与测试
cd .worktrees/<ticket-id>
npm test

# 3. 验收交付后安全回收
cd ../..
baton-worktree prune <ticket-id>
```

---

## 4. 单 Unit 提交原子性（Atomic Commits per Unit）

1. **严格遵循 Conventional Commits**：
   - 格式：`<type>(<unit>): <description>`，例如 `feat(handoffs): ...`、`fix(orphan): ...`、`chore(release): ...`。
2. **严禁跨 Unit 杂糅（No Cross-Unit Entanglement）**：
   - 单次 commit 仅限改动一个 Unit 的内容；
   - 若单次研发触及多个 Unit，必须按 Unit 边界切分成若干原子 commit；
   - 每个 Unit 的 commit 必须同时包含该 Unit 的实现、测试用例，并同步更新该 Unit 的 `CHANGELOG.md` 与 `VERSION.md`。

---

## 5. 合流前置核验矩阵（Pre-Merge Verification）

分支在准备发起 PR 或合入 `main` 前，必须依次通过以下静态与动态验证：
1. **变更影响面量化**：运行 `code-review-graph impact`（或 MCP 工具），确认无未预期的下游副作用；
2. **环境探针诊断**：运行 `node bin/lab.mjs doctor`，确认各 CLI Shim 与软链可用性；
3. **全量单测全绿**：运行 `npm test`，确认全仓所有套件通过；
4. **接线门禁防护**：确保 `lab-orphan check-diff --staged` 拦截有效，无任何未接入调用链的死代码或孤儿资产。

---

## 6. 多 Worktree 防混装、ADR 并发防撞与运行态污染守卫（ADR-0026）

1. **全景 Worktree 巡检与 Scope 边界**：
   - 运行 `baton-worktree audit`（或 `list --all`）统一盘点 `.worktrees/` 与外部目录（`.codex/worktrees/*`、`../<repo>-worktrees/*`），识别已合入 `main` 的僵尸树、超期 TTL（默认 72h）及跨活跃工作树热点文件重叠；
   - 通过 `baton-worktree allocate <id> --scope "<glob>"` 或 `baton-worktree scope set` 声明允许改动范围（元数据存放在 `.git` 公共目录，零工作区污染），配合 `--strict` 在越界或碰撞时阻断。
2. **并发 ADR 占号与撞号预检**：
   - 并行工作树新增 ADR 前，运行 `lab adr reserve "<title>"` 原子占号（综合扫描全部 worktree、本地分支树与共享占号账本）；合流或提交前运行 `lab adr check [--staged]` 拦截 `ADR-NNNN` 与 `INDEX.md` 撞号。
3. **受保护 Tracked 运行态/证据文件守卫**：
   - 在 `preflight.conf` 配置 `PROTECTED_TRACKED_PATHS`，由 `scripts/preflight.sh` `[A6]` 检出测试或命令副作用造成的未暂存增量污染（默认 `unstaged` 模式放行显式 `git add` 更新，传 `--strict-protected` 或设 `PROTECTED_TRACKED_MODE="any"` 可同时拦已暂存改动）。
