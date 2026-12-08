# ADR-0025: Agent 自主 Git 交付与发布边界

- **状态（Status）**：Accepted
- **日期**：2026-12-08
- **决策人**：用户 + Agent
- **关联证据**：`group/architecture/adr/0020-multi-unit-git-branching-and-isolation-discipline.md`、`docs/sop/05-release-pr-merge-github-release-sop.md`、`units/playbook/docs/25-agent-autonomous-git-operations.md`

## 1. Context（背景 / 问题）

仓库已分别规定分支、原子提交、PR 和 npm 发布门禁，但 PR 合并、Git tag、npm 版本/dist-tag 与 GitHub Release 的关系没有形成一条可核验的端到端流程。结果是 Agent 容易停在中间步骤，或把 tag、npm 发布、GitHub Release 混为一谈；用户也可能看到 npm CLI 成功输出，但即时 registry 查询仍未反映新版本。

## 2. Options（方案权衡）

### 方案 A：每个外部步骤都由用户逐条调度
- 优点：操作授权粒度最细。
- 缺点：重复确认占用注意力，链路容易停在本地准备或 PR 草稿。

### 方案 B：用户授权明确交付终点后按门禁自主推进
- 优点：Agent 对已授权终点负责，并以远端可观察状态核验各阶段。
- 缺点：必须清楚区分用户授权、不可代理的人类步骤和不同发布对象。

## 3. Decision（决策）

采用方案 B，并执行以下不可混淆的交付契约：

1. 用户明确授权的交付终点决定 Agent 可推进到哪一步；实现/修复授权本身不推导出合并或发布授权。无需为已授权链路中的每个可逆步骤重复询问。
2. 分支从最新 `origin/main` 创建；工作区与既有脏分支隔离。保全未提交内容后再迁移；只有内容已核验保全或明确废弃，才能删除来源 worktree/分支。
3. PR 合流、正式 Git tag、npm 版本发布、GitHub Release 和消费方同步是独立状态。必须分别核验，不得以一个状态代替另一个。
4. 正式 tag 必须指向已合入 `main` 的预期提交；npm 发布必须从干净 `main` 和对应 tag 的源码构建；tag 不得因恢复失败而重打或移动。
5. npm CLI 显示 `+ package@version` 时，记录 CLI 报告的上传成功，并用目标 registry 查询精确版本和 dist-tag。短暂查询不一致时不重复发布同一版本，也不虚报远端可见；按确切观测值记录并重查。
6. GitHub Release 必须显式基于同一个已推送的正式 tag 创建。推送 Git tag、合并 PR、npm publish 均不会自动创建 GitHub Release。
7. OTP、安全密钥、浏览器登录和必要的人类评审由用户完成。Agent 不收集聊天中的一次性验证码，也不绕过保护规则。
8. 失败时从最后一个已验证阶段续办；先检查远端副作用是否已发生，再决定重试，避免重复发布、重复建 tag 或误删唯一副本。

## 4. Implementation Status（落地情况）

| 项 | 状态 | 说明 |
|---|---|---|
| PR / main / tag / npm / GitHub Release 状态区分 | ✅ 文档已实现 | `docs/sop/05-release-pr-merge-github-release-sop.md` |
| Agent 授权边界与异常恢复 | ✅ 文档已实现 | `AGENTS.md`、`CLAUDE.md`、`units/playbook/docs/25-agent-autonomous-git-operations.md` |
| 独立验证 | ⏳ PR 阶段 | 合流前以实际门禁和 GitHub 检查结果记录 |

## 5. Rationale（依据）

- GitHub 文档把 Release 作为独立操作：发布者需要选择已有 tag（或显式创建 tag），填写标题和说明后发布。[GitHub：Managing releases](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)
- npm 将具体包版本与 dist-tag 分开。默认 `npm publish` 设置 `latest`；dist-tag 可单独列出或修改，因此必须同时核验精确版本与目标 dist-tag。[npm：dist-tag](https://docs.npmjs.com/cli/v11/commands/npm-dist-tag/)
- GitHub 保护分支可要求 PR 审核、状态检查与对话解决；操作流程必须服从实际仓库保护设置，而不是通过本地推送绕过。[GitHub：Protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)

## 6. Consequences / Invariants（不可变量）

1. Release 交付报告分别列出 PR merge commit、tag target、npm 精确版本/dist-tag、GitHub Release tag 和消费方同步结果。
2. `latest` 未更新不等于精确版本未发布；精确版本不可见也不能仅凭一次查询断定发布失败。
3. Release 页面未出现新版本时先核验 GitHub Release 对象；不得重打已经存在的 tag。
4. OTP/安全密钥只能由用户在 npm/GitHub 正式交互中输入。
5. 旧分支清理必须以改动已迁移、提交或明确废弃为前置条件。

## 7. Related

- ADR-0020：多 Unit Git 分支、工作区隔离与提交原子性
- `AGENTS.md`、`CLAUDE.md`：Agent 分支、PR 与发布纪律
- `docs/sop/05-release-pr-merge-github-release-sop.md`
- `units/playbook/docs/25-agent-autonomous-git-operations.md`
