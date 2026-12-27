# ReasonWeave Window Start — Extended Protocols

Load this reference only when the current window involves consumer compatibility verification, open-ended optimization goals, decision recording, or `.reasonweave/delivery.json` worktree governance.

## Consumer Compatibility

Run `reasonweave_consumer_inspect` with explicit `cwd` and `session_id` (or `lab consumer inspect --json`) on the selected project. Require `engine=consumer`. Compare `enforcement.requiredGates` with `delivery.requiredGates`. Treat hints as unverified and retain failing script results. Check `tools/list` metadata separately from Host discovery. For configured consumers use `reasonweave_consumer_verify` or `rw consumer verify --json`. Reuse only explicitly reviewed source files, never execution or merge authority. Record runtime paths, pin conflicts, policy, carrier state, worktree, unverified hooks and CI separately. On mismatch use isolated per-project prefixes and Playbook §30. Preserve existing work; never auto-install, relink or repair. Report unknown results explicitly. A matching stub or delivery status alone cannot certify compatibility.

## High-Ambition Goals Without Scope Creep

Use this when the request is about optimization, simplification, or broad quality improvement, or when the user is still finding words for the problem. Do not add this ceremony to routine, already-clear tasks.

1. If useful, explain the relevant domain terms and offer a plain-language restatement using them. Ask one high-value question at a time only when the answer could change scope, trade-offs, or acceptance; do not turn clarification into an interview by default.
2. Separate **required acceptance criteria** from an optional **stretch goal**. A stretch goal may be deliberately ambitious, but make it falsifiable: name the baseline, representative workload, metric, target, and measurement method when the request concerns performance. Keep behavior, compatibility, security, and user-stated scope as guardrails. If the target would expand scope, get alignment before including it.
3. Optimize for the smallest robust change: minimize new mechanisms and concepts while preserving required behavior, readability, and maintainability. Do not treat line count or a dramatic percentage reduction as success by itself.
4. Treat broad claims as hypotheses to investigate. Gather empirical evidence for measurable improvements; inspect and try to falsify invariants in the changed surface. State what remains unverified instead of claiming universal proof. Turn a fixed bug into a regression test when its invariant can be captured; use property-based tests only when the behavior supports a meaningful generated property.

## Turn Discussion Into Records

When discussion reaches a decision or an actionable outcome:

- Record an architectural or durable technical decision in the project's ADR system (Proposed until accepted).
- Put deferred, undecided, or out-of-scope work in the project's Backlog under its capture rules.
- Keep the current window's goal in the active project issue, Baton ticket, or change proposal when the project has one; otherwise use the user request and declared goal. Persist a continuation only when work must cross a window, using the project's existing continuation mechanism; never create a parallel goal/checkpoint file.
- Link these records instead of copying their full contents. Do not put active in-scope work into Backlog merely to create another record.

## Delivery Policy (`.reasonweave/delivery.json`)

When `.reasonweave/delivery.json` exists, inspect the primary policy, `git worktree list --porcelain` and `scope show` before writing. Match task, owner, common Git directory, base and branch against Baton. A path match alone grants no ownership. Fetch the verified origin base, compare `ls-remote`, check existing PRs across all states and coordinate shared contracts. Use `baton-worktree allocate ID --owner LANE --scope GLOB --base origin/BASE --json` only after authorization. Follow Playbook §29 for interrupted registration and external checkouts.
