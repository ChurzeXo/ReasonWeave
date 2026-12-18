# SOP-05：分支、PR 合流与版本发布

> 本地发布验证使用临时 HOME、prefix 和 PATH，禁止在发布工作树执行全局 npm link。一次性 CI runner 可保留链接。切回正式安装核对 `lab doctor --json` 后，另按授权同步消费仓。

> **适用范围**：ReasonWeave 仓库的架构/功能 PR、`main` 合流、正式 Git tag、npm 包和 GitHub Release。
> **权威来源**：分支与门禁以根目录 `AGENTS.md`、ADR-0020 为准；发布内容以 `package.json`、根 `CHANGELOG.md` 和 `group/contracts/npm-packaging.md` 为准。本 SOP 将这些约定串成可核验的操作顺序。

## 1. 先区分四种发布对象

| 对象 | 表示什么 | 核验方式 | 不代表什么 |
|---|---|---|---|
| PR / merge commit | 哪些变更经审查进入 `main` | `gh pr view <PR>`、`git log origin/main` | 不表示已打版本 tag 或发布 npm |
| Git tag `vX.Y.Z` | 一个不可移动的源码版本锚点，必须指向已合入 `main` 的提交 | `git show vX.Y.Z`、`git ls-remote origin refs/tags/vX.Y.Z` | 不会自动生成 GitHub Release，也不表示 npm 已发布 |
| npm 版本与 dist-tag | `X.Y.Z` 是已上传的不可变包；`latest` 等 dist-tag 决定默认安装版本 | `npm view reasonweave@X.Y.Z version`、`npm view reasonweave dist-tags --json` | 不表示 GitHub 已有 Release |
| GitHub Release | 基于 Git tag 的面向用户发布说明与资产页面 | `gh release view vX.Y.Z`、`gh release list` | 不会自动发布 npm 包 |

**完成标准**：按任务授权范围，逐项核验应交付的对象。任何一项都不得由另一项推断。

## 2. 开始前：保护分支与工作区

1. 阅读根目录 `AGENTS.md`、`constitution.md`、相关 ADR 和目标 Unit 说明。
2. 核对仓库、分支、远端、工作树和 PR：

   ```bash
   pwd
   git status --short --branch
   git remote -v
   git fetch origin --prune
   git worktree list --porcelain
   gh pr list --state open
   ```

3. 从最新 `origin/main` 创建符合 `<type>/<unit-scope>/<short-desc>` 的分支。跨 Unit 或治理规则变化使用 `arch/<scope>/<desc>`；耗时或并发工作使用独立 Worktree。
4. 如果相关旧分支有未提交改动：先以唯一说明的 commit 或 `git stash push -u -m "..."` 保全，再迁移和比对；禁止 `reset --hard`、`clean -fd`、覆盖文件或强推来“清理”。只有确认内容已迁移、提交或明确废弃后，才能删旧 worktree/分支。
5. `main` 是发布权威源。正式发布前必须确认本地 `main` 与 `origin/main` 对齐且工作树干净。

## 3. 提交与 PR

1. 按 Unit 边界拆分 Conventional Commits：`<type>(<unit>): <description>`。每个发生变化的 Unit 更新自身 `CHANGELOG.md`；不为纯文档说明机械升版。
2. 在 PR 前完成适用门禁：`npm test`、`node scripts/test-isolated.mjs doctor --json`、Anti-Orphan 增量检查及变更影响分析；发布 PR 另运行 `npm pack --dry-run --json` 和 `node units/handoffs/handoff.mjs link --check`。
3. PR 默认创建为 Draft；除非用户明确要求 ready for review。描述至少写明 Unit、关联 ADR/Issue、动机与影响面、验证证据、主入口接线证明，以及是否需要发包。
4. 远端核验 PR 的 base 为 `main`、head 为预期分支；CI 全绿、必需审查已通过、无未解决的 review thread 后，才可合流。遵守仓库保护规则，不绕过必需审查或检查。
5. 合并后重新获取远端状态，确认 PR 为 `MERGED`，并确认 `origin/main` 包含该 PR 的 merge commit。不要把点击按钮、命令返回或 PR “Ready” 文案当作合并证据。

## 4. 发布准备与 Git tag

