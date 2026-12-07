# ReasonWeave Release Notes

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
