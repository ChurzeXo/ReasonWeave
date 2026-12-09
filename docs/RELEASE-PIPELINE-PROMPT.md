# 标准发布流程提示词（跨项目复用版）

> **用途**：把「单一 tag 入口 + 四对象强制核验」的发版模式复制到任何 GitHub 仓库。
> **来源**：ReasonWeave v2.11.x 实战验证（ADR-0029）。CI 端到端实测 13 步全绿，四次真实发版踩过的坑已内联在下方。
> **用法**：把本文件整体投喂给目标项目的 Agent，或按 §1 替换变量后作为提示词发出。

---

## 0. 直接可用的提示词（复制这一段）

```text
请为本仓库建立标准发布流程，严格按以下约束实施，不要自创变体：

【目标】推送 v* tag 是唯一发版入口，一次触发自动完成：版本一致性检查 → 全量测试 → 包内容核验
→ npm publish → 创建 GitHub Release → 四对象核验。任一环节失败即整体失败。

【硬约束】
1. 触发器必须是 push.tags: ['v*']，禁止用 release:publish 触发发包（会造成「包已存在」长期红灯）。
2. 工作流必须幂等：npm 精确版本已存在则跳过 publish；Release 已存在则跳过 create。重跑不得失败、不得重复发版。
3. 创建 Release 使用 triggers 里的同一个 tag（checkout 的 ${GITHUB_REF_NAME}），不得另建 tag。
4. 所有发布动作必须串行在同一次运行内完成，禁止拆分多个工作流靠顺序假设。
5. OTP / 2FA 由人在官方终端完成，Agent 不得尝试绕过，也不得索取验证码。
6. 核验必须逐项独立执行，不允许由一项推断另一项（npm 成功 ≠ Release 已建 ≠ latest 已更新）。

【必须交付】
- .github/workflows/publish-package.yml（按 §2 骨架）
- lab release verify 等价门禁（按 §3 规格，无该 CLI 则用 shell 脚本实现）
- 文档：本 SOP 落地到 docs/，并在 AGENTS.md / README 挂指针
- 实测证据：至少一次真实 tag 触发的运行记录（run id + conclusion）

【禁止】
- 用 `|| true`、`continue-on-error`、跳过测试、放宽断言来让门禁变绿。
- 在 CI 里硬编码 token 明文。
- 发版前不验证 package.json 版本与 tag 一致。
```

---

## 1. 实施前：需要替换的项目变量

| 变量 | 本仓取值 | 说明 |
|---|---|---|
| 包名 | `reasonweave` | npm 包名，`npm view <pkg>` 用 |
| npm registry | `https://registry.npmjs.org/` | 私有 registry 需同步改 `registry-url` |
| Release 标题模板 | `ReasonWeave v$VERSION` | 改成本项目名 |
| 版本事实源 | 根 `package.json` | 若有多 Unit，需 lockstep 同步脚本 |
| Node 版本 | `20.x` | 与本地开发主版本对齐，避免引擎行为差异 |
| 分支命名 | `<type>/<scope>/<desc>` | 保持 Conventional 语义 |

---

## 2. 工作流骨架（可直接抄）

关键设计点已在注释中标明，**这些注释是踩坑记录，不要删**。

