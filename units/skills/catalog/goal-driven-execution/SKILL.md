---
name: goal-driven-execution
description: Use for multi-step goals whose next action depends on evidence, including investigations, migrations, long-running fixes, and work that may cross context windows. Keep one verifiable outcome in focus, persist progress in the project's existing task source, and continue until verified complete or explicitly blocked.
---

# Goal-Driven Execution

## Iron Law

**ONE WINDOW, ONE VERIFIABLE GOAL; KEEP MOVING UNTIL EVIDENCE SHOWS COMPLETE OR A REAL BLOCKER REQUIRES HUMAN INPUT.**

## Before work

1. Read the project's instructions and identify its authoritative task record, constraints, and verification commands.
2. State one outcome and concrete completion criteria. Include allowed scope, safety boundaries, required evidence, iteration policy, and conditions that require a human or external system.
3. Reuse the project's existing issue, Baton ticket, or task record. Do not create a parallel goal file or duplicate status database.
4. If the project uses ReasonWeave Baton, inspect the current ticket and status first. Use `baton progress` / MCP `baton_progress` for meaningful progress entries. Progress writes are append-only and do not close or otherwise advance the Baton lifecycle.

## Work loop

After each meaningful experiment, implementation, test, or review:

1. Compare the new evidence with each completion criterion. A local pass is a milestone, not overall completion.
2. Record the actual outcome, evidence path, rejected approach and reason, and the next best action in the existing project task record. Do not record speculation as a result.
3. Continue with the action most likely to reduce the remaining gap. Incorporate review findings, fix them, and rerun the affected verification.
4. Recheck constraints before any action that touches protected data, production systems, credentials, hardware, or another repository.

For Baton, record `in_progress` while work advances and `blocked` only when progress depends on a missing human decision, permission, external condition, or unavailable evidence. The ticket's lifecycle remains authoritative: `delivered` awaits acceptance; only the existing acceptance flow marks it complete.

## Anti-loop and scope control

- Track whether each attempt changed the evidence or reduced a completion gap. Do not repeat an experiment without a changed hypothesis or input.
- After three consecutive attempts that do not reduce the core blocker, stop local trial-and-error. Reassess the root cause, assumptions, and architecture; choose a materially different route or report the exact blocker and unlock condition.
- If a new request or adjacent issue would create a second outcome, capture it in the project's existing backlog and keep this goal's boundary.
- Never treat a checklist mark, tool success, proxy test, or agent self-report as proof of a real-world outcome it did not measure.

## Complete, blocked, and handoff

- **Complete:** every required criterion has fresh, relevant evidence; independent review is resolved where required; the project task source records the verdict. Then stop this goal instead of silently starting another.
- **Blocked:** record the unmet criterion, evidence gathered, attempted paths, why each failed, the specific human/external condition needed, and the safe next action. Finish independent work that does not depend on the blocker first.
- **Context handoff:** if the same goal must cross windows, update its existing task/continuation record with a concise summary and evidence references, use the project's anchor procedure, and let the next window verify the actual repository and evidence before acting.
- Do not claim automatic wakeup or continuation unless the current host provides and has verified that capability. A persisted goal or handoff does not grant permission for a human-only action.

## Anti-Rationalization (Red Flags)

| Temptation | Required response |
|---|---|
| “This test passed, so the task is done.” | Check every completion criterion and the evidence each requires. |
| “One more similar experiment may work.” | After three stagnant attempts, change the hypothesis or stop with a precise blocker. |
| “The next window can infer what I meant.” | Persist the goal, constraints, failed paths, evidence, and next action in the project SSOT. |
| “The tool accepted the receipt, so the real system passed.” | State only what the evidence physically demonstrates. |
| “I can make progress by touching the protected system.” | Stop before the action and request the required human operation or authorization. |

