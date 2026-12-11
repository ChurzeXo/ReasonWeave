# Backlog 状态与实现对齐审计（2026-12-11）

方法：以 frontmatter `status` 为权威字段（`lab backlog ready` / `backlog_triage` 依此解析依赖图；`backlog_list` 正文"状态:"仅为描述性文字），逐条比对 ready(7)+blocked(2) 与仓库物理证据。

| ID | frontmatter | 物理证据 | 判定 |
|:--|:--|:--|:--|
| 4 | open / decide | 无跨仓自动转递 ADR（仅 0002 intra-repo / 0016 角色钉死） | ✅ 准确，保持 open（待人类拍板） |
| 5 | open / feature | `units/worktree/` 存在（VERSION 2.11.5）、`tests/worktree.test.mjs`+`scope-hooks.test.mjs`、ADR-0003 声明"新建 units/worktree"、`handoff.mjs:32 resolveWorkspaceDriver` 已实现 Workspace Driver | ❌ 失真 → **status: closed** |
| 7 | open / feature | `handoff.mjs:6759` 三级中断+静默管道完整实现、ADR-0003 声明规范 | ⚠️ 实现在、效果判据（长场景中打扰≤1次）未留观测证据 → 保守保持 open，不擅自关闭 |
| 11 | open / keep | `units/orphan/` 无 write-tree 哈希/mtime 索引缓存实现 | ✅ 准确，保持 open（即候选3） |
| 18 | open / future | ADR-0020 + `playbook/docs/22-multi-unit-git-branching.md` + 宪法 T12 全部落地 | ❌ 失真 → **status: closed** |
| 19 | open / future | ADR-0021 + `units/mcp-server/src/bridges/` 7 个 bridge 落地 | ⚠️ 正文自述"待真机客户端联调与合流" → 部分落地，保持 open |
| 6 | open / blocked-by-5 | `units/review-gate/clean-runner.mjs` 存在 | ✅ 本体未归档，保持 open；#5 关闭后阻塞自动解除 |
| 8 | open / blocked-by-5 | `units/shadow-ledger/` 不存在 | ✅ 本体未做，保持 open；#5 关闭后形式上解阻塞，仍需架构委员会评审 |

## 校正动作
- `docs/backlogs/05-feat-units-worktree-isolation-engine.md`: status open → closed, updated → 2026-12-11
- `docs/backlogs/18-feat-multi-unit-git-branching-and-isolation.md`: status open → closed, updated → 2026-12-11
- 未动正文；未关闭 #7/#19 等部分落地项。

## 连锁效应（预期）
#5 关闭后，`lab backlog ready` 应将 #6/#8 从 blocked 移入 ready——二者此前被一个已完成的前置持续误阻塞，这正是本次校正要修复的选单失真。

## 残留风险
- #5 的重开条件（Rust/Tauri/Node 混合工程并发双工单实测）本窗未复现；unit 本体与 Workspace Driver 实现为关闭依据，若后续发现隔离/缓存复用缺口，按 ADR-0022 保留文件可 reopen。
- #7/#19 因验收证据不足保持 open，建议各自 owner 补观测证据后再归档。

## 候选2/3 裁决（同窗后续）
- **#20（Linux fs.watch CI）**：核心缺陷已由 `15f95c6`/`46f2222`（2026-12-09）修复；Linux E1 = `publish-package.yml` run `48730729302` @ `v2.11.5`/`8419cde`（ubuntu-latest）job `publish`=success、step `Run Test Suite`=success → **凭证关闭**。本窗未改生产代码（曾试探补 close 竞态防护，确认是死代码后已撤销）。
- **#11（orphan 索引缓存）**：重开条件实测未达——Fast Gate real 0.92/0.80/0.70s（中位 0.80s < 2.5s）、近 50 提交无 `--no-verify` 绕过 → 按约定**不启动实现**，保持 open 待 owner 拍板。

## 验证
`node units/backlog/backlog-cli.mjs ready --json` + `npm test`（70 pass / 0 fail）+ Fast Gate real x3。
