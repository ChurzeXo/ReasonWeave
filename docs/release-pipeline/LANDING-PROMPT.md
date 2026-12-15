# 标准发布管线落地提示词（成品包消费方）

> **用途**：把本目录的成品参考包落到任意一个 GitHub + npm 仓库。
> **用法**：在目标仓的 Agent 会话里复制 §2 整段提示词发送；§1 / §3 / §4 是给人看的判断依据，不必投喂。
> **配套**：从零搭建见 [`../RELEASE-PIPELINE-PROMPT.md`](../RELEASE-PIPELINE-PROMPT.md)；运行期硬规则片段见 [`landing-snippets.md`](landing-snippets.md)；文件清单与前置条件见 [`README.md`](README.md)。

---

## 1. 先选对指令（三类，不可混用）

| 场景 | 投喂 / 落库 | 生效时机 |
|---|---|---|
| **已有成品包，落地配置** | **本文件 §2** | 一次性，接入时投喂 |
| 无成品包，从零写出工作流与脚本 | `../RELEASE-PIPELINE-PROMPT.md` §0 | 一次性，搭建时投喂 |
| 让 Agent 每次会话自主按正确方式发版 | `landing-snippets.md` 片段 1 / 2 粘进目标仓 `AGENTS.md` / `README.md` | 运行期，冷启动自动读 |

**不要把 §0 投喂给已有成品包的仓库。** §0 要求 Agent「交付一份工作流 + 两个脚本」，会诱导它重写成品包，重新踩已修过的坑：`${PKG_NAME}` 从未定义、tag 触发时 detached HEAD 未 `git fetch origin main`、核验步骤漏 `GH_TOKEN`、紧跟 publish 不带 `--wait` 必出假红灯。

成品包怎么拿到（填进提示词的 `<成品包路径>`，二选一）：

- 已装 ReasonWeave：`$(lab path)/docs/release-pipeline/`（`docs/` 随 npm 包分发）。
- 未装：从 `https://github.com/ChurzeXo/ReasonWeave/tree/main/docs/release-pipeline` 复制整个目录到本地临时位置。

---

## 2. 可直接复制的落地提示词

```text
请为当前仓库落地「标准发布管线」，严格按以下工序执行，不要自创变体。

【输入】成品参考包位于 <填入路径>。先读该包的 README.md 与 landing-snippets.md，
确认 6 个落地文件清单、4 个变量与前置条件。只在本仓库范围内改动。

【前置条件】不满足就停在对应步骤并报告，不要自行绕过或代替用户操作：
- 根 package.json 有 name / version，且定义了可全绿的 `npm test` 脚本（CI 会跑它）；
- 根 CHANGELOG.md 使用 `## [X.Y.Z]` 版本段（Release 说明由此提取）；
- 仓库托管在 GitHub，main 可开启分支保护，能配置 NPM_TOKEN secret；
- CI 环境有 gh CLI（ubuntu-latest 自带）。

【工序】
1. 复制 6 个落地文件，保持原文件名与相对路径：
   .github/workflows/publish-package.yml
   scripts/verify-release.mjs、scripts/extract-release-notes.mjs
   tests/release-verify.test.mjs、tests/extract-release-notes.test.mjs、tests/release-workflow-policy.test.mjs
   README.md / landing-snippets.md / LANDING-PROMPT.md 是指南，不要落到目标仓的正式路径。
2. 只改 .github/workflows/publish-package.yml 的 jobs.publish.env 四个变量：
   PKG_NAME / REPO / RELEASE_TITLE / NODE_VERSION。
   全仓 grep 确认 your-package-name / owner/repo / YourProject 等占位符零残留，
   并确认脚本引用的 $PKG_NAME / $REPO / $RELEASE_TITLE 均有定义。
3. 按 landing-snippets.md 片段 1 把「发布」硬规则合并进本仓 AGENTS.md
   （保留原有内容、不覆盖整文件、不重复添加等价条目），按片段 2 在 README.md 加「发布」指针。
   片段 2 的链接只指向本仓已有文件（AGENTS.md 与工作流），不要挂到未复制的指南文档上。
4. 人工项逐项列出并交人确认，不要替用户操作网页或 secret：
   NPM_TOKEN secret；main 的 Require pull request + required review；CHANGELOG 段规范。
5. 本地实测，附原始输出：
   node --test tests/release-verify.test.mjs tests/extract-release-notes.test.mjs tests/release-workflow-policy.test.mjs  → 26/26
   node scripts/verify-release.mjs 9.9.9  → 反向用例应 exit 1
   （无网络时以单测中的失败分支替代，并如实标注未做真机反向）
   npm pack --dry-run
6. 汇报：改动文件清单、四变量取值、实测输出、人工项待办清单。

【禁止】
- 不要按 ../RELEASE-PIPELINE-PROMPT.md §0 从零重写工作流或脚本；不要改两个 .mjs
  与工作流的步骤逻辑（已过 26 项单测与真实发版验证）。确需改动须先说明理由并同步补单测。
- 不要用 || true / continue-on-error / 跳过测试 / 放宽断言让门禁变绿。
- 不要在 CI 里硬编码 token 明文，不要把 secret 值写进任何文件。
- 本阶段不推 v* tag、不 npm publish、不 gh release create——验收完成前不得发版。
- 不修改本仓库之外的目录，不替用户操作 GitHub 设置页。

【完成判据】6 文件到位、四变量无占位符残留、AGENTS.md / README.md 已接线、
26/26 单测与反向用例通过、人工项已交人。首次真实 tag 触发的 run 记录留待下一次正式发版补齐。
```

---

## 3. 验收判据（DoD）

- [ ] 6 个落地文件均在目标仓对应路径，文件名与相对路径未改
- [ ] 四个变量已替换，`grep -rn "your-package-name\|owner/repo\|YourProject"` 零命中
- [ ] 目标仓 `AGENTS.md` 含「唯一 tag 入口 / 严禁手工 publish / 收尾五项核验」，`README.md` 有发布指针
- [ ] `node --test tests/release-verify.test.mjs tests/extract-release-notes.test.mjs tests/release-workflow-policy.test.mjs` → 26/26
- [ ] 反向用例（不存在版本）exit 1；`npm pack --dry-run` 通过
- [ ] 人工项（`NPM_TOKEN`、branch protection、CHANGELOG 规范）已逐项交人确认
- [ ] 首次真实 `vX.Y.Z` tag 触发 run 记录（下次正式发版补齐，不在本阶段）

## 4. 常见误用

| 误用 | 后果 |
|---|---|
| 只复制工作流、漏 `scripts/` | CI 末步 `node scripts/verify-release.mjs` 直接失败 |
| 只改 env、漏 `AGENTS.md` 接线 | Agent 下次冷启动仍可能手工 `npm publish` |
| 把 `landing-snippets.md` 当文档复制进目标仓 | 它只是粘贴素材，目标仓里应出现的是片段内容本身 |
| 落地阶段就推 tag 试跑 | 会触发真实发包；验收通过后再按发版序列打 tag |
| 目标仓没有 `npm test` 脚本 | CI 的 Run tests 步骤必红，属前置条件缺失，不得用 `continue-on-error` 绕过 |