1. 只有代码/文档已合入 `main` 后才准备正式版本。按 Release Protocol 同步根 `package.json` 与全部 11 个 `units/*/VERSION.md`；仅实际改变的 Unit 更新 changelog，并对齐所有版本快照文档。
2. 在干净且最新的 `main` 上跑完整发布门禁：

   ```bash
   npm test
   npm pack --dry-run --json
   node units/handoffs/handoff.mjs link --check
   node scripts/test-isolated.mjs doctor --json
   ```

   检查包名、版本、文件数、packed bytes、`files` 白名单和 `.handoffs/`、`.worktrees/`、`.codex/` 等本地运行态排除结果。
3. 确认 `package.json` 版本为 `X.Y.Z`，`vX.Y.Z` 尚不存在，当前 `HEAD` 已在 `origin/main`。然后创建并推送**精确版本 tag**，不批量推送其他本地 tag：

   ```bash
   git tag -a "vX.Y.Z" -m "Release reasonweave vX.Y.Z"
   git push origin main
   git push origin "vX.Y.Z"
   git ls-remote origin "refs/tags/vX.Y.Z" "refs/tags/vX.Y.Z^{}"
   ```

4. 核对远端 tag 解引用后的 commit 与预期 `main` 发布提交一致。tag 一旦用于发布就不可移动；发现指向错误时停止并按事故处理，不要 force-update。
5. **tag push 是正式发布的唯一入口（ADR-0029）**：推送 `vX.Y.Z` 即触发 `.github/workflows/publish-package.yml`，自动完成第 5、6 节动作并以第 7 节核验收尾。推送前必须确认 `package.json` 版本与 tag 一致；推送后不要再手工重复 publish 或建 Release。

## 5. npm 发布与 registry 核验

> 正式入口：tag push 触发的工作流自动完成本节与第 6 节。仅当 OTP 阻断或工作流失败需补发时，才在官方终端手工执行本节命令，或用 `workflow_dispatch(version)` 补发（对应 tag 必须已推送）。
> 发布动作幂等：npm 精确版本已存在即跳过 `publish`，重跑工作流不得因「已发布」失败，也不得重复发版。

1. 在仓库根目录确认 `pwd` 与 `package.json`，确认 `npm config get registry` 指向预期 registry；ReasonWeave 公共包使用 `https://registry.npmjs.org/`。
2. 用刚刚验证过的 `main`/tag 发布：

   ```bash
   npm publish --access public
   ```

3. 看到 `+ reasonweave@X.Y.Z` 时，记录为 **npm CLI 报告上传成功**，然后仍需分别核验具体版本和默认 dist-tag：

   ```bash
   npm view reasonweave@X.Y.Z version --registry=https://registry.npmjs.org/
   npm view reasonweave dist-tags --json --registry=https://registry.npmjs.org/
   ```

4. 若立即查询仍显示旧版本：先确认查询的是同一 registry；检查**精确版本**是否可见，再检查 `latest`。记录命令、时间和实际结果，稍候重查 registry/CDN 索引；`latest` 暂未更新不等于精确版本未上传。
5. 若 CLI 明确返回 `+ reasonweave@X.Y.Z`，但精确版本短暂 404：不要重复发布同一版本，也不要直接宣称已在 registry 可见。先保留 tag 与成功输出，重查 registry；若持续不一致，报告为发布结果待核验并调查 registry/权限/发布目标。npm 版本不可覆盖。
6. 仅当精确版本已存在、确认该版本应成为默认版本且当前 `latest` 仍错误时，才核对授权后执行 `npm dist-tag add reasonweave@X.Y.Z latest`，再复查 dist-tags。
7. OTP、安全密钥或交互式登录由用户在自己的终端/浏览器完成；绝不要求用户把验证码粘贴到聊天，也不尝试绕过 2FA。

## 6. 创建 GitHub Release

Git tag 不会自动生成 GitHub Release。npm 发布成功也不会更新 GitHub Releases 页面。正式流程由工作流在 npm 发布后基于**同一个 tag**自动创建 Release（说明取自根 `CHANGELOG.md` 对应版本段，已存在则跳过）；仅在工作流失败或手工补发时执行下列命令：

