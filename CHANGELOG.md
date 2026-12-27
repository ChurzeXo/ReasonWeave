# ReasonWeave Release Notes

## [2.26.0] - 2026-12-27

### ① 摘要与桩、MCP 影响

大幅降低消费方 Agent 使用 ReasonWeave 时的上下文 Token 消耗：压缩 MCP 工具 Schema 重复描述、新增 `--profile core`（8 核心工具精简档）、消除 MCP 返回体的 pretty-print 缩进、合并 `baton_show(as)` / `baton_receipt(check)` 高频往返、将接入桩（`handoff-stub:v2.1`）体积削减 71.8% 并按渐进式披露拆分 `rw-start` 技能。**接入桩正文已更新（新指纹 `stub:sha256:b100cdce`），消费方升级后需运行 `baton install` 刷新载体；MCP 默认 `full` 档保持 29 工具 100% 向后兼容，新增可选 `--profile core`（或 `REASONWEAVE_MCP_PROFILE=core`）。**

### ② 按 Unit 变更

- **mcp-server**：压缩复用于 20 个工具的 `SESSION_PROP.description`（全量 29 工具 Schema 从 42.4KB 降至 26.4KB，-37.7%）；新增 `--profile <full|core>` 与 `REASONWEAVE_MCP_PROFILE=core`（8 个高频工作流工具，Schema 仅 9.5KB，-77.7%）；移除 `server.mjs` / `session-brief-bridge.mjs` / `adr-bridge.mjs` / `skills-bridge.mjs` 的 `JSON.stringify(..., null, 2)` 冗余缩进；`baton_show` 新增可选 `as` 参数、`baton_receipt` 新增可选 `check` 参数以减少多轮工具往返；新增 `Test 24` 体积与契约回归守卫。
- **handoffs**：精简中英文 `STUB_BODY` 为高信噪比路由指针版（9,466B → 2,670B，-71.8%，新指纹 `stub:sha256:b100cdce`），保留全部身份隔离、工作区治理、单行裁决与 Baton Pass Prompt 硬红线，详规指向 `AGENT-GUIDE.md`；同步刷新本仓 7 处载体。
- **skills**：按渐进式披露（Progressive Disclosure）拆分 `rw-start/SKILL.md`（13,468B → 5,383B，-60.0%），保留全部硬契约与防合理化表，将低频细则下沉至按需加载的 `units/skills/catalog/rw-start/references/window-protocols.md`。

### ③ E1 实测证据

- `env -u ANTIGRAVITY_ROOT_CONVERSATION_ID npm test`：全仓隔离套测 Exit 0 全绿（耗时 5m27s）。
- `node --test units/mcp-server/tests/mcp-server.test.mjs`：36/36 通过（含 `Test 24` Token 优化守卫）。
- `node --test units/skills/tests/skill-contract.test.mjs units/skills/tests/agent-docs-budget.test.mjs`：全绿。
- `node units/handoffs/handoff.mjs link --check`：Exit 0（7 处载体 `stub:sha256:b100cdce` 一致）。
- `npm pack --dry-run --json`：发版前核验通过。

### ④ 注意事项

- 消费方若追求最低 Token 占用，可在 MCP 客户端配置中为 `rw-mcp start` 传入 `--profile core`（或设置 `REASONWEAVE_MCP_PROFILE=core`）；默认仍为 `full` 档，不影响现有全量调用方。
- 因接入桩正文瘦身（指纹变更至 `stub:sha256:b100cdce`），存量消费仓在升级到 `v2.26.0` 后需按各自授权流程刷新桩载体。

## [2.25.2] - 2026-12-19

### ① 摘要与桩、MCP 影响

修复 `units/worktree` 两个兼容性/门禁问题：`scope-hook` 在检查 pinned 老版本 worktree 时不再被 `maybeDispatchPinnedToolchain()` 反向降级到旧 `baton-worktree`；`scope check` 在未显式传 `--owner`/`HANDOFF_LANE` 时可从会话锁文件解析 lane，兼容 pre-commit / 第三方适配器。接入桩正文未变，无需运行 `baton install`；MCP 工具契约未变。

### ② 按 Unit 变更

- **worktree**：`hooks/scope-hook.mjs` 调用同目录 `worktree.mjs` 时注入 `REASONWEAVE_ALLOW_VERSION_MISMATCH=1`，确保 Hook 与同包 CLI 成对执行；不改变用户显式 `baton-worktree` 的版本锁分发。
- **worktree**：`worktree.mjs scope check` 下沉会话 lane 解析（`BATON_SESSION_ID`/宿主会话 env + `.handoffs/.sessions/<sid>.json` 主仓根/工作树本地回退），与 `scope-hook.mjs` 语义对齐；显式错误 `--owner`/`HANDOFF_LANE`/session 仍 fail-closed 返回 `owner_mismatch`。
- **tests**：新增 hook pinned-old-toolchain 回归（2.17.2 pin + 旧 CLI 拒绝新参数）与 `scope check` 会话锁 lane 解析回归（pre-commit/适配器无 owner/env 场景）。

### ③ E1 实测证据

- `node --test units/worktree/tests/scope-hooks.test.mjs`：16/16 通过（含 pinned-2.17.2 反向降级回归）。
- `node --test units/worktree/tests/worktree.test.mjs`：18/18 通过（含 session-lane 解析兼容与 fail-closed 回归）。
- `node --test units/worktree/tests/worktree-gate.test.mjs units/worktree/tests/delivery.test.mjs`：通过。
- `node --test units/worktree/tests/*.test.mjs`：43/43 通过。
- `node --check units/worktree/hooks/scope-hook.mjs units/worktree/worktree.mjs`：通过。

### ④ 注意事项

升级到 2.25.2 后，存量 worktree 即使 `.reasonweave/consumer.json` 仍 pin 旧版本，宿主 scope-hook 也会使用当前同包 `worktree.mjs` 完成检查（避免参数不兼容误拦）；这不影响用户手工执行 `baton-worktree` 时的 pin 分发。pre-commit/适配器若未显式传 `--owner`，需保证 session env 或 `.handoffs/.sessions/<sessionId>.json` 可解析到与 scope.owner 一致的 lane；无法解析且无 writerSession 证明时仍会阻断。

## [2.25.1] - 2026-12-19

### ① 摘要与桩、MCP 影响

修复 Worktree Scope Hook 在多工作区/外部宿主场景下的 git toplevel 解析偏差。此前 hook 以 `event.workspacePaths[0]`/事件 cwd 对应的仓库作为身份与 scope 校验锚点；当 workspace 根目录不是 git 仓、或目标文件位于另一个工作树时，可能出现误放行/误拦截，或 owner lane 无法按目标仓库会话锁解析。现在 hook 改为按目标文件所在路径解析真实 git toplevel，再执行 main 保护、scope 与 owner 校验。接入桩正文未变，无需运行 `baton install`；MCP 工具契约未变。

### ② 按 Unit 变更

- **worktree**：`hooks/scope-hook.mjs` 改为 target-first 解析——逐个目标文件解析其真实 git toplevel，按目标仓库执行 `scope check`；owner lane 会话解析优先锚定目标仓库，失败时回退事件 cwd；相对路径在缺失 workspace cwd 时 fail-closed。
- **tests**：`units/worktree/tests/scope-hooks.test.mjs` 新增回归，覆盖“workspacePaths[0] 非 git 目录但绝对路径目标位于 scoped worktree/main”的场景。

### ③ E1 实测证据

- `node --test units/worktree/tests/scope-hooks.test.mjs`：15/15 通过（含新增 target-first 回归）。
- `node --test units/worktree/tests/*.test.mjs`：41/41 通过。
- `npm pack --dry-run --json`：通过（reasonweave@2.25.1）。
- `node units/handoffs/handoff.mjs link --check`：通过（stub SHA256 一致，无需 `baton install`）。
- `node scripts/test-isolated.mjs doctor --json`：通过。
- `npm test`（隔离全量）：原存在时间敏感 fixture 失败 `units/mcp-server/tests/mcp-server.test.mjs` “ADR-0022 P1: backlog_ready 与 session_brief 只读投影给出 GO/BLOCKED”（在干净克隆 main 上亦复现）；同一 PR 已将该 fixture 的 `stale_days` 固定为 30，重跑通过。

### ④ 注意事项

升级到 2.25.1 后，宿主侧无需改 MCP/桩配置；若此前通过 `event.workspacePaths[0]` 间接依赖旧行为（非预期），应以目标文件真实所属 worktree 的 scope/owner 为准。该修复不改变 `baton-worktree scope check` CLI 契约。

## [2.25.0] - 2026-12-18

### ① 摘要与桩、MCP 影响

修复消费方反馈的「主工作树停在特性分支仍可提交、仓外无 scope 树在严格巡检中漏报」缺口。新增主工作树落位守卫（`MAIN_WORKTREE_NON_MAIN_BRANCH` / `UNREGISTERED_FEATURE_BRANCH`）、`audit --strict` 的 `unregistered` 失败类型，以及需显式安装的仓库级 Git 钩子模板。全部为 add-only/warn-by-default 的向后兼容增量：既有 `scope check` JSON 的 `ok` 仍只由 `violations` 决定，显式 `--fail-on` 语义不变。接入桩正文未变，无需运行 `baton install`；MCP 工具契约未变。

### ② 按 Unit 变更

- **worktree**：`scope check` 与新增 `guard` 子命令接入落位判定——主工作树非 `main`/`master` 时，有活跃 `.worktrees/*` 并发托管树默认阻断、单树默认告警；新增 `--main-worktree-policy allow|warn|block` 覆盖。`audit` 报告新增 `unregisteredWorktrees`，`--strict` 将 `unregistered` 纳入阻断集，非 strict/显式 `--fail-on` 只告警或维持原语义。新增 `hooks/examples/git/` 的 pre-commit / post-checkout 模板与安装说明（消费方审阅后显式安装；post-checkout 只告警，无法否决 checkout）。
- **tests**：新增 `tests/worktree-gate.test.mjs` 6 个 os.tmpdir 隔离单测（落位阻断/告警、策略覆盖、guard 子命令、Git 钩子环境不误判托管树、钩子模板接线、unregistered strict 巡检），并在 finally 清场。
- **global**：lockstep 版本升至 2.25.0；README / INSTALL / 使用说明 / CONSUMER-PROMPTS 文档版本同步。
- **handoffs**：`tests/audit-receipt.test.mjs` 版本漂移防呆断言按既有发布惯例前移（严禁版本 v2.25.0 → v2.26.0），避免与合法 lockstep 版本冲突。

### ③ E1 实测证据

隔离工作树 `arch/global/worktree-gate-hardening` 实测：`node --test units/worktree/tests/*.test.mjs` 40/40 通过（含 6 条新增）；`env -u OPENCODE_SESSION_ID npm test` 全量子套件 Exit 0、0 失败（清除宿主注入的 `OPENCODE_SESSION_ID` 仅为规避本宿主会话 fail-closed 检查，与改动无关；未清除时 handoffs 套件出现同一 pre-existing 会话识别失败）。两枚钩子模板 `bash -n` 语法校验通过且具可执行位。新增测试同时断言 `ok = violations.length === 0` 与显式 `--fail-on` 语义未被改变；并含 Git 钩子环境（`GIT_DIR` 已设置）不把托管树误判为主树的回归——该缺陷在首次提交时被本仓 `15-worktree-scope` 门禁真实拦截后修复。

### ④ 注意事项

