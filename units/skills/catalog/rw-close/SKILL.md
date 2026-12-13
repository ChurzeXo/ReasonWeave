---
name: rw-close
description: Close a ReasonWeave work window cleanly. Verify clean working tree and fresh Exit 0 evidence, persist the branch-bound continuation ticket with anchor_commit, breakpoint summary, locked constraints, and append-only progress, then, only for cross-window continuation, emit a copyable /rw-start relay prompt.
---

# ReasonWeave Window Close

## Consumer compatibility

Run reasonweave_consumer_inspect with explicit cwd and session_id or lab consumer inspect --json on the selected project. Require engine=consumer. Compare enforcement.requiredGates with delivery.requiredGates. Treat hints as unverified and retain failing script results. Check tools/list metadata separately from Host discovery. For configured consumers use reasonweave_consumer_verify or rw consumer verify --json. Reuse only explicitly reviewed source files, never execution or merge authority. Record runtime paths, pin conflicts, policy, carrier state, worktree, unverified hooks and CI separately. On mismatch use isolated per-project prefixes and Playbook 30. Preserve existing work, never auto-install, relink or repair. Report unknown results explicitly. A matching stub or delivery status alone cannot certify compatibility.


## The Iron Law

**VERIFY CLEAN STATE, ANCHOR THE BRANCH CONTINUATION, AND STOP THE WINDOW.**

Invoke this skill with the host's supported skill syntax (`$rw-close` / `/skills` in Codex; `/rw-close` in clients that explicitly support named slash-invoked skills; or load `rw-close` via `reasonweave_skills_get`). Never claim a window is cleanly handed off while the working tree is dirty or a required engineering gate lacks fresh Exit 0 evidence.

按 `rw-start` 的自动收尾条件、用户明确的存档请求或已确认的交接执行。等待条件或受阻时默认保留本窗。按交付物核对证据，调查或审计对象的负面结果与必需工程门禁失败分开记录。必需门禁失败时停止提交、锚定和关窗，报告真实状态。

## Fixed Close Protocol (3 Steps)

### Step 1: Verify Clean Tree & Fresh Acceptance Evidence
1. 仅对必需工程门禁要求 **Exit 0**。根据命令契约区分表示 NO-GO 的非零退出和检查工具异常，后者不能证明审计完成。不得将实际发布或验收门禁降级为调查。
2. Check `git status --porcelain`:
   - 无变更时沿用 HEAD，不创建空提交。若既有业务锚点到 HEAD 仅含本单记录提交，核实分支、可达性与逐笔差异后保留原业务锚点，跳过下文的锚定命令。无法核实时停止交接。For verified in-scope changes ready for handoff: commit atomically on the current branch (`<type>(<unit>): <description>`) and confirm `git status --porcelain` is empty. **Never declare a clean handoff on a dirty working tree.**
   - If the target is **blocked** before commit: do not fabricate a clean commit; report the uncommitted state and missing condition. Stop before anchoring or claiming archival success.
3. Capture the current repository absolute path (`cwd`), current branch (`git rev-parse --abbrev-ref HEAD`), and `HEAD` commit hash (`git rev-parse HEAD`).

### Step 2: Persist Branch-Bound `continuation` SSOT (No Parallel Checkpoint DB)
目标完成且无需续办时，在原任务记录保留结果和证据，不新建续办单，不追加虚假的 `in_progress` 或 `blocked`。已有本任务的 continuation 仍按步骤 2、3、5 更新锚点和摘要，下一步写“无”，跳过步骤 4。没有该单则直接结束，不生成接力提示。

For unfinished work being archived, reuse the project's existing Baton `continuation` ticket (strictly bound to the current branch) — never create a parallel Goal database or standalone checkpoint file:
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
4. Append one structured progress entry (`in_progress` if continuing after a pause or in another window, or `blocked` if awaiting human/external unlock) via MCP `baton_progress` or CLI:
   ```bash
   baton progress <continuation-id> --as <lane> --state in_progress|blocked \
     --summary "<本窗口结论与验证摘要>" \
     --next "<下一窗口唯一目标>" \
     --evidence-paths "<证据或测试日志路径>"
   ```
5. If `.handoffs/` is tracked by Git, commit the updated continuation file separately after anchoring and progress updates, then confirm `git status --porcelain` is empty. Do not run `baton anchor` again after that ticket commit: the anchor must remain the business-code commit, and the ticket commit follows it.
6. Put any out-of-scope discoveries into `lab backlog add` instead of expanding the current window.

### Step 3: Emit Minimal `/rw-start` Relay Prompt & Stop
仅在跨窗续办时输出以下接力提示。没有后续工作时简述已核实的存档结果并结束，不要求另开窗口。

```text
/rw-start 请在 <cwd>（分支 <branch>）续办 continuation <continuation-id>：
- 下一目标：<一句话可验收目标>
- 请先调用 reasonweave_session_brief(cwd="<cwd>", lane="<lane>") 核验 anchor、断点摘要与已锁定约束，再开工。
```

*(In Codex or hosts without slash commands, replace `/rw-start` with `$rw-start`.)*

Do **not** start the next goal in this same window.

## Anti-Rationalization

| Temptation | Truth | Required Action |
|---|---|---|
| “改完顺手把下一个目标也在本窗口做了吧” | 叠上下文会放大漂移与返工半径 | 先执行 `/rw-close` 存档，留给新窗口 |
| “工作树还有两行未提交，先写个交接再说” | 脏工作区无法形成确定性 `anchor_commit` | 先完成原子提交（或显式按 `blocked` 标注脏树） |
| “约束在上面对话里讲过了，不用写进工单” | 新窗口看不到本窗历史，会反复踩同一个坑 | 写入 `## 已锁定约束`（≤3 行）供第一屏投影 |
| “我另外建一个 `NEXT_SESSION.md` 方便看” | 制造第二事实源，必然腐烂漂移 | 只写既有 `continuation` 工单 + `baton anchor` |
| “不用跑 `baton anchor`，新窗口看 git log 就行” | 无 anchor 仅能看有限预览，无法核验完整增量 | 必须 `baton anchor <id> --commit HEAD` 落印 |

## Delivery policy
If .reasonweave/delivery.json exists use reasonweave_delivery_status(cwd, session_id) or baton-worktree delivery --json. Recheck after every push. Resolve blockers before claiming delivery. Inspect exact commit checks and independent signed receipts separately. Requery ambiguous writes and never create a second PR on timeout. No automatic merge, release or cleanup. Record the next poll in the continuation if the host cannot wake.
