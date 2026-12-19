# Changelog — units/worktree

## [2.25.2] - 2026-12-19

### Fixed & Changed
- **Scope Hook 防 pinned worktree 反向降级**：`hooks/scope-hook.mjs` 调用同目录 `worktree.mjs` 执行 `scope check` 时显式设置 `REASONWEAVE_ALLOW_VERSION_MISMATCH=1`，避免目标 worktree 的 `.reasonweave/consumer.json`（如 2.17.2 pin）将内部调用降级到旧版 CLI，导致 `--file/--owner/--session-id` 不兼容误拦。用户显式执行 `baton-worktree` 仍保留版本锁分发。
- **`scope check` 会话 lane 解析下沉（pre-commit/适配器兼容）**：当 `scope.owner` 已设置但未显式传 `--owner`/`HANDOFF_LANE` 时，CLI 从会话 env（`BATON_SESSION_ID`/宿主会话变量）定位 `.handoffs/.sessions/<sessionId>.json`，按主仓根优先、工作树本地回退解析 lane；与 `scope-hook.mjs` 语义对齐。显式错误 owner/HANDOFF_LANE/session 仍 fail-closed 返回 `owner_mismatch`。

## [2.25.0] - 2026-12-18

### Added
- **主工作树落位守卫**：`scope check` 与独立 `guard` 子命令新增落位判定——主工作树停在非 `main`/`master` 分支时给出违规码 `MAIN_WORKTREE_NON_MAIN_BRANCH`（有活跃 `.worktrees/*` 并发托管树默认阻断，单树默认告警）；非主干且无 Scope 元数据时告警 `UNREGISTERED_FEATURE_BRANCH`。新增 `--main-worktree-policy allow|warn|block` 显式覆盖（非法取值 Exit 2）。JSON 报告新增 `mainWorktreeGuard` / `findings` / `warnings`，`ok` 仍只由 `violations` 决定，既有消费方读取行为不变。
- **仓库级 Git 钩子模板**：`hooks/examples/git/` 新增 `pre-commit`（调 `scope check --staged --protect-main`）与 `post-checkout`（调 `guard --json`，即时告警但不能否决 checkout）模板及安装说明；由消费方审阅后显式安装，不自动注入。

### Changed
- **审计登记巡检**：`audit` 报告新增 `unregisteredWorktrees`（仓外 `legacy-external` 且无 scope 元数据的树），默认与非 strict 只告警；`--strict` 将 `unregistered` 纳入阻断失败集。显式 `--fail-on` 维持原精确语义（不自动新增类型）。文本输出新增 `🚫 unregistered` 标记与补登记/回收提示，JSON summary 新增 `unregistered` 计数。

## [2.17.1] - 2026-12-13

- Scope 展开未跟踪目录并校验重命名两端。Git 状态不可读时阻断。

## [2.17.0] - 2026-12-13

- 交付检查拒绝缺失时间、超期及未来成功记录。

## [2.16.1] - 2026-12-13

- 文档更新。说明逐工作树核对版本锁与交付状态。

## [2.15.0] - 2026-12-13

- Share effective Git gate evidence with consumer diagnostics.

## [2.13.0] - 2026-12-13

- protect ignored files, unregistered paths and owner on reuse.
- delivery v1, read-only local and GitHub evidence.
- opt-in serialized allocation and zero-delimited staged paths.
- protect lease state, separate verified CI from unverified local gates.

## [2.17.3] - 2026-12-15

### Fixed & Changed
- Scope Hook 对每个目标文件按真实路径解析对应 Git worktree，仓外非 Git artifact 不再套用当前仓主干策略；软链指回主仓仍按真实目标拦截。
- `scope check` 新增重复 `--file`、owner lane / writer session 校验与 `owner_mismatch` 拒绝；保留旧 `--files` 逗号列表兼容。
- 三宿主示例将主干交接白名单收窄到 `.handoffs/handoffs/*.md` 和 `.handoffs/receipts/*.md`，补充 Codex `.git` 最小写权限说明。

## [2.18.0] - 2026-12-15

