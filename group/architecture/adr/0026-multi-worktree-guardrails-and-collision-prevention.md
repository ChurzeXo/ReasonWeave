<!-- adr-template v1.0 · tier: standard · source: reasonweave/units/adr -->
# ADR-0026: 通用多 Worktree 防混装、ADR 并发防撞与运行态污染守卫基础设施

**Status:** Accepted
**Date:** 2026-12-06
**Confidence:** High

> 规则：append-only。决策变更时**不要改本文件**，写新 ADR 并标本条 `Superseded by ADR-NNNN`，互相链接。
> 落地进度变化只更新 `Implementation Status` 段，不改决策本身。

---

## Context

`ADR-0020`（🔒 Frozen）确立了多 Unit 分支命名、物理 Worktree 隔离与原子提交纪律；`v2.5.3` 已修复 `units/worktree` 主仓根解析（`--git-common-dir`）、`units/handoffs` 同 lane 跨会话死锁与 `cancel/archive` 自动清理 `.worktrees/` 残留。然而在多 Agent / 多客户端并发开发下，仍存在三类真实工程盲区：

1. **多来源 Worktree 缺乏全景巡检与作用域防混装**：外部工具（如 `.codex/worktrees/*`、`../<repo>-worktrees/*`）创建的 worktree 不在 `.worktrees/` 目录下，现行 `baton-worktree list` 完全不可见；已合入 `main` 的僵尸树、长期闲置的过期树、超范围修改（Scope 越界）以及多活跃 worktree 同时改动热点文件的冲突风险无法被机械发现。
2. **并发分支/Worktree 的 ADR 编号与索引撞号**：多个并行工作树基于同一主干起点新增 ADR 时，各自扫描当前树得到同一 `ADR-NNNN`，合并时必然在文件名与 `INDEX.md` 处碰撞。
3. **Tracked 运行态/证据文件增量污染**：`units/preflight` 的 `A1` 仅拦截未跟踪产物，`A4` 为非阻断信息项；当测试或 CLI 副作用篡改已跟踪（tracked）的运行态基线、配置或证据文件时，未暂存增量污染可悄然潜伏或混入提交。

## Options

### 方案 A：全部逻辑耦合进 `units/handoffs` 或要求消费仓手工维护脚本
- 优点：看似少改几个目录。
- 缺点：违反 `constitution.md` P2（正交解耦、按需插拔）；不使用 Baton 工单流的项目无法独立享受 `baton-worktree audit`、`lab adr reserve` 与 `preflight` 守卫。

### 方案 B：按 Unit 正交分层落地 + Git Common-Dir 零污染共享状态
- 优点：严格保持 `worktree` / `adr` / `preflight` 正交独立；共享状态（Worktree Scope 声明、ADR 占号账本与原子锁）落在 `<gitCommonDir>` 内部，不污染任何工作树与分支历史；默认保持向后兼容与 fail-open。
- 缺点：需同步维护 3 个 Unit 的 CLI 契约、单测与文档（按 `ADR-0020` 分 Unit 原子提交即可收敛）。

## Decision

选择 **方案 B**（已作为 `ADR-0026` 避让外部工作树中的 `ADR-0025` 草案）。具体决策如下：

1. **`units/worktree` 全景巡检与 Scope 防越界**：
   - `list` 保持默认返回 `.worktrees/` 数组以兼容既有脚本，同时丰富 `source`、`ahead`、`behind`、`mergedIntoBase`、`dirtyCount`、`ageHours`、`ttlExceeded`；新增 `--all` 统一盘点 `git worktree list --porcelain` 中的全部目录（`main`、`managed:.worktrees`、`external:codex`、`external:sibling`、`external:other`）。
   - 新增 `audit [--base <ref>] [--ttl-hours <n>] [--strict] [--fail-on <types>] [--json]`：输出 ahead/behind、已合入主干的僵尸树（区分干净/脏）、dirty 计数、超期 TTL 告警（默认 `72`h）、Scope 越界告警与跨活跃 worktree 热点文件重叠预警；默认 Exit `0` 告警，`--strict` 或命中 `--fail-on` 返回 Exit `1`。
   - 新增 `scope <set|show|clear>` 与 `allocate --scope`：Scope 声明持久化于 `<gitCommonDir>/reasonweave-worktree-scopes/<hash>.json`（同时兼容工作树内只读 `.worktree-scope.json`），零工作区未跟踪文件污染。
