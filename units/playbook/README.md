# AEF Playbook — 执行手册

> [消费方安装与升级](../../docs/sop/01-installation-and-onboarding-sop.md) · 存量仓先运行 `lab consumer inspect --json` 和 `lab consumer plan --json`。详见[升级与恢复](docs/30-consumer-upgrade.md)。

[§28 单一运行时与隔离验证](docs/28-runtime-ownership.md)

发布授权、唯一 tag 入口和失败续办见 [SOP-05](../../docs/sop/05-release-pr-merge-github-release-sop.md) 与 [Agent 自主 Git 交付](docs/25-agent-autonomous-git-operations.md)。

**用途**：开一个多端、多智能体协作的新项目时，照这本手册从 0 搭目录、写宪法、装工具、跑生命周期。

**性质**：这是**执行手册**，不是框架本体。框架权威是 `references/Agent-Engineering-Framework-AEF-v1.0.md`（下称 **AEF**），本手册只讲"怎么落地"，并在每处标注 AEF 原文章节号。

**已验证案例**：OWSEL（iOS + Backend + MCP 三 Unit）——见 `examples/owisel.md`。

---

## 方法论一页纸

核心公式（AEF §1）：

```
Intent → Spec → Context → Agent → Evidence → Convergence
```

八个构件，缺一不可：

| # | 构件 | 落地成什么 | 手册章节 |
|---|------|-----------|---------|
| 1 | Intent | `group/product/intent.md` + `constitution.md` | [04](docs/04-constitution.md) |
| 2 | Spec | Spec Kit 流程产物 `specs/NNN-*/` | [06](docs/06-spec-kit.md) |
| 3 | Context | 分层 `AGENTS.md` + Skills + CodeGraph | [03](docs/03-units.md) [08](docs/08-codegraph.md) [09](docs/09-skills.md) |
| 4 | Agent | Group / Unit 隔离 + 并行隔离 | [01](docs/01-architecture.md) [13](docs/13-parallel.md) |
| 5 | Evidence | E0–E5 分级证据 + `evidence/` | [11](docs/11-evidence.md) |
| 6 | Convergence | Convergence Checklist + 收尾门禁 | [12](docs/12-gates.md) |
| 7 | 协作契约 | `group/contracts/` + 依赖协调图 | [14](docs/14-dependency-graph.md) |
| 8 | 记忆 | `docs/PROGRESS.md` + 结构化交接件 | [15](docs/15-memory.md) |

---

## 已有仓按需渐进接入（Existing Repo Lightweight Path）

> 如果你是在**已经运行中的既有仓库**（如只接部分工程纪律，无需从 0 建 Spec Kit / Constitution），**无需照搬下方 11 步新建流**。保留既有 CI 与代码目录，从当前最痛的一个问题选 1 个 Unit 切入，再按风险逐步加门禁：

| 当前痛点 | 优先接入 Unit | 起步动作（Mac / Linux / Windows 通用） | 属性 |
|---|---|---|---|
| 多 Agent / 多窗口交接丢上下文 | `handoffs` (Baton) | `新项目用 lab init，存量先用 lab consumer inspect --json` | 按需可选 |
| 依赖清单与源码脱节 / 死代码堆积 | `orphan` | `lab orphan check-deps --strict` | 按需可选 |
| 提交前仓库不变量漂移（.gitignore/预算/SSOT） | `preflight` | 复制模板后用 `lab preflight inspect` 体检 | 按需可选 |
| 静态安全漏洞基线防守 | `review-gate` | `lab review-gate install-opengrep && lab review-gate doctor` | 按需可选 |
| 架构决策跨会话遗忘 | `adr` | `lab adr . standard "<项目名>"` | 按需可选 |
| 任务外碎片/待拍板项丢失 | `backlog` | `lab backlog add "<标题>"` | 按需可选 |

> 生成只包含本仓已启用 Unit 的精简指针表：`lab list --pointers`（见 `docs/17-prompts.md`）。

---

## 新项目启动顺序（从 0 启动全套 AEF）

按需区分 `[硬门禁]` 与 `[按需可选]`：

