---
name: rw-audit-matrix
description: Decomposes a change into orthogonal blind audit dimensions and creates an independent Baton ticket for each dimension. Use when a user requests multi-dimensional or parallel blind audit across separate windows.
---

# ReasonWeave Multi-Dimensional Audit

## Consumer compatibility

Run reasonweave_consumer_inspect with explicit cwd and session_id or lab consumer inspect --json on the selected project. Require engine=consumer. Compare enforcement.requiredGates with delivery.requiredGates. Treat hints as unverified and retain failing script results. Check tools/list metadata separately from Host discovery. For configured consumers use reasonweave_consumer_verify or rw consumer verify --json. Reuse only explicitly reviewed source files, never execution or merge authority. Record runtime paths, pin conflicts, policy, carrier state, worktree, unverified hooks and CI separately. On mismatch use isolated per-project prefixes and Playbook 30. Preserve existing work, never auto-install, relink or repair. Report unknown results explicitly. A matching stub or delivery status alone cannot certify compatibility.


## Iron Law

**DERIVE ORTHOGONAL DIMENSIONS FROM THIS PROJECT AND THIS DIFF; DISPATCH ONE INDEPENDENT TICKET PER DIMENSION TO SEPARATE NEW AUDIT WINDOWS — NEVER AUDIT INLINE, AND REQUIRE EMPIRICAL PROOF.**

## Purpose & Window Boundary

- `rw-audit-matrix` is a **multi-ticket dispatcher workflow** for the executing/coordinating Agent to autonomously analyze the change, open **one independent Baton audit ticket per orthogonal dimension**, and route each ticket to its **own separate new audit window**.
- Never perform multi-dimensional audit inline in the origin window, and never collapse distinct requested dimensions into a single ticket.

## Invocation

Use the host's native Skill invocation. In Codex, invoke `$rw-audit-matrix` or select it through `/skills`. Use `/rw-audit-matrix` only if the host explicitly supports named slash Skills. Skill installation does not guarantee a host command alias.

## Workflow

1. Confirm repository root, coordinator role, own session ID, workspace state, and current Baton bindings. If an inbound audit ticket is active, stop dispatch and perform that ticket instead.
2. Read project instructions and relevant ADRs. Inspect the actual diff, dependency topology, risk surface, and project-defined validation commands. Do not hardcode a language-to-command matrix.
3. Autonomously propose a small set of orthogonal dimensions from the observed change, classified into two tiers:
   - **Blocker dimensions (govern GO / NO-GO):** e.g. contract compatibility, security/isolation, wiring/architecture, platform behavior, failure handling, regression, and **implicit invariants & adversarial counterexample falsification** (actively trying to break hidden assumptions in an isolated sandbox).
   - **Optional Advisory high-leverage dimensions (default non-blocking):** e.g. order-of-magnitude performance bottlenecks (10x/100x hot-path blockers) or complexity/code-reduction review (removable glue/over-abstraction). Dispatch these only for major refactors or when explicitly requested; findings default to Advisory notes / Backlog rather than blocking an otherwise compliant change unless explicitly promoted to Blocker criteria.
4. For each selected dimension, state its tier (`Blocker` or `Advisory`), boundary, unique acceptance criteria, relevant evidence, and validation commands. Every ticket must require **empirical proof (`prove empirically`)** for both **GO** (executed commands, Exit 0 outputs, data) and **NO-GO** (minimal reproduction or failing counterexample), plus explicit labeling of any **unverified gaps**. Check that criteria neither overlap materially nor leave a significant changed surface unreviewed. Merge or omit dimensions that cannot be independently evaluated; never create a ticket just to fill a quota.
5. Create **one Baton audit ticket per selected dimension**, with a stable shared topic and a clear dimension `--tag`. Each ticket must contain only its own acceptance criteria plus the common context required to review safely. Dispatch each ticket blind (`--blind`) to a **separate new audit window** using the existing Baton protocol.
6. Keep prompts, receipts, and evidence paths separated by ticket (one code block per ticket). Use the supported async dispatch and aggregate wait mechanism (`baton forward <ids...> --blind --async` + `baton wait <ids...> --all`) only when available. Do not claim separate windows were created unless the host or user actually created/assigned them.
7. If required Baton permissions, reviewer windows, or host wakeup capabilities are missing, identify the exact blocked step and the condition needed. Do not silently collapse a requested multi-window audit into one ticket.
8. After receipts arrive, inspect each ticket and its empirical evidence independently. Report a dimension-by-dimension result (separating Blocker verdicts from Advisory follow-ups) and leave acceptance/closure to the authorized role and gate.

## Anti-Rationalization

| Temptation | Required action |
|---|---|
| “I can just review all dimensions myself in this same window.” | Never audit inline; open one Baton ticket per dimension and dispatch each to a separate new audit window. |
| “Use the same fixed audit list in every repository.” | Autonomously derive the dimensions and physical checks from project instructions, topology, and diff. |
| “A single matrix ticket is equivalent to separate reviewers.” | Create one ticket per independent dimension and route them to separate windows. |
| “Three dimensions sounds thorough, so make three tickets.” | Create only dimensions with distinct boundaries and verifiable acceptance criteria. |
| “The auditor says the diff looks fine / probably has a bug.” | Require empirical proof for both GO and NO-GO, with unverified gaps explicitly separated. |
| “Block merge over an Advisory simplification or speedup idea.” | Keep Blocker and Advisory tiers distinct; route Advisory insights to Backlog unless explicitly promoted. |
| “The async command probably created listeners.” | Verify actual host support; otherwise disclose listen-only behavior. |
