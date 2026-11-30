---
id: 17
title: feat(handoffs): 声明式 Role-Action 权能矩阵、会话-工单互斥锁与跨平台监听韧性架构
type: feature
priority: high
status: closed
owner: units/handoffs + tests + playbook
dep_on: '16'
handoff_ref: 'ADR-0019'
created: 2026-11-30
updated: 2026-11-30
closed: 2026-11-30
---

- **要做什么**：
  根据 ADR-0019 架构决议，吸收 MetaGPT（Role-Action 绑定）、LangGraph（`thread_id` 绝对作用域隔离）、RoleFix（Turn 结构化声明与长上下文重锚定）以及 VS Code / Chokidar（Windows NTFS 独占文件锁指数退避重试）的成熟工程实践，全面升级 Agent Baton 的防角色漂移与工单隔离基建：
  1. **Phase 1: 声明式 Role-Action 法定权能矩阵 (SSOT Matrix)**
     - 在 `units/handoffs/handoff.mjs` 中确立单一事实源 `ROLE_ACTION_MATRIX`；
     - 显式划分 `initiator`（发起方）、`executor`（执行方）、`audit`（独立审查方）三类角色的动作白名单；
     - 统一拦截非法调用，抛出标准 Exit 1 错误码 `(ROLE_ACTION_VIOLATION)` 与合法动作提示。
  2. **Phase 2: 会话-工单互斥粘性锁 (Session-Ticket Affinity Lock)**
     - 接单 Agent 会话首次触碰工单（`show`, `receipt`, `deliver`, `reject`）时，自动原子化绑定 `bound_ticket: <ticket_id>` 与 `bound_round: <round>`；
     - 严禁在同一会话中并发向其他工单提交写操作，一旦检测到立即抛出 `CROSS_TICKET_CONTAMINATION_BLOCKED`（跨工单污染拦截），实现“同一上下文、只能处理同一份工单、一单到底”；
     - 跨轮次（Round 1 -> 驳回 -> Round 2）多 Round 场景下，会话锁自动顺位递增，回执轮次严格对齐当前工单轮次。
  3. **Phase 3: 动态上下文权能重锚定 (Dynamic Context Re-anchoring)**
     - 在 `baton status`、`baton show`、`baton lane` 等高频交互输出顶部注入轻量级 `[Baton 角色锚定]` 横幅；
     - 明确提示当前角色、绑定工单、法定可用动作与物理禁止操作，利用大模型注意力机制对抗长对话产生的职责漂移。
  4. **Phase 4: 跨平台韧性守卫 (Windows File-Lock Retry Shield & Path Normalization)**
     - 在 Windows 环境下，针对 `fs.readFileSync`、`fs.renameSync`、`fs.copyFileSync` 封装指数退避自愈重试器，捕获 `EBUSY` 与 `EPERM`，自动重试 3 次（50ms $\to$ 100ms $\to$ 200ms），根治 Windows NTFS 独占锁异常；
     - 全平台路径统一经 `normalizeFsPath` 归一化，Windows 下自动统一为小写正斜杠，消除盘符与大小写判断分裂。
  5. **Phase 5: 自动化单测与接入桩全量刷新**
     - 编写独立测试套件 `units/handoffs/tests/role-action-affinity.test.mjs`；
     - 升级 `units/handoffs/VERSION.md` 至 `v2.44.0`，根目录 `package.json` 升至 `1.4.11`；
     - 全量回归 `cli-contract.test.mjs`、`host-resumption.test.mjs`、`role-drift-prevention.test.mjs`，运行 `baton doctor` 刷新接入桩。

- **触发背景与依据**：
  - 架构决策：`group/architecture/adr/0019-declarative-role-action-matrix-session-ticket-affinity-and-cross-platform-resilience.md`；
  - 真实痛点：长上下文多轮推进中散落的硬编码拦截缺乏统一矩阵治理；接单 Agent 会话容易发生跨工单混淆写回执（串单）；Windows 下文件读写易偶发 `EBUSY` 独占锁。

- **验收判据（DoD）**：
  - [x] `ROLE_ACTION_MATRIX` 作为顶层 SSOT，越权调用 100% 触发 `ROLE_ACTION_VIOLATION` 拦截并打印可用动作清单；
  - [x] 接单端会话成功自动绑定 `bound_ticket`，向不同工单提交回执触发 `CROSS_TICKET_CONTAMINATION_BLOCKED` 拦截；
  - [x] 同一工单跨轮次（Round 1..N）平滑推进，回执严格单调递增；
  - [x] Windows 下文件锁自愈重试器就绪，路径归一化通过断言；
  - [x] 新单测套件 `role-action-affinity.test.mjs` 100% 通过；
  - [x] `baton doctor` 与 `lab doctor` 均为纯绿 Exit 0。

- **结项决议**：
  - 核心实现落地于 `units/handoffs/handoff.mjs`，包含：声明式动作白名单矩阵 `ROLE_ACTION_MATRIX`、会话-工单互斥锁 `assertTicketAffinity` / `bindSessionTicket`、动态角色权能锚定 Banner `printRoleCapabilityBanner`、Windows 文件独占锁指数退避重试器 `safeReadFileWithRetry` / `writeAtomic`、路径归一化 `normalizeFsPath` / `resolveTicketId`。
  - 新增测试套件 `units/handoffs/tests/role-action-affinity.test.mjs` 6/6 用例全绿通过；
  - 全量回归 `role-drift-prevention.test.mjs` (6/6)、`host-resumption.test.mjs` (4/4)、`cli-contract.test.mjs` (27/27) 全绿；
  - 版本升级：`units/handoffs/VERSION.md` 升至 `v2.44.0`，`package.json` 升至 `1.4.11`，全载体接入桩同步刷新并与文档保持 100% 一致。
