# 让 Agent 自主识别发布方式：AGENTS.md / README.md 落库片段

## 为什么这一步是「关键」

发布管线有**三类**指令，职责不同，缺一不可：

| 文件 | 职责 | 读它的时机 |
|---|---|---|
| `RELEASE-PIPELINE-PROMPT.md` §0 | 无成品包时**从零搭建**（一次性） | 建管线时投喂给 Agent |
| **`LANDING-PROMPT.md` §2** | 已有成品包时**落地配置**（一次性） | 接入时投喂给 Agent |
| **`AGENTS.md`**（本文件片段 1） | **发布方式**的硬规则（运行期） | Agent **每次会话冷启动** |
| `README.md`（本文件片段 2） | 人类入口指针 + Agent 兜底 | 人看、Agent 兜底 |
| SOP | 详细操作步骤 | 具体执行时查 |

**关键点**：Agent 冷启动只读 `AGENTS.md`，不会主动去翻 `RELEASE-PIPELINE-PROMPT.md`。要让 Agent **自主识别**「推 `v*` tag 是唯一发版入口、严禁手工 `npm publish`、收尾必跑核验」，这三条硬规则必须落在 `AGENTS.md`——否则每次发版都得人重新投喂提示词，谈不上「自主」。

---

## 片段 1 · 粘贴进目标仓 `AGENTS.md`

放在「不可违背红线 / 发布纪律」处。占位符按实际仓库替换。

```markdown
## 发布（Release · 单一 tag 入口 · 强制核验）

- **唯一入口**：推送 `vX.Y.Z` tag 是正式发版的唯一入口，CI 自动完成
  `test → pack → npm publish → GitHub Release → 五项核验`。
  **严禁**手工 `npm publish` 或 `gh release create`——会绕过测试门禁并与 CI 抢同版本。
- **发版顺序（不可调换）**：升版（`package.json` + 所有 `VERSION.md` + `CHANGELOG` 把
  `[Unreleased]` 改名 `[X.Y.Z]`）→ PR 合入 `main` → 干净 `main` 上
  `git tag -a vX.Y.Z && git push origin vX.Y.Z`。tag 必须在代码合入 main 之后打。
- **幂等**：npm 精确版本 / Release 已存在即跳过；重跑工作流不得重复发版、不得因「已存在」失败；发布动作在单一 `concurrency` 组串行。
- **失败续办**：`workflow_dispatch` 仅当从 `main` 触发、目标 tag 已推送、tag 与 `main` 的 `package.json` 均为目标版本、tag 提交是 `origin/main` 祖先时可用；工作流在测试/发布前校验并切到 tag commit 源码，不满足即失败。禁止手工 `npm publish` 或 `gh release create` 补发/补建。
- **合入判据**：tag 锚定提交是 `main` 的**祖先**（`git merge-base --is-ancestor`），
  不依赖 commit message 格式；「变更经 PR 审查」由 branch protection（Require pull request）保证。
- **收尾强制核验**：`node scripts/verify-release.mjs X.Y.Z --wait`，
  五项（tag 已推送 / 已合入 main / npm 精确版本 / latest / Release）**缺一即 exit 1**，
  不得以「命令没报错」宣称发布完成。
- **OTP / 2FA**：由用户在官方终端完成；Agent 不索取、不绕过。
```

---

## 片段 2 · 粘贴进目标仓 `README.md`

在合适位置加一节，一行点明入口 + 指针（人类与 Agent 都能一眼识别）。

```markdown
## 发布

正式发版只有一个入口：推送 `vX.Y.Z` tag，CI 自动完成测试、发包、建 Release 与五项核验。
维护者**不要**手工 `npm publish` 或 `gh release create`。
发布纪律见 `AGENTS.md` 的「发布」节，管线实现见 [.github/workflows/publish-package.yml](.github/workflows/publish-package.yml)。
升级本地包：`npm update -g <pkg>`
```

---

## 落库清单（复制到目标仓时逐项打勾）

- [ ] 先按 [`LANDING-PROMPT.md`](LANDING-PROMPT.md) §2 投喂落地指令（含 5 文件复制与 4 变量替换）
- [ ] `.github/workflows/publish-package.yml` + `scripts/*.mjs` + `tests/*.test.mjs`（改 4 个变量，见本包 README）
- [ ] **AGENTS.md 加入「发布」硬规则**（片段 1）
- [ ] **README.md 加入「发布」指针**（片段 2）
- [ ] （可选）把本套 SOP 落 `docs/sop/`；不落时 README 指针指向 `AGENTS.md` 与工作流文件即可，不要挂空链接
- [ ] Secrets：`NPM_TOKEN`；branch protection：`main` Require pull request
- [ ] 至少一次真实 `v*` tag 触发 run 作为验收证据
