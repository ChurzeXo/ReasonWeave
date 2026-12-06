---
id: 22
title: 通用多 Worktree 防混装、ADR 并发防撞与运行态污染守卫基础设施
type: decide
priority: high
status: closed
owner: lab/worktree + lab/adr + lab/preflight + lab/handoffs
dep_on: none
handoff_ref: 'ADR-0026'
created: 2026-12-06
updated: 2026-12-06
---

- 目标：基于 ADR-0020 补齐跨来源 Worktree 全景巡检/Scope 越界与热点预警（`units/worktree`）、并发 ADR 占号与跨分支撞号预检（`units/adr`）、受保护 tracked 运行态/证据文件污染守卫（`units/preflight` A6），并完成 `v2.5.3` 发布对齐。
- 痛点：多宿主 worktree（`.worktrees/`、`.codex/worktrees/*`、`../<repo>-worktrees/*`）缺乏统一健康与重叠审计，并行分支易撞 `ADR-NNNN` / `INDEX.md`，测试副作用易污染 tracked 运行态文件。
- 验收条件：各 Unit 新增纯原生 Node/POSIX 实现与沙箱单测全绿，`ADR-0026` 落地并更新 `INDEX.md`，全仓 `npm test` 通过。
