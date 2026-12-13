# ADR-0033 任务树与交付证据投影

Proposed · 2026-12-13 · Worktree / MCP / Skills / Playbook

## Context

ADR-0027 已具备跨树盘点和范围检查，ADR-0032 已验证安装归属。GitHub 作业与本地任务之间没有统一的只读核对入口。T2 允许缺件环境继续工作，交付不可将其记录成执行成功。

## Decision

按 [§29](../../../units/playbook/docs/29-delivery.md) 试点。事实按领域取自 Git、GitHub、Baton 签章与人类授权记录。分歧时暂停，Agent 自述不能替代任一项。复用 common dir Scope 并记录 baseSha。GitHub 作业按仓库、分支和 SHA 查询。策略 v1 的执行校验器为 units/worktree/delivery.mjs 的 policy。策略只能收紧，主干、强推、审批、发布、跨会话身份与宿主限制不开放配置。策略来自项目，应独立对照受信任基准审查其修改。

|起点|主体与前提|目标与恢复|
|---|---|---|
|计划|本人获研发授权，确认唯一任务，核对远端并锁定分配|已分配，重复请求复用，登记失败保留现场|
|已分配|负责人核验 Scope、租期和交接|开发，超期或冲突暂停，续办复查|
|开发|本地门禁、原子提交、任务引用推送|NO_PR 或已开 PR，超时先读后写|
|已开 PR|GitHub 精确检查|CI_PENDING / MISSING / FAILED / PASSED，HEAD 变化使历史结论失效|
|已验证|独立审计、人工决策及重读 HEAD|获准后才可合并，工具不签发授权|
|已合并|GitHub 合并结果、基准包含和目标 CI|等待人工回收复核，任何不确定继续保留|

研发授权涵盖只读、分配、验证、本人任务分支提交推送、草稿 PR、监控与整改。禁止非授权远端、共享环境写入、丢弃他人成果或绕过审计。需求、冻结契约、保护规则、合并和发布单独审批。

## Consequences

无第二状态库。缺少策略保留历史命令，delivery 报阻断。单一 job 名不足以证明 workflow 来源，Hook 在场不足以证明执行。自动回收与合并保持关闭。审核前不自动下发策略，不更改宪法。受管桩仅按项目策略发现能力。Baton 在写入 forwarded 前验证工作树，以策略模式首次登记的 workspace_id 关联后续轮次。pause / resume / renew 复用 Scope，owner 不能替代会话凭据。CI 与交付就绪分开，缺必需 Hook 执行证据时不返回成功。回退按 PR 逆序撤回，保留数据和已有 Scope。试点默认启用和 T2 的全局变更需另审。
