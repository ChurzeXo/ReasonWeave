---
id: 23
title: 根目录 AGENTS.md 与 CLAUDE.md 按 Playbook §27 审计瘦身并加锁预算门禁
type: keep
priority: medium
status: closed
owner: lab/skills + lab/global
dep_on: none
handoff_ref: '1cfd5617-b6b1-42ba-8b00-9c7d313bfe4d-R1'
created: 2026-12-09
updated: 2026-12-09
---

- 目标：按 [Playbook §27](../../units/playbook/docs/27-agent-docs-audit-and-ablation.md) 对根目录 `AGENTS.md`（原 147 行 / ~23 KB 手写正文）与 `CLAUDE.md`（原 50 行 / ~9 KB 手写正文）执行删/转/沉/留瘦身，清理 `CLAUDE.md` 中残留的硬编码本机路径与过时 Hook 指针，并把根文档体积预算焊入 `units/skills/tests/agent-docs-budget.test.mjs` 防反弹。
- 痛点：根载体存在跨文档整段复制粘贴（与 `constitution.md`、`SOP-05`、Playbook §19/§24/§25 重复），每次冷启动消耗过多上下文窗口，且 `CLAUDE.md` 已出现路径与 Hook 漂移。
- 验收条件：根 `AGENTS.md` 手写正文 `<= 120 行` 且 `<= 10,000 bytes`，`CLAUDE.md` 手写正文 `<= 60 行` 且 `<= 3,000 bytes`，零硬编码本机路径，受管 `handoff-stub` 完好无损（`baton link --check` Exit 0），全仓 `npm test` 与 `agent-docs-budget.test.mjs` Exit 0。
