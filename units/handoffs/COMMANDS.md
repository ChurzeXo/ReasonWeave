# Agent Baton CLI Command Manual

> Complete command-line manual and lifecycle reference for `agent-baton` (`baton`).
> Backward-compatible alias: `handoff <command>`.

---

## 1. Lifecycle Overview

The Baton lifecycle strictly advances through deterministic states (including explicit `cancelled` and `archived` terminal states):

```
[draft] ──(baton forward)──> [forwarded] ──(baton receipt)──> [received] ──(baton deliver)──> [delivered] ──(baton accept)──> [closed]
   │                              │                                                                  │                            │
   └──(baton cancel)──────────────┴──(0-token wait)──────────────────────────────────────────────────┴──(baton reject)──> [forwarded]
                                  │                                                                                               │
                                  └──(baton cancel)──> [cancelled] ──(baton archive)─────────────────────────────────────────> [archived]
```
*(Tip: `baton receipt <id> --deliver` advances directly from `forwarded` to `delivered` in a single step).*

---

## 2. Core CLI Commands

### `baton init`
Initialize a Baton Hub.
```bash
# Intra-repo mode (inside an existing project; creates .handoffs/ and .handoff-hub.json)
baton init [--lanes <lane1,lane2>] [--root <dir>]

# Cross-repo mode (creates a standalone neutral coordination hub)
baton init --cross [--targets <target1,target2>] [--root <dir>]
```

### `baton status`
Inspect the central coordination state and discover pending tasks.
```bash
# Global overview of all pending/received tickets
baton status

# Focus view: only display active tickets within the last 7 days / 24 hours
baton status --active

# Display all tickets without collapsing dormant historical items
baton status --all

# Filter pending tasks assigned specifically to your lane or repository
baton status --for <lane|target>

# Render real-time multi-agent topology flowchart (Mermaid)
baton status --mermaid

# Machine-readable JSON output for automated agent loops
baton status --json
```

### `baton new`
Create a new structured handoff ticket.
```bash
# Syntax: baton new <target|lane> <type> "<title>" [--profile readonly|full] [--workspace same|worktree|separate]
baton new audit task "Refactor User Authentication"
baton new api feature "Implement Rate Limiting Middleware"

# Read-only exploration profile (ADR-0012 §2.6 / ADR-0009 anti-fake wiring)
# Enforces production code write-protection: executor cannot modify production files
baton new audit task "Security Architecture Review" --profile readonly
```
*Types supported*: `task`, `bug`, `feature`, `question`, `continuation`.
*Profiles supported*: `full` (default), `readonly` (strictly forbids production code mutations in receipts).

### `baton progress`
Append a structured progress entry to an open intra-repo ticket without changing its lifecycle state.
```bash
baton progress <id> --as impl --state in_progress \
  --summary "Measured one acceptance criterion" \
  --next "Run independent verification" \
  --evidence-paths "artifacts/test.log" \
  --rejected "Do not use local mock as service proof" --json
```
Use `--state blocked` only when a human or external condition is required. Evidence paths must already exist inside the project repository; only the assigned receiver lane can write; terminal and delivered tickets reject updates. The append-only log does not replace the Baton lifecycle or acceptance verdict.

### `baton forward`
Mark ticket(s) as forwarded to the receiving lane, optionally stripping cognitive biases, dispatching concurrently, or sleeping until receipt(s) arrive.
```bash
# Transfer ticket with double-blind cognitive sanitization & background sleep
baton forward <id> --blind --wait

# Batch forward multiple tickets and wait for all in aggregate
baton forward <id1> <id2> --wait

# Non-blocking concurrent dispatch (suppresses wait warnings, suggests baton wait <id1> <id2> ...)
baton forward <id> --async

# Options:
#   --async    Non-blocking concurrent dispatch mode without warning
#   --daemon   Detach daemon process instantly (<0.1s) using Node.js unref()
#   --blind    Physically sanitize <thinking> tags and subjective excuses
#   --wait     Sleep at 0-Token until delivery lands, waking automatically after settle window
#   --timeout  Timeout duration (e.g. 60m, 2h; default: 60m)
#   --settle   Settle window buffer before waking (default: 10s)
```

