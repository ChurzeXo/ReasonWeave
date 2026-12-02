<!-- adr-template v1.0 · tier: frozen · source: ~/Documents/lab/adr/ -->

# ADR-0019: 声明式 Role-Action 权能矩阵、会话-工单互斥锁与跨平台监听韧性架构决策 (Declarative Role-Action Matrix, Session-Ticket Affinity Lock, and Cross-Platform Sensing Resilience)

- **状态（Status）**：Accepted (🔒Frozen)
- **生效日期**：2026-11-30
- **决策人**：churze + Agent (AEF 架构委员会 · core/constitution/handoffs/playbook)
- **关联证据**：
  - 在多 Agent 长程交互与真实工程测试中，暴露出三项深层次系统性风险：
    1. **长上下文注意力稀释与越权**：尽管 ADR-0018 落地了 CLI 维度的命令白名单，但在长上下文多轮推进中，各子命令内部散落的硬编码拦截缺乏统一的声明式矩阵治理，且大模型在多轮交互后容易遗忘角色，缺乏实时的上下文重锚定；
    2. **接单方跨工单串扰（Cross-Ticket Contamination）**：一个接单 Agent 会话在同一上下文处理工单时，若用户中途提起另一工单或注入历史记录，Agent 极易发生“串单”——将本属于工单 A 的代码回执登记到工单 B 上，破坏了单一工单在同一会话中的一单到底（Single-Ticket Exclusive）纪律；
    3. **Windows 平台文件锁与路径分裂**：在 Windows NTFS 环境下，编辑器保存、防病毒扫描与 `writeAtomic` 的重命名竞争经常产生瞬时 `EBUSY` / `EPERM` 独占文件锁，导致读写崩溃；且大小写不敏感与路径正反斜杠差异容易导致会话 ID 与工单 ID 比对失真。
- **借鉴开源生态标杆**：
  - **MetaGPT (geekan/MetaGPT)**：`Role-Action` 声明式物理绑定（`set_actions`）、`_think` 状态截断与 `_watch` 事件感知订阅；
  - **LangGraph (LangChain)**：`thread_id` 绝对作用域隔离、中断（`interrupt`）与显式恢复（`Command(resume=...)`）；
  - **RoleFix (Preprint 2026)**：结构化 Turn 声明协议（Structured Turn Protocol）与长上下文自愈重锚定（Context Re-anchoring）；
  - **ai-agent-handoff (ASH)**：伴生元数据挎斗（Metadata Sidecar）、单调递增轮次（Monotonic Round）与 `parent_artifact_sha256` 因果链；
  - **VS Code / Chokidar**：针对 Windows NTFS 独占文件锁的毫秒级指数退避自愈重试算法。