升级到 2.25.0 后，主工作树若长期停在特性分支且存在并发托管树，`scope check` / pre-commit 会以 `MAIN_WORKTREE_NON_MAIN_BRANCH` 阻断提交；请改用 `baton-worktree create/allocate` 隔离任务并切回 `main`，确需豁免显式加 `--main-worktree-policy allow`（不推荐）。钩子模板不会自动安装，须消费方审阅 hooksPath 配置后自行启用；post-checkout 无法回滚 checkout，Bash 中的 `git switch -c` / `git worktree add` 仍须在四锁记录中登记为旁路。`audit --strict` 现会将仓外无 scope 树判为 `unregistered` 阻断，升级后首次严格巡检若报此类型，请用 `scope set --path` 补登记或 `prune` 回收。

## [2.24.0] - 2026-12-18

### ① 摘要与桩、MCP 影响

发版自动升锁（ADR-0041）：带 `.reasonweave/consumer.json` pin 的消费仓由发版收尾流程统一升锁——发现 → 钉装 `~/.reasonweave/versions/<v>` → 改 pin → 跑各仓工具链校验 → 建 Draft PR，幂等可回退。解决每版发版后逐个人工转达消费仓升锁的重复劳动，同时保留 pin 的 CI 基线防线与确定性回退能力。接入桩正文未变，无需运行 `baton install`；MCP 工具契约未变。

### ② 按 Unit 变更

- **global（scripts）**：新增 `scripts/consumer-pin-bump.mjs`，支持 `--dry-run` / `--json` / `--repos`；钉装目录只增不删；升锁 PR 默认 Draft，合流归消费仓；无 pin / 非 git 仓自动跳过。
- **tests**：新增 `tests/consumer-pin-bump.test.mjs` 4 个沙箱单测（os.tmpdir 隔离 + finally 清场）。
- **docs**：ADR-0041 冻结 + INDEX 登记；SOP-05 §7 新增第 4 步「发版自动升锁」。

### ③ E1 实测证据

PR #69 合入 main 前：`npm test` 118/118 通过（含 4 新增）；真实环境干跑 `--dry-run 2.23.0` 精确命中唯一带锁仓 Cowbell Math Pad（would bump 2.22.0 -> 2.23.0）；ADR 占号经 `lab adr reserve`，撞号门禁 `check --staged` 预检通过。

### ④ 注意事项

发版收尾（SOP-05 §7 第 4 步）需执行 `node scripts/consumer-pin-bump.mjs X.Y.Z`（先 `--dry-run` 预览）。升锁 PR 只改 pin 与钉装目录，合流由各消费仓自行决定；钉装目录 `~/.reasonweave/versions/` 只增不删，回退 = revert 升锁 commit。

## [2.23.0] - 2026-12-18

### ① 摘要与桩、MCP 影响

补上 ADR-0026 承诺但从未接线的「CI 复核」环节：并行分支各自 `max+1` 取 ADR 编号的撞号风险，从「靠纪律发现」变为「pre-commit 与 CI 双道硬阻断」。新增 `.githooks/pre-commit.d/12-adr-check`（`adr check --staged --include-remotes`，只拦暂存涉及的编号，历史撞号不误伤无关提交，工具缺失 fail-open），CI workflow 补全分支 fetch + `adr check --include-remotes`。接入桩正文未变，无需运行 `baton install`；MCP 工具契约未变。

### ② 按 Unit 变更

- **adr**：新增 pre-commit 门禁脚本 `12-adr-check`（增量检查、`ADR_INIT_BIN` 可覆盖供测试）；CI（workspace.yml）增加 `fetch-depth: 0` + 全分支 fetch + 撞号预检步骤。
- **tests**：新增 `tests/adr-gate.test.mjs`，5 个 os.tmpdir 隔离单测（finally 清场），含真实跨分支撞号 → Exit 1 端到端验证。
- **docs**：ADR-0026 实现状态表追加接线记录；根 AGENTS.md 四锁行尾补占号指针；`units/adr/README.md` 补门禁接入说明。

### ③ E1 实测证据

PR #67 合入 main 前：`npm test` 114/114 通过（含 5 个新增门禁测试）；全量 `adr check --include-remotes` 39 编号无撞号；pre-commit 四道门禁（10-review-gate SAST + 12-adr-check + 15-worktree-scope + 30-orphan-guard）在两个原子提交时实跑全过；端到端撞号阻断见 `tests/adr-gate.test.mjs`（临时仓构造同号不同文件 → Exit 1）。

### ④ 注意事项

本地开发新增/改动 ADR 时请先 `lab adr reserve "<标题>" [--create]` 原子占号，再落 `group/architecture/adr/NNNN-*.md`；撞号提交会被 pre-commit 直接拒绝，勿以 `--no-verify` 绕过。跨机器并发起草 ADR 时合流前手动跑一次 `lab adr check --include-remotes`。「ADR 小 PR 先合 main」仍是可选补充纪律，不再必要。历史撞号不会被门禁误伤（增量检查），但也不被追溯清理，如发现存量撞号另行开单处理。

## [2.22.0] - 2026-12-17

### ① 摘要与桩、MCP 影响

修复 scope-hook 会话 lane 解析与 hub 落点不一致导致的跨客户端接收方误拦。hub 落在工作树本地（`workspace=same` / 工作树内 `.handoffs`）时，`baton lane` 把会话锁写到工作树 `.handoffs/.sessions/`，而 `resolveLaneFromSession` 只读主仓根同名目录，跨客户端新会话解析落空 → owner fail-closed → `owner_mismatch`。本次让解析落点与 hub 对齐，并为 owner 解析失败补 session 身份兜底。这是 v2.21.0「写者锁移交」遗留的另一半缺口（锁能移交，但 lane 解析仍读错目录）。接入桩正文未变，无需运行 `baton install`；MCP 工具契约未变。

### ② 按 Unit 变更

- **worktree**：`hooks/scope-hook.mjs` 的 `resolveLaneFromSession` 改为两级回退——先读主仓根 `.handoffs/.sessions/`（老会话向后兼容），未命中再读当前工作树根（`--show-toplevel`）同名目录；`worktree.mjs` 的 `scope check` 新增降级兜底：owner 解析为空但 `--session-id` 精确等于 `scope.writerSession` 时视为合法写者放行，不把「解析失败」误判成「越权」。
- **tests**：`scope-hooks.test.mjs` 新增「会话文件仅在工作树本地、主仓根无」回归用例；`worktree.test.mjs` 新增 owner 空兜底与 session 不匹配仍拦截用例。

### ③ E1 实测证据

PR #65 合入 main 前：`units/worktree/tests/*.test.mjs` 34/34 通过（含 2 条新增回归）；pre-commit 门禁（10-review-gate SAST + 15-worktree-scope + 30-orphan-guard）3 项全过；对照实证 `scope check --owner ""` 由 `owner_mismatch` 转为放行、`--owner impl` 放行不变。注：handoff 完整套件 13 个失败与顶层 `lab-init` 1 个失败均为 pre-existing（本机全局 `baton link` shim 缺失导致 CLI 可达性检查失败，main 分支复跑同样失败），与本改动无关。

### ④ 注意事项

升级至 2.22.0 后，跨客户端接收方认领工单写工作树文件无需再手动 `baton lane <lane>` 或在宿主注入 `HANDOFF_LANE`（即 v2.21.0 注意事项里那条人工兜底作废）。`owner` 仍维持 fail-closed：owner 非空不匹配、或 `--session-id` 与 `scope.writerSession` 不匹配时依旧 `owner_mismatch`，越界路径仍 `outside_include` 拦截，写保护未削弱。会话文件落点仍以 hub 为准，主从两级回退只解决「读」的落点，「写」的落点统一（改会话锁写到 `--git-common-dir` 可解析位置）留待后续评估。

## [2.21.0] - 2026-12-17

### ① 摘要与桩、MCP 影响

新增 worktree「写者锁移交」机制，根治跨客户端、跨仓工单交接被 `owner_mismatch` 拒绝的问题（ADR-0040）。此前启用 delivery policy 的 `allocate` 树（`baseSha` 非空）写者锁没有任何可执行移交路径——`scope set` 被 `LEASE_PROTECTED` 硬拒绝，`renew/pause/resume` 又不能改 `owner`/`writerSession`。本次按「字段两分法」新增专职移交原语：写者身份（`owner`/`writerSession`，可移交）与租约/作用域身份（`baseSha`/`paused`/`include`/`exclude`/`ticketId`/`branch`，不可轻动）正交。接入桩正文未变，无需运行 `baton install`；MCP 工具契约未变。

### ② 按 Unit 变更

- **worktree**：新增 `scope transfer <target> --owner <lane> [--session-id <id>] [--force]` 子命令，专职移交写者身份、只改 `owner`/`writerSession`，`baseSha` 非空也放行；授权校验防抢占（调用者须持锁自证或协调方 `--force`）；`runScopeCheck` 的 `owner_mismatch` 提示由 `scope set` 改为 `scope transfer`；`scope set` 语义不变（`baseSha` 非空仍 `LEASE_PROTECTED`）。
- **handoffs**：`claimAssigneeSession` 在 `fm.workspace === 'worktree'` 时认领成功后自动执行 `scope transfer`（owner=接收方 lane、writerSession=接收方 session，协调方授权 `--force`），失败降级人工提示、不阻断认领。
- **group/architecture/adr**：ADR-0040 状态 Proposed → Accepted；`INDEX.md` 同步。
- **playbook**：`units/playbook/docs/24-workspace-management-four-locks.md` §单写者铁律后补「写者锁移交（ADR-0040）」契约。
- **tests**：`worktree.test.mjs` 新增 transfer 用例（baseSha 非空放行 / 无授权拒绝 / 持锁自证放行 / `--force` 协调方放行 / 无 scope 拒绝）；`worktree-cancel-cleanup.test.mjs` 新增认领自动移交用例。

### ③ E1 实测证据

PR #63 合入 main 前：`units/worktree/tests/worktree.test.mjs` 16/16（含新增 transfer 用例）、`units/handoffs/tests/worktree-cancel-cleanup.test.mjs` 6/6（含认领自动移交）、`tests/cli-contract.test.mjs` 51/51、orphan test-solver S1–S3 通过；三次提交均过本地 pre-commit 门禁（15-worktree-scope + 30-orphan-guard）。注：handoff 完整套件存在 13 个 pre-existing 失败（shim 环境缺全局 `baton link`，`git checkout main` 单独复跑同样失败），与本改动无关。

### ④ 注意事项

消费方升级至 2.21.0 后，跨客户端/跨仓工单交接时接收方认领工单会自动移交写者锁，无需再手动 `scope set`；手动移交场景改用 `scope transfer`。`scope set` 的 `LEASE_PROTECTED` 保护（`baseSha` 非空拒绝）保持不变，交付基线保护不因本改动而削弱。跨客户端接续仍须先 `baton lane <lane>` 锁身份或显式 `HANDOFF_LANE`（owner 解析维持 fail-closed）。

## [2.20.2] - 2026-12-17

### ① 摘要与桩、MCP 影响

纯文档改动。为四锁状态词表新增 `未配置（平台限制）` 降级状态：当平台/计划明确不支持某服务端能力（如 GitHub Free 私有仓调用分支保护/Ruleset API 返回 403「Upgrade to GitHub Pro or make this repository public...」）且已留 API 回读证据时使用，视同未验证并须登记补偿措施。接入桩正文未变，无需运行 `baton install`；MCP 工具契约未变。

### ② 按 Unit 变更

- **playbook**：`units/playbook/docs/24-workspace-management-four-locks.md` §四把锁状态表补 `未配置（平台限制）` 示例（适用 / 必录 / 必录补偿三栏 + 视同未验证口径），明确「不得写成已验证、亦不得写成待核验」。
- **group/architecture/adr**：`group/architecture/adr/0027-adr-0027.md` §2.5 补状态区分——权限不足/无法读取 → `待核验`；平台/计划明确不支持且已留 API 证据 → `未配置（平台限制）`；状态枚举补齐为四项。

