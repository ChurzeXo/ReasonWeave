# 标准发布流程提示词（跨项目复用版 · 已硬化）

> **用途**：把「单一 tag 入口 + 五项独立核验 + 幂等发布」的发版模式复制到任何 GitHub 仓库。
> **来源**：ReasonWeave v2.11.x 实战验证（ADR-0029）。CI 端到端实测 13 步全绿，四次真实发版踩过的坑已内联。
> **本版修正**：原模板三处照抄必炸的缺陷已修——① 工作流里 `${PKG_NAME}` 从未定义（改为 `jobs.env` 单点声明）；② 核验「PR 合流」依赖 `Merge pull request #` 提交消息正则，squash/rebase 合流必假失败（改为「tag 提交是 `main` 的祖先」判据，合并策略无关）；③ 核验前未显式拉取 `origin/main`（tag 触发时 checkout 是 detached HEAD，`origin/main` 不在场）。详见 §2/§3 注释。
> **成品参考包**：本目录 `release-pipeline/` 已提供无占位符、24/24 单测通过的工作流 + 两个脚本，可直接复制落地，见 §8。

---

## 0. 直接可用的提示词（复制这一段）

> **先选路径**：本节是**从零搭建**提示词（让 Agent 自己写出工作流与脚本）。
> 若已有成品参考包 `release-pipeline/`，**不要投喂本节**——改用
> [`release-pipeline/LANDING-PROMPT.md`](release-pipeline/LANDING-PROMPT.md) §2 的落地提示词，
> 否则 Agent 会重写成品包，重新踩 §2 记录的四个坑。

```text
请为本仓库建立标准发布流程，严格按以下约束实施，不要自创变体：

【目标】推送 v* tag 是唯一发版入口，一次触发自动完成：版本一致性检查 → 全量测试 → 包内容核验
→ npm publish → 创建 GitHub Release → 五项独立核验。任一环节失败即整体失败。

【硬约束】
1. 触发器必须是 push.tags: ['v*']，禁止用 release:publish 触发发包（会造成「包已存在」长期红灯）。
2. 工作流必须幂等：npm 精确版本已存在则跳过 publish；Release 已存在则跳过 create。重跑不得失败、不得重复发版。
3. 创建 Release 使用 triggers 里的同一个 tag（checkout 的 ${GITHUB_REF_NAME}），不得另建 tag。
4. 所有发布动作必须串行在同一次运行内完成，禁止拆分多个工作流靠顺序假设。
5. 核验前显式 git fetch origin main——tag 触发时 checkout 处于 detached HEAD，origin/main 不保证在场。
6. OTP / 2FA 由人在官方终端完成，Agent 不得尝试绕过，也不得索取验证码。
7. 核验必须逐项独立执行，不允许由一项推断另一项（npm 成功 ≠ Release 已建 ≠ latest 已更新）。
8. 核验「发布提交已合入 main」用 git merge-base --is-ancestor（祖先判据），
   不得用「main HEAD 是 Merge pull request 提交」这类提交消息正则——squash/rebase 合流会假失败。

【必须交付】
- .github/workflows/publish-package.yml（包名/仓库名/标题/Node 版本用 jobs.env 单点声明，其余步骤只引用变量）
- 核验门禁脚本（等价 lab release verify：tag 已推送 / 已合入 main / npm 精确版本 / latest / Release 五项）
- CHANGELOG 段提取脚本（Release 说明来自 CHANGELOG，非手写）
- 文档：本 SOP 落地到 docs/，并在 AGENTS.md / README 挂指针
- 实测证据：至少一次真实 tag 触发的运行记录（run id + conclusion）

【禁止】
- 用 || true、continue-on-error、跳过测试、放宽断言来让门禁变绿。
- 在 CI 里硬编码 token 明文。
- 发版前不验证 package.json 版本与 tag 一致、不做 semver 校验。
- 核验紧跟 publish 却不带 --wait 重试（npm registry 异步生效，必出假红灯）。
```

---

## 1. 实施前：需要替换的项目变量

| 变量 | 说明 |
|---|---|
| `PKG_NAME` | npm 包名，`npm view <pkg>` 用 |
| `REPO` | GitHub 仓库 `owner/repo`，`gh release` 用 |
| `RELEASE_TITLE` | Release 标题前缀（如 `ReasonWeave v$VERSION`） |
| `NODE_VERSION` | Node 主版本，与本地开发对齐（避免引擎行为差异） |
| npm registry | 默认 `https://registry.npmjs.org/`，私有 registry 需同步改 `registry-url` 与核验脚本的 `--registry` |