### `baton wait`
Standalone 0-Token event-driven watcher & lightweight pub/sub aggregator (powered by OS `fs.watch`).
```bash
# Single handoff wait
baton wait <id> [--timeout 60m] [--settle 10s] [--daemon] [--json]

# Multi-handoff lightweight pub/sub aggregation (Join mode, waits for all to be ready)
baton wait <id1> <id2> [--all] [--timeout 60m] [--settle 10s] [--json]

# Multi-handoff race mode (wakes upon the first ready handoff)
baton wait <id1> <id2> --any [--timeout 60m] [--settle 10s] [--json]

# Safe incremental wait when a blocked/needs_change/rejected receipt already exists in the current round
baton wait <id1> [id2 ...] [--all|--any] --after-current [--timeout 60m] [--json]
```
*Notes*:
- Exits with code `0` when the wait condition is satisfied (either formal delivery `delivered`/`closed`, or blocked/needs_change/rejected/terminated wakeup) and the settle buffer has elapsed. Check stdout or `--json` (`outcome`, `all_delivered`, `has_blocked`, `has_needs_change`) to distinguish formal delivery from blocked/needs-change wakeups.
- **Pre-existing blocked receipt**: If a current-round blocked/unaccepted receipt (`status=received, needs_change=true` / `INCOMPLETE` / `BLOCKED` / `NO-GO`) already exists when `baton wait` starts, `baton wait` exits `0` immediately (reporting `受阻回执已到达，工单未正式交付`) without deleting or overwriting that receipt. Pass `--after-current` to preserve the existing receipt and wait safely for subsequent current-round updates (e.g. an updated receipt or formal `baton deliver`).
- **4-Stage Host Boundary (Codex / Tier-2 Shell Hosts)**:
  1. **MCP dispatch** (`baton_forward`): updates ticket state via MCP RPC.
  2. **CLI watcher** (`baton wait`): watches `.handoffs/` filesystem events and exits `0` upon receipt/delivery/rejection.
  3. **Host event notification**: Tier-1 hosts (e.g. Antigravity `run_command` with `WaitMsBeforeAsync`) inject a task-completion event into the Agent loop; Tier-2 shell hosts (e.g. Codex `exec_command`, Claude Code, CodeBuddy, Cursor) do **not** guarantee autonomous Agent resume when a background shell session exits.
  4. **Agent resume** (`baton status --current`): on Tier-2 hosts, human wakeup may be required after the watcher exits; upon resume, the Agent runs `baton status --current` first.
- Exits with `124` on timeout (`outcome: "timeout"` in `--json`), `1`/`2`/`3` on error/invalid args/host restriction (`outcome: "error"` in `--json`).

### `baton prompt`
Generate the standard, copy-pasteable baton pass prompt for manual cross-session/window relay.
```bash
baton prompt <id>
```

### `baton receipt`
Register an execution receipt and transition ticket to `received` (or directly to `delivered` with `--deliver`).
```bash
baton receipt <id> \
  [--deliver] \
  --evidence-paths "<file1,file2>" \
  --evidence-commits "<commit-sha>" \
  [--audit-nonce "<nonce>" | --auto-nonce] \
  [-n "<receipt-markdown-body>"]
```
*Guards*:
- `--evidence-paths`: Verified on disk via `fs.existsSync`.
- `--evidence-commits`: Verified in Git history via `git cat-file -e`.
- `--audit-nonce`: Mandatory when `to_lane=audit` to prevent self-signing.
- `--auto-nonce`: Automatically binds the ticket's active Audit Nonce (convenient for authorized intra-repo workflows).
- `--deliver`: Atomically executes final delivery (`delivered`), immediately notifying initiator.