```yaml
name: Publish Package to npm

# 单一发版入口：推送 v* tag 即完成 test → pack → publish → Release → 核验。
# 为什么不用 release:publish：Release 是发布的下游产物，用它触发等于
# 「先建 Release 再发包」，一旦包已存在就长期红灯（ReasonWeave 曾因此红灯数版）。
on:
  push:
    tags: ['v*']
  workflow_dispatch:
    inputs:
      version:
        description: '待补发的版本号（如 2.11.1），对应 tag 必须已推送'
        required: true
        type: string

permissions:
  contents: write     # 建 Release 必需

jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0    # 核验脚本需要完整历史做祖先判定

      - uses: actions/setup-node@v4
        with:
          node-version: '20.x'
          registry-url: 'https://registry.npmjs.org'

      - name: Resolve version
        id: ver
        run: |
          if [ "${{ github.event_name }}" = "workflow_dispatch" ]; then
            VERSION="${{ inputs.version }}"
          else
            VERSION="${GITHUB_REF_NAME#v}"     # tag 触发时取 ref 名，去掉 v 前缀
          fi
          VERSION="${VERSION#v}"
          echo "version=$VERSION" >> "$GITHUB_OUTPUT"

      - name: Version consistency (tag vs package.json)
        run: |
          PKG=$(node -p "require('./package.json').version")
          [ "$PKG" = "${{ steps.ver.outputs.version }}" ] || {
            echo "版本不一致: tag=${{ steps.ver.outputs.version }}, package.json=$PKG"; exit 1; }

      - name: Run tests
        run: npm test

      - name: Verify package contents
        run: npm pack --dry-run

      # ↓ 以下两步是本仓特性，其它项目替换为等价的完整性/版本对齐检查
      - name: Verify stub carriers
        run: node units/handoffs/handoff.mjs link --check
      - name: Verify version lockstep
        run: node bin/lab.mjs doctor

      - name: Publish to npm (idempotent)
        run: |
          V="${{ steps.ver.outputs.version }}"
          if npm view "${PKG_NAME}@$V" version --registry=https://registry.npmjs.org/ >/dev/null 2>&1; then
            echo "::notice::${PKG_NAME}@$V 已存在，跳过"
          else
            npm publish --access public
          fi
        env:
          NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}

      - name: Create GitHub Release (idempotent)
        run: |
          V="${{ steps.ver.outputs.version }}"
          if gh release view "v$V" --repo "$GITHUB_REPOSITORY" >/dev/null 2>&1; then
            echo "::notice::Release v$V 已存在，跳过"
          else
            # 说明从 CHANGELOG 对应版本段提取，保证与仓库唯一事实源一致
            node -e '...见 scripts/extract-release-notes.mjs...' "$V" > /tmp/notes.md
            gh release create "v$V" --repo "$GITHUB_REPOSITORY" \
              --title "<项目名> v$V" --notes-file /tmp/notes.md
          fi
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}

      - name: Verify four release objects
        # --wait 不可省：npm 发布后 registry 异步生效（实测 2.5 分钟才可见），
        # 裸查询必然 404 → 假红灯。只对 npm 两项重试，git/gh 仍单次判定。
        run: node bin/lab.mjs release verify "${{ steps.ver.outputs.version }}" --wait
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}    # 漏这个 → 核验步骤必失败
```

### 四个必须避开的坑（全部真实踩过）

1. **核验步骤漏 `GH_TOKEN`**：`gh release view` 在 CI 里没有 token 会直接报错，整步失败。上面最后一步显式传了。
2. **`fetch-depth: 0` 不能省**：祖先判定（`git merge-base --is-ancestor`）需要完整历史，浅克隆会让核验误判。
3. **tag 触发是 detached HEAD**：这是与"分支触发"最大的行为差异。任何依赖当前分支名的脚本都要改用 `GITHUB_REF_NAME`。
4. **npm 发布是异步的（最坑的一个）**：`npm publish` 打印 `+ pkg@ver` 只代表**提交成功**，不代表 registry 已可查。实测 v2.11.1 发布步骤在 `09:14:16` 返回成功，核验步骤 `09:14:21` 查询拿到 `E404`，约 `155s` 后才可见。**如果核验紧跟发布执行，必须带重试等待**，否则每次发版都会假红灯。

   > 判据细节：`npm view <pkg> dist-tags` 在版本未生效时**依然成功返回旧 latest**，所以重试条件必须是"`latest` 不等于目标版本"，不能只看命令是否失败。

---

## 3. 核验门禁规格（`release verify`）

无对应 CLI 的项目用 shell 脚本实现，判据必须逐项独立。

