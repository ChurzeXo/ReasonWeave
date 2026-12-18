# units/worktree — Agent 物理隔离调度与全景巡检引擎

> [v2.17.2 接入与验收](../../docs/consumer-candidate.md)

> [消费方安装与升级](../../docs/sop/01-installation-and-onboarding-sop.md) · 存量仓先运行 `lab consumer inspect --json` 和 `lab consumer plan --json`。逐工作树核对版本锁，交付状态与 CI 证明分别验收。

**版本**：[VERSION.md](VERSION.md)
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

1. **零配置极速分配（Allocate / Create）**：
   - `allocate <ticket-id>` 自动在 `.worktrees/<ticket-id>` 创建独立物理检出并挂载 `ticket/<ticket-id>` 分支；
   - `create <type>/<scope>/<desc>` 以三段式分支（前缀白名单 `feat/fix/docs/test/chore/arch`）创建托管树，硬拦截 `main/master`，强制落仓内 `.worktrees/<slug>`；
   - 自动维护 `.gitignore` 与依赖缓存软链接（`node_modules`、`target`、`.venv`，可 `--link-runtime` 扩展）；
   - 支持可选 `--scope` / `--exclude` / `--ttl-hours` / `--owner` 约束声明。
2. **全景巡检与防混装（Audit / List --all）**：
   - 基于 `git worktree list --porcelain` 统一盘点 `.worktrees/` 与外部目录（`.codex/worktrees/*`、`../<repo>-worktrees/*` 等），显式分类 `main / managed / legacy-external`（`legacyKind` 保留 `codex/sibling/other` 细节）；
   - 自动计算相对基准分支的 `ahead/behind`、HEAD 是否已合入 `main`（僵尸树识别）、未提交 `dirty` 数与超期 TTL 告警（默认 72h）；
   - 检出 **Scope 越界修改** 与 **跨活跃 worktree 热点文件重叠预警**（支持 `--strict` / `--fail-on` 阻断退出）。
3. **零工作区污染 Scope 管理与单树快速拦截（Scope / Scope Check）**：
   - Scope 元数据存放在 `<gitCommonDir>/reasonweave-worktree-scopes/`，不向工作区写入 untracked 文件；
   - `scope check` 面向 Git `pre-commit` 与 AI Agent `PreToolUse`，按每个目标文件真实路径选择 worktree；支持 `--staged`、兼容逗号列表的 `--files`、无歧义重复 `--file`、`--protect-main` / `--allow-main`、`--require-scope` 与 owner/session 写者锁。
4. **多宿主写入前适配器（PreToolUse Adapters）**：
   - `hooks/scope-hook.mjs` 将 Codex、WorkBuddy 与 Antigravity 的原生文件工具事件归一后调用同一个 Scope CLI，不复制 Scope 规则；宿主配置模板位于 `hooks/examples/`。
   - 对文件类 MCP 工具，仅在工具名表明文件操作且参数暴露目标路径时执行 Scope 检查；已识别的写工具缺少目标路径、Hook 输入异常或 Scope 检查失败时一律阻断。
   - 任意 Bash / `run_command` 脚本不做不可靠的静态写路径猜测，默认不由该 Hook 覆盖。消费方必须在四锁记录中写明此旁路，并用沙箱、提交门禁等措施补足；不能将模板存在视为锁已验证。
5. **安全闭环回收（Prune）**：
   - 工单验收合并后，安全卸载工作目录、Scope 元数据与关联分支；未提交/未合并改动保护需显式 `--force`。
   - `legacy-external` 仓外旧树只读兼容、绝不搬迁，按路径原地安全清理并支持 `--delete-branch`（只 `-d` 不强删）。
6. **只读复核零写验证（Verify-Zero-Write）**：
   - `verify-zero-write <W> [--shadow <relpath>]... -- <cmd>` 外置 `/tmp`、隔离 `HOME/XDG_*/GIT_CONFIG_GLOBAL`、默认 `GIT_OPTIONAL_LOCKS=0` 阻止 `git status` 刷新 `.git/index`；
   - 可选 `--shadow` 物化可写运行态文件，并以 `find "$W" -newer "$MARKER"` 实证目标树零写入；发现写入即非零退出。