```
1. git init                      ← 并行隔离的前提，见 13 章                [硬门禁]
2. 搭目录骨架                      → 02-bootstrap.md                        [按需可选]
3. 写 Constitution                → 04-constitution.md      门禁：宪法 review 通过 [硬门禁·全套]
4. 写 ADR-001 起步决策 + INDEX     → 05-adr.md                              [按需可选]
5. 建依赖协调图（哪怕只有 1 个 Unit）→ 14-dependency-graph.md                 [按需可选]
6. 每个 Unit 建 AGENTS.md 骨架    → 03-units.md                            [硬门禁·多端]
7. specify init 装 Spec Kit       → 06-spec-kit.md                         [按需可选]
8. 建 CodeGraph 索引              → 08-codegraph.md                        [按需可选]
9. 定 Agent Skills（项目级）      → 09-skills.md                           [按需可选]
10. 跨仓/同仓交接契约（如涉及）     → 10-handoff.md                          [按需可选]
11. 跑第一个 feature 前通读 12 章门禁                                        [硬门禁]
```

## 每个 feature 收尾硬门禁

见 [12-gates.md](docs/12-gates.md)。一句话版：

> 没有 Evidence 的完成不算完成（AEF §14）；不收敛到 Intent 的完成不算收敛（AEF §16）。

---

## 与业界的关系

本手册的每条原则都对应英文互联网上已被验证的实践，出处见 [01-architecture.md §6 与业界对照](docs/01-architecture.md) 以及 `references/links.md`。要点：

- **写操作单线程，其余 Agent 只出智能不出动作**（Cognition）
- **隔离靠 git worktree / 分支，不靠目录约定**（Anthropic、CAID 论文）
- **Agent 之间用结构化工件通信，不用自由对话**（CAID：misalignment 是头号失败原因）
- **指令文件分层 + 渐进披露，不做百科全书**（Anthropic 2026 context engineering）
- **ADR 是 Agent 的架构记忆，只注入最近 3–5 条**（arxiv 2604.03826）
- **"完成"必须有外部验证工具，Agent 会自欺**（Anthropic harness）
- **中途变更先评估影响面、spec 与代码同 commit，否则必漂移**（Spec Growth Engine、BMAD correct-course）
- **任务列表就是 Agent 的记忆：只增不删、单 in-progress、压缩前检查点**（tracking-tasks）
- **改既有代码前先出影响面清单、先钉特征化测试**（TDAD：回归 6.08%→1.82%）

---

## 目录

```
playbook/
├── README.md                 ← 本文件
├── docs/
│   ├── 01-architecture.md    AEF 七层 / Golden Loop / Group-Unit / 与业界对照
│   ├── 02-bootstrap.md       新项目从 0 搭建顺序
│   ├── 03-units.md           Unit 设计与 AGENTS.md 分层
│   ├── 04-constitution.md    宪法怎么写
│   ├── 05-adr.md             ADR 规范
│   ├── 06-spec-kit.md        Spec Kit：为什么用、与 AEF 的映射
│   ├── 07-backlog.md         backlog-capture + docs/backlogs/
│   ├── 08-codegraph.md       代码索引
│   ├── 09-skills.md          Agent Skills 两级体系
│   ├── 10-handoff.md         跨仓交接（指针）
│   ├── 11-evidence.md        Evidence 分级与 DoD
│   ├── 12-gates.md           硬门禁清单
│   ├── 13-parallel.md        并行执行隔离          ← 新增
│   ├── 14-dependency-graph.md 跨 Unit 依赖协调图    ← 新增
│   ├── 15-memory.md          结构化记忆与交接      ← 新增
│   ├── 16-change-control.md  中途需求变更 CR 流程   ← 新增
│   ├── 17-prompts.md         两段复制即用的提示词    ← 新增
│   ├── 18-shift-left.md      「收尾才暴露问题」根因+对策 ← 新增
│   ├── 19-anti-orphan-vertical-slicing.md 全栈反未接线与垂直切片交付法则 ← 新增
│   ├── 20-vibe-security-and-anti-suppression.md Vibe Coding 虚假安全感穿透防御与依赖可达性治理 ← 新增
│   ├── 21-spec-driven-reppit-closed-loop.md SDD 规约驱动开发与 RePPIT 分级工程防线 ← 新增
│   ├── 22-multi-unit-git-branching.md 多 Unit Git 分支管理与提交原子性
│   ├── 23-goal-driven-execution.md 项目事实源上的目标驱动长任务执行 ← 新增
│   ├── 24-workspace-management-four-locks.md 多工作区管理与四锁接入 SOP ← 新增
│   ├── 25-agent-autonomous-git-operations.md Agent 自主 Git 交付与发布边界
│   ├── 28-runtime-ownership.md 单一运行时、发布验证与只读消费方清点
│   └── 30-consumer-upgrade.md 消费方逐仓升级、计划门禁与恢复
├── templates/                可直接改写的模板
├── references/               AEF 原文 + 外部链接索引
└── examples/owisel.md        真实案例拆解
```
[§29 工作区与交付核验](docs/29-delivery.md)
