<!-- adr-template v1.0 · tier: standard · source: reasonweave/units/adr -->
# ADR-0039: 仓库级工具链版本锁定、独立 Prefix 安装与 CLI 自动分发

- **状态（Status）**：Accepted
- **Supersedes**：无（在 ADR-0032 / ADR-0034 与 Playbook §30 之上产品化落地，不改变 `.reasonweave/consumer.json` 精确版本锁定语义）
- **日期**：2026-12-16
- **决策人**：用户 + Agent
- **关联证据**：消费方 Cowbell-Math-Pad 反馈（全局 `reasonweave` 升级 `2.17.3 -> 2.18.0` 触发 `30-orphan-guard` / `TOOLCHAIN_ERROR` 阻断）；`bin/toolchain-dispatch.mjs`、`bin/toolchain-use.mjs`、`bin/lab.mjs`、`bin/consumer.mjs`、`units/preflight/templates/pre-commit`、Playbook §30

## 1. Context（背景 / 问题）

消费方仓库在 `.reasonweave/consumer.json`、`scripts/check-toolchain.mjs`、CI 与文档中精确锁定 ReasonWeave 版本（例如 `2.17.3`），以保证提交门禁与团队环境一致。然而开发者本机普遍采用全局 `npm install -g reasonweave@latest`：

1. 一旦上游发布新版本并升级本机全局安装（例如 `2.17.3 -> 2.18.0`），消费方仓库内的 `rw`/`lab`/`baton`/`lab-orphan` 与 `pre-commit` 门禁立刻命中新全局版本，被 fail-closed 校验拦截（`TOOLCHAIN_ERROR` / `INCOMPATIBLE`）。
2. Playbook §30 已规定「每个项目独立 prefix 安装、子进程 `PATH` 首位放对应 bin、禁止 `npm link` 到任务树」，但缺少一等 CLI 命令与自动分发机制，导致消费方只能被动手工跟进升级 PR 或手动拼接 `PATH`。

## 2. Decision（决策）

在不削弱 fail-closed 语义、不改变 `.reasonweave/consumer.json` 精确版本（`^\d+\.\d+\.\d+$`）契约、不污染全局环境且不要求消费方手工改 `PATH` 的前提下，落地仓库级工具链固定与自动分发链路：

### 2.1 完整链路：版本解析 → Prefix 安装 → PATH 命中 → 门禁命中

1. **版本解析（Version Resolution）**：
   - 各 CLI 入口启动时从 `process.cwd()` 向上查找最近的 Git 仓库根（或含 `.reasonweave/consumer.json` 的目录），读取 `.reasonweave/consumer.json` 的 `version` 字段。
   - 保持 `bin/consumer.schema.json` 的精确 semver 契约（`^\d+\.\d+\.\d+$`）；未声明或无配置文件时，不介入分发，保持既有行为。
2. **独立 Prefix 存储与核验（Isolated Prefix Store）**：
   - 默认存储目录为 `~/.reasonweave/versions/<X.Y.Z>/`（经 `os.homedir()` 计算；可通过 `REASONWEAVE_HOME` 环境变量重定向以支持隔离单测与 CI）。
   - 安装通过隔离的 `npm install --prefix <dir> --no-audit --no-fund reasonweave@<X.Y.Z>` 完成（支持 `--from <tarball|dir>` 用于离线/单测），严禁 `npm link`，不写入全局 npm prefix。
   - 执行前必须校验目标 prefix 中 `package.json` 的 `name === "reasonweave"` 且 `version === <X.Y.Z>`，以及对应 bin 入口文件存在且位于该包根内（沿用 ADR-0032，不盲目执行未知二进制）。
   - 平台布局：POSIX 为 `<prefix>/bin` 与 `<prefix>/lib/node_modules/reasonweave`；Windows 为 `<prefix>` 与 `<prefix>/node_modules/reasonweave`。
3. **一等命令：`rw use` / `lab use`**：
   - `rw use`：读取当前仓 `.reasonweave/consumer.json` 中的 `version`，自动安装并校验对应 prefix（不修改仓内文件）。
   - `rw use <X.Y.Z>`：校验精确版本号 → 安装并校验独立 prefix → 写入/更新 `.reasonweave/consumer.json` 的 `version`（保留 `deliveryRequired` 等合法字段；传 `--install-only` 时仅安装 prefix，不写仓内文件）。
   - `rw use --status [--json]`：只读汇报当前运行版本、仓库锁定版本、prefix 安装与校验状态及对齐指引。
   - `rw use --print-bin`：输出已校验的 pinned bin 目录路径（未安装则非零退出，供 Hook / CI 脚本消费）。
   - `rw use --exec -- <cmd...>`：在 pinned bin 置于 `PATH` 首位的子进程环境中执行指定命令。