---

 7. **主工作树落位守卫（Guard / Scope Check）**：
    - 主工作树停在非 `main`/`master` 分支时给出 `MAIN_WORKTREE_NON_MAIN_BRANCH`：有活跃 `.worktrees/*` 并发托管树默认阻断，单树默认告警；非主干且无 Scope 元数据时告警 `UNREGISTERED_FEATURE_BRANCH`；
    - `--main-worktree-policy allow|warn|block` 可显式覆盖默认策略（非法取值 Exit 2）；`guard` 为独立只读入口，`scope check` 已内含同一判定，两者 JSON 的 `ok` 仍只由 `violations` 决定；
    - 仓库级 Git 钩子模板 `hooks/examples/git/`（pre-commit / post-checkout）由消费方审阅后显式安装；post-checkout 只即时告警，真正的阻断点在 pre-commit。

---

## 3. CLI 命令指南

```bash
# 1. 为工单分配隔离工作区（可选绑定允许修改的 glob 范围）
baton-worktree allocate 05-feat-login --scope "src/auth/**,tests/auth/**" --owner arch --session-id "$BATON_SESSION_ID"

# 1b. 以三段式分支创建托管树（硬拦截 main/master，强制落仓内 .worktrees/<slug>）
baton-worktree create feat/auth/login --scope "src/auth/**" --owner impl --base main [--link-runtime .uv]

# 2. 列出隔离工作区（--all 显式分类 main / managed / legacy-external）
baton-worktree list [--all] [--json]

# 3. 全景巡检：僵尸树 / dirty / TTL / Scope 越界 / 热点文件重叠 / 仓外未登记树
baton-worktree audit [--base main] [--ttl-hours 72] [--strict] [--json]
# --strict 将 legacy-external 且无 scope 元数据的树标为 unregistered 并阻断；显式 --fail-on 维持原精确语义

# 4. 为已有工作树声明、查看或单树快速拦截 Scope 边界
baton-worktree scope set --path ../repo-worktrees/feat-x --include "units/foo/**"
baton-worktree scope show 05-feat-login
baton-worktree scope check [--path <dir>] [--staged] [--files <p1,p2,...>] [--file <path> ...] [--owner <lane>] [--session-id <id>] [--protect-main] [--allow-main <globs>] [--require-scope] [--main-worktree-policy <allow|warn|block>] [--json]

# 4b. 主工作树落位守卫（只读，供 post-checkout / pre-commit 调用）
baton-worktree guard [--path <dir>] [--main-worktree-policy <allow|warn|block>] [--json]

# 示例 A：Git pre-commit 钩子（仅拦截当前 worktree 暂存区越界与主干源码直写）
baton-worktree scope check --staged --protect-main --allow-main "docs/**,*.md"

# 示例 B：AI Agent PreToolUse 写前快速拦截（零 Git 子进程快路径，支持相对/绝对路径）
baton-worktree scope check --file "$TARGET_FILE" --protect-main --allow-main "docs/**,*.md" --json

# Scope 声明可以锁定 lane 与唯一写入 session；写者锁用 scope transfer 显式移交（只改 owner/session，baseSha 非空也放行）
baton-worktree scope transfer 05-feat-login --owner impl --session-id "$NEXT_WRITER_SESSION_ID"
# 协调方授权（handoff 认领自动移交）免持锁自证时追加 --force
baton-worktree scope check --file "src/file,with-comma.js" --owner arch --session-id "$BATON_SESSION_ID" --json

# 多宿主 PreToolUse 适配器（消费方复制 hooks/examples 中对应的 Hook 配置）
node "$(lab path worktree)/hooks/scope-hook.mjs" --host codex --require-scope --protect-main --allow-main "docs/**,*.md,.handoffs/handoffs/*.md,.handoffs/receipts/*.md"

# 5. 查看特定隔离区内的 Git 状态
baton-worktree status 05-feat-login

# 6. 任务完成安全回收
baton-worktree prune 05-feat-login

# 7. 只读复核零写验证（实证目标树零写入，失败非零退出）
baton-worktree verify-zero-write .worktrees/05-feat-login -- git status --short
baton-worktree verify-zero-write .worktrees/05-feat-login --shadow .pytest_cache -- pytest
```

