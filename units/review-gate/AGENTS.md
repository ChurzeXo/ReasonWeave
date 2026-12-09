# AGENTS.md — units/review-gate 维护指南

> 面向维护 `$(lab path review-gate)` 的 Agent；使用方见 `README.md`，接入提示词见 `docs/*.md`。

## 核心不变量
1. **三层噪音治理**：`.semgrepignore` + `--exclude-rule` + 行内 `nosem` 缺一不可；基线为人工确认的回归篱笆，仅拦基线外新发现。
2. **变量化不绑项目**：规则集 / 排除项 / 基线路径 / 扩展名全走变量与语言栈预设，严禁硬编码单一项目特征。
3. **多门禁走 dispatcher**：所有 SAST 子检查挂载于 `.githooks/pre-commit.d/`，由 `$(lab path preflight)/templates/pre-commit` 调度，禁止手改焊死单一 hook。
4. **独立实测（Clean Runner）**：审计方严禁静态读码盖章，须经 `clean-runner.mjs` 独立进程重跑并以真实 Exit Code 为准。

## 改动与验证
- 改模板须更新 `CHANGELOG.md`（`VERSION.md` 随根 `package.json` Lockstep 对齐）并同步 `README.md`；不改动用户环境 OpenGrep binary 安装方式（仅引用 `~/.local/bin/opengrep`）。
- 必跑校验：`node --test units/review-gate/tests/*.test.mjs` 及 `bash -n units/review-gate/templates/{scan.sh,pre-commit}`。

## 红线
- 严禁将规范复制到消费仓，严禁删减 `README.md §7` 诚实边界或夸大 SAST 规则覆盖深度。
