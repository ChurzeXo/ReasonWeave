---
id: 21
title: 修复 Baton wait 平息期未撤销 receipt_hash 漂移
type: future
priority: high
status: closed
owner: lab/handoffs
dep_on: none
handoff_ref: ''
created: 2026-12-05
updated: 2026-12-06
---

- 根因：测试总超时为 `3s`，与 wait 前 30 秒的默认兜底轮询间隔 `3s` 相同；当宿主文件事件未在此用例中触发时，测试会在首轮兜底轮询前超时，不能证明 settle 漂移逻辑失效。
- 处理：用例显式设 `--interval 100ms`，让事件驱动缺失时仍能在测试时限内触发确定性状态复核；没有修改生产运行时逻辑。
- 证据：`PATH=<临时 baton shim> node --test units/handoffs/tests/receipt-hash-lock.test.mjs`，7/7 通过。
- 若未来更长时限或显式轮询用例仍复现未撤销状态，再重开并检查 wait/settle 的运行时漂移检测路径。