三种宿主适配器均调用上述 Scope CLI；`--host` 控制各自 Hook 的输入/输出协议。建议配置 `--require-scope --protect-main`，并由消费方按本仓策略设置 `--allow-main`。WorkBuddy 配置使用 `.codebuddy/settings.json`；Antigravity App、CLI 和 IDE 使用工作区 `.agents/hooks.json`；Codex 使用 `.codex/hooks.json`。模板命令中的 `$(lab path worktree)` 适用于 POSIX shell，Windows 消费方应替换为 ReasonWeave Unit 的绝对路径。

Scope Hook 覆盖的是识别出的原生文件写入/编辑工具，以及带有明确文件操作名称和路径参数的 MCP 工具。Shell 命令可以通过重定向、脚本、别名或子进程写文件，通用静态提取无法可靠证明目标路径；默认配置不匹配 Bash / `run_command`，消费方需记录并补齐该旁路。Hook 加载/信任状态也必须在实际客户端中核验。

仓库级落位守卫另有 [Git 钩子模板](hooks/examples/git/README.md)（`pre-commit` / `post-checkout`），需消费方审阅后显式安装；`post-checkout` 只能即时告警（Git 不因其退出码回滚 checkout），`pre-commit` 的 `scope check` 才是真正阻断 `MAIN_WORKTREE_NON_MAIN_BRANCH` 的位置。Git 没有可否决分支创建的 pre-checkout 钩子，Bash 中的 `git switch -c` / `git worktree add` 须在四锁记录中登记为旁路。

### Codex 沙箱与 `.git` 最小写权限

Codex 沙箱默认将 `.git` 设为只读，以阻止 Agent 写入或替换 `.git/hooks`。linked worktree 的索引锁与 `baton-worktree scope` 元数据位于主仓 `.git` 公共目录，因此即使工作树代码可写，沙箱内执行 `git commit` 或修改 Scope 元数据仍可能被拒绝。

1. **默认推荐**：保持 `.git` 只读。沙箱 Agent 在工作树内修改代码并运行测试；提交、索引写入和 `scope set` 由宿主或协调方执行。
2. **确需 Codex 自提交时**：在 Codex `writable_roots` 中仅添加主仓 `repo/.git` 与该 linked worktree 对应的 `repo/.git/worktrees/<slug>`。不要授权父级工作目录或整个 workspace。该授权包含 Git 元数据写入能力，应只为明确需要提交的任务启用。

主仓 `main` 上确需编辑交接 Markdown 时，示例 Hook 只放行 `.handoffs/handoffs/*.md` 与 `.handoffs/receipts/*.md`，以及既有文档白名单；严禁放行 `.handoffs/**`，以保护 `.secrets/`、`.locks/` 与 `logs/` 等运行态内容。更推荐通过 `baton_new --body` / `baton_new(body=...)` 在创建时写入正文，避免另行编辑工单文件。

WorkBuddy 在新设备安装 ReasonWeave 或升级既有设备时，可复制仓库随包分发的 [WorkBuddy 安装与升级提示词](../../docs/WORKBUDDY-INSTALL-UPGRADE-PROMPTS.md)。提示词将全局适配器检查与消费项目级 Hook 合并、加载和验证分开处理。

---

## 4. 目录结构约定

```
<project-root>/
  ├── .git/
  │   └── reasonweave-worktree-scopes/  # Scope 声明存储（零工作区污染）
  ├── .gitignore                        # 自动声明 .worktrees/
  └── .worktrees/                       # 物理隔离目录（Git 忽略）
      ├── ticket-101/                   # allocate 分支: ticket/ticket-101
      ├── feat-demo-smoke/              # create 分支: feat/demo/smoke (slug 化)
      └── ticket-102/
```

