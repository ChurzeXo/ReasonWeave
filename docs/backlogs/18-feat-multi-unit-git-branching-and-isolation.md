---
id: 18
title: 多 Unit Git 分支管理与隔离纪律 (Multi-Unit Git Branching & Isolation Protocol)
type: future
priority: medium
status: closed
owner: 待拍板
dep_on: none
handoff_ref: ''
created: 2026-11-30
updated: 2026-12-11
---

# 18. 多 Unit Git 分支管理与隔离纪律 (Multi-Unit Git Branching & Isolation Protocol)

- **ID**: BACKLOG-20261130-01
- **状态**: 实施中 (In Progress)
- **优先级**: P0
- **创建日期**: 2026-11-30
- **所属 Unit**: 全局治理 (`constitution`, `units/worktree`, `units/playbook`, `units/handoffs`)

## 背景与痛点
ReasonWeave 仓库包含 10 个独立自治的工程 Unit（`handoffs`, `orphan`, `spec-guard`, `review-gate`, `worktree`, `preflight`, `skills`, `adr`, `backlog`, `playbook`）。
在多个 Agent 并发开发、多工单流转或耗时单测重跑场景下，若缺乏统一的 Git 分支管理与隔离规范，极易出现：
1. **多 Unit 提交杂糅**：单次 commit 混合多个 Unit 的改动，导致发布回滚、历史对账与 `VERSION.md` 追踪极度混乱；
2. **游离分支污染**：命名混乱（如 `test`, `dev`, `fix_bug`），无法明确变更归属的 Unit 爆炸半径；
3. **工作区脏污与冲突**：在同一目录内频繁 `git checkout`，导致 `node_modules`、缓存与运行态文件交叉感染；
4. **主干未经验证合流**：绕过 Fast Gate 门禁直接在未完全测试的情况下合入 `main`。

## 目标方案
1. **立项 ADR-0020**：《多 Unit Git 分支管理、工作区物理隔离与提交原子性纪律》；
2. **沉淀 Playbook 方法论**：`units/playbook/docs/22-multi-unit-git-branching.md`；
3. **落地宪章级守卫**：更新 `constitution.md`（T10 — 多 Unit 分支隔离与提交原子性）；
4. **全套门禁闭环**：确保全仓契约测试、环境探针与发布流程严格遵照规范。
