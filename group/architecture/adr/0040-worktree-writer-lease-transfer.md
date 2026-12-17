<!-- adr-template v1.0 · tier: standard · source: reasonweave/units/adr -->
# ADR-0040: 写者锁移交机制与交付基线保护分离

- **状态（Status）**：Accepted
- **Supersedes**：无（在 ADR-0027 / ADR-0033 / ADR-0038 之上增量补契约，不改变既有 `set` / `allocate` / `pause|resume|renew` 语义）
- **日期**：2026-12-17
- **决策人**：用户 + Agent
- **关联证据**：`units/worktree/worktree.mjs`（`handleScopeCommand` 1116-1119、`writeScopeForWorktree` 204-233、`allocationGuard` 487-525）、`units/handoffs/handoff.mjs`（`claimAssigneeSession` 1980-1994、`prepareWorkspace` 4451-4471）、`units/worktree/hooks/scope-hook.mjs`（`resolveLaneFromSession` 214-228）、Playbook §24

---

## 1. Context（背景 / 问题）

**契约矛盾**：四锁 SOP §24（第 53 行）与 `units/worktree/README.md`（第 76-78 行）共同约定「切换写入方必须走交接单/回执，由 `scope set --owner <lane> --session-id <id>` 显式移交租约，绝不静默让位」。但 `scope set` 在 `prior.baseSha` 非空或 `prior.paused` 时被 `LEASE_PROTECTED` 硬拒绝（`worktree.mjs:1116-1119`）；而 `renew/pause/resume` 只改 `paused`/`ttlHours`，不能改 `owner`/`writerSession`（`worktree.mjs:1110-1112`）。于是：**启用 delivery policy 的 `allocate` 树（`baseSha` 非空），写者锁没有任何可执行的移交路径** —— 契约承诺的「scope set 移交」对这类树是死路。

**三个实际痛点**（2026-12-17 实测与代码核查）：

1. **跨客户端 `writerSession` 锁死**：`create`/`allocate --session-id` 会把 `writerSession` 锁为发起方会话 UUID。跨客户端后新 `BATON_SESSION_ID` 必然失配 → `scope check` 报 `owner_mismatch` 拒写；而 handoff 流程无自动移交（见痛点 2）。实锤：消费方 Cowbell-Math-Pad 的 `studio-mobile-redesign` 树 `writerSession` 锁死 `31a662c7-…`。
2. **handoff 全流程从不移交 scope**：`invokeWorkspaceDriver` 仅被 `forward` 的 `prepareWorkspace→allocate` 与 `prune` 调用；`receipt`/`deliver`/`accept` 认领工单时（`claimAssigneeSession`）从不触碰 worktree scope，故接收方接单后写者锁仍停留在发起方/空值。
3. **跨客户端 owner 解析失效**：`scope-hook.mjs` 的 `resolveLaneFromSession` 从 `.handoffs/.sessions/<sessionId>.json` 读 lane，跨客户端后新 session 无记录 → owner 落空 → `owner_mismatch`（ADR-0038 invariant #5 已定为 fail-closed，此处是「命中」而非「误拦」）。

**关键事实澄清**（避免把「潜在」当「已发生」）：`LEASE_PROTECTED` 的触发需要「`.reasonweave/delivery.json` 存在 + 用 `allocate` 建树」同时成立。当前 lab/iggle/Prospero/Swoop 均无 delivery.json；唯一有 delivery.json 的 Cowbell 三个树 `baseSha` 全为 `null`（`create` 三段式与外部绑定，非 `allocate`）。故「scope set 被锁死」当前是**潜在触发**；**实际命中的被拒是痛点 1 + 痛点 3**（`writerSession` 锁死 + owner 跨客户端落空）。

**额外实证（本 ADR 起草过程中发现）**：ReasonWeave 本仓（lab）主仓根残留了一个 release v2.20.2 任务的僵尸 scope 声明（`ticketId=lab`、`branch=arch/global/release-v2-20-2`、`include` 仅 7 个 release 文件），release PR #62 已合并但 scope 未清理，导致主仓根被锁到「只能写 release 文件」，阻塞了本 ADR 的起草写入。这正是「写者锁遗留/未随任务闭环回收」问题的活案例，已清理（`scope clear`）。

---

## 2. Decision（决策 · 冻结内容）

1. **字段两分法（核心契约）**：Scope 元数据分为两类，移交能力正交：
   - **写者身份（可移交）**：`owner`、`writerSession` —— 回答「谁在写」；
   - **租约/作用域身份（不可轻动）**：`baseSha`、`paused`、`include`、`exclude`、`ticketId`、`branch` —— 回答「交付基线与允许改哪里」。