### 安全兼容说明

allocate 使用原样的合法任务 ID，始终登记 Scope。create 以三段式分支（前缀白名单 `feat/fix/docs/test/chore/arch`，小写）创建托管树，硬拦截 `main/master`，slug 经安全白名单校验并强制落仓内 `.worktrees/`。重入不覆盖已有登记，指定不同 owner 或范围时先协调。外部树用 scope set ID --path PATH 显式绑定，`list --all` / `audit` 统一归类为 `legacy-external`（`legacyKind` 保留 `codex/sibling/other` 细节），只读兼容、绝不搬迁，回收按路径原地安全清理。prune 要求登记、分支和路径一致，即使 --force 也保留锁定、含忽略文件及未知目录。旧树先人工核验再补登记。--force 仍可丢弃已登记分支的普通脏改动和提交，仅限明确授权的手工操作。自动化不得调用强删或 clean-all。

### Delivery v1 (opt-in)

Run `baton-worktree delivery --json` from a registered task checkout. Read-only GitHub.com adapter using gh. Install the following as .reasonweave/delivery.json through project review, adjusting all six mandatory fields. Extra keys, unknown versions, duplicate names and empty check lists fail validation. The executable validator is policy() in delivery.mjs.

    {"version":1,"repository":"owner/project","base":"main","checks":["governance"],"gates":["15-worktree-scope"],"maxActive":3}

checks are exact GitHub Actions job names. gates are required children of the Git pre-commit dispatcher (empty list means not applicable). maxActive counts linked checkouts. Exit 0 covers local prerequisites and CI only. Exit 1 requires inspection of state and blockers. Exit 2 indicates invalid arguments. Fetch missing history before retrying BASE_FETCH_REQUIRED. Requery after transient GITHUB errors. A missing policy or unsupported host does not authorize delivery. Hook file presence does not prove execution. Never infer approval, audit, release or retirement from ok.

Place the reviewed example beside the primary checkout's .git as .reasonweave/delivery.json and commit it. With policy enabled run git fetch origin main and verify the remote SHA before baton-worktree allocate ID --owner LANE --base origin/main --scope 'src/**' --json. Ignore .worktrees/ in advance. No cache sharing. Conservative prefix collisions require coordination. EEXIST means wait and inspect the PID in the common Git directory's reasonweave-allocate.lock. After a crash, verify no allocator remains and preserve the lock for investigation before manually moving it aside. Reconcile with worktree list and scope show. Policy blocks automated prune. Use baton forward ID --scope GLOB --base origin/main --wait for a worktree ticket.


### 租约与证据边界

使用 `baton-worktree scope pause ID --owner LANE` 暂停，`scope resume ID --owner LANE` 恢复，`scope renew ID --owner LANE --ttl-hours 72` 续期。外部树附加 --path。先核对 Baton 身份和正式交接，owner 是角色标签，不能证明会话身份。已暂停的树不能用 renew 解锁。受策略保护的登记禁止通过 set/clear 覆盖。写者锁移交走 `scope transfer ID --owner LANE [--session-id ID] [--force]`（ADR-0040），只改 owner/writerSession，不触 baseSha/作用域；`--force` 为协调方授权。策略树禁止 prune，保留到独立复核。

delivery 的 ciPassed 只针对 checkedSha，ok 只覆盖本命令可验证的检查。声明了必需本地 gates 时，文件存在也不能证明执行，返回 HOOK_EXECUTION_UNVERIFIED 和退出码 1。保留 gates 清单，独立核对真实门禁日志及审计回执。deliveryReady、mergeAuthorized、retireAuthorized 均保持 false，禁止据此合并或清理。

Delivery reports requiredGates for Git's effective hooks directory. A present file has no execution authority. hookEvidence describes committed objects only. Empty policy gates, PRECOMMIT_D and missing or unusable files block verification.
