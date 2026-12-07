---
id: 19
title: ReasonWeave Dual-Bridge 双桥架构与 MCP 2.0 基础设施演进
type: future
priority: medium
status: open
owner: 待拍板
dep_on: none
handoff_ref: ''
created: 2026-11-30
updated: 2026-11-30
---

# 19. ReasonWeave Dual-Bridge 双桥架构与 MCP 2.0 基础设施演进

- **ID**: BACKLOG-20261130-02
- **状态**: 核心实现已落地 (Phase 1–3 Bridges Ready · 待真机客户端联调与合流)
- **优先级**: P0
- **创建日期**: 2026-11-30
- **所属 Unit**: `units/handoffs`, `units/skills`, `units/review-gate`, `units/orphan`, `units/backlog`, `units/adr`, 全局治理
- **关联合约**: ADR-0021

## 背景与痛点
Anthropic MCP 开源两周年（2026-11-24）发布四大升级（Skills over MCP, Tasks, Elicitation, File Uploads），推动 MCP 从单轮工具调用向生产级智能体协作协议演进。
ReasonWeave 现有体系依托纯 CLI + 本地文件系统驱动，虽具备最强物理门禁与穿透力，但面临四层系统性天花板：
1. **异步任务唤醒死锁**：异构客户端终端缺乏任务事件驱动唤醒机制，跨窗口依赖人肉复制转递卡片；
2. **静态规则挤占上下文**：接入桩与 Playbook 硬写入消费仓 `AGENTS.md` / `CLAUDE.md`，造成冷启动 Token 浪费与版本漂移；
3. **高危动作缺乏法定交互门禁**：闭环、驳回、批量清理仅能 CLI 报错拦截，易被 Agent 思维链自我合理化越权；
4. **E1 证据流转断链**：长日志与大报告无法直接跨容器传输，直接塞入 Prompt 又导致上下文膨胀模型变笨。

## 目标方案与分期
1. **立项 ADR-0021**：《ReasonWeave Dual-Bridge 架构与 MCP 2.0 智能体工程基础设施演进》（已完成 Proposal）；
2. **Phase 1: Task Bridge 最小可行内核 (MVI)**：
   - 构建 `@reasonweave/mcp-server`，将 `units/handoffs` 状态机映射为标准 MCP Tasks；
   - 攻克 Antigravity / Claude Code 环境下的原生异步任务派发与自动唤醒。
3. **Phase 2: Skills & Gate Bridge 交互门禁与微观技能下发**：
   - 将 `units/skills`（TDD、排错四步法）包装为 Skills over MCP，实现按需切片注入；
   - 为 `baton accept` / `reject` / `orphan clean` 挂载 MCP Elicitation 结构化人机交互确认卡片。
4. **Phase 3: Evidence Bridge 与治理闭环**：
   - 接入 File Uploads 直传 SAST / 孤儿诊断报告；
   - 实现 `backlog_triage` 交互式批量拍板。
