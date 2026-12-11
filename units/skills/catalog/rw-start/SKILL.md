---
name: rw-start
description: Start a ReasonWeave work window from a user request. Read the project state, identify whether this is a continuation, feature discussion, or task, establish one verifiable goal, and route the work through the project's existing records.
---

# ReasonWeave Window Start

## Iron Law

**READ THE PROJECT STATE, DECLARE ONE GOAL, AND KEEP ITS ACCEPTANCE EVIDENCE IN THE PROJECT'S EXISTING SOURCE OF TRUTH.**

Invoke this skill with the host's supported skill syntax. In Codex, use `$rw-start <request>` or open `/skills` and select `rw-start`; use `/rw-start <request>` only in clients that explicitly support named slash-invoked skills. When a host has no direct skill invocation, load `rw-start` by name or use the ReasonWeave Skills tool and provide the same request.

When the connected MCP host explicitly advertises and has loaded/approved `rw-start` through the official `io.modelcontextprotocol/skills` extension, prefer that native skill activation. A `resources/read` response alone is not proof that the host loaded or activated a skill. If native activation is unavailable or unverified, use the local installed skill (`$rw-start` / `/skills` in Codex); where only the legacy ReasonWeave Skills Bridge is available, retrieve the playbook with `reasonweave_skills_get` and follow it in the current request. Never claim that MCP resource discovery creates a `/rw-start` slash command.

## Start protocol

1. Read the repository `AGENTS.md`, `constitution.md`, and the target Unit guidance that applies to the request. Do not ask the user to repeat constraints already recorded there.
2. Determine the current repository root and the working lane from the request and project rules. Call `reasonweave_session_brief` with explicit `cwd` and `lane` before claiming the window is connected to prior work. Review the current branch's `continuation` ticket, `breakpoint_summary`, and `locked_constraints` (pass `full: true` only when you explicitly need the full backlog or folded stale tickets).
   - If the user asks to continue a feature and this checkout is on `main`, inspect `sources.git.worktrees` (or run `git worktree list --porcelain`) and compare each non-main branch with the requested feature. For plausible matches, call `reasonweave_session_brief` using that worktree's `path` as `cwd` and inspect its branch-bound continuation and breakpoint summary. If exactly one worktree matches, use that `cwd` for the rest of this window. Ask the user only when multiple worktrees match or the feature cannot be identified safely; never start feature work on `main` just because the IDE opened it by default.
3. Treat `verdict=BLOCKED`, `partial=true`, an unreadable required source, an unreachable anchor, or a dirty workspace as a stop condition under `session-window-sop`. Report the exact condition and required action before modifying files.
4. Classify the request as one of:
   - **Continue:** identify the existing goal/task record, verify its current evidence and repository state, then resume its next step.
   - **Discuss:** investigate the feature or logic without implementing prematurely. State the question being resolved and compare viable choices.
   - **Execute:** define the requested result and completion criteria before implementation.
5. State the inferred mode and one-sentence window boundary. If intent is genuinely ambiguous and would change scope or authorization, ask one focused question while continuing independent read-only investigation.

## Restate Gate (Before Writing Code)

Before entering **Execute** — or **Continue** when scope, constraints, or prior evidence remain ambiguous — do **not** edit files or run write operations until alignment is confirmed:

1. Restate in plain language (never parroting the prompt or copying README jargon):
   - **表层交付目标 (Deliverable):** what verifiable output this window will produce;
   - **底层真问题 (Root Pain):** the underlying engineering problem actually being solved;
   - **默认假设与边界 (Assumptions & Guardrails):** implicit defaults and invariants that must not break.
2. Wait for explicit user confirmation before modifying code.
3. **Sole bypass:** skip waiting only when the user's opening prompt already provides complete, unambiguous, machine-verifiable acceptance criteria (or explicitly authorizes immediate execution after prior alignment).

## High-Ambition Goals Without Scope Creep

Use this when the request is about optimization, simplification, or broad quality improvement, or when the user is still finding words for the problem. Do not add this ceremony to routine, already-clear tasks.

1. If useful, explain the relevant domain terms and offer a plain-language restatement using them. Ask one high-value question at a time only when the answer could change scope, trade-offs, or acceptance; do not turn clarification into an interview by default.
2. Separate **required acceptance criteria** from an optional **stretch goal**. A stretch goal may be deliberately ambitious, but make it falsifiable: name the baseline, representative workload, metric, target, and measurement method when the request concerns performance. Keep behavior, compatibility, security, and user-stated scope as guardrails. If the target would expand scope, get alignment before including it.
3. Optimize for the smallest robust change: minimize new mechanisms and concepts while preserving required behavior, readability, and maintainability. Do not treat line count or a dramatic percentage reduction as success by itself.
4. Treat broad claims as hypotheses to investigate. Gather empirical evidence for measurable improvements; inspect and try to falsify invariants in the changed surface. State what remains unverified instead of claiming universal proof. Turn a fixed bug into a regression test when its invariant can be captured; use property-based tests only when the behavior supports a meaningful generated property.

