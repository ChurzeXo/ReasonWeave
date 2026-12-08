# Agent 自主 Git 交付与发布

> 关联 [ADR-0025](../../../group/architecture/adr/0025-agent-autonomous-git-operations.md)（Accepted）。端到端命令、状态核验和失败恢复步骤见 [SOP-05](../../../docs/sop/05-release-pr-merge-github-release-sop.md)；本章提炼职责边界。

## 授权边界

- 用户给出明确交付目标后，Agent 自主完成达成目标所需的检查、实现、测试、原子提交、推送和 PR，不逐步索要“继续”。
- 实现/修复授权不自动包含合并或发布。只有用户明确授权对应终点时，Agent 才执行合并、打正式 tag、npm 发布、创建 GitHub Release 或消费方同步。
- 已授权动作无需逐步重复确认；授权不覆盖保护规则、必须的人类评审或外部凭证。
- OTP、安全密钥、浏览器登录等必须由用户在官方客户端/终端输入，绝不要求用户粘贴到聊天。

## 交付链的状态边界

1. 按仓库分支矩阵从最新 `origin/main` 创建任务分支；跨范围工作使用独立 Worktree。发现相关脏分支时先保全、迁移并核验其改动，再清理。
2. 按 Unit 原子提交，运行目标测试、全仓门禁、影响分析和 Anti-Orphan；按要求准备 PR 并核验 base/head、审查与检查状态。
3. 经授权并满足保护规则后合并；从远端确认 PR 为 `MERGED`，记录真实的 `main` merge commit。
4. 仅在干净且验证过的 `main` 创建正式版本 tag。验证远端 tag 指向预期 commit 后，才从该版本源码发布 npm。
5. npm 的精确版本与 dist-tag 分别核验。`+ package@version`、`latest` 查询和网页缓存是不同证据；传播不一致时不重复发布同一版本。
6. GitHub Release 是单独的面向用户记录，必须显式基于同一个 tag 创建和核验。npm 发布、Git tag 或 PR 合并都不会代替此步骤。
7. 最后按授权同步消费方并运行 `lab doctor`；逐项汇报实测状态，不把“已执行命令”说成“已完成”。

## 阻断与恢复

遇到平台审查、OTP/安全密钥、权限或网络阻断时，先完成不依赖它的工作，然后报告已完成阶段、确切错误、用户需要执行的一步和恢复起点。恢复后先查询 PR/tag/npm/Release 的远端状态，再从最后一个未完成阶段继续，避免重复不可逆操作。
