# AGENTS.md — units/worktree 维护指南

> 完整命令速查见 `baton-worktree --help` 与 `README.md`。

## 核心铁律
1. **零污染**：`.worktrees/` 必须被 Git 忽略；Scope 元数据仅持久化于 `.git` 公共目录，禁止向工作树写未忽略元数据。
2. **生命周期闭环**：派发用 `allocate`，闭环后及时 `prune`，定期 `audit` 清理僵尸树。
3. **依赖软链保护**：禁止删除或破坏通过软链共享的 `node_modules` / `target` / `.venv` 主仓缓存。
4. **纯 Node 原生**：严禁引入第三方 npm 依赖，仅用 Node.js 原生模块。
5. **宿主 Hook 诚实边界**：Codex / WorkBuddy / Antigravity 适配器统一调用 Worktree Scope CLI 并分别单测；仅声明被 matcher 覆盖且有阻断用例证明的工具，不得宣称通用 Shell 或未识别 MCP 写入已被拦截。

## 必跑验证
- `node --test units/worktree/tests/*.test.mjs`