### ③ E1 实测证据

PR #61（`80eb0be`）合入 main 前 `npm test` 全量隔离测试 109/109（Exit 0）；`scope check`（两改动文件）violations 为空；两次提交均过本地 pre-commit 门禁（15-worktree-scope + 30-orphan-guard）。

### ④ 注意事项

纯文档，无代码/CLI/契约/行为变化；消费方登记锁 4 服务端保护时可用新状态词 `未配置（平台限制）`。此改动不把锁 4 改为「默认必须配置服务端保护」，仅补降级登记与补偿要求。

## [2.20.1] - 2026-12-16

### ① 摘要与桩、MCP 影响

根治「scope 写保护门禁误拦 `.gitignore` 忽略的非仓库资产」问题。`baton-worktree scope check` 的 `--protect-main` 与 scope include/exclude 检查此前把 `.worktrees/`、`.workbuddy/` 等被忽略文件也当作 main 分支代码保护，导致 WorkBuddy 记忆日志（`.workbuddy/memory/`）等在 main 上无法写入。本次让文件级检查只针对 git 跟踪的文件。接入桩正文未变，无需运行 `baton install`；MCP 工具契约未变。

### ② 按 Unit 变更

- **worktree**：`units/worktree/worktree.mjs` 的 `runScopeCheck` 新增 `isGitIgnored`（`git check-ignore -q`），将 `checkedFiles` 过滤为 `trackedFiles`，`--protect-main` 与 scope include/exclude 检查仅针对非 git-ignored 文件；工作区级检查（`lease_paused` / `lease_expired` / `lease_branch` / `owner_mismatch`）保持不变。
- **tests**：`units/worktree/tests/scope-hooks.test.mjs` 新增「git-ignored 文件（如 `.workbuddy/` memory）在 main 上放行、受保护源码仍拦截」用例。

### ③ E1 实测证据

PR 合入 main 前 `units/worktree/tests/scope-hooks.test.mjs` 13/13（含新增用例），全量 `npm test` 全绿；`npm pack --dry-run --json` 无泄漏、`baton link --check`、`node scripts/test-isolated.mjs doctor --json` 全绿。

### ④ 注意事项

消费方升级至 2.20.1 后，`baton-worktree scope check --protect-main` 不再拦 `.worktrees/`、`.workbuddy/` 等 git-ignored 文件的写（工作区级 lease/owner 检查仍生效）；写保护对 git 跟踪的代码文件行为不变。

## [2.20.0] - 2026-12-16

### ① 摘要与桩、MCP 影响

根治「已发布但本地工作区失联」问题（发布在旁路 worktree 完成、`main` 被废弃 worktree 锁死、主工作区长期 detached 于旧版，导致消费方报旧版本号）。在发布后强制收尾门禁 `lab release verify` 新增第 6 项「本地工作区对齐」，`lab doctor` 新增「Git 工作区健康」软提示，`post-checkout` hook 进入 detached HEAD 时告警。接入桩正文未变，无需运行 `baton install`；MCP 工具契约未变。

### ② 按 Unit 变更

- **global / scripts**：`scripts/release-verify.mjs` 新增第 6 项「本地工作区对齐」（`merge-base --is-ancestor tag HEAD`），发布收尾时本地 HEAD 必须已包含 tag 锚定提交，否则 exit 1。
- **global / bin**：`bin/lab.mjs` doctor 新增「Git 工作区健康」检查（detached HEAD / 落后 origin/main / main 被其他 worktree 占用），均为软提示（⚠️ 仅日志、不改 `failures`/退出码），保住 doctor「体检语义 exit 0」契约，避免连锁触发 sync-consumers 的 fail-closed 门禁。
- **global / hooks**：新增 `.githooks/post-checkout`，进入 detached HEAD 时告警（只告警不拦截，exit 0）。
- **docs**：`docs/sop/05` 发布 SOP 收尾固化 `git checkout main && git pull --ff-only`，明确禁止 `git checkout origin/main`；DoD 五项→六项。
- **tests**：`tests/release-verify.test.mjs` 5→6 项断言，新增「本地工作区落后于 tag 即失败」用例。

### ③ E1 实测证据

PR #58（`b8378fe`）合入 main 前通过 CI `Workspace/governance` 全绿；`tests/release-verify.test.mjs` 17/17（含六项断言与「落后 tag 即失败」负向用例）、`tests/consumer-integrity.test.mjs` 4/4、`tests/consumer-package.test.mjs` 1/1；本地复现 isolated worktree 场景确认 doctor 不再因「main 被占用」返回非零（修复回归）。发布门禁 `npm test`、`npm pack --dry-run --json`、`node units/handoffs/handoff.mjs link --check`、`node scripts/test-isolated.mjs doctor --json` 全绿。

### ④ 注意事项

消费方升级至 2.20.0 后，`lab doctor` 新增「Git 工作区健康」提示（软提示，不改变退出码）；发布者执行 `lab release verify` 时由五项变为六项核验，第 6 项要求发布后主工作区对齐新 tag（`git checkout main && git pull --ff-only`，禁止 `git checkout origin/main`）。

## [2.19.0] - 2026-12-16

### ① 摘要与桩、MCP 影响

落地 ADR-0039「仓库级工具链版本锁定、独立 Prefix 安装与 CLI 自动分发」，将 Playbook §30 产品化为一等命令 `rw use` / `lab use` 与全 CLI 自动分发机制，解决全局 `reasonweave` 升级击穿消费方精确版本锁定的问题。接入桩正文未变，无需运行 `baton install`；MCP 工具契约未变。

### ② 按 Unit 变更

- **global / bin**：新增 `bin/toolchain-dispatch.mjs` 与 `bin/toolchain-use.mjs`，提供 `rw use [X.Y.Z]`（`--install-only` / `--reinstall` / `--from` / `--status [--json]` / `--print-bin` / `--exec -- <cmd...>`）；在含 `.reasonweave/consumer.json` 的仓库内自动校验并分发至独立前缀 `~/.reasonweave/versions/<X.Y.Z>/`（可用 `REASONWEAVE_HOME` 覆盖），未安装或校验损坏时保持 **fail-closed（Exit 1）** 并输出当前版本、锁定版本与 `rw use` 对齐指引（`REASONWEAVE_ALLOW_VERSION_MISMATCH=1` 显式放行）；`consumer inspect` 在 `INCOMPATIBLE` 时补充对齐指引。
- **handoffs / orphan / worktree / spec-guard / review-gate / adr / skills**：各 Unit CLI 入口接入仓库级自动分发，不污染全局环境、不依赖 `npm link` 或手工修改 `PATH`。
- **preflight**：`units/preflight/templates/pre-commit` 增加可选前置探测，命中 `.reasonweave/consumer.json` 时优先将 `rw use --print-bin` 置于 Hook 进程 `PATH` 首位（未安装时 fail-closed 阻断）。
- **playbook / docs**：更新 Playbook §30（`30-consumer-upgrade.md`）、`README.md`、`INSTALL.md`、`使用说明.md` 与 `ADR-0039`。

### ③ E1 实测证据

PR #56（`d7ec917`）在合入 `main` 前通过全量隔离测试 `npm test`（108/108 root tests + 全部 11 个 Unit 套件，Exit 0）、`tests/toolchain-pin.test.mjs` + `tests/cli-contract.test.mjs`（54/54，覆盖 `2.17.3` 锁定、未安装 fail-closed、`rw use` 隔离安装、`git commit` pre-commit 门禁命中 `2.17.3`、全局升级兼容、篡改 prefix 阻断及 Windows 布局/CRLF 模拟测试）、`adr check`（38 个编号通过）与 CI `Workspace/governance` 全绿；本发布 PR 复跑 `npm test`、`npm pack --dry-run --json`、`baton link --check` 与 `node scripts/test-isolated.mjs doctor --json`。

### ④ 注意事项

消费方保留 `.reasonweave/consumer.json` 的精确版本（`X.Y.Z`）语义不变；升级全局安装至 `2.19.0+` 后，在锁定旧版本的消费方仓库根目录执行一次 `rw use` 即可自动安装独立前缀并恢复全套 CLI 与 `pre-commit` 门禁。MCP 宿主进程仍需按对应绝对入口配置并重启。

## [2.18.0] - 2026-12-15

### ① 摘要与桩、MCP 影响

落地 ADR-0038「托管 Worktree 协作规范增强」，新增托管树创建（`create`）、来源三分类（`main / managed / legacy-external`）、零写复核（`verify-zero-write`）与会话 lane 解析。接入桩正文未变，无需运行 `baton install`；`baton-worktree` 新增 `create` / `verify-zero-write` 子命令，MCP 工具契约未变。

### ② 按 Unit 变更

- worktree 新增 `create <type>/<scope>/<desc>`（三段式分支白名单 + 硬拦截 main/master + 强制落仓内 `.worktrees/<slug>`）；`list --all` / `audit` 来源归一化为 `main / managed / legacy-external`，存量旧树只读兼容、绝不搬迁；`prune` 对 legacy-external 按路径原地清理；新增 `verify-zero-write` 零写复核（隔离 HOME/XDG + `GIT_OPTIONAL_LOCKS=0` + mtime 实证）；scope-hook 在事件带 sessionId 缺 lane 时从会话文件解析 owner。
- playbook §24 四锁 SOP 沉淀单写者铁律 / `.git` 只读 / 旧树不搬迁 / 复核零写契约；`rw init` 模板开箱即用。

### ③ E1 实测证据

在合入 main 的候选代码上，`npm test` 退出 0（104 pass / 17 suites / 0 fail）；worktree 套件 30/30、cli-contract 50/50 通过；七个功能/测试/文档提交均过 pre-commit 三门禁（10-review-gate + 15-worktree-scope + 30-orphan-guard）；CI `workspace.yml` governance job 全绿。

### ④ 注意事项

升级后 `baton-worktree` 新增 `create` / `verify-zero-write` 子命令；存量仓外旧树保持只读兼容、不自动搬迁，如需清理须按路径对 legacy-external 原地操作。

## [2.17.3] - 2026-12-15

### ① 摘要与桩、MCP 影响

修复 Tappy 多工具工作流中的 Scope 目标仓选择、主仓写保护、单写者与逗号路径问题；`baton_new` 可在创建时写入正文。接入桩正文未变，无需运行 `baton install`；MCP `baton_new` Schema 增加可选 `body`，升级后重启 MCP 并重新发现工具。

### ② 按 Unit 变更

- worktree 按目标路径解析真实仓库与 worktree，阻断软链穿越，支持重复 `--file` 与 owner/session 校验；示例收窄主仓交接文档白名单并补充 Codex commonDir 权限说明。
- handoffs 增加 `baton new --body/--body-file`，验证 origin session 与 draft 状态后直接生成正文，并拒绝空正文。
- mcp-server 将 `baton_new.body` 透传至 Handoffs CLI。

### ③ E1 实测证据

在合入 main 的候选代码上，`npm test` 退出 0；worktree + handoffs 针对测试 28/28 通过，空正文回归测试所在 Handoffs 套件 4/4 通过。`npm pack --dry-run --json` 通过；五个功能提交的 OpenGrep、Worktree Scope 与 orphan guard 均通过。code-review-graph 影响分析评为 low。

### ④ 注意事项

升级后检查实际宿主 Hook 是否已加载，并复核其 Shell / 未识别 MCP 写入旁路。Codex 仅在确需自行提交时才按 worktree README 精确开放 `.git` 元数据写入权限。

## [2.17.2] - 2026-12-13

### ① 摘要与桩、MCP 影响

