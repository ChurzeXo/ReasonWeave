# SOP-01: ReasonWeave 全仓初始化与业务仓接入标准作业程序

## 1. 先确定安装范围

在目标项目根核对 Node、npm 前缀、项目依赖、CI 安装命令和版本检查脚本。已有安装先记录 `lab --version` 与 `lab doctor --json`。若项目固定旧版，保留原锁，在独立前缀验证候选包，按[固定版本迁移清单](../consumer-upgrade-prompt.md)处理。不要用全局包覆盖源码链接。

仅在获准更新当前 Node 全局安装时执行以下示例。Windows 同样通过 npm 创建命令入口。

```sh
node --version
npm prefix -g
npm install -g reasonweave@2.17.3
lab --version
lab doctor --json
baton link --check
```

核对实际命中的版本、安装根和命令入口。如果仍指向旧版，检查 Node 选择器、项目本地依赖和 PATH 顺序。回退时在同一前缀重装记录的原版本，再重复检查。

## 2. 按仓库状态选择操作

| 项目状态 | 操作 |
|---|---|
| 无提交、无索引条目的新项目 | 确认允许生成文件后执行 `lab init`，逐项审查脚手架与 Hook 模板。 |
| 已有提交、已暂存文件或已有接入桩 | 运行下方只读命令。保留手写段、自定义 Hook 和未提交工作。不要重跑初始化或批量刷新桩。 |
| 多个项目 | `lab sync-consumers <父目录>` 只读清点直接子项目，不写文件、Hook 或链接，也没有批量更新模式。逐项查看未验证、版本冲突和自定义内容；需要更新时按 Playbook §30 逐仓 plan/apply。 |

```sh
lab consumer inspect --json
lab consumer plan --json
```

上面的 inspect 和 plan 需要 Git HEAD。新仓尚无首次提交时会返回 BLOCKED（退出码 2）。先审查生成内容，完成正常的首次提交后再检查。

核对 JSON 的 `engine=consumer`、项目路径、版本锁、载体和阻断项。只返回帮助文本时先确认实际版本。`CURRENT` 只说明对应桩一致。自定义内容先逐项评审。需要落地时在项目独立任务树中同步调整版本锁、CI、检查脚本和文档，复验后通过项目 PR 合入。按[升级与恢复手册](../../units/playbook/docs/30-consumer-upgrade.md)保留回退证据。

## 3. 分别验收 CLI、宿主和 CI

1. CLI 通过后，重启已挂载的 MCP 服务，从客户端读取 `tools/list` 并调用 `reasonweave_consumer_inspect` 核对目标仓。`rw-mcp inspect` 只能检查当前命令对应的服务能力。
2. 需要 CI 证明时，按[消费方签发与验签](../consumer-trust.md)为每个仓配置独立环境、审批人和仓外策略。`rw consumer workflow` 仅输出模板。维护者审核工作流、目标 SHA 与两项真实门禁后亲自批准。公开仓的证明只覆盖对应仓和提交。私仓为试验支持，仅做过隔离模拟，禁止转用公开日志。
3. 在可信宿主固定 `RW_TRUST_POLICY` 和独立审核的 `RW_TRUST_SHA256`，运行 `rw consumer verify --json` 或调用 `reasonweave_consumer_verify`。核对 `CI_VERIFIED`、`ciReportVerified=true` 和目标提交。缺策略、过期或验证失败时停止复用，基础清点仍可用。
4. `rw consumer review-inputs --json` 只生成待审材料。独立密钥签署后，`sourceReview.state=REUSABLE` 仅适用于列出的静态文件。间接依赖、Hook 实际执行和合并权限须另验。撤销或轮换后重新核对审查仓版本和策略摘要。
