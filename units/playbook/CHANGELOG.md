# Changelog — units/playbook

## [2.17.0] - Unreleased

- 新增本地候选升级和恢复入口。
- 发布 SOP 联动：补齐唯一 tag 入口、`workflow_dispatch` 失败续办前置、`lab sync-consumers` 只读边界与发布后自身载体复核。

## [2.16.1] - 2026-12-13

- 文档更新。区分新项目初始化与已有项目清点。

## [2.16.0] - 2026-12-13

- Document the consumer verification and review scope.

## [2.15.0] - 2026-12-13

- Document required gates and static version evidence.

## [2.14.0] - 2026-12-13

- Document static consumer diagnostics, isolated pin migration and recovery.

## [2.13.0] - 2026-12-13

- remove main fast path, document delivery pilot.
- align Baton forwarding and lease recovery with the delivery pilot.

## [2.12.0] - 2026-12-12

- 新增 §28，覆盖安装、验证、同步和恢复。

## [Unreleased] - 2026-12-11

### Changed
- Playbook §27 改用预登记的 A/B/C 三条件、每条件三次重复、泄漏审计与盲评；补充 ADR / Backlog 持久记录与 Agent 指令文字的适用边界。ADR / Backlog 规范进一步落实最少充分记录、按需注入及技术风险四问适用范围。

## [2.10.0] - 2026-12-09

### Added
- 新增 Playbook §26（`docs/26-agents-md-authoring-and-evolution.md`：`AGENTS.md` 编写与演进规范）与 §27（`docs/27-agent-docs-audit-and-ablation.md`：Agent 文档审计与消融手册）。

## [2.9.1] - 2026-12-08

### Added
- 新增 Agent 自主 Git 交付 Playbook，覆盖 PR/main 合流、tag、npm 发布、GitHub Release 与失败续办边界（SOP-05 / ADR-0025）。

## [2.9.0] - 2026-12-08

### Changed
- 扩展四锁接入 SOP，纳入 Codex、WorkBuddy、Antigravity 写入前 Hook 模板与明确的 Shell / 未识别 MCP 覆盖边界。

## [2.8.4] - 2026-12-07

### Added
- Added a four-lock workspace-management and Scope usage walkthrough to the package README.
- Added the repository workspace-management SOP and consumer adoption matrix (ADR-0027).
