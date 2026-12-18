<!-- adr-index v1.0 · source: ~/Documents/lab/adr/ -->
# ADR INDEX

> Adopted: adr-template v1.0 (tier: frozen)
> 唯一索引表。只有 Accepted / 🔒 Frozen 的条目才注入 Agent 上下文（最近 3–5 条最佳）。
> 会话启动注入本表全量；具体任务只带该范围 Decision 段。

| ADR | 标题 | 状态 | 日期 | 范围/Unit | 文件 |
|:---:|------|:---:|:---:|:---:|------|
| 0001 | Handoff 异步后台监听与响应式唤醒架构决策 | 🔒 Frozen | 2026-11-04 | handoffs | `0001-handoff-async-wait-and-reactive-wakeup.md` |
| 0002 | 仓内交接回执去仪式化与自动唤醒闭环规范 | 🔒 Frozen | 2026-11-04 | handoffs | `0002-de-ritualize-handoff-prompt-for-intra-repo.md` |
| 0003 | 基于注意力节流的分层协同与 Handoff 微内核解耦架构 | 🔒 Frozen | 2026-11-09 | handoffs / global | `0003-attention-throttle-and-workspace-driver.md` |
| 0004 | 全局规约守卫与架构漂移防护机制 (Spec-Guard / Drift-Gate) | Superseded | 2026-11-10 | spec-guard / global | `0004-spec-guard-and-drift-prevention.md` |
| 0005 | 全局死代码与孤儿资产清道夫架构及只读不变式 | 🔒 Frozen | 2026-11-10 | orphan / global | `0005-global-orphan-scavenger-and-read-only-invariants.md` |
| 0006 | 跨语言三元工程防线与变异敏感性契约架构决策 | 🔒 Frozen | 2026-11-11 | spec-guard / orphan / global | `0006-triad-engineering-defense-and-mutation-sensitivity.md` |
| 0007 | Agent Baton 状态机安全防御与工作区物理沙箱规约架构决策 | 🔒 Frozen | 2026-11-12 | handoffs / global | `0007-agent-baton-state-machine-defense-and-workspace-jail-spec.md` |
| 0008 | Agent Baton 核心收敛与异构并发会话韧性架构决策 | 🔒 Frozen | 2026-11-12 | handoffs / global | `0008-agent-baton-core-convergence-and-heterogeneous-session-resilience.md` |
| 0009 | 全栈反未接线（Anti-Orphan）确定性治理与联邦门禁架构决策 | 🔒 Frozen | 2026-11-14 | orphan / playbook / handoffs / global | `0009-anti-orphan-deterministic-wiring-governance-and-federated-guardrails.md` |
| 0010 | Agent Baton 身份防御、密码学防伪凭据与提示词防混淆架构决策 | 🔒 Frozen | 2026-11-15 | handoffs / global | `0010-agent-baton-identity-security-cryptographic-credentials-and-prompt-anti-confusion.md` |
| 0011 | Vibe Coding 虚假安全感穿透防御、免检审计与依赖可达性治理架构决策 | 🔒 Frozen | 2026-11-21 | review-gate / orphan / playbook / global | `0011-vibe-security-anti-suppression-and-dependency-reachability.md` |
| 0012 | 规约驱动开发 (SDD) 与 RePPIT 闭环分级工程防护架构决策 | 🔒 Frozen | 2026-11-22 | spec-guard / review-gate / orphan / handoffs / playbook / global | `0012-spec-driven-development-reppit-and-tiered-guardrails.md` |
| 0013 | 全 CLI 物理契约对称治理、单测零环境寄生与防御性探针架构决策 | 🔒 Frozen | 2026-11-22 | bin / handoffs / orphan / spec-guard / worktree / review-gate / global | `0013-universal-cli-contract-hermetic-testing-and-defensive-probes.md` |
| 0014 | 全局工程生态更名为 ReasonWeave、权威远端迁移与文档规约联动防漂移律 | 🔒 Frozen | 2026-11-22 | global / bin / tests / doc | `0014-reasonweave-rebranding-and-doc-code-synchronization-invariant.md` |
| 0015 | 微观工程认知规训、渐进式原子技能库与双核门禁融合架构决策 | 🔒 Frozen | 2026-11-23 | units/skills / playbook / handoffs / global | `0015-micro-engineering-skills-and-dual-core-gate-invariant.md` |
| 0016 | 跨客户端交接角色锚定、CLI 执行态分流与状态机归属确定性架构决策 | 🔒 Frozen | 2026-11-24 | handoffs / global | `0016-cross-client-role-pinning-and-state-machine-deterministic-attribution.md` |
| 0017 | 三态裁决体系、宿主基座指纹与 AEF 2.0 研发纪律升维架构决策 | 🔒 Frozen | 2026-11-26 | global / constitution / handoffs / playbook | `0017-three-state-verdict-runtime-fingerprinting-and-aef-2-discipline.md` |
| 0018 | Agent Baton 防角色漂移、命令权能物理白名单与确定性 FSM 授权架构决策 | 🔒 Frozen | 2026-11-29 | handoffs / global | `0018-role-drift-prevention-and-deterministic-fsm-authorization.md` |
| 0019 | 声明式 Role-Action 权能矩阵、会话-工单互斥锁与跨平台监听韧性架构决策 | 🔒 Frozen | 2026-11-30 | handoffs / global | `0019-declarative-role-action-matrix-session-ticket-affinity-and-cross-platform-resilience.md` |
| 0020 | 多 Unit Git 分支管理、工作区物理隔离与提交原子性纪律 | 🔒 Frozen | 2026-11-30 | global / worktree / playbook / 全体 Unit | `0020-multi-unit-git-branching-and-isolation-discipline.md` |
| 0021 | ReasonWeave Dual-Bridge 架构与 MCP 2.0 智能体工程基础设施演进 | Proposed | 2026-11-30 | handoffs / skills / orphan / review-gate / backlog / adr / global | `0021-mcp-2-dual-bridge-and-agent-engineering-infrastructure.md` |
| 0022 | 跨窗口断点续传的只读投影、Backlog 关闭契约收敛与开窗/关窗 SOP | Accepted | 2026-12-05 | backlog / handoffs / mcp-server / skills / global | `0022-cross-window-checkpoint-read-only-projection-and-window-sop.md` |
| 0023 | 项目事实源上的目标启动、驱动执行与可核验进度 | Proposed | 2026-12-05 | handoffs / mcp-server / skills / global | `0023-goal-driven-execution-with-project-ssot.md` |
| 0024 | 跨客户端工作流 Skill 入口与多维审计拆单 | Proposed | 2026-12-06 | skills / handoffs / global | `0024-reusable-workflow-skills-and-dimensional-audit-dispatch.md` |
| 0025 | Agent 自主 Git 交付与发布边界 | Accepted | 2026-12-08 | global / adr / playbook | `0025-agent-autonomous-git-operations.md` |
| 0026 | 通用多 Worktree 防混装、ADR 并发防撞与运行态污染守卫基础设施 | Accepted | 2026-12-06 | worktree / adr / preflight / global | `0026-multi-worktree-guardrails-and-collision-prevention.md` |
| 0027 | 四锁工作区治理分层与消费方接入契约 | Accepted | 2026-12-07 | global / worktree / playbook | `0027-adr-0027.md` |
| 0028 | npm 包体积预算与内容白名单治理 | Accepted | 2026-12-07 | global | `0028-npm.md` |
| 0029 | 单一 tag 发版入口与四对象核验门禁 | Accepted | 2026-12-09 | global / bin / scripts | `0029-single-tag-release-entry-and-four-object-verification.md` |
| 0030 | Agent 指令文档的实证消融与记录边界 | Proposed | 2026-12-11 | adr / backlog / playbook / skills | `0030-empirical-agent-instruction-ablation-protocol.md` |
| 0032 | Runtime ownership and isolated verification | Proposed | 2026-12-12 | global | `0032-runtime-ownership-and-isolated-verification.md` |
| 0033 | 任务树与交付证据投影 | Proposed | 2026-12-13 | global | `0033-workspace-delivery.md` |
| 0035 | 消费方验证依据 | Proposed | 2026-12-13 | worktree / MCP | `0035-consumer-verification.md` |
| 0036 | 消费方 CI 证明与限定源文件审查 | Proposed | 2026-12-13 | global / MCP | `0036-consumer-ci-evidence.md` |
| 0037 | 消费方执行观测与授权隔离 | Proposed | 2026-12-13 | global / worktree / MCP | `0037-consumer-observation.md` |
| 0038 | 托管 Worktree 协作规范与零写复核契约 | Accepted | 2026-12-15 | worktree / playbook / global | `0038-managed-worktree-collaboration-and-zero-write-verification.md` |
| 0039 | 仓库级工具链版本锁定、独立 Prefix 安装与 CLI 自动分发 | Accepted | 2026-12-16 | global / bin / preflight / playbook | `0039-repo-scoped-toolchain-pin-and-auto-dispatch.md` |
| 0040 | 写者锁移交机制与交付基线保护分离 | Accepted | 2026-12-17 | worktree / handoffs / playbook / global | `0040-worktree-writer-lease-transfer.md` |
| 0041 | 发版自动升锁：消费仓 pin 由发版流程统一升级 | 🔒 Frozen | 2026-12-18 | global / scripts / playbook | `0041-pin.md` |

## 状态说明
- **Proposed** — 已起草，等待评审。不入 Agent 上下文。
- **Accepted / 🔒 Frozen** — 生效且冻结。Frozen 不可直接修改，若演进必须写新 ADR 并声明 Supersedes。
- **Superseded** — 已被后续新 ADR 替代。
