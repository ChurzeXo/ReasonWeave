# Git 仓库级钩子模板（worktree 落位守卫）

两个模板需**由消费方审阅后显式安装**，不属于 ReasonWeave 自动注入：

| 模板 | 触发点 | 行为 | 能否否决操作 |
|---|---|---|---|
| `pre-commit` | `git commit` | 调 `scope check --staged --protect-main`，内含落位守卫 | ✅ 能阻断提交 |
| `post-checkout` | `git switch -c` / `git checkout <branch>` | 调 `guard --json`，即时打印违规 | ❌ Git 不因 post-checkout 退出码回滚 |

## 安装

```bash
mkdir -p <repo>/.githooks/pre-commit.d
cp units/worktree/hooks/examples/git/pre-commit <repo>/.githooks/pre-commit.d/15-worktree-scope
# 若仓库已有 post-checkout，把模板中的 node "$WT_BIN" guard --json 段合并进去
git -C <repo> config core.hooksPath .githooks
```

CLI 默认取 `<repo>/units/worktree/worktree.mjs`，回退到 PATH 中的 `baton-worktree`；
也可用 `REASONWEAVE_WORKTREE_BIN` 显式指定。CLI 缺失时 fail-open 并告警，需在四锁记录中登记该旁路。

## 覆盖与边界

- **覆盖**：主工作树位于非 `main`/`master` 分支、活跃 `.worktrees/*` 并发树时阻断（违规码
  `MAIN_WORKTREE_NON_MAIN_BRANCH`）；单树场景只告警；非主干且无 Scope 元数据时告警
  `UNREGISTERED_FEATURE_BRANCH`；Scope 越界与主干源码直写照旧阻断。
- **未覆盖**：Bash 中的 `git switch -c` / `git worktree add` 无法在命令执行前被否决；
  `post-checkout` 只提供即时告警，实际强制点在 `pre-commit`。消费方应在四锁记录中如实写明此旁路。
- **豁免**：确需单任务直接在主工作树切功能分支时，可显式传 `--main-worktree-policy allow`
  （不推荐；并发树下默认阻断）。