- **引擎版本**：`reasonweave` v1.4.11+ / `units/handoffs` v2.44.0+
- **关联契约**：[`constitution.md`](file:///Users/churze/Documents/lab/constitution.md) v2.0, [ADR-0018](file:///Users/churze/Documents/lab/group/architecture/adr/0018-role-drift-prevention-and-deterministic-fsm-authorization.md), [`units/handoffs/README.md`](file:///Users/churze/Documents/lab/units/handoffs/README.md), [`units/handoffs/AGENT-GUIDE.md`](file:///Users/churze/Documents/lab/units/handoffs/AGENT-GUIDE.md)

---

## 1. Context（背景与系统性矛盾）

ReasonWeave 的 Agent Baton 是面向多 Agent 协同的去中心化工程中枢。随着我们在 ADR-0018 封堵了 `audit` 越权关单与反向提示词泄漏等显式漏洞，更深层次的协作矛盾逐渐显现：

### 1.1 角色权能缺乏顶层声明式矩阵（散落的硬编码拦截防线）
- 目前在 `cmdAccept`、`cmdReceipt`、`cmdPrompt` 中各自编写独立拦截判断。随着角色类型（`initiator`, `executor`, `audit`）与动作（`new`, `forward`, `receipt`, `deliver`, `accept`, `reject`, `reopen`, `prompt`）增多，散落的硬编码拦截极易出现边界盲区或逻辑不一致。必须建立统一的、声明式的单一事实源（SSOT）权能控制矩阵。

### 1.2 单一会话缺乏工单强粘性锁（串单与串数据风险）
- 现有机制实现了“发起方会话亲和（Initiator Affinity）”，即工单 A 只能由创建它的发起方会话执行推进与闭环。
- 但对于**执行/承接方（`to_lane`）**：一个会话接收工单 A 后，如果该会话经历了多轮迭代（Round 1 被驳回 $\to$ 进入 Round 2），或者用户中途发了一条包含工单 B 的消息，大模型无法天然保证在同一上下文内只操作工单 A。一旦 Agent 敲出 `baton receipt B`，就会引发灾难性的跨工单回执污染。必须实现接单端**“同一上下文、只能处理同一份工单、支持多 Round 闭环”**的物理隔离锁。

### 1.3 Windows 与 Mac 跨平台感知韧性差异
- Baton 核心监听总线基于本地文件系统（`fs.watch`）。在 macOS（Darwin `FSEvents`）上运作平滑；但在 Windows（NTFS）上，多进程原子写入时经常遭遇短暂的 `EBUSY: resource busy or locked`，且 Windows 路径不区分大小写，缺乏统一的路径防御层会导致跨平台环境下的脆弱性。

---

## 2. Decision（核心架构与纪律决策）

确立 **Baton 声明式权能矩阵、会话工单互斥锁与跨平台感知韧性防线（ADR-0019）**：

```
┌─────────────────────────────────────────────────────────────────────────┐
│                      Baton ADR-0019 三维加固架构                        │
├────────────────────────────────┬────────────────────────────────────────┤
│ 维度 1: 声明式 Role-Action 矩阵 │ 统一声明 initiator / executor / audit  │
│    (Role-Action SSOT Matrix)   │ 法定动作白名单，全局前置统一断言       │
├────────────────────────────────┼────────────────────────────────────────┤
│ 维度 2: 会话-工单互斥粘性锁     │ 接单会话自动锁定工单 ID，严禁跨工单写入│
│    (Session-Ticket Affinity)   │ 跨轮次 (Round 1..N) 单调递增与继承链   │
├────────────────────────────────┼────────────────────────────────────────┤
│ 维度 3: 跨平台韧性与动态重锚定 │ Windows EBUSY 指数退避自愈重试         │
│    (Cross-Platform Shield)     │ 终端实时角色权能 Banner 注入           │
└────────────────────────────────┴─────────────────────────────────────────┘
```

### 2.1 声明式 Role-Action 法定权能矩阵 (SSOT Matrix · 借鉴 MetaGPT)
在引擎顶层确立单一事实源矩阵 `ROLE_ACTION_MATRIX`，对所有 CLI 命令入口推行统一前置门禁：
1. **角色维度划分**：
   - `initiator`（发起方）：拥有工单生命周期的调度、推进与验收权能（`new`, `forward`, `wait`, `prompt`, `accept`, `close`, `reopen`, `reject`, `show`, `status`, `check`）；
   - `executor`（执行/实现方）：仅限于承接、产出证据与交付，**绝对禁止关单、派发与反向交接卡**（`receipt`, `deliver`, `show`, `status`, `check`）；
   - `audit`（独立审查方）：仅限于独立测试核验、签发裁决回执与反向驳回，**绝对禁止关单自结、派单或生成反向卡**（`receipt`, `deliver`, `reject`, `nonce`, `show`, `status`, `check`）。
2. **统一拦截断言**：在任何写操作前调用 `assertActionPermitted(role, action, ctx)`，违规时统一输出 Exit 1 错误码 `(ROLE_ACTION_VIOLATION)`，并打印该角色合法的可用动作清单，引导大模型自纠。

### 2.2 会话-工单互斥粘性锁 (Session-Ticket Affinity Lock · 借鉴 LangGraph thread_id)
1. **自动锁定理则**：
   - 当执行端 Agent 在某个会话内首次对工单执行操作（`show`, `receipt`, `deliver`, `reject`）时，当前会话文件 `~/.handoffs/.sessions/<session_id>.json` 自动原子化固化 `bound_ticket: <ticket_id>` 与 `bound_round: <round>`。
2. **跨工单污染硬门禁（Anti-Cross-Ticket Contamination）**：
   - 在已绑定工单的会话中，若检测到该会话尝试对另一个不同工单执行任何写操作（`receipt`, `deliver`, `reject`），CLI 立即硬拦截并抛出：
     `❌ 跨工单污染拦截 (CROSS_TICKET_CONTAMINATION_BLOCKED): 当前会话已锁定处理工单 [A]，严禁向工单 [B] 提交变更！`
   - 彻底阻断同一上下文因多工单交杂而引发的“张冠李戴”串单灾难。
3. **跨轮次继承与单调性（Monotonic Round Continuity · 借鉴 ai-agent-handoff）**：
   - 同一工单经历 `Round 1 -> 驳回 -> Round 2` 时，会话锁自动顺位递增更新 `bound_round`；
   - 执行方提交的回执 `round` 必须且只能严格对齐当前工单轮次，回执自动固化上一轮驳回哈希或因果痕迹。

### 2.3 动态上下文重锚定 (Dynamic Context Re-anchoring · 借鉴 RoleFix)
1. 在 Agent 执行 `baton status`、`baton show`、`baton lane` 等高频探查命令时，控制台头部必须输出轻量、结构化的**角色权能 Banner**：
   ```text
   ┌──────────────────────────────────────────────────────────┐
   │ [Baton 角色锚定] 当前身份: 【执行方 (impl)】              │
   │ [绑定工单] 01a21f4f-3960-7bb3-ade7-4f02cedbf4ac (Round 2) │
   │ [法定可用动作] baton receipt (写回执) / baton deliver (交付) │
   │ [物理禁止操作] baton accept / close / forward / prompt   │
   └──────────────────────────────────────────────────────────┘
   ```
2. 利用 LLM 的注意力偏好（Recency Effect），在交互的最新上下文强制刷新职责边界，抵御长对话产生的职责漂移。

### 2.4 Windows 独占文件锁自愈重试与跨平台路径规范化 (Cross-Platform Shield)
1. **指数退避重试（Exponential Backoff Retry）**：
   - 针对 Windows NTFS 下多进程读写竞争，封装 `safeReadFileWithRetry` 与 `safeWriteWithRetry`：捕获 `EBUSY` 与 `EPERM`，自动执行 3 次指数退避重试（50ms $\to$ 100ms $\to$ 200ms）。
2. **统一路径归一化（Normalize Invariant）**：
   - 路径比对统一通过 `normalizeFsPath()`：在 Windows 下强制转为小写规范化路径（统一去除正反斜杠差异），彻底消除 Windows 盘符与大小写误判。

---

## 3. Implementation Status（落地情况）

| 项 | 状态 | 规范与模块位置 |
|---|:---:|---|
| **Role-Action 声明式权能矩阵** | ✅ 已实现 | `units/handoffs/handoff.mjs` (`ROLE_ACTION_MATRIX` @ `assertRoleCommandAllowed`) |
| **会话-工单互斥粘性锁 (Session-Ticket Lock)** | ✅ 已实现 | `units/handoffs/handoff.mjs` (`assertTicketAffinity` @ `bindSessionTicket`) |
| **跨轮次单调性与因果链校验** | ✅ 已实现 | `units/handoffs/handoff.mjs` (`cmdReceipt`, `cmdReject` 的 `nextRound` / `audit_nonce` 轮转) |
| **动态角色权能 Banner 注入** | ✅ 已实现 | `units/handoffs/handoff.mjs` (`printRoleCapabilityBanner`) |
| **Windows 文件锁指数退避与路径归一化** | ✅ 已实现 | `units/handoffs/handoff.mjs` (`safeReadFileWithRetry`, `normalizeFsPath`) |
| **独立回归测试套件** | ✅ 已实现 | `units/handoffs/tests/role-action-affinity.test.mjs`、`audit-receipt.test.mjs`、`receiver-lane-preflight.test.mjs`、`dual-session-model.test.mjs` |
| **接单身份引导 (MCP `baton_lane` + 派单 Session 声明 + 预检)** | ✅ 已实现 (P0) | `units/mcp-server/src/bridges/task-bridge.mjs` (`baton_lane`)、`handoff.mjs` (`cmdPrompt` / `cmdShow` 预检 / `resolveExecutionLane` 文案) |
| **双会话模型 (origin_session / assignee_session 解耦)** | ✅ 已实现 (P1) | `handoff.mjs` (`getOriginSession` / `claimAssigneeSession` / `bindSessionTicket` 角色一致性校验) |
| **发布门禁防假绿 (pack / link --check / doctor 三道硬门禁)** | ✅ 已实现 (v2.1.5) | `.github/workflows/publish-package.yml` (publish 前三门禁)、`bin/lab.mjs` (`doctor` 真比对 10 个 Unit 版本且失败累计退出码)、`bin/version.mjs` (禁止静默降级到硬编码版本) |
| **接入桩载体有界递归发现 (子目录漏检根治)** | ✅ 已实现 (v2.1.5) | `handoff.mjs` (`discoverStubCarriers()` 供 `cmdInstall` / `checkStubCarrier` / `cmdLink --check` 共用；`link --check` 从 cwd 根 4 文件硬编码改为递归发现，覆盖仓内 7 个真载体) |
| **核心逻辑边界加固 (锁 / 只读 / 认领 / reopen / 归属)** | ✅ 已实现 (v2.1.5) | `handoff.mjs` (`withTicketLock` fail-closed + 同进程可重入 + `process.on('exit')` 清理；`cmdShow` 只读 `bindSessionTicket(readOnly=true)`；`claimAssigneeSession` 后移至硬门禁之后；`cmdReopen` 清空 `assignee_session` / `assignee_lane`；`cmdAccept` / `assertSessionAffinity` 改用 `getOriginSession()` 且前缀匹配收紧为严格相等 + `-R<N>` 同族) |
| **v2.1.5 加固回归测试套件** | ✅ 已实现 (v2.1.5) | `units/handoffs/tests/v215-hardening.test.mjs` (无 lane 绕过硬拦 / 正常接单无误伤 / show 只读 / 失败回执不认领 / reopen 释放 / 前缀收紧 / 嵌套锁不死锁，7 项) |

> 状态校准说明（v2.49.0）：上表前 6 项原文长期标注「⏳ 待实现」，但代码与测试均已落地并经门禁验证，属于文档滞后，本次据实修正。后 2 项为 v2.48.0（P0）与 v2.49.0（P1）针对「接单方复用工单 conversation_id 继承发起方 lane 导致回执被拦」事故新增的能力，详见 `receipts/` 对应审计工单与 `units/handoffs/CHANGELOG.md`。
>
> 状态校准说明（v2.1.5 · 全仓多维度体检）：末 4 项针对「反复修仍漏」的**元问题**——此前发布门禁为假绿（`link --check` 不扫子目录、`lab doctor` 不比对版本且 exec 失败仍报绿、publish workflow 无硬门禁），使旧桩与版本漂移能一路带病发版。v2.1.5 将三道校验改为 publish 前的硬门禁，补齐 handoffs 核心边界，并把 `scripts/sync-all-consumers.mjs` 的成功判定改为以 `install + link --check` 实测结果为准（不再凭命令未抛异常宣称成功）。本节仅据实更新 Implementation Status；§2 Decision 与 §4 Invariants 的冻结内容未改。详见 `units/handoffs/CHANGELOG.md` 与 `units/mcp-server/CHANGELOG.md` 的 `[2.1.5]` 条目。

---

## 4. Consequences / Invariants（冻结后不可违背铁律）

1. **单会话一单到底律（Single Ticket Invariant）**：同一 Agent 会话一旦触碰承接工单，在未显式关单或提供 `--force-ticket` 豁免前，绝对禁止向其他工单提交回执或变动。
2. **法定权能闭包律（Capability Closure Invariant）**：任何角色的动作必须严格命中 `ROLE_ACTION_MATRIX`；严禁在子命令中自行开辟跨角色静默例外。
3. **跨平台零崩溃律（Cross-Platform Fault-Tolerance）**：文件读写必须具备 Windows 独占锁容错自愈能力，禁止因操作系统底层锁机制抛出未捕获的 `EBUSY` 异常中断会话。
