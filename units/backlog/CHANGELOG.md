# Backlog System Changelog

## [Unreleased] - 2026-12-11

- 明确技术隐患四问不约束用户要求、待决策项和普通未来构想；统一交互 / headless 写入授权，并将事实性风险主张与未验证假设分开；默认只注入活跃 Backlog 摘要和当前条目。

## [2.10.0] - 2026-12-09

- **摘要检索优化与文档精简**：优化 `backlog-cli.mjs` 摘要查找性能，精简 `units/backlog/AGENTS.md` 至指针预算。

## [2.6.3] - 2026-12-06

- **CLI 参数 Fail-Closed 加固 (`backlog-cli.mjs`)**：全子命令优先响应 `--help` / `-h` 与 `--version` / `-v`；接入 `bin/cli-args.mjs` 拦截值参数吞并 `--flag`（如 `--dir --json`）与未知选项，并支持参数置于位置参数之前。

## [2.5.0] - 2026-12-05

- **关闭契约收敛（ADR-0022 P0）**：统一为「保留文件 + terminal `status`」，`cancelled` 等终态纳入统一判定；`list` / `status` 默认只统计活跃条目，`list --all` 查看归档，JSON 新增 `active_count` / `closed_count` / `total_count`；README §3/§6、AGENTS、模板与接入提示词同步，纯输出变更，调用方需按发布说明迁移。

## [2.5.0] - 2026-12-02

- **跨平台公开 CLI (`backlog-cli.mjs`)**：新增 `lab backlog <list|status|show|add>` 纯 Node.js CLI（支持 `--json`、`--dir`、CRLF frontmatter 解析与 Windows 安全文件名 slug），新增 `tests/backlog-cli.test.mjs` 回归测试。
- **三态捕获决策表与汇报示例**：将 `README.md` §2 压为「用户明确要求 / 交互主动发现 / 无人可问」三态决策表，并补充“本轮不打断、末尾呈批”示例。
- **动态路径清理**：清除 `README.md`、`AGENTS.md` 与 `templates/*.md` 中 `~/Documents/Skill/backlog-capture/` 与 `~/Documents/lab/...` 硬编码，统一使用 `$(lab path backlog)` 与公开 CLI。

## v2.4.0 (2026-12-03)

- **依赖就绪队列与一键关单 (`backlog-cli.mjs`)**：新增 `lab backlog ready [--dir <repo>] [--json]`，解析 `docs/backlogs/[0-9]*.md` 中的 `dep_on` 与 `status`，仅输出未关闭且无未完成前置依赖的可开工列表；新增 `lab backlog close <id>` 支持一键将条目状态更新为 `closed`。

## v2.0.0 (2026-12-01)

- **全仓 Lockstep 版本收口**：随 ReasonWeave 2.0 统一版本号策略，`VERSION.md` 同步对齐至根目录 `package.json`（`v2.0.0`）。

## v1.2.0 (2026-11-06)

- **《Agent 自主治理与隐患嗅探规范》（Autonomous Governance Spec）发布**：新增 `AUTONOMOUS-GOVERNANCE.md`，将 AI Agent 从被动工具人升级为具备系统免疫感知的架构协作者。
- **三态分流漏斗**：严格规范 In-Scope（原地修复补测）、ADR（规则/底层事实变更）、Backlog（越界/长跑/需人类拍板）。
- **立项合理性四问**：越界否、事实度量否、雪崩风险否、机器可判否。
- **单句呈批规约**：规范任务汇报末尾的《建议沉淀项》，人类单句“可/准/驳”防线，坚决杜绝静默创建。
- **领域插座中立化**：公共侧零业务硬编码，挂载至下游工程 `docs/backlogs/IRONRULES.md` 的领域高敏感嗅探雷区。

## v1.1 (2026-10-11)

- **依赖方铁律泛化**：模块不再预设依赖方（移除 iggle/coreml/swoop/prospero/consul 硬编码枚举与「涉 Swoop/Prospero 条目铁律」），改为**依赖方铁律规范**（`README.md` §4）——不变量（涉依赖方条目必带三行声明）＋通用路由判据＋匿名样例。
- **项目自建铁律**：每个项目建薄数据文件 `docs/backlogs/IRONRULES.md`（依赖方名单 / 声明格式 / 本地约束），模板见 `templates/project-ironrules.md`。
- **`dep_on` 值域**：从固定枚举改为「由项目铁律声明，无依赖填 none」（README §3 / SKILL §2 同步）。
- **新增分发提示词** `docs/existing-project-ironrules-prompt.md`（已接入项目自建铁律、移除照抄的生态仓名），`AGENTS.md` 分发索引补第三份。
- **skill 同步**：`SKILL.md` §4 泛化、description/纪律/路由表去 Swoop/Prospero 字样；`backlog.mjs` USAGE 帮助文本改 `<依赖方|none>`（行为零变更，`--dep-on` 本就收任意串）。
- **模板版本**：entry.md / project-ironrules.md 头部 `v1.1`。

### 迁移说明（针对已接入方）

- **已建 `docs/backlogs/` 的项目**：旧条目原样不动（历史留痕）；新条目 `dep_on` 遵循项目自建 IRONRULES 的值域。项目根 AGENTS.md 里照抄的旧铁律 / 旧枚举段落改为一行指针，见 `docs/existing-project-ironrules-prompt.md`。
- **skill 三客户端**：symlink 指向不变，内容同步生效，无需动作。
- **playbook**：`07-backlog.md` 的「依赖方铁律」指的就是本模块 §4，无需改章。

## v1.0 (2026-10-11)

- 从 `~/Documents/lab/playbook/docs/07-backlog.md` 抽离为独立模块 `~/Documents/lab/backlog/`。
- 规范以 skill（`~/Documents/Skill/backlog-capture/`，三客户端 symlink 单一真相源）实际约定为准。
- 修正 playbook 旧稿与 skill 的三处相反约定：`B-NNN` → 数字 id；按主题聚合 → 一任务一文件；改状态 append-only → 关闭即删文件。
- playbook 该章降级为「指针 + AEF 接线」（路由边界表 + 落地动作），不再含通用规范。

### 迁移说明（针对已接入方）

- **skill 三客户端**（`~/.workbuddy/skills`、`~/.agents/skills`、`~/.claude/skills` 的 `backlog-capture`）：symlink 指向不变，无需动作；仅 `SKILL.md` 的「唯一事实源」指针从 `DESIGN.md` 改为本模块 `README.md`。
- **playbook 项目**：`docs/07-backlog.md` 已改为指针，通用规范以本模块为准。
- **consul / 各仓已有 `docs/backlogs/`**：条目格式本就是 skill 的数字 id 约定，无需迁移；如存在按 playbook 旧稿 `B-NNN`/主题聚合写的条目，保持原样，新条目按本模块写。
