# Changelog — units/orphan

## [2.6.3] - 2026-12-06

- **CLI 参数 Fail-Closed 加固 (`bin/lab-orphan.mjs`)**：全子命令支持 `--help` / `-h`，接入 `bin/cli-args.mjs` 校验 `--out` / `--stack` / `--base` / `--candidates` 取值并拦截未知选项。

## [2.5.0] - 2026-12-02

### Added
- **完整支持 `pyproject.toml` 与子目录清单发现**：`OrphanDepsSolver` 新增递归清单发现（覆盖子目录如 `mcp-server/pyproject.toml`），原生解析 PEP 621（`[project.dependencies]` / `[project.optional-dependencies]`）、Poetry（`[tool.poetry.dependencies]` / `dev-dependencies` / `group.<g>.dependencies`）与 uv（`[dependency-groups]`），兼容 CRLF 换行。
- **跨平台 Python AST 导入解析与诚实降级**：优先调用本地 Python（Windows `py -3` / `python`，macOS/Linux `python3` / `python`）通过标准库 `ast` 精准提取括号多行、`import ... as ...` 别名及 `importlib.import_module` 导入；缺失 Python 时降级为增强多行正则，并在报告中显式标注 `engine.python` 与 `engine.fallback`。
- **结构化 `--json` 覆盖率报告与防假绿 `--strict` 门禁**：`lab orphan check-deps` 输出 `scanned / skipped / unsupported` 覆盖详情与 `version` 元数据；`--strict` 模式在存在孤儿依赖、未支持清单或 0 清单覆盖时一律以 Exit 1 阻断。

## [v2.0.0] - 2026-12-01

### Changed
- **全仓 Lockstep 版本收口**：通过 `bin/version.mjs` 统一读取根目录 `package.json`（`v2.0.0`），`VERSION.md` 同步对齐 `v2.0.0`。

## [v1.4.2] - 2026-11-22

### Fixed
- **CLI 版本号与帮助 Banner 动态对齐**：
  - `lab-orphan` 启动帮助 banner 移除硬编码 `v1.0.0`，改为动态读取 `VERSION.md` 事实源；
  - 显式接线 `--version` / `-v` / `version` 命令行选项，避免下发 `--version` 时退出码为 1 或提示未知命令。

## [v1.4.1] - 2026-11-22

### Added
- **M-2 门禁阻断语义与生态别名对账**：
  - `lab orphan check-deps` 与 `scan-secrets` 新增 `--strict` 门禁模式，在检出未导入孤儿包或硬编码高熵凭证时以 exit 1 状态码退出，支持嵌入 CI/Preflight 阻断流水线；
  - `OrphanDepsSolver` 新增 Python PyPI 规范名映射表（如 `python-dotenv` 自动识别 `dotenv` 导入、`pyyaml` 映射 `yaml`、`scikit-learn` 映射 `sklearn`），避免误报在用依赖；
  - `scanSecrets` 增加单行重复命中去重；
  - 新增 `tests/orphan-deps.test.mjs` 夹具单测，覆盖 Python/Node 依赖分析、真实 vs 假凭证过滤与 `--strict` 门禁退出。

## [v1.4.0] - 2026-11-22

### Added
- **新增孤儿依赖与凭证探针（ADR-0011 / ADR-0012 落地）**：
  - 新增 `core/orphan-deps.mjs`：支持 Python (`requirements.txt`) 与 Node (`package.json`) 依赖清单与源码 `import` / `require` 集合对账；
  - CLI 新增 `lab orphan check-deps`：自动检测未导入的孤儿第三方包，物理消除 90%+ 虚假 CVE 报警风暴；
  - CLI 新增 `lab orphan scan-secrets`：扫描硬编码可疑凭证与高熵 Token，识别零调用垃圾假凭证。

## [v1.3.0] - 2026-11-19