2. **新增 `scope transfer <target> --owner <lane> [--session-id <id>]` 子命令**：专职移交写者身份，**只改 `owner`/`writerSession`**，即使 `baseSha` 非空也放行（写者身份与交付基线正交，不触碰 `baseSha`/`include`/`exclude`/`ticketId`/`branch`）。`set` 保持现状（`baseSha` 非空仍 `LEASE_PROTECTED`），语义不漂移。

3. **`transfer` 授权校验（防抢占）**：调用者必须证明持有当前写者锁——`owner` 匹配（若已锁 `writerSession`，session 也须匹配），或由 delivery policy 授权的协调方执行；否则拒绝，绝不静默让位。

4. **handoff 自动移交**：`claimAssigneeSession`（`handoff.mjs:1980`）在 `fm.workspace === 'worktree'` 时，认领成功后自动执行 `scope transfer`：`owner=接收方 lane`、`writerSession=接收方 session`。`forward` 的 `prepareWorkspace` 仍只预置 `owner=toLane`、`session` 留空（接收方 session 彼时未知）；session 的补全在接收方认领时发生。

5. **跨客户端 owner 解析维持 fail-closed**：owner 落空即 `owner_mismatch`（延续 ADR-0038 invariant #5）；跨客户端接续必须先 `baton lane <lane>` 锁身份或显式 `HANDOFF_LANE`。此操作契约写入 Playbook §24。

---

## 3. Implementation Status（落地情况 · 截至 2026-12-17）

| 项 | 状态 | 说明 |
|---|---|---|
| `scope transfer` 子命令 | ✅ 已实现 | `worktree.mjs` `handleScopeCommand` 新增 transfer 分支，只改 owner/writerSession，baseSha 非空也放行；`set` 保持 LEASE_PROTECTED |
| handoff `claimAssigneeSession` 自动移交 | ✅ 已实现 | `handoff.mjs` 认领成功后 `transferWorkspaceScope`（协调方授权 `--force`），失败降级人工提示不阻断认领 |
| Playbook §24「写者锁移交」段落 | ✅ 已实现 | `units/playbook/docs/24-*.md` 第 53 行后补写者锁移交契约；`units/worktree/README.md` 同步 |
| 单测（transfer 保留 baseSha / 授权拒绝 / 认领自动移交） | ✅ 已实现 | `worktree.test.mjs` 新增 transfer 用例；`worktree-cancel-cleanup.test.mjs` 新增认领自动移交用例 |

> 结论：契约草案、代码落地与单测均已完成（ADR 第 6 节 ①）。

---

## 4. Rationale（外部最佳实践 / 证据背书）

- **交付基线与写者身份正交**：`delivery.mjs` 的 `baseSha` 语义是「交付基线锁定」（`merge-base`/`compare` 校验，见 ADR-0033），回答「交付相对哪个 SHA」，与「谁在写」无关。`LEASE_PROTECTED` 一刀切把两者混保护，是把「交付基线不可动」错误扩权成「写者身份不可动」。
- **正交原语优于语义混装**：`set` 既「声明作用域」又「移交 owner」，导致 baseSha 保护逻辑无法区分「改作用域」与「改写者」。分离 `transfer` 后，`set` 语义回归「作用域声明」，`transfer` 语义专一「写者移交」，且不破坏 ADR-0026/0038 已冻结的 `set` 契约。
- **显式移交防抢占**：`transfer` 要求持锁者自证（同 `renew/pause/resume` 的 `LEASE_IDENTITY_OR_STATE` 既有授权思路），避免任意会话抢占写者锁，守住「单写者铁律」（四锁 SOP §53）。

---

## 5. Consequences / Invariants（冻结后不可变量）

1. `scope set` 在 `baseSha` 非空 / `paused` 时仍 `LEASE_PROTECTED`（不变）。
2. `scope transfer` 只改 `owner`/`writerSession`，**绝不**改 `baseSha`/`include`/`exclude`/`ticketId`/`branch`/`paused`。
3. `transfer` 必须持有当前写者锁或策略授权，否则拒绝；禁止无凭据移交。
4. handoff 认领时的自动 `transfer` 失败不得阻断认领（降级为人工 `scope transfer` 提示），不得静默吞错。
5. owner 落空仍 fail-closed `owner_mismatch`；跨客户端接续必须显式锁 lane。

---

## 6. Future（后续实现任务，不在本决策变更范围）

- ✅ **① 落地代码**：`scope transfer` 子命令 + `claimAssigneeSession` 自动移交 + 授权校验 + 单测（含 baseSha 非空树 transfer 成功、无授权 transfer 拒绝、认领自动移交）。
- ✅ Playbook §24 补「写者锁移交」段落与跨客户端接续操作契约。
- 评估 `renew/pause/resume` 与 `transfer` 的授权逻辑抽取复用（当前分散于 `handleScopeCommand` 各分支）。
- 排查并修复 release 流程在主仓根残留 scope 的回收缺口（本 ADR 实证案例）。
