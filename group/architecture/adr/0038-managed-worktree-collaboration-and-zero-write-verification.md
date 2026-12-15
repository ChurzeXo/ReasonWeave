<!-- adr-template v1.0 · tier: standard · source: reasonweave/units/adr -->
# ADR-0038: 托管 Worktree 协作规范与零写复核契约

- **状态（Status）**：Accepted
- **Supersedes**：无（在 ADR-0020 / ADR-0026 / ADR-0027 之上增量增强，不改变既有 `allocate` 工单语义）
- **日期**：2026-12-15
- **决策人**：用户 + Agent
- **关联证据**：消费方 Cowbell-Math-Pad 实测沉淀 `scripts/worktree_manager.py`、`scripts/verify-zero-write.sh`；`units/worktree/worktree.mjs`、`units/worktree/hooks/scope-hook.mjs`、Playbook §24

## 1. Context（背景 / 问题）

消费方 Cowbell-Math-Pad 在实际多 Agent 协作中沉淀出四类缺口，暴露当前 `units/worktree` 的托管边界与只读复核能力不足：

1. **分支命名无白名单、无主干硬拦截**：`allocate` 只生成 `ticket/<id>` 分支，但协作场景需要人类/Agent 直接以三段式 `<type>/<scope>/<desc>`（前缀 `feat/fix/docs/test/chore/arch`）创建托管树，且必须硬拦截 `main`/`master`，防止在主干上误建 worktree。
2. **来源分类不显式**：`list --all` / `audit` 把 `main`、仓内托管树、仓外遗留树混在一起，缺少 `main / managed / legacy-external` 的显式分类，导致回收时无法区分「原地安全清理」与「绝不搬迁」的边界。
3. **共享运行时软链只硬编码**：默认只复用 `node_modules/target/.venv`，无法按项目扩展（如 `.uv`、`.cache`）。
4. **只读复核无法证明零写**：审阅/验收类命令（如 `git status`、静态检查、测试）理论上只读，但缺乏「对目标工作树零写入」的实证手段；`git status` 默认会刷新 `.git/index`，污染共享索引。
5. **Scope Hook 误拦**：事件已携带 `sessionId`（如 Antigravity `conversationId`）但宿主环境缺 `HANDOFF_LANE` 时，`scope check` 的 `owner_mismatch` 会误拦本应放行的写入。

## 2. Decision（决策）

在不改变既有 `allocate`（`ticket/<id>` 语义）与 `scope` 契约的前提下，做增量增强：

1. **托管树创建白名单与落仓内约束**：新增 `create <type>/<scope>/<desc>`，三段式分支经 `^(feat|fix|docs|test|chore|arch)/[a-z0-9][a-z0-9._-]*/[a-z0-9][a-z0-9._-]*$` 校验，`main`/`master` 硬拦截；强制落仓内 `.worktrees/<slug>`（`slug` 安全白名单），拒绝路径逃逸与已存在路径。
2. **来源显式分类**：`classifyWorktreeSource` 归一化为 `main / managed / legacy-external`（`legacyKind` 保留 `codex/sibling/other` 细节）；`list --all` 与 `audit` 按此分类展示。存量仓外旧树只读兼容、绝不搬迁，`prune` 对 `legacy-external` 委托 `pruneLegacyExternal` 按路径原地安全清理并支持 `--delete-branch`（只 `-d` 不强删）。
3. **共享运行时软链可扩展**：`setupSharedCaches` 增加 `extraDirs` 参数，`allocate`/`create` 通过 `--link-runtime <dir>` 扩展默认 `.venv`/`node_modules`/`target` 之外的共享目录。
4. **零写复核契约**：新增 `verify-zero-write <W> [--shadow <relpath>]... -- <cmd>`。外置 `/tmp` 运行、隔离 `HOME/XDG_*/GIT_CONFIG_GLOBAL`、默认 `GIT_OPTIONAL_LOCKS=0` 阻止 `git status` 刷新 `.git/index`、支持影子副本（`ZERO_WRITE_SHADOW_DIR` 物化可写运行态文件），并以 `find "$W" -newer "$MARKER"` 实证目标树零写入；发现写入即非零退出。
5. **Scope Hook 的 sessionId→lane 解析**：事件携带 `sessionId` 而环境缺 `HANDOFF_LANE` 时，从主仓根 `.handoffs/.sessions/<sessionId>.json`（经 `--git-common-dir` 解析主仓根，非 `--show-toplevel` 工作树根）读取已锁定 `lane` 作为 `owner`，会话 ID 按 `getSessionId()` 同规则清洗。
6. **开箱即用模板**：`rw init` 生成的项目 `AGENTS.md` 默认写入单写者铁律、`.git` 只读与最小白名单、存量旧树只读兼容不搬迁、复核零写契约；Playbook §24 四锁 SOP 同步沉淀这些契约。

