---
name: rw-close
description: Close a ReasonWeave work window cleanly. Verify clean working tree and fresh Exit 0 evidence, persist the branch-bound continuation ticket with anchor_commit, breakpoint summary, locked constraints, and append-only progress, then emit a copyable /rw-start relay prompt.
---

# ReasonWeave Window Close

## The Iron Law

**VERIFY CLEAN STATE, ANCHOR THE BRANCH CONTINUATION, AND STOP THE WINDOW.**

Invoke this skill with the host's supported skill syntax (`$rw-close` / `/skills` in Codex; `/rw-close` in clients that explicitly support named slash-invoked skills; or load `rw-close` via `reasonweave_skills_get`). Never claim a window is cleanly handed off while the working tree is dirty or acceptance verification has not run with Exit 0.

## Fixed Close Protocol (3 Steps)

### Step 1: Verify Clean Tree & Fresh Acceptance Evidence
1. Run the target's required verification / gate commands and confirm **Exit 0** (or explicitly classify the window as `blocked` with exact failed command / missing external condition).
2. Check `git status --porcelain`:
   - If the target is **complete** and ready for clean handoff: commit atomically on the current branch (`<type>(<unit>): <description>`) and confirm `git status --porcelain` is empty. **Never declare a clean handoff on a dirty working tree.**
   - If the target is **blocked** before commit: do not fabricate a clean commit; explicitly state the dirty/uncommitted state and exact blocker in the continuation progress record and relay prompt.
3. Capture the current repository absolute path (`cwd`), current branch (`git rev-parse --abbrev-ref HEAD`), and `HEAD` commit hash (`git rev-parse HEAD`).

### Step 2: Persist Branch-Bound `continuation` SSOT (No Parallel Checkpoint DB)
Reuse the project's existing Baton `continuation` ticket (strictly bound to the current branch) — never create a parallel Goal database or standalone checkpoint file:
1. Locate an existing open `continuation` ticket bound to the current branch (`branch: <current_branch>`) for this lane; if none exists, create one:
   ```bash
   baton new <lane> continuation "<主目标标题>" --as <lane>
   ```
2. Stamp the branch and the business-code `HEAD` anchor into frontmatter:
   ```bash
   baton anchor <continuation-id> --commit HEAD --repo <cwd>
   ```
   (`baton anchor` writes both `anchor_commit` and `branch` into frontmatter without mutating ticket lifecycle status.)
3. Update the `continuation` ticket body (keep concise):
   - **`## 断点摘要`** (≤ 3 non-empty lines): what was completed + fresh verification evidence + exact next step.
   - **`## 已锁定约束`** (≤ 3 non-empty lines): human-approved scope boundaries / anti-pitfall rules so the next window sees them on screen 1 via `locked_constraints`.
4. Append one structured progress entry (`in_progress` if continuing in next window, or `blocked` if awaiting human/external unlock) via MCP `baton_progress` or CLI:
   ```bash
   baton progress <continuation-id> --as <lane> --state in_progress|blocked \
     --summary "<本窗口结论与验证摘要>" \
     --next "<下一窗口唯一目标>" \
     --evidence-paths "<证据或测试日志路径>"
   ```
5. If `.handoffs/` is tracked by Git, commit the updated continuation file separately after anchoring and progress updates, then confirm `git status --porcelain` is empty. Do not run `baton anchor` again after that ticket commit: the anchor must remain the business-code commit, and the ticket commit follows it.
6. Put any out-of-scope discoveries into `lab backlog add` instead of expanding the current window.

### Step 3: Emit Minimal `/rw-start` Relay Prompt & Stop
Output a single copyable code block for the next window, then explicitly stop:

```text
/rw-start 请在 <cwd>（分支 <branch>）续办 continuation <continuation-id>：
- 下一目标：<一句话可验收目标>
- 请先调用 reasonweave_session_brief(cwd="<cwd>", lane="<lane>") 核验 anchor、断点摘要与已锁定约束，再开工。
```

*(In Codex or hosts without slash commands, replace `/rw-start` with `$rw-start`.)*

End your reply with the exact closing sentence:
> 本窗口已存档，请关闭并新开窗口。

Do **not** start the next goal in this same window.

## Anti-Rationalization

| Temptation | Truth | Required Action |
|---|---|---|
| “改完顺手把下一个目标也在本窗口做了吧” | 叠上下文会放大漂移与返工半径 | 先执行 `/rw-close` 存档，留给新窗口 |
| “工作树还有两行未提交，先写个交接再说” | 脏工作区无法形成确定性 `anchor_commit` | 先完成原子提交（或显式按 `blocked` 标注脏树） |
| “约束在上面对话里讲过了，不用写进工单” | 新窗口看不到本窗历史，会反复踩同一个坑 | 写入 `## 已锁定约束`（≤3 行）供第一屏投影 |
| “我另外建一个 `NEXT_SESSION.md` 方便看” | 制造第二事实源，必然腐烂漂移 | 只写既有 `continuation` 工单 + `baton anchor` |
| “不用跑 `baton anchor`，新窗口看 git log 就行” | 无 anchor 仅能看有限预览，无法核验完整增量 | 必须 `baton anchor <id> --commit HEAD` 落印 |
