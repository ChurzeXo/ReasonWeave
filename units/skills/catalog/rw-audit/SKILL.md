---
name: rw-audit
description: Coordinates one independent blind audit ticket using the repository's architecture, diff, acceptance criteria, and verification commands. Use when a user requests one audit window or a single audit ticket.
---

# ReasonWeave Single Audit

## Consumer compatibility

Run reasonweave_consumer_inspect with explicit cwd and session_id or lab consumer inspect --json on the selected project. Require engine=consumer. Compare enforcement.requiredGates with delivery.requiredGates. Treat hints as unverified and retain failing script results. Check tools/list metadata separately from Host discovery. For configured consumers use reasonweave_consumer_verify or rw consumer verify --json. Reuse only explicitly reviewed source files, never execution or merge authority. Record runtime paths, pin conflicts, policy, carrier state, worktree, unverified hooks and CI separately. On mismatch use isolated per-project prefixes and Playbook 30. Preserve existing work, never auto-install, relink or repair. Report unknown results explicitly. A matching stub or delivery status alone cannot certify compatibility.


## Iron Law

**DISPATCH ONE BLIND AUDIT TICKET TO ONE SEPARATE NEW AUDIT WINDOW — NEVER AUDIT IN THE ORIGIN WINDOW, AND REQUIRE EMPIRICAL PROOF FOR BOTH GO AND NO-GO.**

## Purpose & Window Boundary

- `rw-audit` is a **dispatcher workflow** for the executing/coordinating Agent to open **one** Baton audit ticket and route it to **one separate, fresh audit window**. Do **not** perform the audit inline in the current implementation window.
- If the executing Agent inspects the diff and determines that multiple orthogonal risk surfaces require independent scrutiny, switch to `rw-audit-matrix` and open one ticket per dimension for separate audit windows instead of cramming them into one ticket.

## Invocation

Use the host's native Skill invocation. In Codex, invoke `$rw-audit` or select it through `/skills`. Use `/rw-audit` only if the host explicitly supports named slash Skills. Skill installation does not guarantee a host command alias.

## Workflow

1. Confirm the current repository, role, session, workspace state, and any inbound Baton ticket. An inbound auditor must stay in the auditor role and must not dispatch new work.
2. Inspect project instructions, relevant ADRs, the actual change set, and the repository's own test/lint/build entry points. Do not guess commands from the language alone. Decide autonomously whether one aggregated audit ticket is sufficient or if orthogonal risk surfaces warrant `rw-audit-matrix`.
3. Create one audit scope and one Baton ticket (`to_lane: audit`). Write concrete, project-grounded acceptance criteria that cover only the requested scope and explicitly require:
   - **Empirical proof (`prove empirically`):** both **GO** (executed commands, Exit 0 outputs, observed metrics) and **NO-GO** (minimal reproducible command, real stack trace, or failing counterexample) must be backed by fresh execution evidence — never eye-balled diff opinions. Unverifiable surfaces must be explicitly labeled as **unverified gaps**.
   - **Adversarial falsification:** instruct the independent auditor to identify implicit invariants touched by the diff and actively try to break them in an isolated sandbox (dirty tree, boundary inputs, concurrency, failure interruption, path/permission edge cases).
   - **Scope discipline (no builder-delusion creep):** do not treat speculative "rewrite/delete half the codebase" or "100x speedup" ideas as default NO-GO blockers unless explicitly part of the ticket's acceptance criteria; route such ideas to Advisory notes / Backlog.
4. Dispatch the ticket blind (`--blind`) to **one separate new audit window** using existing session-affinity rules. Include the exact evidence sources and required commands, while keeping the auditor free to report unexpected empirical risks.
5. Follow the host's real completion/listening capability. If automatic wakeup is not verified, state that the handoff is listen-only and requires the user to resume the coordinator.
6. On return, independently inspect the delivered receipt and evidence; do not treat the auditor's claim as proof. Accept/reject only through the project's authorized gate.

## Anti-Rationalization

| Temptation | Required action |
|---|---|
| “I can just audit my own diff right here in this window.” | Never audit in the origin window; open a Baton audit ticket and dispatch it to a separate new window. |
| “One ticket is faster even though the diff has orthogonal risk surfaces.” | Autonomously evaluate the diff; use `rw-audit-matrix` to open one ticket per independent dimension for separate windows. |
| “The code looks right / might have a race condition.” | Require empirical proof for both GO and NO-GO, and explicitly label any unverified gap. |
| “Reject this small fix because we could delete half the module.” | Separate empirical Blocker defects from Advisory refactoring ideas; route Advisory items to Backlog. |
| “The skill name creates `/rw-audit` everywhere.” | Check host support and state the actual invocation path. |
| “I can close the review myself.” | Respect Baton identity, nonce, and human confirmation gates. |