2. **`units/adr` 并发 ADR 编号防撞**：
   - 新增跨来源只读扫描：综合当前目录、`git worktree list --porcelain` 全部活跃工作树、`refs/heads/*`（可选 `--include-remotes`）各分支的 `ls-tree` / `INDEX.md` 以及 `<gitCommonDir>/adr-reservations.json`。
   - 新增 `lab adr reserve "<title>" [--scope ...] [--tier ...] [--ttl-hours <n>] [--create] [--dir <repo>] [--json]`：通过 `<gitCommonDir>/adr-reservations.lock`（`O_EXCL` 原子文件锁，支持过期自愈）占号递增 4 位编号，可选直接生成 `Proposed` 草案文件。
   - 新增 `lab adr check [--staged] [--include-remotes] [--dir <repo>] [--json]` 与 `lab adr reservations [--release <id>] [--prune]`：检测重复编号、索引断链与跨分支/跨工作树撞号，撞号返回 Exit `1`。
3. **`units/preflight` A6 受保护 Tracked 运行态/证据文件守卫**：
   - 在 `templates/preflight.sh` 新增 `[A6]` 检查项及 `PROTECTED_TRACKED_PATHS`、`PROTECTED_TRACKED_MODE`（默认 `unstaged`，支持 `any` 与 `--strict-protected`），覆盖优先级延续 `env > preflight.conf > 默认`。
   - 未配置时 fail-open 跳过；配置后检出匹配 tracked 路径的未暂存增量修改/删除（含部分暂存 `MM`/`AM` 副作用）并 `exit 1` 阻断，同时在 `unstaged` 默认模式下放行已显式 `git add` 的正常提交。
   - 将新增变量纳入 `preflight-cli.mjs` `PREFLIGHT_VARS` 白名单，保障 `inspect/update` 不覆盖项目定制。

## Implementation Status

| 项 | 状态 | 说明 |
|---|---|---|
| `units/handoffs` v2.5.3 验真与对齐 | ✅ 已就绪 | `npm test` + `npm pack --dry-run` + `baton link --check` 通过，tag `v2.5.3` 已推远端，本地 13 消费仓已同步（npm publish 待人类交互鉴权） |
| `units/worktree` `audit` / `scope` / `list --all` | ✅ 已实现 | 支持全景盘点、僵尸树/TTL/Scope 越界/热点重叠及 4/4 单测 |
| `units/adr` `reserve` / `check` / `reservations` | ✅ 已实现 | 支持原子锁占号、跨 worktree/分支只读撞号预检及 7/7 单测 |
| `units/preflight` A6 tracked 污染守卫 | ✅ 已实现 | 支持 `PROTECTED_TRACKED_PATHS` / `MODE` / `--strict-protected` 及 5/5 单测 |
| 撞号门禁接线（补 §Consequences「CI 复核」缺口） | ✅ 已实现 | `pre-commit.d/12-adr-check` 调用 `adr check --staged --include-remotes` 增量阻断；`workspace.yml` fetch 全分支后跑 `adr check --include-remotes` 阻断 PR；5/5 隔离单测（含真实跨分支撞号 Exit 1） |

## Consequences

**正面**
- 多宿主、多窗口并发开发下的工作树状态、文件重叠与越界修改实现一键全景可见。
- 彻底消除并行分支 `ADR-NNNN` 与 `INDEX.md` 合流撞号返工。
- 将测试副作用造成的 tracked 运行态/证据文件脏改左移至提交前与测试收尾门禁拦截。

**负面 / 接受的代价**
- `git worktree` 外部目录若位于临时目录或跨磁盘挂载点，需做好 `realpathSync` 归一化与无效工作树容错。
- ADR 占号账本存储在本地 `<gitCommonDir>`，跨不同开发机的远程并发仍依赖合流前 `lab adr check --include-remotes` 与 CI 复核。

**风险**
- `worktree audit` 或 `adr check` 面对大量历史分支时扫描耗时上升；可通过仅扫描未合入分支或显式 `--include-remotes` 控制范围。

## Related

- ADRs: `ADR-0020`（前置分支与隔离纪律，🔒 Frozen）、`ADR-0013`（CLI 契约与沙箱测试）
- Backlog: `docs/backlogs/22-feat-multi-worktree-guardrails-and-collision-prevention.md`
