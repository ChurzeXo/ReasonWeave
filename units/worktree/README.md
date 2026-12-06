# units/worktree — Agent 物理隔离调度与全景巡检引擎

**版本**：v2.7.0（Lockstep）  
**定位**：多 Agent 并发物理隔离、全景 worktree 巡检与作用域防混装的基础设施引擎。

---

## 1. 产生背景

在多 Agent 协同体系中，多工单并行开发或审计若直接在同一个主目录中修改，会导致严重的冲突：
- **Git 索引冲突**：不同会话互相覆盖暂存区；
- **撤销污染**：一个会话执行 `git checkout .` 或 `git clean` 会意外抹去另一个会话的代码；
- **多来源失控**：外部宿主（如 `.codex/worktrees/*`、`../<repo>-worktrees/*`）创建的 worktree 脱离视野，积累已合入 `main` 的僵尸树或互相碰撞热点文件。

`units/worktree` 基于 Git 原生 `git worktree` 机制，为每个任务分配物理级别隔离的工作目录，并提供跨来源全景审计与 Scope 越界预警。

---

## 2. 核心特性

1. **零配置极速分配（Allocate）**：
   - 自动在 `.worktrees/<ticket-id>` 创建独立物理检出并挂载 `ticket/<ticket-id>` 分支；
   - 自动维护 `.gitignore` 与依赖缓存软链接（`node_modules`、`target`、`.venv`）；
   - 支持可选 `--scope` / `--exclude` / `--ttl-hours` / `--owner` 约束声明。
2. **全景巡检与防混装（Audit / List --all）**：
   - 基于 `git worktree list --porcelain` 统一盘点 `.worktrees/` 与外部目录（`.codex/worktrees/*`、`../<repo>-worktrees/*` 等）；
   - 自动计算相对基准分支的 `ahead/behind`、HEAD 是否已合入 `main`（僵尸树识别）、未提交 `dirty` 数与超期 TTL 告警（默认 72h）；
   - 检出 **Scope 越界修改** 与 **跨活跃 worktree 热点文件重叠预警**（支持 `--strict` / `--fail-on` 阻断退出）。
3. **零工作区污染 Scope 管理与单树快速拦截（Scope / Scope Check）**：
   - Scope 元数据存放在 `<gitCommonDir>/reasonweave-worktree-scopes/`，不向工作区写入 untracked 文件；
   - `scope check` 面向 Git `pre-commit` 与 AI Agent `PreToolUse`，仅校验当前单个 worktree 与目标文件集合，绝不因同仓其他并行 worktree 状态误报；支持 `--staged`、`--files`（纯 Node 零 Git 子进程快路径）、`--protect-main` / `--allow-main` 主干写保护与 `--require-scope`。
4. **安全闭环回收（Prune）**：
   - 工单验收合并后，安全卸载工作目录、Scope 元数据与关联分支；未提交/未合并改动保护需显式 `--force`。

---

## 3. CLI 命令指南

```bash
# 1. 为工单分配隔离工作区（可选绑定允许修改的 glob 范围）
baton-worktree allocate 05-feat-login --scope "src/auth/**,tests/auth/**"

# 2. 列出隔离工作区（--all 包含外部宿主的 worktree）
baton-worktree list [--all] [--json]

# 3. 全景巡检：僵尸树 / dirty / TTL / Scope 越界 / 热点文件重叠
baton-worktree audit [--base main] [--ttl-hours 72] [--strict] [--json]

# 4. 为已有工作树声明、查看或单树快速拦截 Scope 边界
baton-worktree scope set --path ../repo-worktrees/feat-x --include "units/foo/**"
baton-worktree scope show 05-feat-login
baton-worktree scope check [--path <dir>] [--staged] [--files <p1,p2,...>] [--protect-main] [--allow-main <globs>] [--require-scope] [--json]

# 示例 A：Git pre-commit 钩子（仅拦截当前 worktree 暂存区越界与主干源码直写）
baton-worktree scope check --staged --protect-main --allow-main "docs/**,*.md"

# 示例 B：AI Agent PreToolUse 写前快速拦截（零 Git 子进程快路径，支持相对/绝对路径）
baton-worktree scope check --files "$TARGET_FILE" --protect-main --allow-main "docs/**,*.md" --json

# 5. 查看特定隔离区内的 Git 状态
baton-worktree status 05-feat-login

# 6. 任务完成安全回收
baton-worktree prune 05-feat-login
```

---

## 4. 目录结构约定

```
<project-root>/
  ├── .git/
  │   └── reasonweave-worktree-scopes/  # Scope 声明存储（零工作区污染）
  ├── .gitignore                        # 自动声明 .worktrees/
  └── .worktrees/                       # 物理隔离目录（Git 忽略）
      ├── ticket-101/                   # 分支: ticket/ticket-101
      └── ticket-102/
```