| # | 检查项 | 命令 | 通过判据 |
|---|---|---|---|
| 1 | PR 已合流 | `git log -1 --format=%s origin/main` | 含 `Merge pull request #` |
| 2 | tag 已合入 main | `git merge-base --is-ancestor <tag-sha> origin/main` | exit 0 |
| 3 | npm 精确版本 | `npm view <pkg>@X.Y.Z version` | 输出 == X.Y.Z |
| 4 | dist-tag | `npm view <pkg> dist-tags --json` | `latest` == X.Y.Z |
| 5 | Release 存在 | `gh release view vX.Y.Z --json isDraft,isPrerelease` | `isDraft=false` |

**第 2 项的判据是祖先关系，不是相等。** 这是实战修正：最初要求 tag commit `== origin/main HEAD`，结果发版后 main 继续前进（合并下个 PR）就误报失败。正确语义是"tag 锚定的提交已在 main 历史中"。

**第 3、4 项必须支持重试等待**，原因见 §2 第 4 坑。建议实现：`--wait` 模式对 npm 两项按 15s 间隔重试至多 20 次（≈5 分钟），默认不重试（避免掩盖真实缺陷）。git / gh 两项永不重试——它们立刻一致，重试只会把真问题拖成超时。

任一失败 → exit 1。**核验未通过不得宣称发布完成。**

实现建议：把命令执行器与 sleep 都做成可注入参数（`verifyRelease(version, { exec, attempts, sleep })`），单测用桩执行器，不依赖网络、不真实等待。

---

## 4. 发版操作序列（人机分工）

```text
【人】确认要发的版本号
  ↓
【Agent】从干净 main 开 chore/release/vX.Y.Z 分支
  ↓
【Agent】Lockstep 升版：package.json + 所有 VERSION.md 同步
        + CHANGELOG 把 [Unreleased] 改名为 [X.Y.Z]
  ↓
【Agent】本地跑全量门禁：npm test / doctor / link --check / pack --dry-run
  ↓
【Agent】开 PR → 合流 → 切回 main 并 ff-only 拉取
  ↓
【Agent】在干净 main 上 git tag -a vX.Y.Z && git push origin vX.Y.Z
  ↓
【CI】自动完成：测试 → 发包 → 建 Release → 核验
  ↓
【Agent】读 run 结论 + lab release verify X.Y.Z，确认 5/5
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

---

## 6. 验收判据（DoD）

- [ ] push `v*` tag 能自动跑完全部步骤，`conclusion=success`
- [ ] 同一工作流重复触发不报错（幂等生效，日志出现"已存在，跳过"）
- [ ] `release verify` 对正确版本 exit 0、对不存在版本 exit 1
- [ ] 四项核验各自有独立观测值（PR / tag / npm / Release），无互相推断
- [ ] Release 说明来自 CHANGELOG，非手写
- [ ] SOP 已落文档并在 AGENTS.md 挂指针
- [ ] 至少一条真实 tag 触发的 run 记录作为证据

---

## 7. 反模式清单（见到即拒）

| 反模式 | 为什么错 |
|---|---|
| `release: published` 触发发包 | 与发布顺序相反，包已存在必红灯 |
| Agent 手工 `npm publish` 绕过 CI | 绕过测试门禁，且会与 CI 抢同版本 |
| 用 `latest` 已更新判断发布成功 | `latest` 有 CDN 传播延迟，且精确版本可能未上传 |
| 核验紧跟 publish 且不带重试 | npm 异步处理需 1–3 分钟生效，必出假红灯 |
| tag commit 必须等于 main HEAD | 发版后 main 前进即误报，应判祖先关系 |
| 拆成 publish.yml + release.yml 两个工作流 | 依赖执行顺序假设，任一失败链路断裂 |
| 测试串行化当成治红灯的万能药 | 只解决竞态；真实缺陷（如未捕获的 spawn error）仍在 |