**关键**：这四个变量必须写在 `jobs.<job>.env` 一处，其余步骤**只引用 `$PKG_NAME` / `$REPO` / `$RELEASE_TITLE`**，不得再散落硬编码。原模板的坑就是在步骤里写了 `${PKG_NAME}` 却从没定义过这个变量，照抄必炸。

---

## 2. 工作流骨架（可直接抄，注释是踩坑记录勿删）

```yaml
name: Publish Package to npm

on:
  push:
    tags: ['v*']               # 单一发版入口；为什么不用 release:publish 见反模式清单
  workflow_dispatch:
    inputs:
      version:
        description: '待补发的版本号（如 2.11.1），对应 tag 必须已推送'
        required: true
        type: string

permissions:
  contents: write             # 建 Release 必需

jobs:
  publish:
    runs-on: ubuntu-latest
    env:                      # ★ 单点声明变量，其余步骤只引用
      PKG_NAME: your-package-name
      REPO: owner/repo
      RELEASE_TITLE: YourProject
      NODE_VERSION: '20.x'

    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0       # 祖先判定需要完整历史，不能省

      - uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          registry-url: https://registry.npmjs.org

      # ★ 显式拉取 main：tag 触发时 checkout 是 detached HEAD，origin/main 不在场
      - name: Fetch main (for ancestor verification)
        run: git fetch --no-tags origin '+refs/heads/*:refs/remotes/origin/*'

      - name: Resolve version
        id: ver
        run: |
          if [ "${{ github.event_name }}" = "workflow_dispatch" ]; then
            VERSION="${{ inputs.version }}"
          else
            VERSION="${GITHUB_REF_NAME#v}"
          fi
          VERSION="${VERSION#v}"
          echo "version=$VERSION" >> "$GITHUB_OUTPUT"

      - name: Version consistency + semver validation
        run: |
          PKG_VERSION=$(node -p "require('./package.json').version")
          TARGET="${{ steps.ver.outputs.version }}"
          [ "$PKG_VERSION" = "$TARGET" ] || { echo "::error::版本不一致"; exit 1; }
          node -e 'const v=process.argv[1]; /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/.test(v)||process.exit(1)' "$TARGET" \
            || { echo "::error::非法的 semver 版本号: $TARGET"; exit 1; }

      - name: Run tests
        run: npm test

      - name: Verify package contents
        run: npm pack --dry-run

      - name: Publish to npm (idempotent)
        run: |
          if npm view "$PKG_NAME@${{ steps.ver.outputs.version }}" version --registry=https://registry.npmjs.org/ >/dev/null 2>&1; then
            echo "::notice::$PKG_NAME@${{ steps.ver.outputs.version }} 已存在，跳过"
          else
            npm publish --access public
          fi
        env:
          NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}

      - name: Create GitHub Release (idempotent)
        run: |
          V="${{ steps.ver.outputs.version }}"
          if gh release view "v$V" --repo "$REPO" >/dev/null 2>&1; then
            echo "::notice::Release v$V 已存在，跳过"
          else
            node scripts/extract-release-notes.mjs "$V" > /tmp/notes.md   # ★ 真实脚本，非占位符
            gh release create "v$V" --repo "$REPO" --title "$RELEASE_TITLE v$V" --notes-file /tmp/notes.md
          fi
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}

      - name: Verify release objects
        # --wait 不可省：npm 发布后 registry 异步生效（实测 2.5 分钟才可见），裸查询必 404 → 假红灯。
        run: node scripts/verify-release.mjs "${{ steps.ver.outputs.version }}" --wait
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}    # 漏这个 → 核验步骤必失败
          PKG_NAME: ${{ env.PKG_NAME }}
          REPO: ${{ env.REPO }}
```

### 四个必须避开的坑（全部真实踩过）

1. **核验步骤漏 `GH_TOKEN`**：`gh release view` 在 CI 里没有 token 会直接报错。上面显式传了。
2. **`fetch-depth: 0` 不能省**：祖先判定需要完整历史，浅克隆会让核验误判。
3. **tag 触发是 detached HEAD**：任何依赖当前分支名的脚本都要改用 `GITHUB_REF_NAME`，且要显式 `git fetch origin main`（见上面 Fetch main 步骤）。
4. **npm 发布是异步的（最坑的一个）**：`npm publish` 打印 `+ pkg@ver` 只代表提交成功，不代表 registry 已可查。实测 v2.11.1 发布步骤 `09:14:16` 成功，核验 `09:14:21` 查询拿到 `E404`，约 `155s` 后才可见。**核验紧跟发布必须带 `--wait` 重试**。

   > 判据细节：`npm view <pkg> dist-tags` 在版本未生效时**依然成功返回旧 latest**，所以重试条件必须是「`latest` 不等于目标版本」，不能只看命令是否失败。

