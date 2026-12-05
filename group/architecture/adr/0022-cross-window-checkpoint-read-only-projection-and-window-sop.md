<!-- adr-template v1.0 · tier: standard · source: reasonweave/units/adr -->
# ADR-0022: 跨窗口断点续传的只读投影、Backlog 关闭契约收敛与开窗/关窗 SOP

**Status:** Accepted
**Date:** 2026-12-05
**Confidence:** Medium

> 规则：append-only。决策变更时**不要改本文件**，写新 ADR 并标本条 `Superseded by ADR-NNNN`，互相链接。
> 落地进度变化只更新 `Implementation Status` 段，不改决策本身。

---

## Context

Vibe Coding 的三类失忆痛点对应三支柱：外部化状态、单窗口爆炸半径控制、确定性回滚锚点。本仓 v2.4.0 实测：

- `lab backlog ready` / `close` 已于 `6a73d12` 落地，但 `units/backlog/README.md` §3/§6 与实现冲突（「关闭即删」vs `status: closed`），MCP 桥仅暴露 `backlog_list` / `backlog_triage`；
- `handoffs` 已有仓内冷启动协议、`continuation` 工单、`close_policy=self`、会话亲和与 HMAC 反自审，但缺「断点摘要 + 最近 commit + dirty 状态」的聚合视图；
- `worktree` / `preflight` / `review-gate` / `orphan` 与宪法 T12 已覆盖物理隔离和干净提交锚点，不需要新机制；
- `preflight` 按 T2 为 fail-open，硬约束必须落在 CLI / Skill 的非零退出码。

外部评审两轮（工单 `07591b35-3b53-485f-bfad-532077a0d155-R1`，见 `handoffs/reviews/`）已收敛为 GO。

## Options

### 方案 A：新建持久化看板 / 独立 checkpoint Unit
- 优点：一个文件看全局，形似 Beads。
- 缺点：制造第二事实源，正是要根治的看板腐烂；需 TTL 与写入者约定；违反 P1/P2 正交。

### 方案 B：只读投影 + 既有 SSOT 写入 + 开窗/关窗 Skill SOP
- 优点：零新状态；写入仍回 backlog frontmatter / continuation 工单；符合 P1/P2/T7。
- 缺点：需显式交接动作；投影部分源失败时必须显式 BLOCKED。

### 方案 C：仅补 MCP `backlog_ready`，不做聚合
- 优点：最小改动。
- 缺点：新窗口仍需多次调用拼接，最容易漏掉 dirty 检查与断点摘要。

## Decision

选择 **方案 B**。具体决策：

1. **投影层归属 `mcp-server`，只读、不新建 Unit**：工具 `reasonweave_session_brief` 必填 `cwd` 与 `lane`，聚合本仓 `backlog ready`、指定 lane 的 handoff/continuation、当前分支最近 5 个 commit 与 porcelain dirty 标记；跨 lane 读取须显式 opt-in。session_id 仅作身份/门禁校验，不作跨窗口过滤键。命名须避开既有 `baton brief`。
2. **不建 checkpoint 文件、不持久化聚合结果**：断点摘要写入既有 `continuation` 工单（该任务的 SSOT）；其中记录上次成功关窗的 `anchor commit`，增量按 `anchor..HEAD` 计算。无 anchor 时最近 5 条仅为有限预览，不声称覆盖完整增量；anchor 不存在/不可达/不在当前历史时显式判为边界不可判定（BLOCKED），交人处理。
3. **backlog 关闭契约**：目标为保留文件 + terminal `status`，统一 `closed` / `cancelled` 等终态在 `list`、`ready`、依赖解析中的判定；README §3/§6、CLI 帮助与契约测试同步，`list` 默认仅列活跃、加 `--all` 查看归档，统计区分 open/closed，发布说明明示旧文档「关闭即删」的迁移语义。
4. **部分结果语义**：结构化 `sources.{backlog,handoffs,git}` + `partial` + `warnings`，失败源不得静默省略；CLI 以非零退出码表示受阻，MCP 用结果中的 blocked/partial 状态表达（不套用退出码约定）；开窗 SOP 见 `partial` 或 BLOCKED 禁止声明本窗口边界。
5. **Ralph Loop 形态**：先做开窗/关窗 Skill SOP（单任务范围、开始前读投影、验证后关窗或续办、失败停止与人工确认点），不做自动循环引擎；待 SOP 积累证据、幂等与停止条件明确后再单独评估。

