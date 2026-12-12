---
name: session-window-sop
description: 开窗/关窗双阶段 SOP：新窗口冷启动先取只读投影、声明唯一任务边界；关窗前跑门禁、提交并用 continuation anchor 记录回滚锚点（ADR-0022）
---

# Session Window SOP — 开窗 / 关窗断点续传

> 适用：单人 Vibe Coding 切新窗口续办、Epic 拆多个短窗口推进。
> 依赖：`reasonweave_session_brief`（MCP）、`lab backlog ready`、`baton anchor`、既有原子技能（TDD / 验证后完成）。

## The Iron Law（不可违背铁律）

**NO WINDOW WITHOUT A DECLARED SINGLE BOUNDARY AND A VERIFIED ANCHOR.**
没有声明唯一边界、没有读到可判定 Git 锚点的窗口，不得声称「已接上上个窗口」或宣布干净交接。

## Anti-Rationalization（防合理化阻断表）

| 借口 | 真相 | 正确动作 |
|---|---|---|
| 「上个窗口应该已经提交了吧」 | 未验证的提交等于没有锚点 | 读投影的 `sources.git.head` / `dirty` |
| 「先顺手把这个样式也改了」 | 一窗口多边界 = 上下文污染 + 爆炸半径失控 | 记 `lab backlog add`，当前窗口只做 X |
| 「部分源读不到但先干着」 | `partial=true` 就是 BLOCKED | 停止声明边界，交人处理 |
| 「这个短任务不用 anchor」 | 无 anchor 时最近 5 条只是有限预览，不是完整增量 | 关窗时 `baton anchor` 落印 |
| 「我自己测过没问题」 | 自报不是新鲜证据 | 跑门禁命令并保留 Exit 0 输出 |

## 开窗（Open Window）—— 固定前奏

1. **取投影**：调用 MCP `reasonweave_session_brief`，必填 `cwd`（目标仓绝对路径）与 `lane`（impl / audit / arch）；默认返回高信噪比精简投影（Top N backlog + 当前分支 `continuation` 优先 + 折叠陈旧/其他分支工单），按需传 `full=true` 取全量。
   - `session_id` 只作身份/门禁记录，**不作跨窗口过滤键**；不要传别人的会话 ID 来"接单"。
   - 第一屏核对当前分支 `continuation` 的 `breakpoint_summary` 与 `locked_constraints`（人类已拍板的范围/防踩坑边界）。
   - 用户要求续办特性而当前 checkout 在 `main` 时，检查 `sources.git.worktrees`（或 `git worktree list --porcelain`），按用户提到的特性匹配非 main 分支；对候选 worktree 用其 `path` 调 `reasonweave_session_brief` 并核对分支绑定 continuation 与断点摘要。唯一命中就自动将该 worktree 作为本窗 `cwd`；只有多候选或无法可靠识别时才询问用户。
2. **读裁决**：
   - `verdict=GO` 且 `partial=false` → 可继续；
   - `verdict=BLOCKED` 或 `partial=true` → **禁止开工声明**，按 T8 上报 BLOCKED，等人类处理；
   - `sources.git.increment_complete=false` → 只把最近提交当有限预览，不声称覆盖完整增量。
3. **检查脏工作区**：`sources.git.dirty=true` → 先让上一个窗口提交或回滚；禁止在脏工作区上叠加新任务。
4. **声明唯一边界**：一句话写出本窗口唯一 Issue/Feature，例如「本窗口只做 X，Y 记入 backlog」。
5. **挑一个任务**：`backlog ready` 的无阻塞项，或投影 `sources.handoffs.tickets` 中本 lane 唯一的工单；不得全局抢单。
6. **跑基线**：先跑 `lab doctor` / preflight 冒烟，确认环境没坏再写第一行代码。
7. **按需回报**：按 `rw-start` 的交付物和证据规则判断进度，满足全部自动收尾条件时执行 `rw-close`。等待条件或受阻时默认保留本窗。用户明确要求存档或确认跨窗交接时按关窗协议办理。

## 关窗（Close Window）—— 固定收尾（对称入口：`rw-close` / `/rw-close`）

1. **验证**：核对约定交付物，保留调查或审计的真实结论和适用门禁的 Exit 0 证据；禁止「应该修好了」式结论。
2. **原子提交**：无变更时沿用 HEAD，不创建空提交。若既有业务锚点到 HEAD 仅含本单记录提交，核实分支、可达性与逐笔差异后保留原业务锚点，跳过下文的锚定命令。无法核实时停止交接。有变更时一个任务一个 commit；按 `<type>(<unit>): <description>` 命名，不带无关改动，确认 `git status --porcelain` 干净。
3. **先落 anchor 与分支绑定**（使用当前分支本任务的业务 HEAD。目标完成且无需续办时不新建续办单，无既有单则跳过第 3–5 步）：
   ```bash
   baton anchor <continuation-id> --commit HEAD --repo <目标仓>
   ```
   命令同时写入工单 frontmatter `anchor_commit` 与当前分支 `branch`，防止多分支/多 worktree 并行续办时跨分支误取 anchor；下次开窗按同分支 `anchor..HEAD` 算完整增量。
4. **更新 continuation SSOT**：越界发现 → `lab backlog add`，不要在当前窗口展开；在既有 `continuation` 工单中维护 `## 断点摘要`（≤3 行）与 `## 已锁定约束`（≤3 行），仅在任务未完成且需要存档时追加一条 `baton progress`（`in_progress` 或 `blocked` + 证据路径 + 下一步），投影只读抽取为 `breakpoint_summary` 与 `locked_constraints`，不新建 checkpoint 文件。
5. **若 `.handoffs/` 受 Git 跟踪**，在 anchor 与进度写入后单独提交更新的 continuation 文件，并确认 `git status --porcelain` 干净；不要在该工单提交后重跑 anchor，`anchor_commit` 必须指向前面的业务代码提交。
6. **结束当前目标**：仅在跨窗续办时输出接力卡（`/rw-start`、`cwd`、分支、`continuation` 工单 ID 与下一目标）。没有后续任务时不要求新开窗口。

## 失败与停止条件

- 任一必需源（backlog / handoffs / git）不可用 → `verdict=BLOCKED`，停止，不手工拼接"差不多"的结论。
- anchor 不存在 / 不可达 / 不在当前分支历史 → 边界不可判定，停止并交人；禁止回退成「干净交接」。
- 必需工程门禁测试未通过 → 不提交、不写 anchor、不关窗。

## Red Flags（出现即停）

- 一个窗口里同时改前端样式、后端接口和数据库修复。
- `sources.git.dirty=true` 却继续写代码。
- 用 `all_lanes=true` 隐式扩大职责范围。
- 没有 anchor 却声称「增量已完整对齐」。
- 把临时断点写成新的持久化看板文件。
