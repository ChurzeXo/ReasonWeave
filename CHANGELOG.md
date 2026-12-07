# ReasonWeave Release Notes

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
- 发布版本已合入本地 `main`；远端推送尚未执行，由发布操作者在本地终端完成。