### Added
- **托管树创建 `create`**：新增 `baton-worktree create <type>/<scope>/<desc>`，三段式分支经前缀白名单 `feat/fix/docs/test/chore/arch` 校验，硬拦截 `main/master`，slug 经安全白名单校验并强制落仓内 `.worktrees/<slug>`，拒绝路径逃逸与已存在路径；共享运行时软链支持 `--link-runtime <dir>` 扩展。
- **来源显式分类**：`list --all` / `audit` 将来源归一化为 `main / managed / legacy-external`（`legacyKind` 保留 `codex/sibling/other` 细节）；存量仓外旧树只读兼容、绝不搬迁，`prune` 对 `legacy-external` 按路径原地安全清理并支持 `--delete-branch`（只 `-d` 不强删）。
- **零写复核 `verify-zero-write`**：新增 `baton-worktree verify-zero-write <W> [--shadow <relpath>]... -- <cmd>`，外置 `/tmp`、隔离 `HOME/XDG_*/GIT_CONFIG_GLOBAL`、默认 `GIT_OPTIONAL_LOCKS=0`，可选影子副本，以 `find "$W" -newer "$MARKER"` 实证目标树零写入。

### Changed
- **Scope Hook 会话 lane 解析**：事件携带 `sessionId` 而环境缺 `HANDOFF_LANE` 时，从主仓根 `.handoffs/.sessions/<sessionId>.json` 解析已锁定 lane 作为 owner，避免 `owner_mismatch` 误拦。
- 新增 `create` / `verify-zero-write` 单测与 Scope Hook 会话 lane 解析回归测试。

## [Unreleased]

### Fixed & Changed
- Scope Hook 会话 lane 解析与 hub 落点对齐：`resolveLaneFromSession` 由「只读主仓根 `.handoffs/.sessions/`」改为两级回退——先读主仓根（老会话向后兼容），未命中再读当前工作树根（`--show-toplevel`）。修复 hub 落在工作树本地（workspace=same / 工作树内 `.handoffs`）时，跨客户端接收方新会话写文件被 `owner_mismatch` 误拦的问题。
- `scope check` owner 降级兜底：owner 解析为空（会话 lane 解析失败）但写者锁 session 精确匹配 `scope.writerSession` 时放行，不把「解析失败」误判成「越权」；owner 非空不匹配或 session 不匹配仍 `owner_mismatch`，fail-closed 不削弱。
- Scope Hook 目标文件解析改为按目标文件所在路径解析 git toplevel（target-first），不再仅依赖 `event.workspacePaths[0]` / 事件 cwd 命中的仓库；当 workspace cwd 不可解析但写入目标是绝对路径时，仍按目标文件真实所属仓库执行 scope/main 保护检查，owner lane 解析也优先锚定目标仓库。

## [2.10.0] - 2026-12-09

### Fixed & Changed
- **Scope Hook 载荷解析加固**：加固 `hooks/scope-hook.mjs` 对多宿主工具调用载荷的边界解析并补充回归单测（`tests/scope-hooks.test.mjs`）；精简 `units/worktree/AGENTS.md`。

## [2.9.2] - 2026-12-08

### Changed
- **WorkBuddy 接入说明**：新增可随 npm 包分发的设备安装与升级提示词，并从根 README、使用说明、消费方提示词和本 Unit README 提供入口。提示词区分设备级引擎/适配器与消费项目级 Hook 配置，包含 JSON 合并、客户端加载和实测要求。

## [2.9.0] - 2026-12-08

### Added
- **多宿主 Scope 写入前适配器**：新增统一 `hooks/scope-hook.mjs`，为 Codex、WorkBuddy、Antigravity 原生文件写入与可识别的文件类 MCP 工具调用共享 Scope 检查；附三种宿主配置模板及逐宿主允许/阻断集成测试。Shell 命令写文件未纳入覆盖范围，文档明确记录旁路。

## [2.7.0] - 2026-12-06

