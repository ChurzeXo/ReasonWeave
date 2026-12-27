# units/skills 变更日志 (CHANGELOG)

## [2.26.0] - 2026-12-27

- 按渐进式披露拆分 `rw-start/SKILL.md`（13,468B → 5,383B，-60.0%），低频细则下沉至 `references/window-protocols.md`。

## [2.16.1] - 2026-12-13

- 文档更新。修正版本指针，补充自定义技能保留说明。

## [2.16.0] - 2026-12-13

- Distinguish consumer source review from execution authority.

## [2.15.0] - 2026-12-13

- Separate consumer gate facts, hints and Host discovery.

## [2.14.0] - 2026-12-13

- Document static consumer diagnostics, isolated pin migration and recovery.

## [2.13.0] - 2026-12-13

- activate project delivery policy from rw-start and rw-close.

## [2.12.1] - 2026-12-12

- `rw-start` 按交付物判断完成，取消固定尾注。同步 `session-window-sop` 与 `rw-close`，等待外部条件默认留在本窗，仅跨窗续办时输出接力提示。

## [2.12.0] - 2026-12-12

- 按真实路径识别 npm 软链接启动的 skills 与 lab-skills。

## [Unreleased] - 2026-12-11

### Changed
- `rw-start` 补充可证伪的高目标拆解、需求复述、最小鲁棒实现与实证核验指引。

## [2.10.0] - 2026-12-09

### Added
- `lab skills install --client workbuddy`：与 `codex`、`claude-code` 并列，挂载到 `.workbuddy/skills`（`--project` 相对 cwd，`--global` 相对用户 home）；保留同名拒绝覆盖、同源软链幂等识别与 `--copy` 物理复制。
- `rw-start` 新增 Restate Gate；`rw-audit` / `rw-audit-matrix` 明确独立新窗与实证分层标准。
- 新增 `tests/agent-docs-budget.test.mjs`，锁定根 `AGENTS.md`（≤10KB/120L）与 `CLAUDE.md`（≤3KB/60L）体积预算门禁。
- 同步 `--help` 与未知 client 报错文案；新增沙箱测试覆盖 WorkBuddy 项目/用户级挂载、SKILL.md 可读、拒绝覆盖与物理复制。
- 补充 WorkBuddy 安装文档：明确这是 Skill 目录挂载，调用以 WorkBuddy 原生 Skill 加载/选择器为准，不提供字面 `/rw-*` 斜杠命令。

## [2.8.2] - 2026-12-07

### Changed
- `rw-start` 可从只读投影的 worktree 列表自动定位唯一匹配的特性工作区；`rw-close` 与 `session-window-sop` 明确 tracked continuation 文件的 anchor 后单独提交顺序。
- 对齐 `rw-start` 达标裁决文案与自动执行 `rw-close` 的规则。

## [2.8.1] - 2026-12-07

### ① 版本摘要与升级影响
- `rw-start` 增加每轮目标回报，并在证据确认全部达标后自动调用 `rw-close`。本次未改 `STUB_BODY` / `stub:sha256`，消费方无需重跑 `baton install`；MCP 客户端无需 Refresh/Restart。

### ② 按 Unit 分类变更（Changed）
- **skills**：新增每轮唯一目标、逐条验收证据与窗口裁决契约；同步 `session-window-sop`、技能索引与契约测试。达标后自动关窗，明确受阻则列明缺失条件并等待用户确认。
- **backlog / repo preflight 配置**：两条旧 backlog 补齐既有 frontmatter，新增根级 `preflight.conf` 声明 YAML frontmatter 格式，使 A1–A6 探针按本仓规范运行。

### ③ 客观验证证据（E1）
- `env -u CODEX_SESSION_ID -u CODEX_THREAD_ID -u CODEX_TOOL_CALL_ID npm test`：Exit 0。
- `node bin/lab.mjs preflight run`：Exit 0，22 条 backlog 格式通过。
- `npm_config_cache=/private/tmp/reasonweave-npm-cache npm pack --dry-run`：Exit 0，`reasonweave-2.8.1.tgz` 预览共 294 个文件，压缩包约 969.5 kB。
- `node units/handoffs/handoff.mjs link --check`：Exit 0，10 个 Unit 版本与 `stub:sha256:a34afaba` 一致。

### ④ 兼容与注意事项
- 自动关窗仅在每项验收判据均有新鲜证据、测试和门禁通过且无未解决提交问题时触发；不依赖客户端自定义命令配置。明确受阻仍需用户确认后关窗。

## [2.8.0] - 2026-12-07

### Added
- 新增对称关窗技能 `rw-close`（`catalog/rw-close/SKILL.md`）：与 `rw-start` 成对落地固定三步收尾协议（核验干净工作树与 Exit 0 验证证据 → 持久化当前分支绑定 `continuation` 的 `branch`/`anchor_commit`/`## 断点摘要`/`## 已锁定约束`/`baton progress` → 输出极简 `/rw-start` 接力提示词并明确声明关窗）。

