# Changelog - spec-guard (drift-gate)

> **归档编排说明（历史归档）**：本文件按功能版本时间线归档，其中存在两处 `[2.0.0]` 旧条目——`2026-12-01` 为全仓 Lockstep 版本收口记录、`2026-11-14` 为 2.0.0 功能首发记录；前者排在 `2026-11-27` 的 `[2.2.2]` 之前属历史编排错位，并非版本号递增顺序。以下重复 / 日期错乱的旧条目均标注「（历史归档）」，内容逐字保留、不删不改；当前版本一律以根 `package.json` 的 Lockstep SSOT 为准。

## [2.0.0] - 2026-12-01（历史归档）

> **[Unreleased]**：`bin/spec-guard.mjs` 接入 `bin/cli-args.mjs`，为 `init` / `check` / `verify-evidence` / `check-wiring` / `mutate` / `audit-adr` 补齐 `--help` / `-h` 守卫并校验值选项与未知参数。

### Changed
- **全仓 Lockstep 版本收口**：通过 `bin/version.mjs` 统一读取根目录 `package.json`（`v2.0.0`），`VERSION.md` 同步对齐 `v2.0.0`。

## [2.2.2] - 2026-11-27

### Fixed
- **量化声明上下文精准解耦与子句级判定 (ADR-0004 / ADR-0008 / ADR-0009 标定自愈)**：
  - 彻底解决 ADR-0004 方案比较中历史开发机磁盘环境描述（如 `历史开发机 C 盘剩余约 100GB`）、ADR-0008 方案优点中 CLI 单文件大小约数预估（如 `硬件体检 CLI 可执行文件大小约 2MB`、`~2MB`）、ADR-0009 调度与下载规约（`30–60 秒软取消宽限要求`、`禁止 10 秒强杀`、`模型下载规模估计 70GB`）被误当成实测性能主张索要机器信任根凭据的缺陷；
  - 引入子句级上下文提取 `getSurroundingClause` 与多维前缀/后缀正则识别（约数修饰 `约`、`大约`、`~`、`≈`、`左右`；纪律约束 `禁止`、`强杀`、`宽限`、`软取消`；环境与规模 `开发机`、`剩余`、`下载规模`）；
  - 精准保持高敏感度与 Fail-Closed 机制：在同一行/同一表格同时混合设计约束与真实实测声明时，约束被自动豁免，但真正实测数据若缺失凭据或指标未命中仍坚决拦截阻断。

## [2.2.1] - 2026-11-22

### Fixed
- **CLI 版本号与帮助 Banner 动态对齐**：
  - `spec-guard` 帮助 banner 移除硬编码 `v2.0.0`，改为动态读取 `VERSION.md` 事实源；
  - 显式接线 `--version` / `-v` / `version` 命令行选项，避免下发 `--version` 时报错 `未知命令: --version` 且以 exit 1 退出。
- **ADR 状态 Markdown 粗体冒号解析与格式清理**：
  - 修复 `**Status:** Accepted` / `**Status**: Accepted` 因冒号处于 Markdown 粗体内部被误截断为 `** Accepted` 进而导致全景表降级为 `Draft` 的解析缺陷；
  - 提取后统一剔除多余 Markdown 格式符，全景表如实展示 `[Accepted]` / `[Proposed]` 等真实决策状态。
- **零不变量覆盖率空集假绿修复**：
  - 修复当 ADR 未声明任何架构不变量（`totalInvariantsCount === 0`）时，三元表达式分母为 0 误报 `100%` 覆盖率的缺陷；改为空规约输出 `0%`（终端输出 `N/A (未声明架构不变量: 0/0)` 与 `NO_INVARIANTS` 提示）。
- **实测性能数据自述提取精度优化**：
  - 上下文排除：将历史环境说明（如剩余磁盘 `~100GB`）、模型规模背景估计（`30–70GB`）、调度设计约束（超时阈值 `10s`）、二进制体积预估（`~2MB`）等非测量声明精准过滤，避免误当实测性能主张索要机器凭据；
  - 约数估算识别：精准区分波浪号约数（`~100GB`）与数值范围（`410~460ms`）；
  - 精细化忽略粒度：优化 `ignore_patterns`，不再整行误杀，确保同一行中被忽略的阈值不连带屏蔽同行的实测性能指标。

## [2.2.0] - 2026-11-14

