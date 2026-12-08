# 24. 多工作区管理与四锁接入 SOP

## 目的与边界

本 SOP 把仓库现有的分支、Worktree、Git Hook、Agent Hook 和远端保护要求串成一条可执行流程。权威决策见 [ADR-0027](../../../group/architecture/adr/0027-adr-0027.md)；通用 Worktree CLI 见 [units/worktree README](../../worktree/README.md)；分支规则见 [第 22 章](22-multi-unit-git-branching.md)。

ReasonWeave 提供可复用的 Worktree/Scope 原语、hook 接口和接入模板。消费方项目负责决定任务隔离规则、运行门禁、安装并信任宿主 Hook，以及配置服务端分支保护。每个锁都要记录**配置位置、真实覆盖路径、检查证据、已知旁路和状态**。

## 端到端流程

### 1. 开始前盘点

在目标仓根目录确认当前路径、分支、脏状态和所有 worktree：

```bash
git rev-parse --show-toplevel
git status --short --branch
git worktree list --porcelain
baton-worktree list --all --json
```

若存在无法归属的脏工作区或未跟踪文件，先联系负责人确认去向；不要切换其分支、提交、重置或清理。只读检查和简单单任务可以留在现有工作区。并行、多轮跨会话、长时间实验或耗时验证使用独立 Worktree。

### 2. 创建并登记

用工单或明确任务目标生成唯一分支与工作区。创建时登记负责人、允许路径、基准和期限：

```bash
baton-worktree allocate <ticket-id> --scope "src/**,tests/**" --owner "<负责人>" --ttl-hours 72
baton-worktree scope show <ticket-id> --json
```

登记表至少包括：

| 字段 | 记录内容 |
|---|---|
| 任务 | 工单号或可验收目标 |
| 负责人 | 唯一写入负责人或协作角色 |
| 分支与路径 | Git 分支名和 Worktree 路径 |
| Scope | 允许修改的路径及明确排除项 |
| 基准 | 创建时的基准分支或提交 |
| 期限 | 复查时间或 TTL |

共享依赖只读保护；可变构建产物、临时数据库、服务端口和实验状态应隔离或显式定义共享策略。

### 3. 写入前核对

每次开始写入前确认当前目录与分支属于任务，并确认 Scope 已登记：

```bash
git rev-parse --show-toplevel
git status --short --branch
baton-worktree scope check --files "<目标路径>" --require-scope --json
```

在支持写入前 Hook 的 Agent/IDE 中，使用 `units/worktree/hooks/scope-hook.mjs` 对应宿主适配器调用 `scope check --files`。ReasonWeave 提供 Codex、WorkBuddy、Antigravity 的配置模板；消费方选择本项目使用的宿主并安装配置。记录 Hook 是否加载、是否通过宿主要求的信任审阅、覆盖了哪些文件写工具，并分别实测允许与越界阻断。

Codex 配置见本仓 `.codex/hooks.json` 与 `.codex/hooks/check-worktree-scope.mjs`；WorkBuddy 和 Antigravity 示例分别见 `units/worktree/hooks/examples/workbuddy.settings.json` 与 `antigravity.hooks.json`。适配器覆盖原生文件写入/编辑工具和可识别、参数含目标路径的文件类 MCP 工具。任意 Bash / `run_command` 脚本、名称或参数无法识别的 MCP 写入仍是旁路；默认不宣称 Hook 覆盖这些路径，消费方应记录并用宿主沙箱及提交门禁补足。不同客户端的配置加载、信任与重载要求以其当前版本为准，并须现场验证。

### 4. 提交门禁

提交前只暂存当前任务的改动，核对差异并运行本仓 Fast Gate：

```bash
git status --short
git diff --check
git diff --cached --stat
node "$(lab path worktree)/worktree.mjs" scope check --staged --require-scope --protect-main --allow-main "docs/**,*.md" --json
```

