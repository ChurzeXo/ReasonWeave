# AGENTS.md — units/preflight 维护指南

> 面向维护 `$(lab path preflight)` 的 Agent；使用方见 `README.md`，方法论见 `$(lab path playbook)/docs/18-shift-left.md`。

## 核心不变量
1. **三条腿缺一不可**：探针（`preflight.sh`）+ 门禁分发器（`templates/pre-commit` + `pre-commit.d/20-preflight`）+ 回报形状（`wrap-up.md`，由 `check.sh` 机检）。
2. **只装机械可判定项**：语义判断不进脚本；门禁是回归篱笆而非零违规墙。
3. **完全变量化**：路径 / `DOC_BUDGETS` / `RECONCILE_PAIRS` / `RECONCILE_CMD` / `PROTECTED_TRACKED_*` 均经 `preflight.conf` 配置，缺件默认 fail-open（装完必做真阻断验收）。
4. **单一分发器形态**：`templates/pre-commit` 统一执行 `.githooks/pre-commit.d/*`（run-all 语义），严禁将多门禁焊成单脚本。

## 改动与验证
- 改模板须更新 `CHANGELOG.md`（`VERSION.md` 随根 `package.json` Lockstep 对齐）并同步 `README.md`。
- 必跑校验：`node --test units/preflight/tests/*.test.mjs` 及 `bash -n units/preflight/templates/{preflight.sh,pre-commit,check.sh,pre-commit.d/20-preflight}`。

## 红线
- 严禁把本模块规范复制到消费仓，严禁删减 `README.md §7` 诚实边界，严禁声称“可机检”却无对应可执行 check 脚本。
