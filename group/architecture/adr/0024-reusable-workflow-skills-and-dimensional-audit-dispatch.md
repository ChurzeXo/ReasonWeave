<!-- adr-template v1.0 · tier: standard · source: reasonweave/units/adr -->

# ADR-0024: 跨客户端工作流 Skill 入口与多维审计拆单

**Status:** Accepted
**Date:** 2026-12-06
**Confidence:** High

> 规则：append-only。决策变更时写新 ADR 并标记本条 Superseded；落地进度只更新 Implementation Status。

## Context

ReasonWeave 已有可复用 Skills 和 MCP 工具，但用户在新窗口启动、单份审计、多维并行审计时仍需反复描述流程。客户端对 Skill 的安装、激活和斜杠命令支持不一致；把 `/rw-start` 当作跨客户端命令会产生错误承诺。现有多维审计说明还同时存在“一份矩阵工单”和“每个维度独立工单”两种默认口径。

## Options

### A. 在 ReasonWeave 新增统一 slash-command CLI / 客户端命令层
- 优点：表面调用名称统一。
- 缺点：不同客户端命令注册和 Skill 加载机制不同；ReasonWeave 无法为所有宿主安装同一 slash command，也会重复 Skills 与 Baton 已有能力。

### B. 以 Skills 定义可移植工作流，文档给出宿主特定激活方式
- 优点：复用现有 Skills 分发和 MCP 工具；每个客户端按其能力安装或激活；不假设 slash 命令普遍存在。
- 缺点：用户需要按客户端采用不同的激活方式。

## Decision

选择 **方案 B**：

1. **Skill 是通用工作流本体**；`/rw-start`、`/rw-audit`、`/rw-audit-matrix` 是用户期望的入口名称。仅当宿主明确支持命名 slash Skill 时才以 `/...` 调用；Codex 文档明确提供 `$<skill>` 与 `/skills` 选择器示例。ReasonWeave 不新增假设跨客户端通用的 slash CLI。
2. **安装文档分层**：README 提供短入口和客户端差异提示；`INSTALL.md` 与 Skills Unit 指南说明安装路径、激活方式以及如何判断 MCP Skills 是否真正加载。
3. **`rw-audit`** 处理单份独立审计工单，适用于一个审计窗口或一个聚合审计范围；按实际改动生成验收判据并使用 Baton 双盲交接。
4. **`rw-audit-matrix`** 先读取当前仓库架构、技术栈、变更差异、ADR 和原生验证入口，再自适应提出少量正交维度。每个选定维度建立一份独立审计工单，写入本维度验收判据，并交由独立窗口；提示词、回执和证据按工单分离。不得把固定语言矩阵当作项目事实；维度不足以独立核验时不制造空工单，并说明合并原因。
5. 两个 Skill 都复用既有 Baton 状态机、MCP 优先调用、会话亲和性、盲审、监听和项目安全约束；不新增 CLI、Goal 数据库、审计状态副本或后台循环。
6. 其他现有 Skills（brainstorming、debugging、TDD、verification、session-window SOP）保持独立原子能力。本次只提供高频完整流程入口，不为每项原子技能再造命令别名。

## Implementation Status

| 项 | 状态 | 说明 |
|---|---|---|
| ADR 与 Skill / 命令边界 | ✅ 已接受 | 独立双盲终审与 post-gate 审计均 GO；用户授权合入并发布 |
| `rw-audit` / `rw-audit-matrix` Skills | ✅ 已实现 | catalog 自动发现；Skills 与 MCP Bridge 定向测试通过；`lab skills list` 可见两项 |
| README / 客户端安装说明 | ✅ 已实现 | Codex 使用 `$rw-*` / `/skills`；Claude Code 通过 `.claude/skills/` 原生支持 `/rw-*`；不声称跨客户端通用 slash command |
| 多维审计文档一致性 | ✅ 已复审 | 消费提示、handoffs README 与 AGENT-GUIDE 统一为每个维度一张独立工单并分别交给独立窗口 |
| 全仓门禁 | ✅ 已通过 | `npm test` 全仓退出 0；`baton link --check` 通过；`npm pack --dry-run` 排除所有运行态 handoffs/worktrees 数据 |

## Consequences

**正面**
- 用户能用两个明确入口区分单份审计与按维度拆单的并行审计。
- Agent 根据项目自身结构设计审计维度，不把某种语言或项目模板强加给消费方。
- README 清楚说明 Skill 安装与客户端激活不是同一件事。

**代价与风险**
- 客户端特定激活能力需分别记录；文档不能承诺任意 `/rw-*` 在所有客户端可用。
- 多工单流程依赖 Baton 工单权限、会话身份和宿主窗口派发能力；缺失时必须如实受阻，不能声称已并行派发。

## Related

- ADR-0015 — 微观工程技能库与双核门禁
- ADR-0019 — 会话亲和与工单互斥锁
- ADR-0021 — MCP Dual-Bridge
- ADR-0023 — 项目事实源上的目标启动与执行
- `units/skills/catalog/rw-start/SKILL.md`
- `units/handoffs/AGENT-GUIDE.md`
