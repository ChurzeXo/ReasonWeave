---
id: 20
title: Fix Linux fs.watch CI test reliability
type: keep
priority: high
status: closed
owner: 待拍板
dep_on: none
handoff_ref: ''
created: 2026-12-05
updated: 2026-12-11
---

- 修复 Linux runner 上 fs.watch 事件监听不可靠导致的 CI 测试稳定失败
- 现象：publish-package.yml 在 Linux runner 上 5 个自主唤醒测试稳定失败（Promise resolution is still pending but the event loop has already resolved），本地 macOS 全绿
- 根因：handoff.mjs 依赖 fs.watch(persistent:false) 与 .watch/*.json 事件总线，Linux 下事件可能不触发或存在时序竞态
- 方向：事件监听 + 轮询双保险（降级探针），保证跨平台确定性
- 验收/重开条件：npm test 在 Linux runner 全绿，CI 发布链路 publish-package.yml 恢复可用

## 验收实测（2026-12-11 · 已满足）
- 根因（子进程 `close` 监听竞态导致 `Promise resolution is still pending`）已由 2026-12-09 系列提交修复：`15f95c6`（`audit-nogo-autonomous-wakeup` / `host-resumption` 增 `waitClose` 提前退出检查）、`46f2222`（`audit-receipt` 绕开 shell 启动消除会话身份漂移）；当前测试已内建 `exitCode/signalCode !== null` 防护。
- 本地 macOS：修复后 `npm test` 70 pass / 0 fail，Exit 0。
- Linux runner E1：GitHub Actions `publish-package.yml`（`runs-on: ubuntu-latest`）run `48730729302`，分支 `v2.11.5`（head `8419cde`，即当前 anchor），job `publish` = success，其中 step `Run Test Suite`(npm test) = success。URL: https://github.com/ChurzeXo/ReasonWeave/actions/runs/48730729302
- 结论：验收判据全满足，关闭。若未来 Linux runner 复现唤醒假失败再 reopen。