### Added
- **门禁增量感知与快速放行 (`templates/pre-commit.d/15-spec-guard`, `bin/spec-guard.mjs`)**：
  - **根除无条件 `--full --strict` 的 footgun 误杀**：在预提交门禁中加入暂存区（Staged）改动感知，当提交仅包含普通业务代码、样式或非架构文档时，门禁于 `< 0.05s` 内极速放行，彻底杜绝全仓历史技术债与长耗时全景扫描阻断日常提交。
  - **按需触发严格对账**：当且仅当暂存区涉及 ADR 架构规约、`spec-matrix.overlay.yml`、`evidence/*.json` 或包含 `@Invariant` 注解的代码时，才激活 `--full --strict` 强对账拦截。
  - **CLI 原生增量检查**：`spec-guard check` 原生支持 `--incremental` / `--staged` 参数，自动根据暂存区差异完成轻量增量评估。
- **性能实测自述与架构约定阈值解耦 (`core/telemetry_authenticator.mjs`, `core/adr-parser.mjs`)**：
  - **Overlay 规则支持**：`spec-matrix.overlay.yml` 支持配置 `telemetry_ignore_patterns`（字符串/正则）与 `telemetry_exempt_adrs`（ADR 编号列表），支持顶层或 `telemetry:` 嵌套语法。
  - **行级内联标记**：支持在 ADR Markdown 行中通过 `<!-- telemetry: ignore -->`（或 `skip`/`convention`/`exempt`）将轮询周期上限、配置参数、超时门限等约定阈值声明为非基准指标，免除机器 JSON 信任根强制校验。
  - **块级范围标记**：支持通过 `<!-- telemetry: ignore-start -->` 与 `<!-- telemetry: ignore-end -->` 对特定配置段落实施整体忽略。
  - **ADR 级显式豁免**：支持在 ADR frontmatter 中声明 `telemetry: exempt`（或 `skip`/`ignore`/`convention`/`false`），或在 overlay 中配置 `telemetry_exempt_adrs`，将特定非量化 ADR 整体标记为 `SKIPPED`。
  - 彻底解耦「**架构约定阈值（SLA/上限/轮询）**」与「**性能跑分实测自述（Benchmark/Telemetry）**」，杜绝消费方被迫为纯文本约定补写伪造基准 JSON。

## [2.1.0] - 2026-11-14

### Added
- **ADR 发现与解析规则项目侧可配置化 (`core/adr-parser.mjs`)**：
  - `findAdrFiles` 支持通过 `spec-matrix.overlay.yml`（或 CLI/选项）配置 `adr_dirs` 与 `adr_id_pattern`。
  - 缺省无配置时自动回退现有四候选目录 (`group/architecture/adr`, `docs/adr`, `adr`, `docs/proposals`) 及 `ADR-\d+`/`^\d{4}-`，保持 100% 零回归。
  - `parseAdrContent` 支持提取 frontmatter `id:` 并采用同一模式解析异构决策编号（如 `DECISION-NNNN`）。
  - 支持 frontmatter `status:` 及 `frozen_states` 状态列表映射，确保 `active|superseded` 状态不会被误判为 `🔒Frozen`。
  - 核心章节标题（Decision, Invariants, Implementation Status）支持别名匹配（如 `## 决定`、`## 验证`）。
- **零覆盖假绿防卫与严格门禁拦截 (`core/matrix-checker.mjs`)**：
  - 根除「0 规约/0 不变量 → 覆盖率 100%」的空集假绿缺陷：`totalAdrs === 0` 时严禁判定健康，强制输出 `coveragePercent: 0` 与 `ZERO_COVERAGE` 警示，`--strict` 与 `--full` 模式下一律 Exit 1 阻断。
- **Git 提交门禁片全面升级 (`templates/pre-commit.d/15-spec-guard`)**：
  - 将未实现的 `check --incremental` 升级为 `check --full --strict`，杜绝非 strict 恒 Exit 0 导致的装饰性空壳门禁。

## [2.0.0] - 2026-11-14（历史归档 · 功能首发记录，与上方 12-01 的 Lockstep 收口条目同号但语义不同）

### Added
- **实测数据自述凭据与机器信任根对账引擎 (`core/telemetry_authenticator.mjs`)**：
  - 静态扫描 ADR 表格与正文中声明的量化性能指标 (`ms`, `s`, `MB`, `FPS`, `%`, `Tokens`, `P95`, `P99`, `INT8` 等)。
  - 强制对齐上位规约 ADR-064 机器信任根模型：命中量化指标的 ADR 必须显式引用 `evidence_ref: evidence/*.json` 及 `digest: sha256:...` / `signature`。
  - 自动检验凭证文件物理存在性与 SHA-256 哈希完整性，杜绝离线篡改。
  - 容差恒等于 $0\%$：比对 ADR 文本自述数值与 JSON 实测字段值，彻底根除 ADR-066 式的文本伪造实测数据漂移。
  - 新增 `spec-guard verify-evidence [ADR-ID]` 子命令与 `--telemetry` 门禁选项。