## Implementation Status

| 项 | 状态 | 说明 |
|---|---|---|
| `lab backlog ready` / `close` | ✅ 已实现 | `6a73d12`；契约已对齐 |
| backlog README / 帮助 / 契约测试漂移修复 | ✅ 已实现 | P0，主干快路径，`f8f9080` |
| MCP `backlog_ready` 原子查询 | ✅ 已实现 | P1，复用 `lab backlog ready --json` |
| `reasonweave_session_brief` 只读聚合 | ✅ 已实现 | P1，`cwd` + `lane` 必填，结构化 BLOCKED；26 项沙箱测试全绿 |
| continuation 的 anchor commit 字段与增量窗口 | ✅ 已实现 | P2，`baton anchor` 落印；投影按 `anchor..HEAD` 读增量 |
| 开窗/关窗 Skill SOP | ✅ 已实现 | P2，`session-window-sop` 原子技能 + 沙箱回归 |
| review-gate 强制 pre-commit 钩子 | ✅ 已实现 | `8847a11`，dispatcher + 10-review-gate，35 条基线；T2 违规阻断实测 Exit 1 |
| 投影 `breakpoint_summary` (schema v2) | ✅ 已实现 | `78121d1`，从 `## 断点摘要` 只读抽取 ≤3 行 |
| `lab board` CLI 等价入口 | ✅ 已实现 | `78121d1`，与 MCP 共用 `session-projection.mjs`；BLOCKED 非零退出 |

> 结论：P0/P1/P2 三段及后续三项补强（强制钩子 / 断点摘要 / CLI 入口）均已落地（见上表），并经独立审计工单 `07591b35-3b53-485f-bfad-532077a0d155-R1` 五项判据实测 GO。核心不变式已注入 `AGENTS.md` 与 `GEMINI.md`（指针）；`CLAUDE.md` 对齐另议。

## Consequences

**正面**
- 热态信息一次调用可取，新窗口不必猜文档；不产生第二个会腐烂的事实源。
- 契约冲突有明确裁决，依赖图不会因删文件而把「已满足」误判为 `missing`。
- BLOCKED 显式化，杜绝「部分成功即宣布干净交接」。

**负面 / 接受的代价**
- 续办必须显式写 continuation，不能零动作跨窗口。
- `list` 默认输出改变，可能影响依赖现有 CLI 输出的调用方，需在发布说明中明示。
- 跨 lane 只读需显式 opt-in，增加调用方参数负担。

**风险**
- anchor 缺失或不可达 → 边界不可判定，按 BLOCKED 处理，禁止自动降级为「干净」。
- MCP 桥接失败 → 投影 partial，开窗 SOP 必须停止，不得凭 CLI 单点结果开工。

**需要跟进的**
- [x] P0：修 `units/backlog/README.md` §3/§6 + CLI help + `tests/cli-contract.test.mjs`
- [x] P1：`mcp-server` 暴露 `backlog_ready` 与 `reasonweave_session_brief`（T7 全接线）
- [x] P2：`skills` + `handoffs` + `mcp-server` 协同，按 ADR-0020 开 `arch/` 分支与审计工单
- [x] Accepted 后把核心不变式注入 `AGENTS.md §Agent Guidelines`（本工单 `07591b35-3b53-485f-bfad-532077a0d155-01-R1`），并在 `GEMINI.md §关键红线速查` 添加指针；`CLAUDE.md` 未纳入本次范围，需另行对齐。

## Related

- Requirements: 工单 `handoffs/handoffs/07591b35-3b53-485f-bfad-532077a0d155-R1.md`
- Contracts: `units/backlog/README.md`、`units/handoffs/README.md`
- ADRs: ADR-0013（CLI 契约）、ADR-0017（三态裁决）、ADR-0019（会话亲和）、ADR-0020（分支隔离）、ADR-0021（MCP 双桥）
- External review: `handoffs/reviews/07591b35-3b53-485f-bfad-532077a0d155-R1-chatgpt-review.md`、`...-round2-review.md`
