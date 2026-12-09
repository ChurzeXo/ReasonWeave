# AGENTS.md — units/backlog 维护指南

> 面向维护 `$(lab path backlog)` 的 Agent；使用方见 `README.md`，AEF 接线见 `$(lab path playbook)/docs/07-backlog.md`。

## 核心不变量
1. **一任务一文件**：`docs/backlogs/<id>-<slug>.md`，入库 Git，禁 `.gitignore`。
2. **关闭保留文件 + 终态 `status`**（ADR-0022）：`list` / `status` 默认仅列活跃项；递增数字 `id` 永不复用。
3. **禁止静默写入**：仅在用户要求 / 一行确认后 / 无人可问（汇报必带清单）三情形落盘；依赖方条目必写「涉及仓 / 需要什么 / 现状」。
4. **与 ADR 边界**：ADR 为 append-only 不可变决策；backlog 为活决策碎片，无冻结态。

## 改动与验证
- 改模板/CLI 须更新 `CHANGELOG.md`（`VERSION.md` 随根 `package.json` Lockstep 对齐），必跑 `node --test units/backlog/tests/backlog-cli.test.mjs`。
- 严禁把本模块规范复制到消费仓、破坏三客户端 skill symlink 结构或将 AEF 路由搬入本模块。
