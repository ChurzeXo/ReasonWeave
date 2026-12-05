---
name: rw-audit
description: Coordinates one independent blind audit ticket using the repository's architecture, diff, acceptance criteria, and verification commands. Use when a user requests one audit window or a single audit ticket.
---

# ReasonWeave Single Audit

## Iron Law

**ONE AUDIT TICKET, ONE INDEPENDENT AUDIT WINDOW, PROJECT-GROUNDED ACCEPTANCE CRITERIA.**

## Invocation

Use the host's native Skill invocation. In Codex, invoke `$rw-audit` or select it through `/skills`. Use `/rw-audit` only if the host explicitly supports named slash Skills. Skill installation does not guarantee a host command alias.

## Workflow

1. Confirm the current repository, role, session, workspace state, and any inbound Baton ticket. An inbound auditor must stay in the auditor role and must not dispatch new work.
2. Inspect project instructions, relevant ADRs, the actual change set, and the repository's own test/lint/build entry points. Do not guess commands from the language alone.
3. Create one audit scope and one Baton ticket. Write concrete acceptance criteria that cover only the requested scope. Apply blind dispatch and existing session-affinity rules.
4. Assign the ticket to one independent audit window. Include the exact evidence sources and required commands, while keeping the auditor free to report unexpected risks.
5. Follow the host's real completion/listening capability. If automatic wakeup is not verified, state that the handoff is listen-only and requires the user to resume the coordinator.
6. On return, independently inspect the delivered receipt and evidence; do not treat the auditor's claim as proof. Accept/reject only through the project's authorized gate.

## Anti-Rationalization

| Temptation | Required action |
|---|---|
| “One ticket is faster even though the user asked for separate dimensions.” | Use `rw-audit-matrix` for independently assigned dimensions. |
| “The implementation says tests passed.” | Run the acceptance commands from the audit scope and inspect their actual results. |
| “The skill name creates `/rw-audit` everywhere.” | Check host support and state the actual invocation path. |
| “I can close the review myself.” | Respect Baton identity, nonce, and human confirmation gates. |
