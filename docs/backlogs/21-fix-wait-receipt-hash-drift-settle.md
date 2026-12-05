---
id: 21
title: 修复 Baton wait 平息期未撤销 receipt_hash 漂移
type: future
priority: high
status: open
owner: lab/handoffs
dep_on: none
handoff_ref: ''
created: 2026-12-05
updated: 2026-12-05
---

- `receipt-hash-lock.test.mjs` 第 7 项在当前分支和 main 均复现：正文漂移后工单仍为 `delivered`，未回退到 `received`。
- 本次目标只新增目标进度能力； wait 漂移逻辑未改，避免把独立缺陷混入 ADR-0023。
- 重开条件：单独定位 wait/settle 的运行时状态刷新与漂移检测路径，修复后跑该测试及全仓门禁。
