# 标准发布流程参考包（跨项目复用）

把「单一 tag 入口 + 五项独立核验 + 幂等发布」落地到任意 GitHub npm 仓库的**可直接落地实现**。从零搭建提示词见 [`../RELEASE-PIPELINE-PROMPT.md`](../RELEASE-PIPELINE-PROMPT.md)；**已有本成品包时改投喂 [`LANDING-PROMPT.md`](LANDING-PROMPT.md) §2**（复制 + 改四变量 + 接线 + 实测），不要再从零重写。本目录是那份提示词对应的**无占位符、已通过单测**的成品。

## 目录映射（复制到目标仓库的位置）

| 本包路径 | 落到目标仓库 | 说明 |
|---|---|---|
| `.github/workflows/publish-package.yml` | `.github/workflows/publish-package.yml` | 发版工作流 |
| `scripts/extract-release-notes.mjs` | `scripts/extract-release-notes.mjs` | 从 CHANGELOG 提取发布说明 |
| `scripts/verify-release.mjs` | `scripts/verify-release.mjs` | 发布后五项核验门禁 |
| `tests/release-verify.test.mjs` | `tests/release-verify.test.mjs` | 核验门禁单测（17 项） |
| `tests/extract-release-notes.test.mjs` | `tests/extract-release-notes.test.mjs` | 提取脚本单测（7 项） |
| `tests/release-workflow-policy.test.mjs` | `tests/release-workflow-policy.test.mjs` | 工作流补发前置与并发串行策略测试（2 项） |
| `landing-snippets.md` | （不复制，作落库指南） | 目标仓 AGENTS.md / README.md 的「发布」片段 |
| `LANDING-PROMPT.md` | （不复制，作落地指令） | 可直接投喂给目标仓 Agent 的配置提示词 |

## 落地前只需改 4 个变量（工作流 `jobs.publish.env`）

| 变量 | 含义 |
|---|---|
| `PKG_NAME` | npm 包名（`npm view <pkg>` 用） |
| `REPO` | GitHub 仓库 `owner/repo`（`gh release` 用） |
| `RELEASE_TITLE` | Release 标题前缀（如 `ReasonWeave`） |
| `NODE_VERSION` | Node 主版本（与本地开发对齐） |

其余全部通过 `$PKG_NAME` / `$REPO` / `$RELEASE_TITLE` 引用，**杜绝散落硬编码**（这是本参考包相对原始模板的关键修正——原骨架里 `${PKG_NAME}` 从未定义，照抄必炸）。

**关键：要让目标仓的 Agent 自主识别发布方式，不能只靠提示词（一次性投喂）。** Agent 冷启动只读目标仓 `AGENTS.md`，不会主动翻提示词。三条硬规则（唯一 tag 入口 / 严禁手工 `npm publish` / 收尾五项核验）必须落进目标仓 `AGENTS.md` 并在 `README.md` 挂指针——可直接复制的两条片段见 [`landing-snippets.md`](landing-snippets.md)。

## 前置条件（仓库侧）

1. **分支保护**：`main` 开启 Require pull request + required review。**「变更经 PR 审查」由分支保护保证，不是发布期核验的职责**——因此核验门禁用「tag 提交是 `main` 的祖先」判据（合并策略无关），不再依赖 `Merge pull request #` 这类脆弱的提交消息正则。
2. **Secrets**：`NPM_TOKEN`（npm publish 用）、`GITHUB_TOKEN`（自动注入，`gh release` 用）。
3. **工具**：CI 用 `actions/setup-node`；核验脚本需要 `gh` CLI（`ubuntu-latest` 自带）。
4. **CHANGELOG 规范**：根 `CHANGELOG.md` 含 `## [X.Y.Z]` 段（`extract-release-notes` 按此提取 Release 说明）。

## 核验门禁（`verify-release.mjs`）五项独立检查

| # | 检查 | 判据 | 重试 |
|---|---|---|---|
| 1 | tag 已推送 | `git ls-remote` 远端 `vX^{}` 可解引用 | 否 |
| 2 | 发布提交已合入 main | `git merge-base --is-ancestor <tag-sha> origin/main` | 否 |
| 3 | npm 精确版本 | `npm view <pkg>@X.Y.Z version == X.Y.Z` | `--wait` 时重试 |
| 4 | npm latest | `dist-tags.latest == X.Y.Z` | `--wait` 时重试（按「latest != 目标」而非「命令失败」） |
| 5 | GitHub Release 正式 | `gh release view vX.Y.Z` 非 draft / prerelease | 否 |

**设计要点（踩坑记录，勿删）**：
- 第 2 项是**祖先判据**不是「等于 main HEAD」——发版后 main 继续前进属正常，严格相等会误报。
- npm 发布是**异步**的：CLI 返回 `+ pkg@ver` 只代表提交成功，registry 可见要 1–3 分钟；且版本未生效时 `dist-tags` 仍返回旧 `latest`，故重试条件必须是「`latest != 目标版本`」。
- 工作流在核验前**显式 `git fetch origin main`**——tag 触发时 checkout 处于 detached HEAD，`origin/main` 不保证在场。
- `workflow_dispatch` 仅用于已推送 tag 的失败续办：工作流在其后的测试与发布前校验必须从 `main` 触发、远端 tag 存在、`main` 与 tag 的 `package.json` 均为目标版本、tag 提交是 `origin/main` 祖先，然后 `git checkout --detach` 到 tag commit 源码。tag 发布与续办共用单一 `concurrency` 组串行。**禁止手工 `npm publish` 或 `gh release create`。**

## 验证

```bash
node --test tests/release-verify.test.mjs tests/extract-release-notes.test.mjs tests/release-workflow-policy.test.mjs
# 26/26 通过
```

## 发版操作序列（人机分工）

1. 【人】确认版本号。
2. 【Agent】从干净 `main` 开 `chore/release/vX.Y.Z` 分支，Lockstep 升版（`package.json` + `VERSION.md` + `CHANGELOG`）。
3. 【Agent】本地跑全量门禁，开 PR → 合流 → 切回 `main` ff-only 拉取。
4. 【Agent】`git tag -a vX.Y.Z && git push origin vX.Y.Z`（**唯一发版入口**）。
5. 【CI】自动 test → pack → publish → Release → 五项核验。
6. 【Agent】读 run 结论 + `verify-release.mjs X.Y.Z --wait`，确认 5/5。
7. 【人】`npm update -g <pkg>` 升级本地。

**顺序不可调换**：tag 必须在代码合入 main 之后打；publish 在测试全绿之后；Release 复用同一 tag。