## Turn discussion into records

When discussion reaches a decision or an actionable outcome:

- Record an architectural or durable technical decision in the project's ADR system. Keep it Proposed until the decision is actually accepted.
- Put work that is deferred, awaiting a decision, or outside the current window in the project's Backlog under its capture rules.
- Keep the current window's goal in the active project issue, Baton ticket, change proposal, or other task record when the project has one. State the outcome, acceptance criteria, constraints, verification evidence, and blocked condition in the conversation before work starts.
- If there is no active task system, use the user request and the declared goal as the current-window record. Persist a continuation only when work must cross a window, using the project's existing continuation mechanism; do not create a parallel goal/checkpoint file.
- Link these records instead of copying their full contents. A decision discussion can itself be the window goal; implementation may be a separate goal when it is deferred or requires a new authorization.
- Do not put active in-scope work into Backlog merely to create another record. Follow the project's ADR and Backlog contracts when either artifact does not apply.

## Execute the goal

Load `goal-driven-execution` for multi-step work. Keep the following facts in the project's active task source:

- goal and acceptance criteria;
- scope, safety constraints, and verification method;
- actual progress and evidence paths;
- rejected approaches with reasons;
- remaining work and the next action;
- exact human or external condition if blocked.

Use the project's existing task source and tools. For Baton projects, follow the ticket's lane/session rules and use append-only progress without changing the ticket lifecycle. For other projects, use their existing issue or task system. Do not invent a ReasonWeave-owned Goal database or a parallel checkpoint file.

After each meaningful step, compare evidence with every acceptance criterion. Continue through implementation, testing, independent review, fixes, and re-verification as required by the project. A local test passing is progress, not proof of whole-goal completion. After three consecutive attempts that do not reduce the core gap, change the hypothesis or report the precise blocker and unlock condition.

## 每轮末尾目标进度回报（Per-Turn Goal Status）

只要本窗口由 `rw-start` 启动，除纯简短追问外，每轮回复最末尾都必须附下列结构化回报（共 3 行；验收判据可按项换行，不加冗余进度叙述）：

```text
唯一目标：<一句话可验收目标>
验收判据：<逐条标注 ✅ 已实证（附命令/证据路径） / ⏳ 进行中 / ❌ 未达标或受阻（原因）>
窗口裁决：继续本窗（下一步：<动作>） | ✅ 已达标 → 已自动执行 rw-close 存档关窗 | 🛑 明确受阻 → 建议执行 rw-close 存档并换窗（缺：<外部条件/审批人>）
```

每轮只选择一个窗口裁决，并用真实证据更新每条验收判据。只有**同时满足**以下全部条件时，Agent 才判定为「已达标」并无需等待用户确认，立即主动加载并执行 `rw-close`：
1. 全部验收判据均具备**本轮新鲜实证（Exit 0）**（局部测试通过仅是进展，绝不等于整目标完成）；
2. **无未决假设**或待用户拍板的开放问题；
3. 所需测试与门禁全绿，且没有未解决的范围或提交问题。

若任一条件未满足，严禁自动触发 `rw-close`。这是技能内的工作流，无需写入 AI 客户端命令配置；通过宿主支持的 Skill 机制加载 `rw-close`（Codex 使用 `$rw-close` 或 `/skills`），不要假设所有客户端都支持 `/rw-close`。如果明确受阻，列出缺失条件并建议关窗换窗，等待用户确认后再执行 `rw-close`。

## Finish and hand off

- **Complete:** every criterion has fresh, relevant evidence and the project task source records the result. Stop this goal; do not silently start another one in the same window.
- **Blocked:** record the missing criterion, evidence, attempted paths, why they failed, the human/external condition required, and safe independent work completed.
- **Continue in another window:** invoke `rw-close` (`$rw-close` / `/rw-close`) to verify clean state, update the branch-bound `continuation` record (`branch`, `baton anchor --commit HEAD`, `## 断点摘要`, `## 已锁定约束`, `baton progress`), and emit a minimal `/rw-start` relay prompt so the next window verifies the actual repository and evidence before resuming.
- Never claim automatic wakeup or continuation unless the active host provides and has verified it.

## Anti-Rationalization

| Temptation | Required action |
|---|---|
| “The last window probably finished this.” | Read the project projection and verify the repository and task source. |
| “A quick experiment is enough.” | Compare it against all acceptance criteria and required evidence. |
| “Create ADR, Backlog, and goal with the same text.” | Give each record one purpose and link them. |
| “The checklist is checked, so it is done.” | Verify the underlying evidence and project acceptance rules. |
| “The next window can infer the constraints.” | Persist constraints, evidence, rejected options, and the next action in the project source. |
| “The request looks clear enough — start coding immediately.” | Run the Restate Gate first unless the prompt already gives complete, machine-verifiable acceptance criteria. |
| “The local unit test passed, so auto-trigger `rw-close`.” | Auto-close only when every acceptance criterion has fresh Exit 0 evidence and zero unresolved assumptions remain. |
