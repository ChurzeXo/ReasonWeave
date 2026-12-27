---
name: rw-start
description: Start a ReasonWeave work window from a user request. Read the project state, identify whether this is a continuation, feature discussion, or task, establish one verifiable goal, and route the work through the project's existing records.
---

# ReasonWeave Window Start

## Iron Law

**READ THE PROJECT STATE, DECLARE ONE GOAL, AND KEEP ITS ACCEPTANCE EVIDENCE IN THE PROJECT'S EXISTING SOURCE OF TRUTH.**

Prefer native skill activation (`$rw-start` / `/skills` or approved MCP `io.modelcontextprotocol/skills`); fall back to local skill or `reasonweave_skills_get`. Never claim MCP resource discovery creates a `/rw-start` slash command.

> **On-demand references**: For consumer compatibility checks, open-ended optimization goals, ADR/Backlog recording, or `.reasonweave/delivery.json` governance, read `references/window-protocols.md` only when applicable.

## Start protocol

1. Read repository `AGENTS.md`, `constitution.md`, and applicable Unit docs.
2. Call `reasonweave_session_brief` with explicit `cwd` and `lane` (pass `full: true` only when full backlog/stale tickets are needed).
   - If continuing a feature while on `main`, inspect `sources.git.worktrees` (or `git worktree list --porcelain`) and check each non-main worktree via `reasonweave_session_brief`. If exactly one worktree matches, use that `cwd` for the rest of this window. Ask only if multiple match or none is safe; never start feature work on `main`.
3. Treat `verdict=BLOCKED`, `partial=true`, unreadable required source, unreachable anchor, or dirty workspace as a stop condition under `session-window-sop`.
4. Classify the request as **Continue** (verify existing record/evidence, resume next step), **Discuss** (investigate and compare options without premature edits), or **Execute** (define deliverable and criteria). State inferred mode and one-sentence window boundary.

## Restate Gate (Before Writing Code)

Before entering **Execute** — or **Continue** with ambiguous scope/constraints — do **not** edit files until alignment is confirmed:

1. Restate in plain language:
   - **表层交付目标 (Deliverable):** verifiable output this window will produce;
   - **底层真问题 (Root Pain):** underlying engineering problem being solved;
   - **默认假设与边界 (Assumptions & Guardrails):** implicit defaults and invariants.
2. Wait for explicit user confirmation before modifying code.
3. **Sole bypass:** skip waiting only when the user's opening prompt already provides complete, unambiguous, machine-verifiable acceptance criteria (or explicitly authorizes immediate execution).

## Execute the goal

Load `goal-driven-execution` for multi-step work. Keep goal/criteria, scope/constraints, actual progress & evidence paths, rejected approaches, remaining work, and blockers in the project's existing task source (Baton append-only progress or project issues; never invent a parallel checkpoint file). After three consecutive attempts that do not reduce the core gap, change hypothesis or report the blocker.

## 按交付物验收

确认用户要求交付什么，保留“全部满足”或“任选其一”关系，不得为宣告完成而改写目标、追加备选结果或事后缩小范围。

- 讨论交付回答、取舍和建议；调查、可行性评估或审计在证据可复核时，即使结论为不可行或 NO-GO，报告也可判为已完成（区分对象未通过与检查未执行，工具故障不证明对象失败）。
- 开发须交付实现并通过相关测试和门禁；局部测试通过不得推断整体通过。安装验收缺少候选制品或独立账户且无其他可推进工作时，判为等待条件并说明安装后检查未执行。

## 任务进度与窗口去留

- **已完成**：约定交付物已有本次可复核的充分证据，结束当前目标，不自动开始新目标。
- **阶段完成**：仅用于事先约定的阶段，说明整体目标尚余什么。
- **进行中**：仍有安全且已授权的工作就继续执行，不得停止在计划或局部依赖上。
- **等待条件**：剩余工作仅依赖用户决策、审批或外部资源，说明最小所需输入和恢复步骤。
- **执行受阻**：存在实质故障且已排查合理替代路径，记录失败证据、尝试、影响与解除条件。

等待或受阻时默认保留本窗；仅当上下文容量不足等窗口原因存在时，说明换窗能解决什么并经确认后再执行 `rw-close`。仅在跨窗续办时输出接力提示，不承诺未经验证的自动唤醒。

仅当整体目标已完成、证据已记录、无影响验收的未决问题、范围和提交状态符合项目要求，且所有必需工程门禁都有本次 Exit 0 证据时，主动加载并执行 `rw-close`，无需另行确认；任一条件不满足时严禁自动触发 `rw-close`。

## Anti-Rationalization

| Temptation | Required action |
|---|---|
| “The last window probably finished this.” | Read the project projection and verify repository/task state. |
| “A quick experiment is enough.” | Compare against all acceptance criteria and required evidence. |
| “The request looks clear — start coding.” | Run the Restate Gate first unless Sole bypass applies. |
| “Local unit test passed — auto `rw-close`.” | Verify full deliverable and all applicable gates before closure. |
