# 工作区交付试点 · 基线 cc76ded

## 调研与取舍

[Git](https://git-scm.com/docs/git-worktree) 的登记、锁与 repair 适合跨宿主恢复。[Codex](https://developers.openai.com/codex/app/worktrees/) 和 [Claude Code](https://code.claude.com/docs/en/common-workflows) 的隔离体验可借鉴，宿主目录和清理事件不能充当跨平台所有权凭证。[Symphony SPEC](https://github.com/openai/symphony/blob/main/SPEC.md) 的任务目录复用和 [WORKFLOW](https://github.com/openai/symphony/blob/main/elixir/WORKFLOW.md) 的项目规则适合映射到 Scope 和现有 Skills。[Agent Orchestrator](https://github.com/OrchestratorInc/agent-orchestrator) 提供并行编排参考。已有 Baton 和 session brief，不引入常驻协调器。

[Copilot](https://docs.github.com/en/copilot/responsible-use/agents) 的分支与 PR 协作依赖平台。[gh create](https://cli.github.com/manual/gh_pr_create) 与 [merge](https://cli.github.com/manual/gh_pr_merge) 分开处理，保留人工授权和精确提交约束。社区个案包括 [任务删除残留](https://github.com/openai/codex/issues/51631)、[共享依赖污染](https://github.com/Yeachan-Heo/gajae-code/issues/4620)、[端口冲突](https://www.reddit.com/r/ClaudeAI/comments/1rl1vbf/i_built_a_tool_that_fixes_the_env_node_modules/) 和 [建 PR 暂态错误](https://github.com/TalonT-Org/AutoSkillit/issues/3987)。这些报告提示需要隔离缓存、先查后重试和保守回收，不能据此推算发生率。宿主服务引用、语义冲突、跨会话所有权和合并补丁等价仍需人工判断。

## 能力差距矩阵

|能力及权威来源|入口与实证|问题、复用和新增范围|
|---|---|---|
|Git / ADR-0027|worktree.mjs allocate、scope、prune。临时目录复现强删、换主|补登记、互斥、策略配额和数据保护。外部树沿用 scope set|
|Baton / ADR-0022|handoff.mjs、session-brief-bridge，PR36 实际签章|保留原会话和 continuation。跨会话自动接管 NOT VERIFIED|
|Review / Orphan / Preflight|.githooks/pre-commit、10、15、30 本地提交日志|缺目录或 Orphan 可 exit 0。T2 保留，delivery 检查清单不证明真实执行。Preflight 非主仓默认项|
|Backlog / ADR / Spec Guard|backlog ready、ADR INDEX、spec-guard|保留原职责，无额外交付数据库。业务级 Spec Guard NOT VERIFIED|
|GitHub / §22、24、25|gh、workspace.yml，PR36 修复后检查通过|删除 §22 直推路径。只读 delivery 观测，Skill 编排写操作。无服务器保护保证|
|运行时 / ADR-0032|bin/runtime.mjs、doctor、baton-pack.test.mjs|复用物理归属，双 prefix 及同版本 MCP 遮蔽。驻留 Host NOT VERIFIED|
|消费桥 / §26、28|baton init、install --project、rw-start、rw-close、MCP|模拟空白、自定义、旧策略项目。按模板更新双语桩指纹，sync-consumers 不执行。真实升级 NOT VERIFIED|
|发布 / ADR-0029|publish-package.yml|仅 tag 发布，不复用发布权限跑 PR 测试。正式发布 NOT_RUN|

## 验收记录与局限

macOS 临时目录，命令在仓根运行，GitHub 纯函数测试使用 fixture。每行列出的编号仅覆盖所述断言。无实际消费仓写入。未列或未完全覆盖的验收条件均为 NOT_RUN，含真实 Windows、服务占用、断网写恢复、审核失效和自动回收。

|用例与前提|执行命令及证据文件|预期和结果|
|---|---|---|
|A01–04、A07、A09、A12、B01、B04、E03、E08，临时 Git 与 bare remote|node --test units/worktree/tests/worktree.test.mjs|一棵树，错误远端、换主和忽略文件拒绝，PASS 0|
|B05、B08、B10–11、C01–06、F05，模拟响应|node --test units/worktree/tests/delivery.test.mjs|区分重复、关闭、旧 SHA、缺项、失败和等待，PASS 0|
|D01、D13、F01、F03、F05，离线双 prefix|node --test tests/baton-pack.test.mjs|同版异根失败、自定义内容保留、旧配置阻断，PASS 0|
|MCP，缺策略|node --test --test-name-pattern 'ADR-0022 P1: backlog_ready' units/mcp-server/tests/mcp-server.test.mjs|isError 和 POLICY，PASS 0|

## 正式发布前

确认 ADR 结论、Baton 自动分配兼容、策略可信来源、签章和完整反例矩阵。重新检查锁步版本、变更日志、安装文档、桩指纹、双桥包、npm test、npm pack --dry-run、baton link --check。经独立授权后由干净 main 按 SOP-05 推 tag，再执行 lab release verify 和消费方只读巡检。未授权不得发布。

## Cowbell Math Pad 独立会话提示词

> 在 Math Pad 仓库按本仓 AGENTS 和宪法执行只读试点评估。先核验正式发布版含 delivery --json、MCP 工具与策略示例，检查运行时物理根、现有 Hook、CI、冻结契约、工作树和长期服务。若缺能力则停在差距报告。用临时 HOME 和 prefix 验证空项目与定制副本，输出项目策略草案、桩差异、升级与回退方案。取得本仓独立授权后才在任务树应用，验证错误远端、同版异根、缺门禁、并发、旧 SHA 和数据保全。提交草稿 PR，禁止改全局安装、真实 Host、合并、发布或批量同步。