### Changed
- 同步更新 `rw-start`、`session-window-sop` 与 `units/skills/README.md` 索引，纳入 `rw-close` 关窗入口、分支绑定 `anchor_commit`、`## 已锁定约束` 投影与精简默认投影说明。

## [2.6.3] - 2026-12-06

- **CLI 参数 Fail-Closed 加固 (`skills.mjs` + `bin/task-brief.mjs` + `bin/review-package.mjs`)**：`install` / `list` / `check` / `brief` / `review` 均支持 `--help` / `-h` 零副作用打印至 stdout，并拦截未知选项与空 `--client` 取值。

## [2.5.2] - 2026-12-06

### Added
- Claude Code 安装目标 `--client claude-code`：工作流 Skills 可在 Claude Code 中作为 `/rw-*` 原生命令使用；Codex 保持 `$rw-*` / `/skills` 入口。

### Fixed
- Skills 安装器会拒绝覆盖消费方同名技能，并在冲突时避免部分安装。


### Added
- 增加 `--client codex|claude-code` 安装目标；Claude Code 项目/用户级安装到其原生 Skills 目录，可直接调用 `/rw-*`。

### Fixed
- 安装时预检同名目标，拒绝覆盖消费方自有 Skill，并在存在冲突时先失败，避免部分安装。

## [2.5.1] - 2026-12-06

### Added (ADR-0023 / ADR-0024)
- 新增 `rw-start` 入口技能与 `goal-driven-execution` 通用技能：窗口围绕单一可验收目标工作，进度写入项目现有事实源，并支持新窗口复核后续办。
- 新增 `rw-audit` 单工单审计 Skill 与 `rw-audit-matrix` 多维拆单 Skill；后者按项目事实动态定义正交维度，并要求每个维度使用独立工单与审计窗口。
- Skills 指南补充按客户端安装/激活说明，明确 Skill 名称不保证各客户端都提供同名 slash command。

## [2.5.0] - 2026-12-05

### Changed (ADR-0022 P2)
- `session-window-sop` 关窗步骤明确断点摘要写入 `continuation` 工单的 `## 断点摘要` 段（≤3 行），与投影 `breakpoint_summary` 字段形成写入/读取闭环。

### Added (ADR-0022 P2)
- 新增 `session-window-sop` 原子技能：开窗固定前奏（只读投影 → BLOCKED 判定 → 脏工作区检查 → 唯一边界声明 → 基线测试）与关窗固定收尾（门禁 → 原子提交 → `baton anchor` → SSOT 更新 → 提示关窗）。含不可违背铁律、防合理化表与失败停止条件。

## [2.0.0] - 2026-12-01

### Changed
- **全仓 Lockstep 版本收口**：通过 `bin/version.mjs` 统一读取根目录 `package.json`（`v2.0.0`），`VERSION.md` 同步对齐 `2.0.0`。

## [0.1.0] - 2026-11-23

### 修复 (Fixed)
- **Windows 平台 CLI 入口静默退出 0 缺陷**：
  - 修复 `skills.mjs`、`task-brief.mjs` 与 `review-package.mjs` 中使用 `new URL(import.meta.url).pathname` 与 `process.argv[1]` 比对时，因 Windows 盘符带有前导斜杠 `/C:/...` 导致路径比对恒为 `false` 的问题；
  - 统一替换为标准跨平台 API `fileURLToPath(import.meta.url)`，彻底解决 Windows 环境下 `lab skills list` / `lab skills check` 无输出静默退出的阻断性问题。

### 新增 (Added)
- **初始版本建立**：基于 ADR-0015 架构决策，正式立项 `units/skills` 微观工程原子技能库与分发引擎；
- **官方原子技能目录 (`catalog/`)**：
  - `systematic-debugging`：根因溯源四步法 + 未明根因禁改代码 + 跨组件边界插桩诊断 + 连续 3 次失败架构升级反思；
  - `test-driven-development`：无红测不写生产代码 + 先红后绿再重构 + 严禁提前写实现；
  - `verification-before-completion`：声称完成必须当场执行完整命令核验 Exit 0 + 证据先于主张；
  - `brainstorming`：复杂需求先澄清与方案收敛 + 权衡分析 + 产出极简设计文稿征得人类同意；
- **反合理化阻断表（Anti-Rationalization Shields）**：每个技能均内置针对大模型投机取巧心理的不可违背铁律（Iron Law）与现实对账表；
- **技能体积不变量（Skill Size Invariant）**：单技能主规约严格限制在 20,000 bytes 以内，支持渐进式懒加载；
- **零污染流水线切片工具 (`bin/`)**：
  - `task-brief.mjs`：多任务计划的任务切片提取工具，单任务需求落盘为独立文件；
  - `review-package.mjs`：审查 diff、commit log 与统计摘要打包工具，大 Diff 绝不进入主控上下文；
- **CLI 引擎 (`skills.mjs`)**：
  - 支持 `list`、`install`、`check` 等子命令，无缝对接 `lab skills` 与 `lab-skills`。