- **物理代码接线探测与孤儿决策防卫 (`core/wiring_tracer.mjs`)**：
  - 自动解析 ADR `## 2. Decision` 节提取核心架构实体、类名、方法与引擎编号。
  - 严格贯彻 No-Cheat 铁律：排除测试目录 (`src/test/`, `tests/` 等)，在生产源码目录反查真实符号存活性与物理接线。
  - 预热加载生产代码内存缓存，避免海量物理 I/O，极速完成全仓反查。
  - 精准识别 `🔒Frozen` 但生产代码零符号命中的孤儿决策 (`ORPHAN_DECISION`) 并 Exit 1 阻断。
  - 新增 `spec-guard check-wiring [ADR-ID]` 子命令。
- **全景对账热力表与一键三元体检 (`check --full`)**：
  - 覆盖「断言 (Assertion) ↔ 证据 (Evidence) ↔ 接线 (Wiring)」三元闭环。
  - 一键输出全景对账热力表 (Triad Heatmap) 与客观综合裁决 (`VERIFIED`, `TELEMETRY_DRIFT`, `ORPHAN_DECISION`, `DRIFT_DETECTED`)。
- **全量测试套件保障 (`tests/telemetry_authenticator.test.mjs`)**：
  - 包含格式伪造拦截与缺少机器签名熔断双必红守护、0% 容差比对、孤儿决策熔断以及针对 Tappy 仓 ADR-066 的真实端到端抓捕验证。

## [1.1.0] - 2026-11-10

### Added
- **防线 2：变异反向测试契约引擎（Mutation Sensitivity Runner）**：
  - `core/mutation-runner.mjs`：自动化变异注入引擎（端点篡改、布尔倒置、比较取反、返回值破坏），断言测试套件在变异注入后必须爆红（Exit !== 0）；若依然全绿（Exit === 0），判定为回音壁假测试并阻断（`MUTATION_SURVIVED`）。
  - 支持 `spec-guard mutate --file <path> --cmd "<cmd>" [--mutator <type>]` 命令行调用与 cleanContext 清洗机制。
- **防线 3：生产拓扑可达性扫描与孤儿接线门禁 (`--check-callers`)**：
  - 联动 `units/orphan` 的倒排索引与符号引用分类器（`countProductionCallers` / `Classifier.evaluateCallers`）。
  - 凡是在 `spec-matrix.overlay.yml` 或源码中标记为架构 Invariant 的方法，必须在非测试生产代码中找到至少 1 处真实调用者（Production Callers >= 1）。
  - 若只有单测调用、生产调用数为 0，门禁精准阻断并报红：`🚨 架构函数未在生产关键链路接线 (Zero Production Callers)`，强制 Exit 1。
- **单测全量覆盖与实测验证**：
  - `tests/spec-guard.test.mjs`：新增孤儿接线阻断与接入复测、变异反向拦截假测试实测、`orphan` 分类器跨单元联动单测，全量纳入 `npm test`。

## [1.0.0] - 2026-11-10

### 初始发布 (Initial Release)
- **架构定性与落地**：正式收敛 Tappy ADR-060 “半山腰挂起”与“装饰性接线（Shallow Wiring）”事故反思，将 RFC-20261110-SPEC-GUARD-UNIT 落地为通用工程单元。
- **Code-as-Spec-Matrix 动态对账引擎**：
  - 默认以代码为事实源：通过 AST/正则扫描 `@Invariant("ADR-XXX:H-Y")` 注解与 ADR 文本 `## Implementation Status`，在内存中动态构建对账矩阵。
  - 支持 `spec-matrix.overlay.yml` 作为跨端/跨语言协议层按需覆写（Overlay）。
- **严格词界与分隔符锚定（防正则假阳性）**：
  - 在 ADR 解析器与源码标签抽取器中全面实行边界锚定匹配（`(?:^|[^a-zA-Z0-9_-])`），彻底杜绝 `H-1` 误伤 `H-10` 或 `H-1-OBSOLETE`。
- **防伪铁律（No-Cheat Rule）**：
  - 测试类（`src/test/` 等）中对算法原型的直接调用，一律不计入生产可达性证明。
- **空壳接线启发式检测（兼容副作用函数）**：
  - 对无返回值（void/Unit）业务 Entrypoint 采取 WARN 级审计呈现，不硬阻断合法副作用逻辑。
- **CLI 命令行工具**：
  - `spec-guard init`：一键初始化项目配置。
  - `spec-guard check`：对账全仓规约覆盖率与漂移风险。
  - `spec-guard audit-adr <ID>`：针对指定 ADR 输出只读机器审计报告（作为人类批准 Frozen 的客观依据）。
