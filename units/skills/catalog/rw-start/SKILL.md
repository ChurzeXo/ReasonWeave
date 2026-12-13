---
name: rw-start
description: Start a ReasonWeave work window from a user request. Read the project state, identify whether this is a continuation, feature discussion, or task, establish one verifiable goal, and route the work through the project's existing records.
---

# ReasonWeave Window Start

## Consumer compatibility

Run reasonweave_consumer_inspect with explicit cwd and session_id or lab consumer inspect --json on the selected project. Require engine=consumer. Compare enforcement.requiredGates with delivery.requiredGates. Treat hints as unverified and retain failing script results. Check tools/list metadata separately from Host discovery. For configured consumers use reasonweave_consumer_verify or rw consumer verify --json. Reuse only explicitly reviewed source files, never execution or merge authority. Record runtime paths, pin conflicts, policy, carrier state, worktree, unverified hooks and CI separately. On mismatch use isolated per-project prefixes and Playbook 30. Preserve existing work, never auto-install, relink or repair. Report unknown results explicitly. A matching stub or delivery status alone cannot certify compatibility.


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

## 按交付物验收

先确认用户要求交付什么，保留验收条件的“全部满足”或“任选其一”关系。不得为宣告完成而改写目标、追加备选结果或事后缩小范围。

- 讨论交付回答、取舍和建议。调查、可行性评估或审计在检查充分且证据可复核时，即使结论是不可行或 NO-GO，报告也可判为已完成。区分对象未通过与检查未执行，说明尚未验证的部分。工具故障本身不能证明对象失败。
- 开发须交付实现并通过相关测试和门禁。发布与真实验收须有相应环境的直接证据。局部测试通过不得推断整体通过。
- 例如，若明确允许交付缺口报告或实测证据，已证实的完整缺口报告可满足该目标。若要求实际安装验收，缺候选制品或独立账户且无其他可推进工作时，判为等待条件，说明安装后检查未执行。

## 任务进度与窗口去留

依据既有任务记录更新证据。以下状态用于判断，不新增 Baton 状态，不要求固定尾注或图标。普通问题直接回答，有实质进展时简报，结束时说明结果、证据和必要的下一步。

- **已完成**：约定的交付物已有本次可复核的充分证据。结束当前目标，不自动开始新目标。
- **阶段完成**：仅用于事先约定的阶段，说明整体目标尚余什么。阶段成果可与整体进度同时报告。
- **进行中**：仍有安全且已授权的工作就继续执行，不得停止在计划或局部依赖上。
- **等待条件**：剩余工作仅依赖用户决策、审批或外部资源，说明最小所需输入和恢复步骤。可自行检查的 CI 等任务继续跟进。
- **执行受阻**：存在实质故障且已排查合理替代路径，记录失败证据、尝试、影响和解除条件。项目硬门禁要求停止时立即遵守，不尝试绕过。

等待或受阻时默认保留本窗。仅当上下文容量不足或确需交接等窗口原因存在时，说明换窗能解决什么，得到确认再执行 `rw-close`。用户已明确要求暂停存档或交接时直接按协议办理。仅在跨窗续办时输出接力提示，不承诺未经验证的自动唤醒。

仅当整体目标已完成、证据已记录、无影响验收的未决问题、范围和提交状态符合项目要求，且所有必需工程门禁都有本次 Exit 0 证据时，主动加载并执行 `rw-close`，无需另行确认。任一条件不满足时严禁自动触发 `rw-close`。用宿主支持的技能入口，实际存档成功后才可声称已存档。收尾失败单独报告，不改变已有验收事实。

## Anti-Rationalization

| Temptation | Required action |
|---|---|
| “The last window probably finished this.” | Read the project projection and verify the repository and task source. |
| “A quick experiment is enough.” | Compare it against all acceptance criteria and required evidence. |
| “Create ADR, Backlog, and goal with the same text.” | Give each record one purpose and link them. |
| “The checklist is checked, so it is done.” | Verify the underlying evidence and project acceptance rules. |
| “The next window can infer the constraints.” | Persist constraints, evidence, rejected options, and the next action in the project source. |
| “The request looks clear enough — start coding immediately.” | Run the Restate Gate first unless the prompt already gives complete, machine-verifiable acceptance criteria. |
| “The local unit test passed, so auto-trigger `rw-close`.” | Check the full deliverable and all applicable gates before automatic closure. |

## Delivery policy
When .reasonweave/delivery.json exists, inspect the primary policy, git worktree list --porcelain and scope show before writing. Match task, owner, common Git directory, base and branch against Baton. A path match alone grants no ownership. Fetch the verified origin base, compare ls-remote, check existing PRs across all states and coordinate shared contracts. Use baton-worktree allocate ID --owner LANE --scope GLOB --base origin/BASE --json only after authorization. Follow Playbook §29 for interrupted registration and external checkouts.
