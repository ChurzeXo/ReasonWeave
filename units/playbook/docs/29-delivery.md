# §29 工作区与交付核验试点

## 从任务定位工作区

只读讨论不占写锁。先查 session brief、Baton、git worktree list --porcelain 和 scope show。用项目远端、Git common directory、任务编号、负责人、基准与分支交叉匹配。唯一匹配还需原会话有效或正式 continuation 交接，不能冒用 session。多个候选、脏树归属未知、公共契约冲突或失联树先暂停。相同路径前缀由 allocate 保守拦截。版本、迁移、Schema、CI 和生成器即使路径不同也串行协调。未知 Shell 或 MCP 写入没有宿主保证。

## 接入与恢复

在消费方任务分支预览 npm 包内 units/worktree/delivery.example.json 与现有 .reasonweave/delivery.json 的差异。检查 GitHub 仓、默认分支、必需 job 名、Hook 清单、配额、.worktrees/ 忽略规则。使用临时 HOME 和 prefix 的打包版工具，在临时副本执行 baton init（仅空项目）、baton install --project，逐一比较手写区域与自定义脚本。校验通过才以 PR 接入。保留原文件的 Git 版本和独立备份，失败时停止并逐文件恢复。不得同步真实项目。旧工具不理解 v1，需先验明 delivery 帮助与 MCP tools/list。非 GitHub 保留旧工作流，远端结论为未验证。

主检出采纳策略后，核对 fetch 前后的远端 URL 和 ls-remote SHA。worktree 工单执行 `baton forward ID --scope GLOB --base origin/BASE --wait`。由接收 lane 持有 Scope。未成功分配时核对错误与票据，不要另建同源工单。仅已预分配且双方使用同一检出时选 workspace same。外部 IDE 树通过 scope set ID --path PATH --owner LANE --include GLOB --ttl-hours 72 登记。失效租约需复核交接后执行 `baton-worktree scope renew ID --owner LANE --ttl-hours 72`，暂停和恢复使用 scope pause / resume，外部树带 --path。登记失败先查 Git、Scope、原数据和挂载，保留现场。禁止自动接管。回收仅在合并结果、目标 CI、所有权、无独有提交、忽略及未跟踪文件、票据、服务和入口均经独立核实后另行处置。策略模式保留树。

## 交付循环

1. 明确研发授权后执行 scope check --staged --protect-main --require-scope、项目门禁、隔离测试、按 Unit 提交。单独记录实际执行日志及反例。T2 的环境告警、空检查、无执行证据都不能算通过。
2. 记录 Git HEAD。只向核对过的 origin 推送当前任务引用。超时查 git ls-remote，比较精确 SHA 后再决定重试。按仓库、head、base 查 gh pr list --state all。零条才 gh pr create --draft，唯一活跃项复用，已关闭或歧义交人裁决。失败或断线先重查。堆叠 PR 先核对依赖分支，待父 PR 经授权合入后再变基、重审。
3. 运行 baton-worktree delivery --json。用 gh pr checks NUMBER --watch 跟踪。缺项等待触发，失败读 gh run view RUN --log-failed。外部故障最多重查两次。代码失败修复后新提交重跑，三轮无新证据转诊断。无自动唤醒时保留续办锚点，报告监听限制。
4. CI_PASSED 只说明所列作业。查看 checkedSha、ciPassed 和 blockers。HOOK_EXECUTION_UNVERIFIED 必须独立核验门禁日志，禁止清空 gates 换取成功。deliveryReady 始终为 false，不能作为自动许可。负责人独立核验当前 SHA 的签章回执。人类按仓库、PR、base、head、SHA、检查和范围授权，任何变化重新核验。另获合并授权才允许使用 gh pr merge 的 --match-head-commit。远端保护未知时本地 Hook 只能约束本地。发布依 ADR-0029 单独授权。
5. 合并后检查 PR 的 merge_commit_sha 与当前 base 的 compare 和 base CI。保留原 SHA、合并结果及主干 SHA。Squash 或 Rebase 无法证明补丁等价时人工核查差异。合并、发布、消费方升级分别取证。
