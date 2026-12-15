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

> 正式入口只有推送 `vX.Y.Z` tag。工作流幂等地发布 npm 并创建 GitHub Release。**禁止 Agent 或维护者绕过工作流手工运行 `npm publish` 或 `gh release create`**；失败时从最后一个成功阶段续办，不重打 tag。

`workflow_dispatch(version)` 仅供已推送 tag 的工作流失败后续办，且必须从 `main` 触发；工作流在任何测试、打包或发布步骤前会验证远端 tag 存在、tag 包版本匹配、tag commit 已进入 `origin/main`，并验证 `origin/main/package.json` 仍是目标版本。通过后从 tag commit 的确切源码运行。任一条件不满足即停止，不能用它回填已前进到下一版本的 `main`，也不得从特性分支或旧提交触发。tag 发布与续办共用单一 `concurrency` 组串行，避免幂等检查被并发穿透。

1. tag 工作流中的 Publish 步骤是唯一执行 npm 上传的位置。若失败，先读取失败步骤和 npm 端状态；确认凭证/权限问题后修复工作流配置，再按上述 `workflow_dispatch` 前置条件续办。OTP、安全密钥或登录由维护者在官方终端处理，Agent 不索要验证码，也不改为手工发布。
2. 在官方工作流完成后，分别查询 npm 精确版本和 `latest`：

   ```bash
   npm view reasonweave@X.Y.Z version --registry=https://registry.npmjs.org/
   npm view reasonweave dist-tags --json --registry=https://registry.npmjs.org/
   ```

3. 发布后 registry 仍可能延迟传播。CI 的 `lab release verify --wait` 对精确版本和 `latest` 按 15 秒间隔重查，默认 20 次；每条 npm 请求最长等待 20 秒，若每次都遇到网络超时，单项检查最久约 11 分钟。没有 `--wait` 时只查一次。精确版本与 dist-tag 必须分别观察，`latest` 仍旧不代表精确版本未上传。
4. 若本机 `lab release verify` 因 stale `origin/main`、npm TLS/超时或 GitHub API 不可达失败，先记录失败项和原始错误；网络恢复后执行 `git fetch origin --prune`，再运行 `lab release verify X.Y.Z --wait`。不要把本机网络错误解释为发布对象缺失，也不要因此手工发布或建 Release。若本机暂时无法访问服务，以官方 Actions 中**最终核验步骤本身成功且 5/5 全绿**作为该次发布的联网证据；未看到该结果前仍标记待核验。
5. 如果需要在网络受限机器上安装已发布包，首选恢复 npm registry 连接后运行 `npm install -g reasonweave@X.Y.Z`。不得直接安装当前分支或未核实的本地包。只有能从可信 npm registry 元数据取得该版本的 `dist.integrity` 与 `gitHead` 时，才可从干净的精确 tag 工作树 `npm pack`，确认 `gitHead` 等于 tag commit 且本地包的 SHA-512 integrity 与 registry 完全一致后，从该 tarball 安装；npm cache 权限错误时使用临时独立 cache，不递归更改整个用户 cache 的所有权。

## 6. 创建 GitHub Release

Git tag 不会自动生成 GitHub Release。正式流程由同一 tag 触发的工作流在 npm 步骤后创建 Release，说明取自根 `CHANGELOG.md` 对应版本段，已存在则跳过。**禁止手工运行 `gh release create` 或在 UI 新建/发布 Release**，否则会绕开单一入口并与幂等工作流竞争。若 Release 步骤失败，修复工作流权限/配置，再按 §5 的 `workflow_dispatch` 恢复条件重跑整条门禁。完成后只读核验：

  ```bash
  gh release view "vX.Y.Z" --repo ChurzeXo/ReasonWeave
  gh release list --repo ChurzeXo/ReasonWeave --limit 10
  ```

确认 `tagName` 为 `vX.Y.Z`、说明对应本次 changelog 且不是 draft/prerelease；只有此时 GitHub Releases 页面才会列出该版本。

## 7. 发布后收尾与异常恢复

1. 运行 `lab release verify X.Y.Z --wait` 作为强制收尾门禁：逐项核验发布提交已进入 `origin/main` 历史（`git merge-base --is-ancestor`）、远端 tag、npm 精确版本、`latest`、正式非草稿 Release。CI 用 `--json`。任一项缺失即 exit 1；在网络可用的环境继续核验，或记录官方 CI 最终核验步骤的 5/5 结果，不能用单条成功日志代替。
2. 安装已发布版本后运行 `npm list -g reasonweave --depth=0`、`lab --version`、`lab doctor --json`。运行 `lab consumer inspect --json` 检查 ReasonWeave 自身载体；在最新 `origin/main` 上检查，不要为了更新过期任务分支而覆盖它。自身受管载体为 `CURRENT` 时不需要再同步。
3. `lab sync-consumers <parent>` 是显式父目录下直接子项目的**只读清点**，不写文件、Hook 或链接，也没有批量更新模式。若另获逐仓更新授权，每个消费仓都要在独立干净任务树运行 `lab consumer inspect --json` 与 `lab consumer plan --json`；只有 `canApply=true`、Scope 与 owner 匹配且该计划获授权时才用 `lab consumer apply PLAN TICKET OWNER`。脏工作树、自定义内容、`MANUAL_REVIEW_REQUIRED`、`WRITE_PROTECTED` 或 `SCOPE_REQUIRED` 都阻止自动写入，必须保留原改动并单仓人工审查。
4. **只从最后一个已验证阶段续办**：不重打已推送 tag，不手工重复 publish 或创建 Release；只在 §5 条件满足时使用 `workflow_dispatch`。
5. npm CLI、本地终端、Actions、浏览器缓存和 npm dist-tag 可能呈现不同传播状态。分别记录命令、环境、时间和实际结果；网络失败保留为 `NOT_VERIFIED`，不要推断对象缺失或臆测 CDN 根因。

## DoD

- PR 的 merge 状态与 `main` 提交已核验；
- 正式 tag 指向已合入 `main` 的预期 commit；
- npm 精确版本、dist-tag 状态均有真实查询结果；本机不可达时保留官方 CI 最终五项核验日志与本机 `NOT_VERIFIED` 错误；
- 若任务包含 GitHub Release，Release 已基于同一个 tag 创建并核验；
- `lab release verify X.Y.Z --wait` 已执行且 exit 0，或官方 Actions 内同一门禁最终 5/5 成功且本机阻断已如实记录；
- 发布门禁、包完整性、ReasonWeave 自身载体及只读消费方清点结果均如实记录；
- 旧分支/Worktree 的改动已迁移或明确保留，清理动作没有丢失唯一副本。

## 官方参考

- [GitHub：Managing releases in a repository](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)
- [GitHub：About protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)
- [npm：npm publish](https://docs.npmjs.com/cli/v11/commands/npm-publish/)
- [npm：npm dist-tag](https://docs.npmjs.com/cli/v11/commands/npm-dist-tag/)
