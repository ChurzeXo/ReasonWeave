---
id: 20
title: Fix Linux fs.watch CI test reliability
type: keep
priority: high
status: open
owner: 待拍板
dep_on: none
handoff_ref: ''
created: 2026-12-05
updated: 2026-12-05
---

- 修复 Linux runner 上 fs.watch 事件监听不可靠导致的 CI 测试稳定失败
- 现象：publish-package.yml 在 Linux runner 上 5 个自主唤醒测试稳定失败（Promise resolution is still pending but the event loop has already resolved），本地 macOS 全绿
- 根因：handoff.mjs 依赖 fs.watch(persistent:false) 与 .watch/*.json 事件总线，Linux 下事件可能不触发或存在时序竞态
- 方向：事件监听 + 轮询双保险（降级探针），保证跨平台确定性
- 验收/重开条件：npm test 在 Linux runner 全绿，CI 发布链路 publish-package.yml 恢复可用
