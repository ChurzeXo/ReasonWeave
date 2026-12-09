# AGENTS.md — units/adr 维护指南

> 面向维护 `$(lab path adr)` 的 Agent；使用方见 `README.md`，接入提示词见 `docs/new-project-prompt.md` 与 `docs/existing-project-prompt.md`。

## 定位与核心不变量
- **单一事实源**：ADR 规范与模板的唯一源；`$(lab path playbook)/docs/05-adr.md` 仅保留指针与 AEF 接线。
- **append-only**：已 Accepted / 🔒Frozen 的 ADR 原文绝不修改；变更走新 ADR 并标旧条 `Superseded by NNNN`。
- **INDEX 与编号**：4 位递增不复用；仅 Accepted / Frozen 进入 Agent 上下文（冷启动读 INDEX，任务按需带对应 Decision）。
- **三档强度（`light` / `standard` / `frozen`）**：核心差异在可修订 vs 钉死，不得随意扩第 4 档。

## 改动与验证
- 改模板须同步模板头 `<!-- adr-template vX.Y · tier: ... -->`、更新 `CHANGELOG.md`（`VERSION.md` 随根 `package.json` Lockstep 对齐）并同步 `README.md`。
- 必跑沙箱测试：`node --test units/adr/tests/adr-init.test.mjs units/adr/tests/adr-reserve.test.mjs`（非法 tier 须 Exit 2）。

## 红线
- 严禁把本模块规范复制到消费仓（消费仓只留指针与档位声明）。
- 严禁改写宿主项目既有 ADR 或在本模块硬编码特定宿主逻辑。