### Added
- **反假接线三层正交治理规范与新项目接入模板（沉淀自 Tappy ADR-075 实战）**：
  - `README.md`（§5–§8）与 `units/playbook/docs/19-anti-orphan-vertical-slicing.md`（§4–§5）同步升级，保持单一事实源一致：
    - 确立 **L1 / L2 / L3 三层正交解耦原则**：L1 严格收敛为双向拓扑零差集（含显式 `Tool(name=...)` 注册表与反向幽灵工具拦截）+ 基础结构存在性，明令禁止 L1 追逐无穷表达式/反射黑名单（防 Rice 定理死循环，反射由 OpenGrep SAST 守卫）；L2 在唯一 `.venv` 运行时验证全量路由非空产出、失败传播（`0` / `None` / 异常不吞没）及 `--verify-mutations` 变异自证并接入 CI 与 `preflight.conf` `RECONCILE_CMD`；L3 要求真机/外部设备产出使用非对称 Ed25519（禁对称 HMAC）+ 新鲜度硬门限校验；
    - 确立 **Tier 1（轻量专项）vs Tier 2（全局自查）** 通用触发矩阵；
    - 确立 **Agent 自主识别与呈批开单协议**（本任务新引入断链当场修完复测；越界/历史/跨端断链禁静默跳过或越界硬改，须附 `文件:行号` + L1/L2 复现证据主动询问人类是否 `baton new` 开单）；
  - 新增 `templates/wiring/project-agents-gemini-templates.md`（并在 `templates/wiring/README.md` 索引）：提供新项目 `AGENTS.md`（`<= 12` 行分级自查段）与 `GEMINI.md`（`<= 6` 行执行守卫段）标准复制模板、`preflight.conf` L1+L2 串联参考及 4 项初始化验收清单。

## [v1.2.1] - 2026-11-14

### Added
- **Node.js / ESM 栈 Fast Gate 配方与本仓自举挂载 (ADR-0009 D2/D3)**：
  - 新增 `templates/wiring/pre-commit-node.sh.template`（唯一事实源）：L1 `node --check` 暂存区语法硬校验 → L2 `lab-orphan check-diff --staged` 增量接线对账 → L3 新增导出符号垂直切片提示，支持 `SKIP_WIRING_GATE=1` 紧急豁免；
  - `templates/wiring/README.md`：索引表补充 Node.js/ESM 行，新增「本仓自举挂载」章节（软链命令、SSOT 单向同步约定、实测 1.5s 耗时）；
  - 本仓 `.git/hooks/pre-commit` 已由手写脚本改为软链 `$HOME/dev-templates/hooks/pre-commit-node`，门禁配置不再游离于版本管理之外。

### Fixed
- 清理 `templates/wiring/` 下遗留的验证副本（`miniprogram-route-guard.mjs`、`test_wiring_example.py` 与 `__pycache__/`），恢复模板目录纯净。

## [v1.2.0] - 2026-11-14

### Added
- **联邦分栈反未接线（Anti-Orphan Wiring）模板库与指南 (ADR-0009)**：
  - 新增 `templates/wiring/README.md`：确立联邦门禁分级设计（Fast Local Gate vs Heavy CI Gate）与拒绝高假阳性工具准则；
  - 新增 `templates/wiring/python-parity-test.py.template`：SSOT 装饰器反射 + 内存级集合对等测试（Parity Test）；
  - 新增 `templates/wiring/rust-exhaustive-match.md`：编译器级 `#![deny(dead_code)]` 与穷尽模式匹配策略；
  - 新增 `templates/wiring/swift-periphery.md`：SwiftUI 引用图谱扫描与分级执行策略；
  - 新增 `templates/wiring/miniprogram-route-guard.js.template`：微信小程序 `app.json` 路由闭环轻量探针。

## [v1.1.0] - 2026-11-10

### Added
- **导出符号引用分类器与生产调用者判定接口**：
  - `core/classifier.mjs`：
    - 新增 `CallerKind` 枚举（`PRODUCTION_CALLER`, `TEST_CALLER`, `DOC_CALLER`）；
    - 新增 `isTestPath(filePath)` 路径测试范围判断；
    - 新增 `Classifier.isProductionCaller(ref)` 与 `Classifier.isTestCaller(ref)` 精准分类；
    - 新增 `Classifier.evaluateCallers(references, options)` 聚合判定符号生产接线状态（区分生产接线与单测自测）；
  - `index.mjs`：
    - 作为公共导出入口暴露 `InvertedIndex`, `Classifier`, `ReferenceKind`, `CallerKind`, `isTestPath`, `Solver`, `BlobReader`；
    - 新增 `countProductionCallers(symbolName, options)` 便捷检索接口，供 `spec-guard` 等跨单元直接联动。

