# AGENTS.md — Backlog 独立模块维护指南

本文件给**维护本模块（`$(lab path backlog)`）的 Agent** 看，不是给使用 backlog 的项目看。使用方看 `README.md`；项目接入提示词见 playbook `07-backlog.md`（AEF 接线）。

## 定位与关系

- **本模块 = 规范与 CLI 单一事实源**。独立于任何项目 / playbook（含 `backlog-cli.mjs` 与 `README.md`）。
- **外部客户端 skill（如本地另有安装）**：须以本仓 `README.md` 规范为准，不得反向覆盖本仓契约。
- playbook 的 `07-backlog.md` 只是「指针 + AEF 接线」，不是本模块的副本。

## 核心约定（不变量，改动不得破坏）

1. **一任务一文件**：`docs/backlogs/<id>-<slug>.md`，入库 git，禁 `.gitignore`。
2. **关闭保留文件 + terminal `status`**（git 留史；ADR-0022），`list` / `status` 默认只含活工作。
3. **id 仓库内递增数字、不复用**；已关闭未删的条目仍占用 id（撞号会二义）。
4. **三情形禁静默写入**：用户要求 / 一行确认后 / 无人可问（汇报必须带清单）。
5. **依赖方条目必带三行声明**（涉及仓 / 依赖方需要什么 / 现状）。

## 与 ADR 的关键差异（别混淆）

- ADR：**append-only，永不改已冻结原文**，变更走 Supersedes。
- backlog：**关闭写终态 status 并保留文件**，靠 git 留史；没有「冻结/不改」概念。活决策碎片，不是决策记录。

## 版本化纪律

- 模板头部带版本：`<!-- backlog-template v1.1 · ... -->`。
- 改模板/规范 → 更新 `CHANGELOG.md`（`VERSION.md` 随根 `package.json` Lockstep 对齐）。

## 维护后的验证

改规范/模板/CLI 后，运行自动化测试套件（独立临时目录沙箱，不污染当前仓库）：

```bash
node --test units/backlog/tests/backlog-cli.test.mjs
```

## 接入提示词（分发用）

- **新项目** → `docs/new-project-prompt.md`。
- **已用 playbook 的旧项目** → `docs/existing-project-prompt.md`。
- **已接入、需把依赖方铁律泛化** → `docs/existing-project-ironrules-prompt.md`。
三份按项目状态分发对应那份；内容与 README §7 一致。

## 红线

- **不要把本模块规范复制回项目仓库**（项目只按格式写 `docs/backlogs/`，细节读本 README）。
- **不要动 skill 的 symlink 结构**（三客户端 symlink 是既有事实，改它会造成单一真相源回归）。
- **不要把 playbook 的 AEF 路由边界（CR/handoff/ADR/spec-kit）搬进本模块**——那是接线，留在 playbook 07 章。