4. **全 CLI 自动分发与 Fail-Closed 门禁（Auto-Dispatch）**：
   - 共享模块 `bin/toolchain-dispatch.mjs` 接入全部 CLI 入口（`lab.mjs`、`handoff.mjs`、`lab-orphan.mjs`、`worktree.mjs`、`spec-guard.mjs`、`clean-runner.mjs`、`adr-init.mjs`、`skills.mjs`）。
   - **豁免条件**：已在目标版本转发上下文内（`REASONWEAVE_DISPATCHED_VERSION === 当前版本`）、执行 `rw use` / `lab use` 本身、显式上游开发模式（`REASONWEAVE_DEV_ROOT` 指向当前包根）、或仓内未声明 `.reasonweave/consumer.json`。
   - **已安装且校验通过**：将 `<prefix>` 对应的 bin 目录置入子进程 `PATH` 首位，并通过 `process.execPath` 直接拉起目标 prefix 内对应的 `.mjs` 入口，透传参数与退出码。即使被调旧版本（如 `2.17.3`）本身不含分发器，其所有子进程（`lab doctor`、`lab path`、`30-orphan-guard`、项目 `check-toolchain.mjs` 等）也因继承了前置 `PATH` 而自动命中 `2.17.3`。
   - **未安装或校验损坏（Fail-Closed）**：默认以非零状态码（Exit 1）阻断执行，并输出可操作对齐指引：当前全局/运行版本、仓库锁定版本（含配置文件路径）、一键安装命令（`rw use` / `rw use <ver>`），以及仅在消费方有意跨版本操作时使用的显式放行变量 `REASONWEAVE_ALLOW_VERSION_MISMATCH=1`。
5. **Pre-commit 门禁联动**：
   - 存量消费方无需修改任何 Hook：只要 Hook 调用 `rw`/`lab`/`baton`/`lab-orphan`，全局新版本会自动分发至已安装的 pinned prefix（未安装则 fail-closed 阻断）。
   - `units/preflight/templates/pre-commit` 增加可选前置探测：若仓内存在 `.reasonweave/consumer.json` 且本机 `rw` 可用，优先将 `rw use --print-bin` 置于 Hook 进程 `PATH` 首位（若未安装则直接报错阻断，透出对齐指引）。

## 3. Consequences（影响与取舍）

- **正面**：彻底解决全局 `latest` 升级击穿消费方 pin 的问题；无需手工改 `PATH`、无需 `npm link`；跨版本并存零冲突；未对齐时仍严格 fail-closed 并给出清晰自愈命令。
- **代价**：当全局版本与仓内 pin 不一致时，单次 CLI 调用增加一次约 30–50ms 的子进程转发开销；要求全局安装版本包含分发器（本 ADR 落地版本起）才能自动调度旧版 prefix。
- **兼容性**：无 `.reasonweave/consumer.json` 的仓库零行为变化；`.reasonweave/consumer.json` 的 exact pin schema 零变更。

## 4. Verification（验证标准）

1. 隔离沙箱端到端测试（`os.tmpdir()` + 独立 `REASONWEAVE_HOME` + 两个真实打包版本的 tarball）：
   - 声明旧版本（如 `2.17.3`）→ 执行 `rw use --from <tarball>` → `rw --version`、`lab --version`、`baton --version`、`lab-orphan --version` 与真实 `git commit`（含 `pre-commit`、`30-orphan-guard` 与模拟 `check-toolchain.mjs`）全部命中 `2.17.3`；
   - 外层全局包切换为新版本（如 `2.18.0`）后，同一消费方仓库内上述命令与 `git commit` 仍稳定命中 `2.17.3` 并通过；
   - 反向测试：未安装 prefix 或 prefix 损坏时，CLI 与 `pre-commit` 均 fail-closed（Exit 1）并输出当前版本、锁定版本与 `rw use` 对齐指引；仅显式设置 `REASONWEAVE_ALLOW_VERSION_MISMATCH=1` 时放行。
2. Windows 跨平台布局模拟测试：覆盖 `<prefix>`（非 `<prefix>/bin`）、`;` 路径分隔符、大小写不敏感路径与 `CRLF` 配置文件解析。
3. 全仓回归：`npm test`、`tests/cli-contract.test.mjs`、`lab doctor` 与 `.githooks/pre-commit` 全绿。