## [v1.0.0] - 2026-11-10

### Added
- **Phase 3 门禁工程化全量闭环**：
  - `core/diff-checker.mjs`：实现增量差异扫描引擎，遵循 $O(\Delta)$ 复杂度，秒级提取 `git diff` 新增行并在全仓索引中验证引用；
  - `core/cleaner.mjs`：实现安全修剪清理器，支持 `--dry-run` 统一 patch/diff 结构预览，默认绝对零修改磁盘；
  - `bin/lab-orphan.mjs`：打通 `check-diff`（增量门禁阻断）与 `clean`（受控清理）；
  - `templates/pre-commit.d/30-orphan-guard`：Preflight 门禁钩子模板，接入 `.githooks/pre-commit.d/` 自动阻断孤儿代码入库；
  - `templates/ci/orphan-guard.yml`：GitHub Actions CI 增量检查工作流模板；
  - `tests/phase3-gates.test.mjs`：新增增量阻断、清理预览与钩子执行单测。

## [v0.2.0] - 2026-11-10

### Added
- **Phase 2 多语言适配器落地 (Python & Web/TS)**：
  - `adapters/python/index.mjs`：
    - 顶层函数、类及常量符号提取；
    - `__all__` 显式导出列表保护；
    - pytest 测试发现机制豁免保护（`test_*` 函数、`Test*` 类与 `@pytest.fixture`）；
    - 魔术方法（`__init__`, `__repr__` 等）与 Web 路由装饰器（`@app.*`, `@router.*`, `@bp.*`, `@click.*`）豁免保护；
    - `getattr` / `importlib` 动态反射模式 Fail-Closed 降级。
  - `adapters/web/index.mjs`：
    - `package.json` entrypoints 保护（`main`, `module`, `exports`, `bin`）；
    - ESM / CJS 导出符号提取（named exports, default export, types）；
    - 内部未引用 export 精准判死（`CONFIRMED_ORPHAN`）；
    - 动态 `import()` / `require()` 表达式 Fail-Closed 降级。
- **Core 引擎与 CLI 适配多栈路由**：
  - `core/solver.mjs`：支持 `cand.isProtected` 显式免死保护、`tokens` 多维度查询及 `--stack <android|python|web|auto>` 过滤；
  - `bin/lab-orphan.mjs`：注册 Python 与 Web 适配器，支持按技术栈扫描。
- **单测门禁全覆盖**：
  - `tests/adapters.test.mjs`：新增 7 组独立单测，覆盖 Python 与 Web 适配器保护与降级规则，并纳入 `npm test`。

## [v0.1.0] - 2026-11-10

### Added
- **Phase 1 核心求解器代码落地**：
  - `core/blob-reader.mjs`：基于 Git HEAD blob 流式加载的只读提取器，满足零污染工作树不变式；
  - `core/inverted-index.mjs`：内存行级倒排索引，毫秒级跨文件逆向追溯；
  - `core/classifier.mjs`：引用三分类器（STRONG_CODE, MEDIUM_RESOURCE, WEAK_DOC）；
  - `core/solver.mjs`：图求解调度引擎，整合 S3 确定性排序与 Fail-Closed 安全降级；
  - `core/protocol-s1-s3.mjs`：S1 注入假死检出、S2 在用保护、S3 逐字节一致自检门禁套件。
- **首个技术栈适配器 (Android)**：
  - `adapters/android/index.mjs`：支持 AndroidManifest.xml 组件保护、Qualifier 族成对性聚合与动态反射模式识别。
- **CLI 命令行与全局集成**：
  - `units/orphan/bin/lab-orphan.mjs`：实现 `test-solver`, `scan`, `check-diff`, `clean` 子命令；
  - `bin/lab.mjs`：注册 `lab orphan` 路由与 `orphan` 单元描述；
  - `package.json`：注册 `lab-orphan` bin 指针并将自检纳入 `npm test`。
- **设计方案与规范**：发布 `units/orphan/DESIGN.md` 与 `units/orphan/README.md`。
