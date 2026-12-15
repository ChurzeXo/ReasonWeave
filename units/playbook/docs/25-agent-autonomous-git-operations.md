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
4. 仅在干净且验证过的 `main` 创建正式版本 tag。推送 tag 是唯一正式发版入口；之后只能由 `publish-package.yml` 执行测试、npm 发布、创建 Release 和最终核验。
5. npm 的精确版本与 dist-tag 分别核验。`+ package@version`、`latest` 查询和网页缓存是不同证据；传播不一致时不重复发布同一版本。
6. GitHub Release 是单独的面向用户记录，由同一 tag 触发的工作流基于该 tag 创建和核验。禁止手工运行 `npm publish` 或 `gh release create`，也不在 UI 手工新建同版本 Release。
7. 仅当已推送 tag 存在且 `origin/main/package.json` 仍是该目标版本时，才用 `workflow_dispatch` 续办失败的工作流；CI 必须在发布前验证 tag、版本和 main 祖先关系，并从 tag 的确切源码执行。OTP/凭证问题在官方终端修复授权配置后再续办，不转为手工发布。
8. 发布后安装精确版本，运行 `lab doctor` 并执行只读 `lab sync-consumers <parent>` 清点。这个命令不更新消费方；逐仓更新另走 Playbook §30 的独立任务树、Scope、plan/apply 和审查门禁。

## 阻断与恢复

遇到平台审查、OTP/安全密钥、权限或网络阻断时，先完成不依赖它的工作，然后报告已完成阶段、确切错误、用户需要执行的一步和恢复起点。恢复后先查询 PR/tag/npm/Release 的远端状态，再从最后一个未完成阶段继续，避免重复不可逆操作。若本机 `lab release verify` 仅因网络、npm registry 或 GitHub API 不可达而失败，记录为本机 `NOT_VERIFIED`；只有官方 Actions 最终核验步骤本身 5/5 成功，或在网络恢复后独立核验通过，才可裁定发布完成。传播延迟使用 `--wait`；网络不可达不构成重复发包或手工建 Release 的理由。