消费方应把对应检查接入 `.githooks/pre-commit.d/` 分发器。主干白名单按项目约定填写。该锁只覆盖真实经过本地 Git Hook 的提交路径；绕过本地 Hook 的提交需要其他门禁补位。

### 5. 整合前审查

在合并、rebase、cherry-pick 或清理之前重新读取相关工作区真实状态，并运行全景巡检和项目检查：

```bash
baton-worktree audit --strict --json
```

逐项确认提交范围、基准差异、验证证据、Scope、代码审查结果及目标分支。Scope 重叠或 Scope 越界告警须先由任务负责人判定；审计工具不能代替审查或合并授权。

### 6. 验收后回收

仅在负责人确认改动已整合、明确归档或决定放弃后回收。回收前确认工作区无需保留的 staged、unstaged、untracked 文件，分支属于该任务且其状态已记录。保持默认保护：发现脏改动或未合并分支就停止并交负责人处理；`--force` 和 `git clean` 不进入常规自动流程。

```bash
baton-worktree status <ticket-id> --json
baton-worktree prune <ticket-id>
```

## 四把锁状态表

| 锁 | 位置 | 必须记录的证据 | 责任方 |
|---|---|---|---|
| 1. 生命周期管理 | Worktree 分配/巡检/回收入口 | 所有来源的目录清单、分支/HEAD、dirty/untracked、Scope、期限、整合状态；整合前巡检退出码 | 公共能力由 ReasonWeave 提供；任务字段、整合门禁由消费方定义 |
| 2. 提交门禁 | Git `pre-commit` | `core.hooksPath`、分发器与子检查列表、故意越界的阻断证据、已知绕过路径 | 消费方安装和核验；ReasonWeave 提供命令/模板 |
| 3. 写入前拦截 | Agent/IDE `PreToolUse` 或等价 Hook | 宿主、事件与 matcher、加载/信任状态、覆盖工具、允许/阻断样例、旁路 | 消费方按宿主配置；ReasonWeave 提供 Scope CLI 与 Codex / WorkBuddy / Antigravity 适配器模板 |
| 4. 远端保护 | Git 服务端 Ruleset/Branch protection | 真实服务端配置、目标分支、PR/MR、强推限制、必需 CI 及查询时间 | 消费方仓库管理员 |

状态使用 `未配置`、`已配置待验证`、`待核验`、`已验证`。缺权限或无法读取服务端配置时写 `待核验`，不得从文档、工作流 YAML 或仓库可见性推断远端设置。

## ReasonWeave 本仓接入快照

| 锁 | 当前配置 | 状态与边界 |
|---|---|---|
| 1. 生命周期 | `units/worktree` 提供 `allocate/list/audit/scope/status/prune`；本 SOP 串接整合前后流程 | 能力已实现；每个新 Worktree 须带 Scope，TTL 只触发复查 |
| 2. 提交门禁 | `.githooks/pre-commit.d/15-worktree-scope` 经 `.githooks/pre-commit` 分发器运行 | 已配置；现有 `core.hooksPath=.githooks`，仍须以真实越界提交验证阻断 |
| 3. 写入前 | Codex 项目 Hook；另有 WorkBuddy / Antigravity 可选模板 | Codex 适配器覆盖原生文件编辑与可识别文件类 MCP 工具，仍需在 `/hooks` 审阅信任；WorkBuddy / Antigravity 模板尚未在本仓客户端加载核验；任意 Shell 与未知 MCP 写入是已知旁路 |
| 4. 远端保护 | GitHub `main` Ruleset `28924481` | 已验证：active；强制 PR、要求对话解决、禁止删除/强推、无 bypass。单写权限协作者且无 PR CI，因此未设审批数/状态检查；以 GitHub API 回读为证（2026-12-07） |

消费方可复用这张表，填写自己的 hook、服务端设置和核验输出。每个消费方只安装实际采用的适配器，不复制 ReasonWeave 的方法论正文。