### Added
- **单工作树快速 Scope 拦截 (`scope check`)**：新增 `baton-worktree scope check [--path <dir>] [--staged] [--files <p1,p2,...>] [--protect-main] [--allow-main <globs>] [--require-scope] [--json]`，面向 Git `pre-commit` 与 AI Agent `PreToolUse`：
  - 单树隔离语义，仅校验目标 worktree 与目标文件集合，绝不因同仓其他并行 worktree 的越界/脏状态误报；
  - `--files` 模式采用纯 Node `.git` 快速解析（零 Git 子进程，<50ms），支持相对路径、逗号分隔列表及尚未创建的绝对路径；
  - 支持 `--protect-main` + `--allow-main` 主干写保护与 `--require-scope` 强制特性分支声明 Scope。
- **单元测试扩充**：在 `units/worktree/tests/worktree.test.mjs` 新增同仓多 worktree 互不干扰、`--staged`（含 `include`/`exclude`）、`--files`、`--protect-main` 与 `--require-scope` 回归用例。

## [2.6.3] - 2026-12-06

- **CLI 参数 Fail-Closed 加固 (`worktree.mjs`)**：全子命令优先响应 `--help` / `-h`，接入 `bin/cli-args.mjs` 严格拦截未知选项（防止 `clean-all --dry-run` 等误删工作区）、缺失值参数及非法 `scope` 子动作。

## [2.6.0] - 2026-12-06

### Added
- **通用工作树全景巡检 (`audit` & `list --all`)**：基于 `git worktree list --porcelain` 统一盘点 `.worktrees/` 与外部目录（`.codex/worktrees/*`、`../<repo>-worktrees/*` 等），输出 `ahead/behind`、HEAD 是否已合入 `main`（僵尸树区分干净/含未提交改动）、`dirtyCount` 与超期 TTL 告警（默认 72h，支持 `--ttl-hours` 与 `--strict` / `--fail-on`）。
- **Scope 越界与热点重叠预警 (`scope set|show|clear` & `allocate --scope`)**：Scope 声明持久化于 `<gitCommonDir>/reasonweave-worktree-scopes/`（零工作区 untracked 污染），在 `audit` 中检出超范围修改及跨活跃 worktree 热点文件重叠。
- **单元测试扩充**：`units/worktree/tests/worktree.test.mjs` 新增外部工作树巡检、僵尸树/TTL/越界与跨工作树文件重叠回归。

## [2.5.3] - 2026-12-06

### Fixed
- `getRepoRoot()` 优先通过 `git rev-parse --git-common-dir` 解析主仓根目录，避免从 `.worktrees/<id>` 子目录内部调用 `baton-worktree` 时误把工作树自身当成主仓根；`list` 同步基于 `realpathSync` 对齐路径前缀。

## [v2.0.0] - 2026-12-01

### Changed
- **全仓 Lockstep 版本收口**：通过 `bin/version.mjs` 统一读取根目录 `package.json`（`v2.0.0`），`VERSION.md` 同步对齐 `v2.0.0`。

## [v0.1.1] - 2026-11-27

### Fixed
- **诚实分支回收状态报告**：修复 `prune` 子命令在临时分支包含未合并修改且未加 `--force` 时静默吞掉 `git branch -d` 报错并虚报成功的问题；现在明确输出警告并返回 `worktree_removed_branch_retained` 状态与详细错误。
- **单元测试补齐**：新增 `units/worktree/tests/worktree.test.mjs`，常驻校验回收状态诚实性。

## [v0.1.0] - 2026-11-09

### Added
- **初始化发布**：提供基于 Git Worktree 的物理目录隔离调度引擎（`baton-worktree` CLI / `worktree.mjs`）。
- **智能依赖缓存软链接**：原生检测并共享 Node (`node_modules`)、Rust (`target`)、Python (`.venv`) 依赖缓存，杜绝重复全量构建。
- **生命周期核心命令**：
  - `allocate <id>`：单工单安全分配独立目录，自动注入 `.gitignore` 规则，防并发脏污。
  - `prune <id>`：任务完成后安全卸载工作区并支持自动分支清理。
  - `list`：列出当前仓库所有由 Agent 维护的活动隔离工作区。
  - `status <id>`：一键检视指定隔离区内的未提交改动。
  - `clean-all`：清理由于异常中断残留的孤儿工作区。
- **Handoff Workspace Driver 对接契约**：遵循 ADR-0003，作为 Handoff 微内核的标准外部驱动实现。