---

## 3. 核验门禁规格（`verify-release`）

五项独立检查，判据必须逐项独立，不得互推。

| # | 检查项 | 命令 | 通过判据 | 重试 |
|---|---|---|---|---|
| 1 | tag 已推送 | `git ls-remote origin refs/tags/vX^{}` | 可解引用 | 否 |
| 2 | 发布提交已合入 main | `git merge-base --is-ancestor <tag-sha> origin/main` | exit 0 | 否 |
| 3 | npm 精确版本 | `npm view <pkg>@X.Y.Z version` | 输出 == X.Y.Z | `--wait` |
| 4 | npm latest | `npm view <pkg> dist-tags --json` | `latest` == X.Y.Z | `--wait` |
| 5 | Release 存在 | `gh release view vX.Y.Z --json isDraft,isPrerelease` | `isDraft=false` | 否 |

**第 2 项是祖先关系，不是相等，也不是提交消息正则。** 三重实战修正：
- 最初要求 tag commit `== origin/main HEAD`，结果发版后 main 继续前进（合并下个 PR）就误报失败；
- 后来用「main HEAD 是 `Merge pull request #`」当合流证据，结果在 squash/rebase 合流的仓库必假失败；
- 正解是「tag 锚定的提交已在 main 历史中」——`git merge-base --is-ancestor`，合并策略无关、发版后 main 前进也不误报。「变更经 PR 审查」这一层交给 **branch protection（Require pull request）** 保证，不是发布期核验的职责。

**第 3、4 项必须支持 `--wait` 重试**，原因见 §2 第 4 坑。建议：对 npm 两项按 15s 间隔重试至多 20 次（≈5 分钟），默认不重试（避免掩盖真实缺陷）；git / gh 两项永不重试——它们立刻一致，重试只会把真问题拖成超时。

任一失败 → exit 1。**核验未通过不得宣称发布完成。**

实现建议：把命令执行器与 sleep 都做成可注入参数（`verifyRelease(version, { exec, attempts, sleep })`），单测用桩执行器，不依赖网络、不真实等待。

---

## 4. 发版操作序列（人机分工）

```text
【人】确认要发的版本号
  ↓
【Agent】从干净 main 开 chore/release/vX.Y.Z 分支
  ↓
【Agent】Lockstep 升版：package.json + 所有 VERSION.md 同步 + CHANGELOG 把 [Unreleased] 改名为 [X.Y.Z]
  ↓
【Agent】本地跑全量门禁：npm test / pack --dry-run / 桩检查 / doctor
  ↓
【Agent】开 PR → 合流 → 切回 main 并 ff-only 拉取
  ↓
【Agent】在干净 main 上 git tag -a vX.Y.Z && git push origin vX.Y.Z
  ↓
【CI】自动完成：测试 → 发包 → 建 Release → 五项核验
  ↓
【Agent】读 run 结论 + verify-release X.Y.Z --wait，确认 5/5
  ↓
【人】npm update -g <pkg> 升级本地
```

**顺序不可调换**：tag 必须在代码合入 main 之后打；publish 必须在测试全绿之后；Release 必须复用同一个 tag。

---

## 5. 失败恢复决策表

| 断点 | 正确动作 | 禁止动作 |
|---|---|---|
| CI 在测试步骤失败 | 读 `gh run view <id> --log-failed` 定位真实用例，修代码或修测试 | 跳过用例、`continue-on-error`、放宽断言 |
| publish 报 EOTP | 请人在官方终端执行 publish | Agent 索取验证码、尝试绕过 2FA |
| publish 成功但 404 | 重查 registry（等待 2–5 分钟）；这是异步传播，不是失败 | 重复 publish 同一版本（版本不可覆盖） |
| 核验报 npm 404 但 publish 步骤绿 | 看 publish 日志是否有 `+ pkg@ver`：有则等传播，重跑核验即可 | 重新打 tag、重新 publish |
| Release 未创建 | 复用已推 tag 单独 `gh release create` 或重跑 `workflow_dispatch` | 重新打 tag（tag 不可移动） |
| 核验失败 | 定位缺失对象，只补缺失的那一项 | 口头宣称完成、用旧记录充数 |
| 工作流整体红灯 | 用 `workflow_dispatch(version)` 补发 | 把幂等步骤误判为失败而重复处理 |

