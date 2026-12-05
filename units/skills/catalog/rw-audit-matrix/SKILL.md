---
name: rw-audit-matrix
description: Decomposes a change into orthogonal blind audit dimensions and creates an independent Baton ticket for each dimension. Use when a user requests multi-dimensional or parallel blind audit across separate windows.
---

# ReasonWeave Multi-Dimensional Audit

## Iron Law

**DERIVE DIMENSIONS FROM THIS PROJECT AND THIS DIFF; ONE INDEPENDENT DIMENSION PER TICKET AND AUDIT WINDOW.**

## Invocation

Use the host's native Skill invocation. In Codex, invoke `$rw-audit-matrix` or select it through `/skills`. Use `/rw-audit-matrix` only if the host explicitly supports named slash Skills. Skill installation does not guarantee a host command alias.

## Workflow

1. Confirm repository root, coordinator role, own session ID, workspace state, and current Baton bindings. If an inbound audit ticket is active, stop dispatch and perform that ticket instead.
2. Read project instructions and relevant ADRs. Inspect the actual diff, dependency topology, risk surface, and project-defined validation commands. Do not hardcode a language-to-command matrix.
3. Propose a small set of orthogonal dimensions from the observed change. Possible concerns include contract compatibility, security, wiring/architecture, platform behavior, failure handling, and regression, but use only dimensions supported by this project and diff.
4. For each dimension, state its boundary, unique acceptance criteria, relevant evidence, and validation commands. Check that criteria neither overlap materially nor leave a significant changed surface unreviewed. Merge or omit dimensions that cannot be independently evaluated; never create a ticket just to fill a quota.
5. Create one Baton audit ticket per selected dimension, with a stable shared topic and a clear dimension tag. Each ticket must contain only its own acceptance criteria plus the common context required to review safely. Dispatch each ticket blind to a separate independent audit window using the existing Baton protocol.
6. Keep prompts, receipts, and evidence paths separated by ticket. Use the supported async dispatch and aggregate wait mechanism only when available. Do not claim separate windows were created unless the host or user actually created/assigned them.
7. If required Baton permissions, reviewer windows, or host wakeup capabilities are missing, identify the exact blocked step and the condition needed. Do not silently collapse a requested multi-window audit into one ticket.
8. After receipts arrive, inspect each ticket and evidence independently. Report a dimension-by-dimension result and leave acceptance/closure to the authorized role and gate.

## Anti-Rationalization

| Temptation | Required action |
|---|---|
| “Use the same fixed audit list in every repository.” | Derive the dimensions and physical checks from project instructions, topology, and diff. |
| “A single matrix ticket is equivalent to separate reviewers.” | Create one ticket per independent dimension and route them to separate windows. |
| “Three dimensions sounds thorough, so make three tickets.” | Create only dimensions with distinct boundaries and verifiable acceptance criteria. |
| “The async command probably created listeners.” | Verify actual host support; otherwise disclose listen-only behavior. |
