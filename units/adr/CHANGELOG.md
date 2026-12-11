# ADR System Changelog

## [Unreleased] - 2026-12-11

- ADR 起草改为按相关性加载决策范例，并明确最少充分记录原则；模板不再要求为凑数编造两个备选方案。

## [2.6.3] - 2026-12-06

- **CLI Fail-Closed 加固与 `--dry-run` 预览 (`scripts/adr-init.mjs` + `scripts/adr-registry.mjs`)**：
  - `adr-init` 空参数或 `--help` / `-h` 统一打印帮助并以 Exit 0 退出，不再静默在当前目录初始化 `./adr/`；全部子命令（`reserve` / `check` / `reservations` / `match`）均支持 `--help` / `-h`。
  - `lab adr reserve` 必须提供非空标题（`reserveAdr()` 同步 Fail-Closed 返回 `MISSING_TITLE`），严格校验 `--tier`、`--ttl-hours` 与未知选项（Exit 2），新增 `--dry-run` 只读预览模式不写账本与磁盘；`check --staged` 增加 `--diff-filter=ACMR` 过滤已暂存删除文件。

## [2.6.2] - 2026-12-06

- **同步兼容 `ADR-NNN-*.md` 与 3 列 `INDEX.md` 至召回与占号输出 (`scripts/adr-match.mjs` + `scripts/adr-registry.mjs`)**：
  - `adr-match.mjs` 复用 `adr-registry.mjs` 导出的 `parseAdrFilename()` 与 `parseIndexEntries()`，支持召回 `ADR-NNN-*.md` 与 3 列 Markdown 链接格式 `INDEX.md` 中的 Frozen/Accepted ADR。
  - `reserveAdr()` 新增 `detectAdrStyle()`：当目标仓库既有 ADR 文件或 `INDEX.md` 采用 `ADR-NNN-*.md` + 3 列 `[ADR-NNN](./...)` 风格时，自动按对应风格生成 `suggestedFile`、正文标题（`# ADR-NNN: ...`）与 3 列 `indexRow`，同时保持原有 `NNNN-*.md` + 6 列表格向后兼容。

## [2.6.1] - 2026-12-06

- **兼容 `ADR-NNN-*.md` 命名与 3 列 `INDEX.md` (`scripts/adr-registry.mjs`)**：
  - `parseIndexEntries()` 兼容 3 列及以上 `INDEX.md` 表格，支持从首列 Markdown 链接（如 `[ADR-114](./ADR-114-...)`）或 `ADR-NNN` / `NNN` 前缀提取编号并归一化链接目标路径。
  - `scanAllSightings()`、`checkAdrCollisions()` 与 `manageReservations()` 统一通过 `parseAdrFilename()` 匹配 `/^(?:ADR-)?(\d{3,4})-.*\.md$/i`，按纯数字编号归一化去重与排序，完全向后兼容既有 `NNN-*.md` / `NNNN-*.md` + 6 列表格。
  - 补充 `units/adr/tests/adr-reserve.test.mjs` 回归用例覆盖 `ADR-NNN-*.md` + 3 列 `INDEX.md` 跨 worktree/分支查重、占号与断链检出。

## [2.6.0] - 2026-12-06

- **并发 ADR 编号防撞 (`scripts/adr-registry.mjs` + `adr-init.mjs`)**：
  - 新增 `lab adr reserve "<title>" [--scope <unit>] [--tier <tier>] [--ttl-hours <n>] [--create] [--dir <repo>] [--json]`：基于 `<gitCommonDir>/adr-reservations.lock` 原子文件锁与共享账本，综合扫描当前目录、全部活跃 worktree、所有本地（及可选远程）分支树与 `INDEX.md`，确定性占号下一个 4 位 `ADR-NNNN` 编号。
  - 新增 `lab adr check [--staged] [--include-remotes] [--dir <repo>] [--json]`：预检同号多文件、`INDEX.md` 断链与跨 worktree/未合入分支撞号（撞号返回 Exit 1）。
  - 新增 `lab adr reservations [--release <id>] [--prune] [--dir <repo>] [--json]`：查看、释放或清理过期/已落盘占号记录。
  - 新增沙箱回归测试 `units/adr/tests/adr-reserve.test.mjs`。

## [2.5.0] - 2026-12-02

- **跨平台 Node CLI (`scripts/adr-init.mjs`)**：新增纯 Node.js 版 `adr-init` 实现（原生适配 macOS / Linux / Windows，支持 `--version` / `--help` 与 CRLF 模板归一化），新增 `tests/adr-init.test.mjs` 三档沙箱回归测试。
- **动态路径清理**：清除 `README.md`、`AGENTS.md`、`scripts/adr-init.sh` 及 `templates/*.md` 中的 `~/Documents/lab/...` 硬编码，统一改为 `$(lab path adr)` 与 `lab adr` / PowerShell 动态写法。

## v2.4.0 (2026-12-03)

- **ADR 按改动文件召回 (`scripts/adr-match.mjs`)**：新增 `lab adr match [paths...] [--dir <repo>] [--limit <n>] [--include-accepted] [--json]`，默认读取 `git diff --name-only`，基于 `INDEX.md` 范围与正文路径/关键词匹配返回最相关的 Frozen ADR 编号、标题及 `H-1..H-n` 不变量摘要。

## v2.0.0 (2026-12-01)

- **全仓 Lockstep 版本收口**：随 ReasonWeave 2.0 统一版本号策略，`VERSION.md` 同步对齐至根目录 `package.json`（`v2.0.0`）。

## v1.0.1 (2026-11-17)

- `scripts/adr-init.sh` 修复与加固：支持 `-h` / `--help` / `help` 参数输出规范用法；消除 `$HOME/Documents/lab/adr` 硬编码回退，基于脚本真实物理路径自解析 `ADR_HOME`，防御脱离原路径后的假接线与不可达崩溃。

## v1.0 (2026-10-10)

- 初版发布。三档模板：`adr-light.md` / `adr-standard.md` / `adr-frozen.md`。
- 核心不变量固定：append-only、INDEX 唯一索引、4 位递增编号、注入最近 3–5 条。
- 模板版本化：每个模板头部带 `v1.0`；`INDEX.md` 声明 Adopted 版本。
- `scripts/adr-init.sh` 引导新项目建仓（选档 + 起步 ADR-0001 + 模板副本）。
- 从 `~/Documents/lab/playbook/docs/05-adr.md` 抽离为独立模块；playbook 该章降级为指针 + AEF 接线。
- Tappy `group/architecture/adr/` 成为 frozen 档实例，指向本模块。

### 迁移说明（针对已有项目）

- **playbook 项目**：`docs/05-adr.md` 已改为指针，通用规范以本模块为准；AEF 特有接线保留在原章。
- **Tappy**：原有 `ADR-001..011` + `templates/adr-template.md` 不变；仅 README 顶部新增指针横幅，声明采用 `adr-template v1.0 (tier: frozen)`。
- 旧 ADR 内容**不回迁**，保持原样；新 ADR 按本模块模板写。