## 3. Implementation Status（落地情况 · 2026-12-15）

| 项 | 状态 | 说明 |
|---|---|---|
| `create` 三段式白名单 + 硬拦截 + 落仓内 | ✅ 已实现 | `validateManagedBranch` / `deriveWorktreeSlug` / `create`；`main/master`/非法前缀/非法段/大写/路径逃逸均阻断 |
| `list --all` 分类 `main/managed/legacy-external` | ✅ 已实现 | `classifyWorktreeSource` 归一化 + `legacyKind`；`pruneLegacyExternal` 原地清理 |
| 共享软链 `--link-runtime` 扩展 | ✅ 已实现 | `setupSharedCaches(extraDirs)`；`allocate`/`create` 透传 |
| `verify-zero-write` 零写复核 | ✅ 已实现 | 隔离环境 + `GIT_OPTIONAL_LOCKS=0` + shadow + `findNewerThan` 实证 |
| Scope Hook `sessionId→lane` | ✅ 已实现 | `findMainRepoRoot` + `resolveLaneFromSession`；新增测试 |
| Playbook §24 + `rw init` 模板 | ✅ 已实现 | 单写者/`.git` 只读/旧树不搬迁/零写契约 |

> 结论：六项能力全部落地，已附 CLI 冒烟实测与单测（`create`/`verify-zero-write`/`scope-hooks`）。`allocate` 的 `ticket/<id>` 语义保持不变。

## 4. Rationale（外部最佳实践 / 证据背书）

- Cowbell-Math-Pad 的 `worktree_manager.py` 已用 Python 原型验证「分支白名单 + `.worktrees/<slug>` 落仓内 + legacy-external 只读兼容 + 共享运行时软链」的必要性；其 `verify-zero-write.sh` 以 `mktemp` + 隔离 HOME/XDG + `find -newer MARKER` 证明零写，本 ADR 以纯 Node 等价落地（`fs.utimesSync` 替代 `sleep 1`，跨平台无外部依赖）。
- `GIT_OPTIONAL_LOCKS=0` 是 Git 官方为「不需要写索引锁的只读操作」提供的开关，能阻止 `git status` 隐式刷新 `.git/index`，是零写复核的关键前提。
- 主仓根用 `git rev-parse --git-common-dir`（`basename==='.git'` 时取其父目录）解析，而非 `--show-toplevel`（返回当前工作树根），确保 `.handoffs/.sessions` 粘性锁在任意工作树内都能定位到主仓根。

## 5. Consequences / Invariants（不可变量）

1. `allocate` 继续使用 `ticket/<id>` 分支与 `.worktrees/<ticket-id>`，`create` 才启用三段式白名单；两者语义不混。
2. 托管树分支一律三段式、小写、白名单前缀；`main`/`master` 永不可作为托管树分支。
3. 存量仓外旧树（`legacy-external`）只读兼容、绝不搬迁；回收只按路径原地清理，`--delete-branch` 只 `-d` 不强删未合并分支。
4. 零写复核失败（发现目标树写入）一律非零退出，不得以「命令未抛异常」宣称只读通过。
5. Scope Hook 的 owner 解析优先级：`HANDOFF_LANE` > 会话文件 `lane`；两者皆空时才落空并触发 `owner_mismatch`。

## 6. Future（后续实现任务）

- 评估 `verify-zero-write` 与 `delivery`/`audit` 的接线，使「只读复核」成为审阅工单的默认前置。
- 评估 `--shadow` 自动物化常见运行态文件（如 `.pytest_cache`、`.mypy_cache`）以减少消费方手工声明。