> `workflow_dispatch` 补发的前提：对应 tag 已推送，**且 `main` 的 `package.json` 版本仍是目标版本**——否则版本一致性检查会失败。补发不能用于「main 已前进到下一个版本」时回填旧版本。

---

## 6. 验收判据（DoD）

- [ ] push `v*` tag 能自动跑完全部步骤，`conclusion=success`
- [ ] 同一工作流重复触发不报错（幂等生效，日志出现「已存在，跳过」）
- [ ] `verify-release` 对正确版本 exit 0、对不存在版本 exit 1
- [ ] 五项核验各自有独立观测值（tag / 合入 main / npm 精确版本 / latest / Release），无互相推断
- [ ] Release 说明来自 CHANGELOG，非手写
- [ ] 版本一致性 + semver 校验均在 CI 生效
- [ ] 核验脚本单测全绿（含各失败分支与 `--wait` 重试）
- [ ] SOP 已落文档并在 AGENTS.md 挂指针
- [ ] 至少一条真实 tag 触发的 run 记录作为证据

---

## 7. 反模式清单（见到即拒）

| 反模式 | 为什么错 |
|---|---|
| `release: published` 触发发包 | 与发布顺序相反，包已存在必红灯 |
| Agent 手工 `npm publish` 绕过 CI | 绕过测试门禁，且会与 CI 抢同版本 |
| 用 `latest` 已更新判断发布成功 | `latest` 有传播延迟，且精确版本可能未上传 |
| 核验紧跟 publish 且不带重试 | npm 异步处理需 1–3 分钟生效，必出假红灯 |
| tag commit 必须等于 main HEAD | 发版后 main 前进即误报，应判祖先关系 |
| 用「main HEAD 是 merge commit」当合流证据 | squash/rebase 合流必假失败，且它查的是 main HEAD 而非发布提交 |
| 拆成 publish.yml + release.yml 两个工作流 | 依赖执行顺序假设，任一失败链路断裂 |
| 在步骤里写 `${PKG_NAME}` 却不定义它 | 空变量，`npm view "@2.11.1"` 必失败 |
| 测试串行化当成治红灯的万能药 | 只解决竞态；真实缺陷（如未捕获的 spawn error）仍在 |

---

## 8. 成品参考包（`release-pipeline/`）

本目录旁的 `release-pipeline/` 是本文档对应的**可直接落地、无占位符、已通过单测**的成品：

- `.github/workflows/publish-package.yml` —— §2 骨架的完整版，四变量 `jobs.env` 单点声明
- `scripts/verify-release.mjs` —— §3 五项核验门禁（含 semver 校验、`--wait` 重试、可注入 exec/sleep）
- `scripts/extract-release-notes.mjs` —— CHANGELOG 段提取（缺失/空段明确报错）
- `tests/*.test.mjs` —— 24/24 单测（各失败分支 + 重试 + semver + merge-agnostic 祖先判据）
- `landing-snippets.md` —— 「让 Agent 自主识别发布方式」的 AGENTS.md / README.md 落库片段（两条可直接复制）
- `LANDING-PROMPT.md` —— 「已有成品包 → 落地配置」的可投喂提示词（一次性执行指令，非运行期规则）

落地只需：复制 5 个文件 → 改 §1 四个变量 → 配 `NPM_TOKEN` → 开 branch protection。文件清单与前置条件见 [`release-pipeline/README.md`](release-pipeline/README.md)；**可直接投喂给目标仓 Agent 的完整落地指令**见 [`release-pipeline/LANDING-PROMPT.md`](release-pipeline/LANDING-PROMPT.md) §2（含工序、禁止项与验收判据）。

**关键：要让目标仓的 Agent 自主识别发布方式，不能只靠本文档（一次性投喂）**。Agent 冷启动只读 `AGENTS.md`，不会主动翻本提示词。三条硬规则——唯一 tag 入口、严禁手工 `npm publish`、收尾五项核验——必须落进目标仓的 `AGENTS.md`，并在 `README.md` 挂指针。可直接复制的片段见 [`release-pipeline/landing-snippets.md`](release-pipeline/landing-snippets.md)。
