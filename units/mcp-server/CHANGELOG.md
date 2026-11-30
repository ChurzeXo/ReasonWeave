# CHANGELOG: units/mcp-server

All notable changes to this unit will be documented in this file.

## [0.1.0] - 2026-11-30

### Added
- **Initial MVI (Phase 1 · ADR-0021)**:
  - 轻量级原生 stdio MCP Server 内核（基于 Node 原生模块实现，零重度第三方依赖）；
  - **Task Bridge 原型**：打通与 `units/handoffs` 状态机的桥接，提供 `baton_forward`、`baton_status`、`baton_show`、`baton_receipt`、`baton_deliver`、`baton_accept`、`baton_reject`、`baton_wait` 等 MCP 工具；
  - 支持标准 JSON-RPC 2.0 协议以及 MCP `initialize`、`tools/list`、`tools/call`、`tasks/get`、`tasks/list` 原语；
  - 提供 CLI 入口与 `--version` / `--help` / `start` / `inspect` 命令，契约 100% 对齐 ADR-0013；
  - 隔离沙箱自动化单测套件 `units/mcp-server/tests/mcp-server.test.mjs`。