修复 lab sync-consumers 在读取大型消费方报告时截断 JSON 的问题。接入桩 8f1709bd 和 MCP 工具契约未变，升级后重新连接 MCP。

### ② 按 Unit 变更

全局 CLI 的批量清点入口校验完整 JSON、引擎、版本与查询结果。子进程失败不计入成功数。未修改消费方配置或信任规则。

### ③ E1 实测证据

新增 12,652 个长文件名的批量回归。修复前 JSON 在第 1,114,112 字节截断。修复后门禁缺失返回 0/1，恢复后 1/1，末项和完整清单与 Git 一致。

### ④ 注意事项

单仓报告上限 64 MiB，超限或进程异常时丢弃部分输出并阻断。使用 lab consumer inspect --json 单独复查。清点成功不授予合并或签发权限。

## [2.17.1] - 2026-12-13

### ① 摘要与桩、MCP 影响

修复大型工作区检查的 ENOBUFS。桩指纹 8f1709bd 和 MCP 工具契约未变。升级后重新连接 MCP 并核对进程版本。

### ② 按 Unit 变更

- consumer 与 worktree 共用状态读取。Scope 展开未跟踪目录，检查重命名两端，读取失败时阻断。
- mcp-server 拒绝截断的消费方 CLI 输出。运行时摘要覆盖新增状态模块。

### ③ E1 实测证据

源码与 npm pack 隔离安装均通过合成仓回归。12,652 个长文件名加末尾越界文件，Git 输出超过 1,579,486 字节。CLI 和 MCP 清单与 Git 逐项相等。损坏索引和截断输出均被拒绝。

### ④ 注意事项

Git 状态与 MCP 消费方子进程输出上限分别为 32 MiB 和 64 MiB。超限时检查失败，请先排查输出规模，保留用户文件和并行任务。独立审批和可信 CI 要求不变。

## [2.17.0] - 2026-12-13

### ① 摘要与桩、MCP 影响

新增受管 Hook 显式探测、语义版本线索、审查依赖与 MCP 进程漂移诊断。接入桩指纹 8f1709bd 未变，无需重装桩。升级后重启 MCP 并重新发现工具。

### ② 按 Unit 变更

- global 增加 lab consumer dispatch、probe-hooks，按来源区分 npm 声明和静态线索。verify 同步报告本地事实，外部审查涵盖显式依赖。
- worktree 拒绝过期、缺失时间或未来的成功检查。
- mcp-server 在消费方调用前后检查运行实现摘要。
- playbook 补充迁移、最小配置、故障恢复与授权边界。

### ③ E1 实测证据

