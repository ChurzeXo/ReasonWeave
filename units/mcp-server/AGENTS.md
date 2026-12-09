# AGENTS.md — units/mcp-server 开发与协作纪律

> 遵循 `constitution.md`、ADR-0013（全 CLI 物理契约对齐）与 ADR-0021（Dual-Bridge 架构）。

## 核心开发守则
1. **纯 Node 原生模块依赖**：
   - 保持极轻量与零寄生，禁止引入庞大的外部第三方重度依赖，确保在无网络或隔离环境中即装即跑；
2. **单一事实源原则 (SSOT)**：
   - 版本号统一经 `bin/version.mjs` 动态对齐根目录 `package.json`（Lockstep SSOT），与本目录 `VERSION.md` 同步；
   - 任务和工单的真实状态必须委托给 `units/handoffs`，严禁在 MCP Server 内部私自维护双轨状态；
   - 会话身份契约（`SESSION_PROP` / `assertSessionId` / `HOST_SESSION_ENV_KEYS`）以 `src/core/bridge-utils.mjs` 为唯一实现，schema 声明、运行时校验与宿主映射必须同源同改，严禁在 `task-bridge` / `gate-bridge` 内复制第二份会话变量链或校验逻辑。
3. **协议鲁棒性与防御性处理**：
   - 输入参数必须严格做 JSON Schema 校验；
   - 异常不得导致 Node 进程意外崩溃退出，必须按照 JSON-RPC 2.0 格式规范回传格式化错误码；
   - 会话身份 fail-closed：缺失 / 空值 / 冲突一律拒绝并返回干净 `InvalidParams`，**绝不静默降级到 `ppid-*`**；严禁把工单 ID、PPID/PID 或白名单之外未知来源 ID 当作会话 ID；跨宿主会话隔离由 CLI 的 `origin_session`/`receiver_session` 门禁（T6）保障，适配层只归一化透传、不自行判定越权。
4. **单测沙箱隔离**：
   - 编写单测必须在 `os.tmpdir()` 中使用独立沙箱，严禁在宿主仓直接触发写操作。