### `baton deliver`
Explicitly finalize task completion and transition ticket from `received` to `delivered`.
```bash
baton deliver <id> [-n "<delivery note>"] [--auto-nonce]
```
*Guards*:
- Verifies receipt exists and passes all content/evidence gates.
- Anti-self-closing: Initiators are blocked from delivering on behalf of executors.
- `--auto-nonce`: Automatically binds the latest Audit Nonce into receipt before delivery.
- Stamps `delivered_at` timestamp and wakes up initiator's background probe for independent verification.

### `baton accept`
Accept the receipt, verify invariants, and formally close the handoff.
```bash
baton accept <id> -n "<acceptance summary>" [--legacy-exempt]
```
*Guards*:
- Requires ticket to be in `delivered` state (or historical ticket with `--legacy-exempt`).
- Hard-fails if executor has not explicitly marked final delivery.

### `baton reject`
Reject the receipt or audit findings due to failed tests or unmet criteria, returning the ticket to `forwarded` for remediation. Executable by the ticket initiator or by the auditor (`to_lane=audit`).
```bash
baton reject <id> -n "<rejection reason>" [--by <lane>]
```

### `baton cancel`
Explicitly cancel an obsolete, superseded, or abandoned ticket before completion (`draft`/`forwarded`/`received`/`delivered` → `cancelled`). Cleans watch/debt registries, releases session affinity locks across sessions, and safely auto-prunes clean `workspace: worktree` directories (preserving dirty worktrees/unmerged commits unless `--prune-worktree` is passed). Pass `--archive` to archive immediately in one step.
```bash
baton cancel <id> -n "<cancellation reason>" [--as <lane>] [--prune-worktree | --keep-worktree] [--archive]
```

### `baton archive`
Move terminal tickets (`closed` or `cancelled`) along with their receipts into `.handoffs/archive/YYYY-MM/` to keep the active board clean (and safely auto-prune any lingering clean worktree for the ticket family) while preserving read-only inspection via `baton show <id>`.
```bash
baton archive <id...> [-n "<note>"] [--prune-worktree | --keep-worktree] [--dry-run]
baton archive --older-than 7d [--status closed,cancelled] [--prune-worktree | --keep-worktree] [--dry-run]
```

### `baton nonce`
Inspect or rotate/reissue the one-time anti-spoofing challenge nonce for audit tickets (`to_lane=audit`).
```bash
baton nonce <id> [--reissue]
```

### `baton check`
Preflight and integrity validation gate. Ensures no corrupted receipts or unauthorized states.
```bash
baton check
```
*Convention*: Must exit with code `0` before committing work.

### `baton install`
Idempotently inject or refresh Agent instruction stubs into project directive files.
```bash
baton install [--project] [--global]
```
*Targets*: `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `README.md`.

### `baton link`
Self-healing command to ensure `baton`, `agent-baton`, and `handoff` shims exist in your user PATH (`~/.local/bin/`).
```bash
baton link [--remove]
baton link --check [--engine-only]
```
`--check` is the strict acceptance probe: `exit 0` only when a stub is present and its fingerprint matches, otherwise `exit 1`. `--engine-only` explicitly opts out of the stub check (version + shim only) for CLI-only consumers. `baton doctor` shares the probe but stays diagnostic (no stub → still `exit 0`, clearly marked as "stub check not executed").

### `baton throttle`
Run background execution tasks with a three-tier noise-filtering pipeline to protect agent and human attention.
```bash
baton throttle <id> [--quiet] [--timeout <ms>] -- <command>
```
*Tiers*:
- Green: Regular output stream quietly written to `.handoffs/logs/<id>.throttle.log`.
- Yellow: Warnings, rate limits and retries tracked with summary counters.
- Red: Fatal runtime crashes immediately breach the filter and alert the parent agent.