```bash
gh release create "vX.Y.Z" \
  --title "ReasonWeave vX.Y.Z" \
  --notes-file <release-notes.md>
```

- `<release-notes.md>` 应来自根 `CHANGELOG.md` 的该版本记录，遵守 Release Notes 四段模板，不写未经验证的结果。
- 不在 GitHub UI 中另建相同版本的新 tag；选择现有 `vX.Y.Z`。
- GUI 流程：仓库 **Releases → Draft a new release → Choose a tag 选择现有 `vX.Y.Z` → 填标题与发布说明 → Publish release**。
- 完成后核验：

  ```bash
  gh release view "vX.Y.Z" --repo ChurzeXo/ReasonWeave
  gh release list --repo ChurzeXo/ReasonWeave --limit 10
  ```

  确认 `tagName` 为 `vX.Y.Z`、说明对应本次 changelog；只有此时 GitHub Releases 页面才会列出该版本。

## 7. 发布后收尾与异常恢复

1. 运行 `lab release verify X.Y.Z`（CI 用 `--json`）作为强制收尾门禁：逐项查询发布提交已进入 `origin/main` 历史（`git merge-base --is-ancestor`，合并策略无关；PR 审查由 branch protection 保证）、tag 解引用指向、npm 精确版本、dist-tag、正式非草稿 Release、本地工作区对齐。任一项缺失即 exit 1，**不得口头宣称发布完成**；核验通过后写入交付记录。
2. 将发布用工作区与主工作区 fast-forward 到新 tag：`git checkout main && git pull --ff-only`，并核对 `git rev-parse HEAD` 为 tag 锚定提交（或其后代）。**禁止 `git checkout origin/main`**——它会让 HEAD 进入 detached 状态并永久停留在旧版（即 release verify 第 6 项「本地工作区对齐」要拦截的失联场景）。若 `main` 被其他 worktree 占用导致无法 checkout，先处理该占用（废弃则 `git worktree remove`），不得绕过。
3. 核对新版本命令后按授权运行只读 `lab sync-consumers <parent>` 和 `lab doctor`。记录结果与退出码。`lab doctor` 的「Git 工作区健康」应显示 HEAD 挂载分支、落后 0、main 由本工作区持有。逐仓升级须独立授权。
4. **发版自动升锁（ADR-0041）**：带 `.reasonweave/consumer.json` pin 的消费仓由本流程统一升锁——`node scripts/consumer-pin-bump.mjs X.Y.Z`（先 `--dry-run` 预览）。脚本会钉装 `~/.reasonweave/versions/X.Y.Z`、改 pin、跑各仓工具链校验并建 Draft PR；合流归各消费仓，lab 侧只发起与记录证据。无 pin 仓不受影响。
5. **只从最后一个已验证阶段续办**：OTP 阻断后不重打 tag；npm 成功后不重复 publish；Release 创建失败后复用已有 tag 和包继续创建 Release。
6. 终端成功行、网页缓存、`latest` 标签和 GitHub Release 页面可能处于不同传播状态。分别记录观测值，不把一种状态说成另一种状态，也不把尚未观测到的 CDN 延迟当作确定根因。

## DoD

- PR 的 merge 状态与 `main` 提交已核验；
- 正式 tag 指向已合入 `main` 的预期 commit；
- npm 精确版本、dist-tag 状态均有真实查询结果；
- 若任务包含 GitHub Release，Release 已基于同一个 tag 创建并核验；
- `lab release verify X.Y.Z` 已执行且 exit 0（六项全通过），`--json` 报告已留存；
- 发布后主工作区已 `git checkout main && git pull --ff-only` 对齐新 tag，`lab doctor` 的「Git 工作区健康」通过（非 detached、落后 0、main 由本工作区持有）；
- 发布门禁、包内容和本地消费方收尾结果均如实记录；
- 旧分支/Worktree 的改动已迁移或明确保留，清理动作没有丢失唯一副本。

## 官方参考

- [GitHub：Managing releases in a repository](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)
- [GitHub：About protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)
- [npm：npm publish](https://docs.npmjs.com/cli/v11/commands/npm-publish/)
- [npm：npm dist-tag](https://docs.npmjs.com/cli/v11/commands/npm-dist-tag/)