- f54b9c4 的 npm test 通过 530 项主测试及 3 项实包嵌套测试。独立 Codex 0.151.0 调用候选版，29 个工具参数 Schema 一致。
- 2.12.1、2.14.0、2.16.1 三条迁移路径通过重复安装、双工作树提交和主树保护。另验证强制中断、拒绝抢锁及恢复。
- [公开合成项目](https://github.com/ChurzeXo/reasonweave-consumer-qa-217/actions) 验证真实 GitHub Actions 失败、取消和跳过路径。

### ④ 注意事项

本地探针只证明本次受管调用，不能追认历史提交。自定义脚本需独立审查。既有签名因输入绑定变化须重新签发。交付观察窗口为 24 小时。私有仓证明和审批能力须按套餐及权限单独核对。详见 [接入指南](https://github.com/ChurzeXo/ReasonWeave/blob/v2.17.0/docs/consumer-candidate.md)。

## [2.16.1] - 2026-12-13

### ① 摘要与桩、MCP 影响

修订消费方安装、存量升级与 CI 验签指南。接入桩、MCP 接口与执行逻辑不变，无需重新装桩。

### ② 按 Unit 变更

- global、playbook 区分空仓初始化、已有项目只读清点和固定版本迁移。
- handoffs、worktree、skills 补充自定义内容保留与版本核对步骤。
- mcp-server 补齐工具清单，说明如何通过实际宿主核验。

### ③ E1 实测证据

隔离新仓实测 lab init 成功。首次提交前 inspect 和 plan 返回 BLOCKED，提交后均退出 0。缺少宿主策略时 verify 返回 POLICY_REQUIRED。

### ④ 注意事项

全局升级不会迁移项目版本锁。各仓独立审批与验签。私仓仅有隔离模拟验证，仍为试验支持。

## [2.16.0] - 2026-12-13

### ① 摘要与桩、MCP 影响

新增按项目配置的 GitHub CI 证明模板和在线验签。公开仓已实测，**私有仓为试验支持，仅做隔离模拟验证**。接入桩不变，无需刷新。MCP 新增只读 reasonweave_consumer_verify，升级后需重启服务并重新发现工具。

### ② 按 Unit 变更

- global 提供 rw consumer workflow、review-inputs、verify。校验仓库、运行、审批人、环境、提交与信任域。可选独立签名的限定源文件审查。
- mcp-server 与 CLI 共享在线验签逻辑。skills、playbook 及 docs/consumer-trust.md 说明接入、审批、撤销和验证范围。

### ③ E1 实测证据

PR #44 和 #45 governance 通过。PR #45 本地 527 项测试通过。隔离候选包 CLI 与 stdio MCP 分别验真主仓公开运行 49061999680，摘要一致。两种工作流模板经 actionlint 校验，独立审计覆盖策略篡改与伪造签名。

### ④ 注意事项

按需启用，须由维护者独立固定仓外策略与签发提交。公开透明日志不可撤回，私仓禁止回退至公开域。历史证明不覆盖后续提交。复用仅限已明确签名的静态源文件审查，不授予本地 Hook 执行、定制免审、合并或发布权限。未修改既有消费方或替其签发。

## [2.15.0] - 2026-12-13

### ① 摘要与桩、MCP 影响

修复必要子门禁缺失漏报和错误消息被当作版本约束的问题。接入桩不变，无需刷新。MCP tools/list 增加发现元数据，已有进程需重启并重新发现工具才能看到新字段。

### ② 按 Unit 变更

- global / worktree 共享 Git 生效目录与逐项门禁事实。consumer 将脚本和工作流文本移入 hints，pins 仅保留结构化声明。
- mcp-server 区分运行实例、磁盘版本和注册清单。skills / playbook 补充升级验证、证据边界与撤销检查。

### ③ E1 实测证据

PR #42 governance 通过。2.14.0 正式包复现两个缺陷，隔离候选包完成 CLI、stdio、真实 Git 提交和本地推送验证。独立审计覆盖两项修复及有限诊断。

### ④ 注意事项

已启用 delivery 的项目须核对非空 gates 和有效 Hook 路径，重新生成旧计划。静态命中不能证明脚本执行，定制验收暂不可自动复用。ADR-0035 的可信签发与撤销设施未部署。请按项目独立审批升级。

## [2.14.0] - 2026-12-13

### ① 摘要与桩、MCP 影响

新增逐仓接入诊断与受控升级。中英文桩不变，无需刷新。MCP 新增只读 reasonweave_consumer_inspect，已启动的客户端需重启服务并重新发现工具。

### ② 按 Unit 变更

- global / handoffs 提供 lab consumer inspect、plan、apply、recover。保护手写内容、Hook、符号链接及非 UTF-8 文件。
- mcp-server 与 CLI 共用诊断。skills / playbook 补充版本固定、独立前缀、真实提交和恢复流程。

### ③ E1 实测证据

PR #40 governance 通过，508 项本地测试通过。隔离安装历史包及候选包，验证双仓版本固定、真实 Hook、故障恢复、CLI 与 stdio MCP。独立审计通过。

### ④ 注意事项

行为变更：sync-consumers 仅清点显式指定的目录，migrate 仅预览。已有仓请按 INSTALL §4 和 Playbook 30 迁移。首次安装必须明确 --project 或 --global。自动升级只支持已核实的旧中文块，静态诊断不替代项目门禁。

## [2.13.0] - 2026-12-13

### ① 摘要与桩、MCP 影响

新增按项目启用的工作区治理试点。中英文受管桩指纹分别更新为 `8f1709bd` 和 `53b27373`。升级后在授权范围内预览并运行 `baton install --project`。MCP 新增只读工具 `reasonweave_delivery_status`，已运行的客户端需刷新或重启并核对工具列表。

### ② 按 Unit 变更

- **worktree** 保护忽略文件、未知目录与已登记负责人。策略模式支持互斥分配、Scope 检查、暂停、恢复、续期及按 SHA 核验 GitHub CI。
- **handoffs** 转递前核验工作树分配结果。策略工单使用 `baton forward ID --scope GLOB --base origin/BASE --wait`。
- **mcp-server** 复用包内 Worktree CLI，分开报告 CI 与交付就绪状态。
- **skills / playbook** 对齐 rw-start、rw-close 和 §29，移除主干直推指引，同步消费方安装与回退说明。

### ③ E1 实测证据

#36、#37、#38 已合流，三个 PR 的 governance 检查通过。#38 全量测试 506 项通过，独立审计 28 项通过。离线双 prefix 测试验证空白、定制和旧桩项目。真实 GitHub 检查从等待转为通过后，缺少必需 Hook 执行证据仍返回 1。

### ④ 注意事项

未配置策略的项目沿用兼容分配流程。策略模式保留工作树。CI 通过不授予合并、发布、自动接管或回收权限。自定义 Hook 执行证据和独立审计需另外核验。升级不会自动迁移消费方配置。

## [2.12.1] - 2026-12-12

### ① 版本摘要与升级影响
修复消费方将负面验收结果、等待条件与执行受阻混为一谈的问题。保留 v2.12.0 的运行时归属检查与开发隔离。接入桩正文和 MCP 接口未变，无需重刷桩。

### ② 按 Unit 分类变更
- **skills** 同步 rw-start、rw-close 与 session-window-sop。调查得出 NO-GO 时可按已交付的调查结论报告，缺少安装验收条件时明确标记未执行。实质故障需记录排查证据与解除条件。等待或受阻时默认保留当前窗口，取消固定尾注。

### ③ E1 实测证据
合入前 npm test 496 项通过，含 Skills 108 项。隔离安装后 16 个 CLI 的 64 项探测通过。临时 Codex 项目安装的三份技能与原修复提交 2365ca0 逐字一致。

### ④ 注意事项
必需工程门禁失败仍阻止提交和关窗。升级后核对 `lab doctor --json`。已复制到消费项目的技能需核对本地定制并按需更新，更新 npm 包不会覆盖独立副本。

## [2.12.0] - 2026-12-12

### ① 版本摘要与升级影响
统一当前 Node 环境内的 CLI 引擎归属。默认使用 npm 正式安装。接入桩正文与 MCP 接口未变，无需全量刷新项目桩。MCP 配置检查新增引擎一致性提示。

### ② 按 Unit 分类变更
- **lab** 逐项核对全部 bin、真实包根与版本。同步按消费仓目录预检，指纹一致时跳过安装。测试使用独立 HOME、prefix 和 PATH。
- **handoffs** 支持预览用户链接变更，拒绝覆盖未知入口，移除操作限定于可验真的个人 shim。
- **skills** 修复从 npm 软链接启动时无输出的问题。
- **review-gate** 补齐审核运行器依赖，隔离并发扫描报告。
- **playbook** 新增运行时选择、验证和恢复手册 §28。

### ③ E1 实测证据
架构分支在 Apple M1 上通过 484 项测试。隔离安装验证 16 个命令的 64 个帮助与版本参数组合。同版本工作树遮蔽 rw-mcp 时 doctor 退出 1。

### ④ 注意事项
升级后执行 `lab doctor --json` 与 `lab doctor --mcp --json`。历史部分挂载可能触发缺失或冲突提示。开发检出使用 `node scripts/test-isolated.mjs doctor --json`，显式源码环境需设置 REASONWEAVE_DEV_ROOT。仅在单独授权后调整长期入口。

## [2.11.10] - 2026-12-12

### ① 版本摘要与升级影响
修复多套 ReasonWeave 安装混用时 CLI 体检和同步误报成功的问题。接入桩指纹与 MCP 接口未变，无需为本次升级重刷桩。

### ② 按 Unit 分类变更
- **lab** 通过实际 PATH 核对 lab、baton、handoff 的引擎。同步前发现冲突即停止，取消自动全局 npm link。逐仓检查保留完整错误和自愈指引，CLI 可达性失败使同步退出 1。文档硬编码仍单独提示。
- **handoffs** 禁止附加 Git 工作树用 baton link 覆盖用户命令，保留检查和移除能力。

### ③ E1 实测证据
本机复现多套引擎并验证 doctor 退出 1。临时目录测试覆盖旧链接优先时阻止写入、正确路径优先时同步成功、切换消费仓后发生冲突时汇总失败。POSIX 与 Windows gitdir 模拟均保留原链接。

### ④ 注意事项
运行 `npm install -g reasonweave@2.11.10` 后核对 `lab --version`、`baton --version` 和 `lab doctor`。若仍命中旧版，备份并移开遮蔽 npm 命令的旧链接，或调整 PATH。源码用户请从长期使用的主目录手动执行 `npm link`。

## [2.11.9] - 2026-12-12

### ① 版本摘要与升级影响
修复 2.11.8 从 npm 安装后 Baton 无法启动的问题。接入桩和 MCP 接口均未改变，无需运行 `baton install`。

### ② 按 Unit 分类变更（Fixed）
- **handoffs** 将 `units/handoffs/path-boundary.mjs` 加入 npm 发布清单，恢复 baton、handoff 与 agent-baton 共用入口的模块加载。
- **global** 在 npm test 中增加真实打包、离线安装与版本校验。

### ③ E1 实测证据
使用 2.11.8 源码打包后离线安装，运行入口复现 ERR_MODULE_NOT_FOUND。补齐清单后，安装回归与 CLI 契约测试共 45 项通过。

### ④ 注意事项
请在每套受影响的 Node 环境中执行 `npm install -g reasonweave@2.11.9`，再用 `baton --version` 确认版本。升级后无需手动补文件。重装旧版 2.11.8 仍会复现问题。

## [2.11.8] - 2026-12-12

### ① 版本摘要与升级影响
全仓 Windows 适配审计修复路径列表解析、Review Gate CRLF 工单命令识别与 Windows 子进程环境，并修正 handoffs / MCP 证据路径边界的大小写判定。未修改接入桩正文或指纹；消费者无需运行 `baton install`。本次在 macOS 完成 Windows 行为模拟，未运行原生 Windows。

### ② 按 Unit 分类变更（Added / Changed / Fixed）
- **lab（Fixed）**：`LAB_CONSUMER_ROOTS` 使用平台路径列表分隔符，Windows 盘符不再被截断。
- **handoffs（Fixed）**：工作区 jail 与证据路径 containment 遵循平台路径语义，新增 Windows 盘符/大小写/越界回归测试。
- **mcp-server（Fixed）**：`evidence_query` 路径 containment 遵循 Windows 大小写与盘符语义，继续拒绝 traversal 和异盘路径。
- **review-gate（Fixed）**：审计工单解析兼容 CRLF；Windows clean runner 保留 cmd.exe 所需系统环境并使用平台目录。
- **global docs（Added）**：AGENTS.md / GEMINI.md 增加可执行的 Windows 开发适配规范，校正 INSTALL.md 的换行兼容说明。

### ③ 客观验证证据（E1）
- PR #28 合入 main：merge commit `f5d50e8e86fd9ece92bf3166f1d14edce56681bb`，祖先判据已实测通过。
- 全量 `npm test`：84 个测试组、476 项通过，0 失败（Exit 0）；目标 Windows 回归 10/10 通过。
- `npm pack --dry-run --json`：`reasonweave@2.11.8`，330 个文件、1,050,600 packed bytes；`.handoffs/`、`.worktrees/`、`.codex/` 禁入项 0。
- `node units/handoffs/handoff.mjs link --check`：Exit 0，7 个接入载体指纹一致 `stub:sha256:a34afaba`；`node bin/lab.mjs doctor`：Exit 0，11 个 Unit Lockstep v2.11.8 对齐。
- `code-review-graph impact --files ... --detail-level minimal`：分析 16 个变更文件，30 个两跳影响节点、2 个额外受影响文件；未索引项仅为 Markdown 文档。
- ProveIt 独立复核：Ready，无 Critical / Important / Minor 问题；SAST、Scope、Orphan 提交门禁全过。

### ④ 兼容与注意事项
- 未修改 `STUB_BODY` / `stub:sha256:a34afaba`，不需要刷新消费方接入桩。
- Windows 结论来自 `path.win32` 与 Windows 环境变量模拟测试，不代表原生 Windows 实测；完整门禁须在 CI 发布流程继续核验。

## [2.11.7] - 2026-12-11

### ① 版本摘要与升级影响
修复 Windows 会话未设置 `HOME` 时 `baton install` 崩溃的问题，并让 `baton check` 使用 `USERPROFILE` 检查全局接入桩。消费者升级至 v2.11.7 即可获得修复；未修改接入桩正文或指纹。

### ② 按 Unit 分类变更（Added / Changed / Fixed）
- **handoffs（Fixed）**：安装与接入桩检查统一采用 `HOME → USERPROFILE → os.homedir()` 回退；新增无 `HOME` 环境下安装与漂移检测回归用例。
- **全局版本快照**：Lockstep 从 2.11.6 升至 2.11.7，根 `package.json`、11 个 Unit `VERSION.md` 与 README / INSTALL / 使用说明 / 消费方提示词同步。

### ③ 客观验证证据（E1）
- PR #26 合入 main：merge commit `cf4b0d790fcec1dcf4bd37314edf4788b72a486f`，祖先判据已实测通过。
- `npm test`：完整仓库套件 Exit 0；在隔离 worktree 使用临时 CLI shim，清除宿主 Codex session 变量。
- 新增 HOME 回归测试：2/2；独立审查结论 Ready；SAST、Scope、Orphan pre-commit 门禁全过。
- `npm pack --dry-run --json`：2.11.7 预览 327 个文件、1,049,334 packed bytes；origin/main 基线为 1,049,234 bytes，本次增加 100 bytes。

### ④ 兼容与注意事项
- 未改变 `STUB_BODY` 或 `stub:sha256` 指纹，升级无需刷新接入桩。
- 包体预算记录：当前预览比 1 MiB 高 758 bytes，origin/main 基线已高 658 bytes；本次改动只增加 100 bytes，低于 5% 增长复核阈值。

## [2.11.6] - 2026-12-11

### ① 版本摘要与升级影响
纯文档治理版本：对 `docs/backlogs/` 做状态与实现对齐审计，校正已落地条目的失真状态并凭实证销账，消除冷启动 `backlog ready` 选单被已完成任务误导的问题。未改任何生产代码、`STUB_BODY` 或接入桩指纹（`stub:sha256:a34afaba`）；消费方无需重刷接入桩。

### ② 按 Unit 分类变更（Added / Changed / Fixed）
- **backlog（Changed）**：#5（units/worktree 已落地）、#18（ADR-0020 + playbook/22 + 宪法 T12 已落地）由 `open` 校正为 `closed`；产出差异清单 `docs/backlogs/backlog-status-alignment-20261211.md`。连锁效应：`blocked` 2→0，#6/#8 从被已完成前置误阻塞中释放。
- **backlog（Fixed）**：#20（Linux fs.watch CI 可靠性）凭 GitHub Actions run `48730729302`（v2.11.5 / `8419cde`，ubuntu-latest，`Run Test Suite` = success）凭证关闭——核心缺陷已由 `15f95c6` / `46f2222` 修复；无生产代码改动。
- **backlog（Kept open）**：#11（orphan 索引缓存）重开条件实测未达（Fast Gate real 中位 0.80s < 2.5s、无 `--no-verify`）→ 按约定不启动，记录待 owner 拍板。
- **全局版本快照**：Lockstep 2.11.5 → 2.11.6，根 `package.json`、11 个 `units/*/VERSION.md`、`README.md` / `INSTALL.md` / `使用说明.md` / `docs/CONSUMER-PROMPTS.md` 对齐。

### ③ 客观验证证据（E1）
- PR #24 合入：merge commit `0719d3690eac1858c22576541d306e0b76628ac4`，`main` 与 `origin/main` 对齐。
- 本地 `npm test`：70 pass / 0 fail，Exit 0。
- `lab backlog ready --json`：ready 7→6、blocked 2→0（实测）。
- Fast Gate real x3：0.92s / 0.80s / 0.70s（中位 0.80s），pre-commit 三门禁全过。
- `npm pack --dry-run --json`：`reasonweave@2.11.6`（升版前为 2.11.5），文件数与体积见发布门禁记录。
- `node units/handoffs/handoff.mjs link --check`：7 个载体桩指纹一致 `stub:sha256:a34afaba`。

### ④ 兼容与注意事项
- 未改变任何运行时行为、CLI 契约或 `STUB_BODY`，消费方无需运行 `baton install`。
- 本次为治理账本校准，不改变任何 backlog 条目的实际功能交付；被关闭条目若后续发现缺口可按 ADR-0022 保留文件 reopen。

## [2.11.5] - 2026-12-11

### ① 版本摘要与升级影响
修复 Baton 自动发现仓库内 `.handoff-hub.json` 时忽略显式 `mode`、将 `mode: cross` 错路由为仓内模式的问题，并让仓内工单文件名诊断准确反映实际 ASCII ID 规则。未改接入桩正文或指纹；源码链接消费方合入后即可使用，npm 安装用户需升级至本版。

### ② 按 Unit 分类变更（Added / Changed / Fixed）
- **handoffs（Fixed）**：根解析尊重 `BATON_ROOT` / `HANDOFF_ROOT` 和 cwd 自动发现的 Hub 配置 `mode`，缺省仍为 `intra-repo`；修正仓内非法文件名错误提示；新增两项端到端回归测试。
- **全局版本快照**：Lockstep 从 2.11.4 升至 2.11.5，根 `package.json`、全部 11 个 `units/*/VERSION.md`、README / INSTALL / 使用说明 / CONSUMER-PROMPTS 对齐。

### ③ 客观验证证据（E1）
- PR #22 合入：merge commit `7881e0da543613ad1fa93cbf932c5912889ea5e9`。
- 两项回归测试先在旧逻辑下失败，再在修正后通过；`npm test`：全量通过（handoffs 139/139，根级 70/70，所有其他 Unit 套件通过）。
- `npm pack --dry-run --json`：`reasonweave@2.11.5`，326 文件，1,046,858 bytes packed / 3,002,069 bytes unpacked；`.handoffs/`、`.worktrees/`、`.codex/` forbiddenCount=0。
- `node units/handoffs/handoff.mjs link --check`：Exit 0，7 个载体 `stub:sha256:a34afaba` 与引擎一致；本机 Baton shim 提示需同步到当前引擎。
- `node bin/lab.mjs doctor`：11 个 Unit Lockstep v2.11.5 对齐；OpenGrep 探针异常时提示 Python / Ruff 降级状态。

### ④ 兼容与注意事项
- 未改变 `STUB_BODY` / `stub:sha256:a34afaba`，消费方无需重刷接入桩。
- 显式设置 `mode: cross` 的 Hub 将按跨仓逻辑处理；未设置 mode 的既有 Hub 行为保持不变。


## [2.11.4] - 2026-12-11

### ① 版本摘要与升级影响
收录 PR #19 的 `lab release verify` 合流证据判定修复，以及 PR #20 对 ADR / Backlog 记录、Agent 文档消融和 `rw-start` 的规范改进。未修改 Baton 接入桩正文或指纹；消费方无需运行 `baton install`。

### ② 按 Unit 分类变更（Added / Changed / Fixed）
- **adr**：ADR 按相关性加载并遵循最少充分记录；模板不再要求编造两个备选方案。
- **backlog**：技术风险四问只筛选 Agent 主动提出的技术隐患 / 债务；用户要求、待决策项与未来构想按一般捕获规则处理，明确活跃摘要与按需全文策略。
- **playbook**：§27 改用预登记的 A/B/C 三条件重复消融、泄漏审查与盲评，并区分 Agent 指令文字与 ADR / Backlog 源记录。
- **skills**：`rw-start` 补充可证伪的高目标、按需术语澄清、最小鲁棒方案和实证核验。
- **bin / scripts**：`lab release verify` 用 tag 提交祖先判据确认合流，并兼容 npm `dist-tags --json` 对象或数组输出。

### ③ 客观验证证据（E1）
- `npm test`：Exit 0；handoffs 137/137，根级发布 / CLI 契约 70/70，所有其他 Unit 套件通过。
- `npm pack --dry-run --json`：`reasonweave@2.11.4`，326 文件，1,046,707 bytes packed / 3,001,656 bytes unpacked；`.handoffs/`、`.worktrees/`、`.codex/` forbiddenCount=0。
- `node units/handoffs/handoff.mjs link --check`：Exit 0，7 个接入载体 `stub:sha256:a34afaba` 与引擎一致。
- `node bin/lab.mjs doctor`：Exit 0，11 个 Unit Lockstep v2.11.4 对齐；本机 OpenGrep 探针超时并诚实提示 Python / Ruff fallback。
- `lab adr check --dir .`：Exit 0，检查 30 个 ADR 编号与索引；worktree Scope 检查通过、无越界。
- `code-review-graph impact` 对 13 个文档变更返回 `unknown`，因为这些 Markdown 文件未建立图节点；该结果不作为“无影响”证明。

### ④ 兼容与注意事项
- 未修改 `STUB_BODY` / `stub:sha256:a34afaba`，消费方无需刷新接入桩；已接入 MCP 的宿主无须因本次文档与版本快照更新而重启。
- ADR-0030 保持 Proposed；§27 的实证消融尚未执行，未据此删除任何指令文件或源记录。

## [2.11.3] - 2026-12-10

### ① 版本摘要与升级影响
修复 `baton status --for <lane>` 将收到驳回、仍待整改工单重复列入普通待办和驳回列表的问题。工单仍计入待办总数，并在待办区作为驳回返工子类显示。未改动 `STUB_BODY` / `stub:sha256:a34afaba`，消费方无需运行 `baton install` 重刷接入桩。

### ② 按 Unit 分类变更（Added / Changed / Fixed）
- **handoffs（Fixed）**：驳回待整改工单只展示一行，保留待办总数与现有驳回理由/返工提示；新增状态列表回归断言。更新 Unit CHANGELOG。
- **全局版本快照**：Lockstep 从 2.11.2 升至 2.11.3；根 `package.json`、全部 11 个 `units/*/VERSION.md` 与 README / INSTALL / 使用说明 / CONSUMER-PROMPTS 同步。

### ③ 客观验证证据 (E1)
- `npm test`：Exit 0，461 项通过、0 失败、0 取消；在隔离临时 checkout 执行，清理 Codex 会话变量并使用临时 CLI shim。
- `node units/handoffs/handoff.mjs link --check`：Exit 0，7 个载体的 `stub:sha256:a34afaba` 指纹一致。
- `node bin/lab.mjs doctor`：Exit 0，11 个 Unit Lockstep v2.11.3 对齐。
- `npm pack --dry-run --json`：`reasonweave@2.11.3`，325 文件，1,041,453 bytes packed / 2,988,701 bytes unpacked；`.handoffs/`、`.worktrees/`、`.codex/` forbiddenCount=0。
- PR #17 已合入；merge commit `2b4f671fa3b34739c575b250eb1f0d387b651728`。
- `code-review-graph impact`：risk=low，0 impacted nodes、0 additional files within two hops；结果截断 694 edges / 39 changed nodes，详见 PR #17 影响面摘要。

### ④ 兼容与注意事项
- 状态列表层级有变化，待办数量和驳回/重新转递状态机不变；接入桩未变，消费方升级 npm 包后无需重刷载体。
- 本版只包含已验证的重复状态行修复；WorkBuddy 安全删除策略下的锁目录恢复问题仍需在 WorkBuddy 环境单独复现后处理。

## [2.11.2] - 2026-12-10

### ① 版本摘要与升级影响
补发 `v2.11.1` tag 之后合流、但尚未随 npm 包分发的改动：`lab release verify --wait`（吸收 npm registry 异步传播延迟）与整套跨项目发布模板 / 成品参考包 / 落地提示词。**对消费方无影响**：未改 `STUB_BODY` / `stub:sha256:a34afaba`，无需重刷接入桩；`baton install --project` / `link --check` / `doctor` 契约未变。

### ② 按 Unit 分类变更（Added / Changed / Fixed）
- **bin / scripts（Fixed）**：`lab release verify <ver> --wait [次数]`——仅对 npm 两项（精确版本、`latest`）按 15s 间隔重试（默认 20 次 ≈ 5 分钟），git / gh 两项永不重试；默认不重试以免掩盖真实缺陷。版本未生效时 `npm view <pkg> dist-tags` 仍成功返回旧 `latest`，故重试条件是「`latest != 目标版本`」而非「命令失败」。该修复自 PR #14 合流起一直未随包分发，本版首次进入 npm。
- **CI / 全局**：`.github/workflows/publish-package.yml` 核验步骤带 `--wait`，消除 publish 后立即核验必然出现的 `E404` 假红灯。
- **测试**：`tests/release-verify.test.mjs` 由 10 项增至 15 项，新增重试用例（含「默认不重试」「dist-tag 命令成功但值未更新仍需重试」）与 CLI `--help` / `--version` 契约；`node --test tests/release-verify.test.mjs` → 15/15。
- **文档（release）**：`docs/RELEASE-PIPELINE-PROMPT.md` 硬化为跨项目模板（修正 `${PKG_NAME}` 从未定义、合流判据改 `git merge-base --is-ancestor` 祖先关系、显式 `git fetch origin main`）；新增成品参考包 `docs/release-pipeline/` 共 8 个文件（工作流 + 2 脚本 + 2 单测 + 包 README + `landing-snippets.md` + `LANDING-PROMPT.md`，24/24 单测通过，可复制到任意 GitHub npm 仓库）；补齐「从零搭建 / 一次性落地 / 运行期硬规则」三类指令路由，并修复落地后目标仓 README 的死链。根 README / AGENTS.md / SOP 索引 / CHANGELOG 同步挂指针。
- **全局（版本快照）**：Lockstep 升版 `package.json` 与 11 个 `units/*/VERSION.md` 至 2.11.2；`INSTALL.md` / `README.md` / `使用说明.md` / `docs/CONSUMER-PROMPTS.md` 版本快照对齐。

### ③ 客观验证证据 (E1)
- `npm pack --dry-run --json`：`reasonweave@2.11.2`，325 文件，1,041,166 bytes packed / 2,987,965 bytes unpacked；含 8 个 `docs/release-pipeline/` 文件与 `INSTALL.md` / `使用说明.md`。
- `node units/handoffs/handoff.mjs link --check`：Exit 0，7 个载体桩指纹一致（`stub:sha256:a34afaba`，引擎 v2.11.2）。
- `node bin/lab.mjs doctor`：Exit 0，11 Unit Lockstep v2.11.2 对齐。
- 成品包单测 `node --test docs/release-pipeline/tests/*.test.mjs`：24/24；`node --test tests/release-verify.test.mjs`：15/15。
- `npm test`：本机全量串行执行在第 3 组后中断（已完成 3 组 / 65 用例 / `fail 0`，退出码未采集，**不计为通过**）；补跑根测试组 `node --test --test-concurrency=1 tests/*.test.mjs` → 69/69、`fail 0`（含 CLI `--version` 与 `package.json` 对齐）。同代码基线于 12-09 曾完整回归 11 组 / 461 用例 / `fail 0`。正式发布以 tag 触发的 CI 工作流重跑全量测试为最终门禁。
- 发版后由 `v*` tag 触发工作流完成全链路并以 `lab release verify 2.11.2 --wait` 五项核验收尾；该收尾结果在发版时点尚未产生，不计入本段。

### ④ 兼容与注意事项
- **勘误**：npm `reasonweave@2.11.1` **不含** `--wait` 修复与 `docs/release-pipeline/` 文档——`v2.11.1` tag 早于 PR #14 / PR #15 合流。通过 git 源码模式（`npm link` 指向仓库）使用 `main` 的设备已具备这些能力；npm 全局安装的设备需升级至 2.11.2 才获得。
- 桩未变，消费方无需 `baton install` 重刷载体；`lab sync-consumers` 若执行仅作对齐体检，不应改写业务仓文档。
- 维护者发版仍是推 `vX.Y.Z` tag 唯一入口，严禁手工 `npm publish` / `gh release create`；OTP / 2FA 由用户在官方终端完成。

## [2.11.1] - 2026-12-09

### ① 版本摘要与升级影响
把发版从「人工串联 + 反向触发且长期红灯的工作流」改为「单一 tag 入口 + 四对象强制核验」。推送 `vX.Y.Z` tag 即完成全部门禁、发包、建 Release 与核验；任一发布对象缺失则整体失败。对消费方无影响：未改 `STUB_BODY` / `stub:sha256:a34afaba`，无需重刷接入桩。

### ② 按 Unit 分类变更（Added / Changed / Fixed）
- **CI / 全局**：`.github/workflows/publish-package.yml` 触发由 `release: published` 改为 `push: tags: ['v*']`（保留 `workflow_dispatch(version)` 补发）；一次完成版本一致性、全量测试、包内容、桩与 Lockstep 核验、`npm publish`、`gh release create`、四对象核验。发布动作幂等：npm 精确版本或 Release 已存在即跳过，重跑不重复发版。工作流获 `contents: write`，checkout `fetch-depth: 0`。
- **bin / scripts**：新增 `lab release verify [version] [--json]`，逐项独立查询 PR 合流、tag 解引用指向、npm 精确版本、dist-tags、正式 Release，缺任一项 exit 1；仅查询不改远端。tag 判据采用 `git merge-base --is-ancestor`（tag 锚定提交已在 `origin/main` 历史中），而非要求等于 main HEAD——发版后 main 继续前进属正常，严格相等会误报失败。
- **handoffs（CI 长期红灯根因修复）**：`copyToClipboard` 由异步 `spawn` 改为同步 `spawnSync`——Linux 无 `xclip` 时未捕获的 `error` 事件会直接打崩 CLI（实测 `spawn xclip ENOENT`），现按 xclip → wl-copy 顺序 Fail-open 降级；修正测试执行器经 `/bin/sh` 启动导致的 ppid 会话身份漂移与子进程 `close` 事件监听竞态。以上均为真实缺陷修复，未跳过或放宽任何断言。
- **测试**：新增 10 项核验门禁单测（含经 `lab` 主入口转发的接线证明）；`package.json` 全部 `node --test` 加 `--test-concurrency=1`，消除 CI runner 并发竞态。
- **文档**：新增 ADR-0029；SOP-05 与 `AGENTS.md` 联动单一入口、幂等与强制核验门禁。

### ③ 客观验证证据 (E1)
- `npm test`：Exit 0，64 项 / 16 组全通过，0 失败、0 取消（串行执行）。
- `node bin/lab.mjs release verify 2.11.0`：Exit 0，五项全通过（PR 合流 `1fd9972`、tag 指向、npm 精确版本、`latest`、正式 Release）；合流 PR #12 后 main 前进至 `cb58f2f`，核验仍 5/5 通过（祖先判据生效，不再误报）。
- `node --test tests/release-verify.test.mjs`：10/10 通过，含祖先判定正反用例与 `lab` 主入口转发接线证明。
- 反向用例：不存在的版本 `9.9.9` → Exit 1；`--json` 输出结构经解析校验。
- 工作流 YAML 经解析校验：触发器 `push` + `workflow_dispatch`，13 步，`contents: write`；Release 说明提取逻辑对 v2.11.0 段实测通过。
- 新工作流端到端 CI 实测：run `48263361102`（`workflow_dispatch`, branch `arch/release/single-tag-entry`）**13 步全绿 / conclusion=success**——含长期红灯的 `npm test`、幂等跳过重复 `publish` 与 `create`、以及四对象核验 `5/5`。修复前同一工作流连续多次在 `npm test` 失败（5 fail / 4 cancel）。
- v2.11.1 首次真实 tag 触发实测（run `48268316418`，`event=push`, ref `v2.11.1`）：前 12 步全绿，`npm publish` 返回 `+ reasonweave@2.11.1`，GitHub Release 基于同一 tag 创建成功；末步核验报 npm 两项 404 → 定位为 **registry 异步传播**（publish 于 `09:14:16` 返回成功，`09:14:21` 查询仍 404，约 `155s` 后方可见），非发布失败。随后手工核验 `5/5` 全通过、Exit 0。
- 由此新增 `--wait` 重试：`lab release verify <ver> --wait [次数]` 对 npm 两项按 15s 间隔重试（默认 20 次 ≈ 5 分钟），git / gh 两项永不重试。工作流核验步骤已带 `--wait`。实测：已存在版本 5.2s 一次通过（不空转）；不存在版本按指定次数重试后正确失败。
- `node --test tests/release-verify.test.mjs`：15/15 通过（新增 5 项重试用例，含「默认不重试」「dist-tag 命令成功但值未更新仍需重试」）。

### ④ 兼容与注意事项
- 维护者今后发版只需推送 `v*` tag，不要再手工 `npm publish` 或 `gh release create`；OTP 仍由用户在官方终端完成。
- CI 上测试改为串行，全量耗时增加，换取确定性；若仍见环境相关失败，须定位具体用例的环境依赖并修复，不得跳过。
- **新增跨项目复用模板** `docs/RELEASE-PIPELINE-PROMPT.md`：把本套「单一 tag 入口 + 四对象核验 + 幂等发布」模式整理成可直接投喂给其它项目 Agent 的提示词，内含工作流骨架、核验门禁规格、三处必避坑位、失败恢复决策表与反模式清单。已挂 README / AGENTS.md / SOP 索引指针。

## [2.11.0] - 2026-12-09

### ① 版本摘要与升级影响

根治 `baton link --check` 的「无桩假绿灯」：此前未检出接入桩时打印「跳过桩指纹判定」却 `exit 0`，消费方据此误判接线通过。本版改为默认严格——无桩 `exit 1` 并给出 `baton install` 自愈指引；新增 `--engine-only` 供确实不需要接入桩的 CLI-only 仓显式跳过桩判定。未变动 `STUB_BODY` / `stub:sha256:a34afaba`，消费方无需重跑 `baton install`。`baton doctor` 仍为体检语义（无桩 RC=0），但明确标注「桩指纹判定未执行」，不再与 `link --check` 等价。

### ② 按 Unit 分类变更（Added / Changed / Fixed）

- **handoffs**：`cmdLink --check` 无桩分支改为 `exit 1` + 两步自愈提示；新增 `--engine-only` 逃生舱；`doctor` 走 `diagnostic` 模式保留 RC=0 但如实标注；`link --help` 暴露新 flag；新增 `tests/link-check-strict.test.mjs`（5 用例），修正 `audit-receipt.test.mjs` 20b 在无桩仓的旧断言。
- **全局文档与版本快照**：INSTALL / README / 使用说明 / CONSUMER-PROMPTS / COMMANDS / handoffs README 同步三态判定契约；`scripts/sync-all-consumers.mjs` 更新假绿注释并保留「桩指纹一致」双保险；Lockstep 全仓升至 v2.11.0（`package.json` + 11 个 `VERSION.md`）。

### ③ 客观验证证据 (E1)

- `npm test`：Exit 0，全部测试组 0 失败（含新增 5 项严格判定用例、20b 事实源对账与 doctor 无桩体检回归）。
- `npm pack --dry-run --json`：`reasonweave-2.11.0.tgz`，314 个文件，1,008,664 bytes packed / 2,906,826 bytes unpacked。
- `node units/handoffs/handoff.mjs link --check`：Exit 0，7 个载体 `stub:sha256:a34afaba` 与引擎 v2.11.0 一致；无桩临时仓三态实测：严格模式 RC=1 + 自愈提示、`--engine-only` RC=0、`doctor` RC=0 且标注未执行。
- `node bin/lab.mjs doctor`：Exit 0，11 个 Unit Lockstep v2.11.0 对齐。

### ④ 兼容与注意事项

- **行为变更（破坏性）**：`baton link --check` 在无桩仓从 RC=0 变为 RC=1；把无桩当「跳过」用的脚本需显式改 `--engine-only`。
- 消费方无需重刷接入桩（`stub:sha256:a34afaba` 未变）；验收判据仍是输出「桩指纹一致」，而非仅看 RC=0。
- `baton doctor` 不能替代 `baton link --check` 做验收。

## [2.10.0] - 2026-12-09

### ① 版本摘要与升级影响

本版本合入 PR #7（WorkBuddy 技能安装支持）与 PR #8（`rw-*` 工作流加固、并行投影加速、linked worktree 投影回退与全仓 Agent 文档精简瘦身）。未变动 `STUB_BODY` / `stub:sha256:a34afaba`，消费方无需重跑 `baton install`；已挂载 `reasonweave` MCP 服务器的宿主建议升级后重启或刷新 MCP 客户端，以生效 `session-projection.mjs` 的并行加速与 linked worktree `.handoffs` 主工作树回退修复。

### ② 按 Unit 分类变更（Added / Changed / Fixed）

- **skills**：`lab skills install --client workbuddy` 支持挂载至 `.workbuddy/skills`（`--project` / `--global` / `--copy`）；`rw-start` 新增 Restate Gate，`rw-audit` / `rw-audit-matrix` 明确独立新窗与实证分层；新增 `agent-docs-budget.test.mjs` 锁定根 `AGENTS.md`（≤10KB/120L）与 `CLAUDE.md`（≤3KB/60L）体积预算门禁。
- **mcp-server**：`session-projection.mjs` 并行异步化重构（投影耗时 557ms → 37.8ms），补 7 项状态机属性测试（`rw-invariants.property.test.mjs`）；修复 linked worktree 下 `resolveHubDir` 未回退主工作树 `.handoffs/handoffs` 导致误判 `BLOCKED` 的问题并补 3 条单测。
- **backlog**：优化 `backlog-cli.mjs` 摘要检索性能，精简 `units/backlog/AGENTS.md`。
- **worktree**：加固 `hooks/scope-hook.mjs` 多宿主载荷解析并补回归单测，精简 `units/worktree/AGENTS.md`。
- **playbook**：新增第 26 章（`AGENTS.md` 编写与演进规范）与第 27 章（Agent 文档审计与消融手册）。
- **全局文档与其余 Unit**：完成 Backlog #23，根 `AGENTS.md` 减重至 6,854B/41L（-70%）、`CLAUDE.md` 减重至 1,900B/10L（-79%），精简 8 份 Unit `AGENTS.md`；同步 WorkBuddy 技能目录挂载文档与 Lockstep `2.10.0` 版本快照。

### ③ 客观验证证据 (E1)

- 最终全仓 `npm test`（worktree 临时 PATH shim）：Exit 0；11 组 Node 测试共 441 项通过、0 失败，S1–S3 求解器自检、CLI 契约与 Doc-Code 版本对账全绿。
- `npm pack --dry-run --json`：`reasonweave-2.10.0.tgz`，314 个文件，1,007,778 bytes packed / 2,904,590 bytes unpacked；不含 `.handoffs/`、`.worktrees/`、`.codex/`（forbiddenCount=0）。
- `node bin/lab.mjs doctor`：Exit 0，Node v26.8.1、OpenGrep 1.30.2、Python 3.14.3 及 11 个 Unit Lockstep `v2.10.0` 对齐；`node units/handoffs/handoff.mjs link --check`：Exit 0，版本与 `stub:sha256:a34afaba` 一致。
- 双分支前置 3 张正交双盲审计（`rw-runtime-R1` / `rw-docs-R1` / `workbuddy-R1`）全部 Verified GO 并经人类授权闭环；PR #7（`8a0e3a1`）与 PR #8（`fb0036b`）已合入 `origin/main`。

### ④ 兼容与注意事项

- 消费方无需重刷接入桩（`stub:sha256:a34afaba` 未变）。
- 使用 `reasonweave` MCP 服务器的宿主（Codex / Antigravity / Claude Code / WorkBuddy）在升级到 `2.10.0` 后，建议重启或刷新 MCP 服务以启用 linked worktree `.handoffs` 主仓回退与并行投影。
- WorkBuddy 的 `--client workbuddy` 为 Skill 目录挂载，调用以 WorkBuddy 原生 Skill 加载为准，不提供字面 `/rw-*` 斜杠命令。

## [2.9.2] - 2026-12-08

### ① 版本摘要与升级影响

新增可直接交给 WorkBuddy 的新设备安装与已有设备升级提示词，并将设备级 ReasonWeave 安装与消费项目级 Scope Hook 配置分开说明。未变动 `STUB_BODY` / `stub:sha256:a34afaba`，消费方无需重跑 `baton install`；MCP 协议未变，无需 Refresh/Restart。

### ② 按 Unit 分类变更（Added / Changed / Fixed）

- **worktree**：补充 WorkBuddy 项目级 Hook 使用说明，并提供可复制的新安装和升级提示词入口；覆盖保留现有配置、客户端加载、阻断实测及 Shell/MCP 旁路汇报。
- **全局文档**：新增 `docs/WORKBUDDY-INSTALL-UPGRADE-PROMPTS.md`，从根 `AGENTS.md`、README、《使用说明》和消费方提示词索引导航；同步 Lockstep 版本快照。

### ③ 客观验证证据 (E1)

- 最终 `env -u CODEX_SESSION_ID -u CODEX_THREAD_ID -u CODEX_TOOL_CALL_ID npm test`：Exit 0；12 组 Node 测试共 409 项通过、0 失败，S1–S3 求解器自检通过。OpenGrep 环境探针有超时告警，Python fallback 可用。
- `npm pack --dry-run --json`：`reasonweave-2.9.2.tgz`，308 个文件，1,000,500 bytes packed / 2,873,127 bytes unpacked；包含 WorkBuddy 提示词，不含 `.handoffs/`、`.worktrees/`、`.codex/`。
- `node bin/lab.mjs doctor`：Exit 0，11 个 Unit Lockstep 对齐；OpenGrep 版本探针超时告警。`node units/handoffs/handoff.mjs link --check`：Exit 0，版本与 `stub:sha256:a34afaba` 一致。
- `node bin/lab.mjs orphan check-diff --staged`：Exit 0，新增孤儿 0；`code-review-graph impact --detail-level minimal`：索引已刷新，风险 low、0 个受影响节点（2 跳内）、0 个额外文件。

### ④ 兼容与注意事项

- 本版只增加文档，不改变 CLI 或运行时代码；不要求消费方刷新接入桩或重启 MCP。
- 消费方需在 WorkBuddy 中按提示词完成项目配置、加载和真实阻断验证；npm 升级本身不会自动改写各项目的 Hook 配置。

## [2.9.1] - 2026-12-08

### ① 版本摘要与升级影响

新增从分支与 PR、main 合并、Git 标签、npm 发布到 GitHub Release 的完整发布 SOP，并同步 ADR-0025、Agent 规则与 Playbook。未变动 `STUB_BODY` / `stub:sha256:a34afaba`，消费方无需重跑 `baton install`；MCP 协议未变，无需 Refresh/Restart。

### ② 按 Unit 分类变更（Added / Changed / Fixed）

- **architecture / SOP**：新增 PR、合并、精确 Git 标签、npm 版本与 dist-tag、GitHub Release 的端到端流程和失败恢复指引。
- **architecture / ADR**：接受 ADR-0025，明确 Agent Git 操作的授权边界与远端状态独立核验。
- **playbook**：新增 Agent 自主 Git 发布生命周期方法论章节。
- **全局 Agent 规则**：同步发布纪律与 SOP / ADR / Playbook 导航。

### ③ 客观验证证据 (E1)

- 最终 `npm test`：Exit 0；S1–S3 预检、各 Unit 测试、CLI 合同与文档版本对账全绿（CLI/Doc-Code 门禁 54 项通过，0 失败）。
- `npm pack --dry-run --json`：307 个文件，997,814 bytes packed / 2,865,681 bytes unpacked；不含 `.handoffs/`、`.worktrees/`、`.codex/` 运行态目录。
- `node bin/lab.mjs doctor` 与 `node units/handoffs/handoff.mjs link --check`：Exit 0，Lockstep 与接入桩核验通过。
- 三个文档原子提交均通过 pre-commit review-gate、worktree scope、orphan-guard。

### ④ 兼容与注意事项

- 消费方无需重刷接入桩；MCP 客户端无需重启。
- 本版只新增规范和文档，不改变 CLI 或运行时行为。
## [2.9.0] - 2026-12-08

### ① 版本摘要与升级影响

新增共享 Worktree Scope 写入前 Hook，支持 Codex、WorkBuddy、Antigravity，并提供消费方 Agent 自助安装指引。未变动 `STUB_BODY` / `stub:sha256:a34afaba`，无需重跑 `baton install`；MCP Server 协议未变，无需因本次发布重启 MCP。消费方需按使用说明安装项目级 Hook，并按客户端要求审阅、信任或重载。

### ② 按 Unit 分类变更（Added / Changed / Fixed）

- **worktree**：新增共享 `scope-hook.mjs`、三种宿主模板及逐宿主允许/阻断测试；识别到文件写入但无法解析目标路径时 fail closed。任意 Bash / `run_command` 和未知 MCP 写入路径明确列为旁路。
- **playbook**：四锁 SOP 增加多宿主 Hook 配置与覆盖边界。
- **仓库文档**：README 与《使用说明》新增 Agent 自助配置步骤、客户端配置路径、全局更新授权边界、保留现有 Hook 的合并规则和实测要求。

### ③ 客观验证证据 (E1)

- 最终 `npm test`：Exit 0；11 组测试共 402 项通过、0 失败。运行时使用当前仓库的临时 Baton shim，并清理宿主注入的会话变量。
- `npm pack --dry-run --json`：304 个文件，989,849 bytes packed / 2,847,549 bytes unpacked；包含 README、《使用说明》和多宿主适配器，不含 `.handoffs/`、`.worktrees/` 运行态数据。
- `node bin/lab.mjs doctor`：Exit 0，11 Unit 版本对齐；OpenGrep 版本探针超时告警。`node units/handoffs/handoff.mjs link --check`：Exit 0，版本与 `stub:sha256:a34afaba` 一致。

### ④ 兼容与注意事项

- 本次不修改接入桩，不要求消费方刷新 `baton install`；只需更新全局包并按实际宿主合并 Hook 配置。
- Hook 默认只覆盖宿主原生文件写入/编辑工具与可识别、带目标路径的文件类 MCP 操作；任意 Shell 写入和未知 MCP 操作需由消费方记录并以沙箱及提交门禁补足。
- Hook 配置按项目级落盘；Codex 等客户端需完成各自的信任/重载流程后才算启用。

## [2.8.4] - 2026-12-07

### ① 版本摘要与升级影响

本版加入四锁工作区治理 SOP、Scope 提交门禁和 npm 包体积预算。未变动 `STUB_BODY` / `stub:sha256:a34afaba`，消费方无需重跑 `baton install`；MCP 客户端无需 Refresh/Restart。仓库级 Codex Hook 仅在维护者通过 `/hooks` 审阅并信任后启用，且只覆盖 `apply_patch`。

### ② 按 Unit 分类变更（Added / Changed / Fixed）

- **playbook**：新增多工作区管理与四锁接入 SOP §24，说明 Worktree、Scope、Git Hook、宿主 Hook 与服务端规则的责任边界。
- **architecture / packaging contract**：新增 Accepted ADR-0027、ADR-0028；将本仓 packed tarball 预算调整为 1 MiB，增长达到 5% 时复核包内容；README 补充消费方命令示例。
- **仓库治理**：新增 staged Scope + 主干保护 pre-commit 检查和 Codex `apply_patch` Hook 示例；验证 GitHub `main` PR-only Ruleset。
- **Lockstep 快照**：根 `package.json` 与 11 个 Unit `VERSION.md` 对齐至 2.8.4，并同步 README、INSTALL、使用说明与消费方升级提示。

### ③ 客观验证证据 (E1)

- 最终 `npm test`：Exit 0；node:test 汇总 395 项通过、0 失败。运行时使用当前 worktree 的临时 CLI shim，并清理宿主注入的 `CODEX_THREAD_ID` / `CODEX_SESSION_ID`。
- `npm pack --dry-run --json`：299 个文件、980,313 bytes，低于 1 MiB 预算；不含 `.handoffs/`、`.worktrees/` 等运行态目录，`.codex/` Hook 配置不进入 npm 包。
- `node bin/lab.mjs doctor` 与 `node units/handoffs/handoff.mjs link --check`：Exit 0，11 Unit Lockstep / 接入桩核验通过；link 检查提示全局 shim 仍指向主 checkout，本次未改全局环境。
- `code-review-graph impact --base main`：风险评估为 low，79 个直接变更节点、0 个下游节点受影响；26 个文档/版本文件未被图谱索引，未计入影响判断。

### ④ 兼容与注意事项

- `stub:sha256` 未变化，消费方无需刷新接入桩；MCP 客户端无需重启。
- Codex Hook 示例需在项目层 `/hooks` 审阅并信任后才运行；只拦截 `apply_patch`，其它写入通道仍依赖 Git 提交门禁。
- 四锁 SOP 中的远端保护证据仅适用于本仓已验证的 GitHub Ruleset；消费方需自行配置并读取其服务端实际规则。

## [2.8.3] - 2026-12-07

### ① 版本摘要与升级影响

同步发布入口文档与 Agent 规则中的跨窗口续办说明。本版仅修正文档与 Lockstep 版本快照，不改变运行时代码；未变动 `STUB_BODY` / `stub:sha256:a34afaba`，消费方无需重跑 `baton install`，MCP 客户端无需 Refresh/Restart。

### ② 按 Unit 分类变更

- **ReasonWeave 根文档**：`README.md` 补充唯一匹配 worktree 自动定位、`rw-close` 与 session brief 的只读 worktree 字段；`AGENTS.md` / `GEMINI.md` 对齐 continuation progress 例外、worktree 选择及 tracked continuation 文件提交顺序。
- **Lockstep 发布快照**：根 `package.json` 与 10 个 Unit `VERSION.md` 对齐至 2.8.3；安装说明和消费方提示词的当前版本引用同步更新。

### ③ 客观验证证据 (E1)

- 最终 `env -u CODEX_SESSION_ID -u CODEX_THREAD_ID -u CODEX_TOOL_CALL_ID npm test`：Exit 0；11 组汇总共 395 项通过、0 失败；Doctor 报告 OpenGrep 可执行文件存在但版本探测执行异常的告警。
- `npm_config_cache=/private/tmp/reasonweave-npm-cache npm pack --dry-run --json`：Exit 0，`reasonweave-2.8.3.tgz`，294 个文件，压缩包 972,287 bytes；清单未含 `.handoffs/` / `.worktrees/` 运行态目录。
- `node units/handoffs/handoff.mjs link --check`：Exit 0，10 个 Unit 版本与 `stub:sha256:a34afaba` 一致。
- 发布提交 pre-commit：`10-review-gate` 与 `30-orphan-guard` 均通过。

### ④ 兼容与注意事项

- 本版无运行时代码行为变化；MCP Server 不需要重启。
- `stub:sha256` 未变化，标准接入桩无需刷新；如消费方使用的是早期非标准接入桩，仍按既有自检结果处理。

## [2.8.2] - 2026-12-07

### ① 版本摘要与升级影响

跨窗口续办的进度权限、worktree 自动发现和关窗归档顺序已对齐。未变动 `STUB_BODY` / `stub:sha256:a34afaba`，消费方无需重跑 `baton install`；升级后需重启正在运行的 MCP Server，使其加载 `reasonweave_session_brief/v5`。

### ② 按 Unit 分类变更

- **handoffs**：同 lane `continuation` 可由创建会话追加 `baton progress`；普通 `task`、`bug`、`audit` 仍受 `CROSS_LANE_IMPERSONATION_BLOCKED` 门禁保护。
- **mcp-server**：session brief 升至 schema v5，新增只读 `sources.git.worktrees` 列表，包含 `{ path, branch, head }`。
- **skills**：`rw-start` 可定位唯一匹配的特性 worktree；`rw-close` 与 session-window SOP 规定业务提交、anchor、tracked continuation 文件提交的顺序；达标裁决文案与自动关窗规则一致。

### ③ 客观验证证据 (E1)

- `env -u CODEX_SESSION_ID -u CODEX_THREAD_ID -u CODEX_TOOL_CALL_ID npm test`：Exit 0；全仓各 Unit、CLI Lockstep 与 Doc-Code 对账通过。
- handoffs / mcp-server / skills 定向套件：132 / 35 / 68 项通过。
- `npm_config_cache=/private/tmp/reasonweave-npm-cache npm pack --dry-run --json`：Exit 0，`reasonweave-2.8.2.tgz`，294 个文件，压缩包 971,953 bytes；未包含 `.handoffs/`、`.worktrees/` 运行态文件。
- `node units/handoffs/handoff.mjs link --check`：Exit 0，10 个 Unit 版本与 `stub:sha256:a34afaba` 一致。
- `node bin/lab.mjs doctor` 与 `node bin/lab.mjs preflight run`：均 Exit 0。Doctor 将 OpenGrep 版本探测报告为执行异常；提交门禁的 OpenGrep 扫描已通过。

### ④ 兼容与注意事项

- `reasonweave_session_brief` 的 schema 标识由 v4 升至 v5；原有投影字段保留，新增 `sources.git.worktrees`。
- 消费方接入桩无需刷新。更新 MCP Server 包后重启该 Server 进程。
- 2.8.2 已推送 `main` / `v2.8.2` 并发布至 npm；后续版本按本节记录的发布门禁执行。
