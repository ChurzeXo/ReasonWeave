<!-- adr-template v1.0 · tier: standard · source: reasonweave/units/adr -->
# ADR-0029: 单一 tag 发版入口与四对象核验门禁

- **状态（Status）**：Accepted
- **日期**：2026-12-09
- **决策人**：用户 + Agent
- **关联证据**：SOP-05 §1/§6/§7、`.github/workflows/publish-package.yml` 运行历史（含 v2.11.0 run `48249055587`）、`scripts/release-verify.mjs`、根 `CHANGELOG.md` v2.11.0

## 1. Context（背景 / 问题）

ReasonWeave 的发布涉及四个互相独立的对象：PR/merge commit、Git tag、npm 版本与 dist-tag、GitHub Release。GitHub 与 npm 均不保证它们自动同步：tag 不会生成 Release，npm publish 不会更新 Releases 页面。SOP-05 已正确描述顺序与核验命令，但它只是**描述性**流程，没有物理门禁阻止跳过最后一步。

v2.11.0 实际暴露两个叠加缺陷：

1. **自动化方向反了**。`.github/workflows/publish-package.yml` 的触发条件是 `release: published`，即「建 Release → 自动发包」，与 SOP 的「发包 → 建 Release」相反。创建 Release 并不能反过来保证 Release 与包同步。
2. **该工作流长期红灯**。自 v1.4.0 起每次 release 触发均失败，v2.10.0 与 v2.11.0 都卡在 `npm test`（v2.11.0 为 5 fail / 4 cancel）。失败集中在事件循环竞态与 5 秒短超时用例，本地 Node 20/22 无法复现，判定为 CI runner 并发资源竞争而非产品代码缺陷。

结果是 npm 与 tag 完成后，GitHub Releases 仍停在 v2.10.0，只能靠人记得手动补建。这不是执行失误，而是流程设计的必然结果。

## 2. Decision（决策）

1. **tag push 是唯一发版入口**。推送 `v*` tag 后，工作流一次完成：版本一致性 → 全量门禁 → 发包内容核验 → 桩/Lockstep 核验 → `npm publish` → `gh release create` → 四对象核验。创建 Release 不再触发工作流，杜绝反向循环。
2. **`workflow_dispatch` 仅用于补发**，需显式传入版本号，且对应 tag 必须已推送。不得用它绕过 tag 锚点。
3. **发布动作幂等**。npm 精确版本已存在则跳过 `publish`；Release 已存在则跳过 `create`。重跑工作流不得因「已发布」而失败，也不得重复发版。
4. **`lab release verify [version]` 是强制收尾门禁**。逐项核验 PR 合流（origin/main 为 merge commit）、tag 解引用等于 `origin/main`、npm 精确版本、dist-tag 指向该版本、正式非草稿 Release。任一项缺失 exit 1，支持 `--json` 供 CI 消费。
5. **测试串行化**。所有 `node --test` 调用加 `--test-concurrency=1`，本地与 CI 行为一致，以确定性替代 runner 资源竞争；不跳过、不软化任何用例。
6. **核验只读，不改远端**。`release verify` 只查询 git / npm / gh，不创建 tag、不发布包、不建 Release。

## 3. Implementation Status（落地情况 · 2026-12-09）

| 项 | 状态 | 说明 |
|---|---|---|
| 工作流触发改造 | ✅ 已实现 | `push: tags: ['v*']` + `workflow_dispatch(version)`；`permissions: contents: write` |
| 幂等发布与建 Release | ✅ 已实现 | 先查精确版本 / Release 存在性再决定动作；Release 说明取自根 `CHANGELOG.md` 对应版本段 |
| 四对象核验门禁 | ✅ 已实现 | `scripts/release-verify.mjs`，挂载为 `lab release verify`；9 项沙箱单测覆盖五项通过与各失败分支 |
| 测试串行化 | ✅ 已实现 | `package.json` `test` 脚本全部 `node --test --test-concurrency=1` |
| SOP-05 联动 | ✅ 已更新 | 触发、顺序、幂等、DoD 以本 ADR 为准 |
| CI 长期红灯根因 | ✅ 已修复 | Linux 无 xclip 时剪贴板 spawn 未捕获 error 打崩 CLI；测试执行器 shell ppid 漂移与 close 监听竞态。三项均为真实缺陷，未跳过用例 |
| 端到端 CI 实测 | ✅ 已通过 | run `48263361102`：13 步全绿，conclusion=success（test / pack / 桩 / Lockstep / 幂等发包 / 幂等建 Release / 四对象核验） |

## 4. Rationale（证据背书）

- GitHub 官方文档明确指出 tag 与 Release 是不同对象，Release 基于 tag 创建但不会由 tag 自动生成；npm 版本发布同样不更新 Releases 页面。因此「同步」必须由一次编排动作显式完成。
- 以 tag push 为单一入口，使源码锚点成为唯一事实源：包内容、Release 说明、核验对象都从同一个已合流提交派生，避免多入口漂移。
- 幂等性来自 npm 版本不可覆盖这一平台事实：重跑时「已存在」是正常终态而非错误，必须跳过而不是失败。
- 假绿灯的根因是「命令未抛异常」被当作「发布完成」。`release verify` 把四项客观查询结果作为唯一判据，任一缺失即失败，与 ADR-0009 反假接线宪章一致。

## 5. Consequences / Invariants（不可变量）

1. 正式发版只能由推送 `v*` tag 发起；手工 `npm publish` / `gh release create` 不视为完成发布。
2. 工作流的最后一步必须是 `lab release verify`，且该步骤失败则整个发版失败，不得标记为成功。
3. `release verify` 的五项证据必须逐项独立查询，不得由其中一项推断另一项；`--json` 输出结构稳定，供 CI 消费。
4. 任何 CI 测试失败都不得通过跳过或放宽断言绕过；runner 环境差异只能靠确定性执行方式（如串行）消除。
5. `workflow_dispatch` 补发时传入的版本必须与 `package.json` 一致，且对应 tag 已推送。

## 6. Future（后续实现任务）

- 观察接下来 2–3 次真实 `v*` tag 触发运行，确认端到端全绿稳定；若仍有环境相关失败，应定位具体用例的环境依赖并修复，而非跳过。
- 视需要将 `release verify` 的报告接入发布看板或通知渠道。
