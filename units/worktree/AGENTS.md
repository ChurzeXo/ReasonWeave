# units/worktree — Agent 行为规范与接入指南

## 单元定位
`units/worktree` 是用于实现多 Agent 并发物理隔离、全景工作树巡检与作用域防越界的基础设施引擎。它基于原生 `git worktree`，解决多 Agent 并发修改同一主分支时的脏污、僵尸树堆积与热点文件撞车问题。

## 核心铁律
1. **零污染原则**：工作区根目录下的 `.worktrees/` 目录必须被 Git 忽略，严禁将 `.worktrees/` 提交至任何 Git 分支；Scope 声明元数据持久化于 `.git` 公共目录，禁止向工作树写入未忽略的元数据文件。
2. **生命周期闭环**：工单派发时使用 `baton-worktree allocate <id>` 分配目录，工单闭环（accept/close/reject）后必须执行 `baton-worktree prune <id>` 及时回收，并定期运行 `baton-worktree audit` 清理外部目录僵尸树。
3. **依赖共享只读保护**：通过符号链接共享的 `node_modules`、`target` 或 `.venv` 禁止随意删除或强制降级破坏主工作区缓存。
4. **POSIX / 纯 Node 原生**：引擎代码严禁引入第三方外部 npm 依赖，必须使用 Node.js 原生模块 (`node:fs`, `node:path`, `node:child_process`, `node:crypto`)。
5. **宿主 Hook 适配边界**：所有客户端适配器必须调用同一 Worktree Scope CLI；按 Codex、WorkBuddy、Antigravity 的真实 PreToolUse 输入/输出协议独立归一与测试。只声明被 matcher 实际覆盖且有阻断用例证明的工具；不得宣称通用 Shell 或未识别 MCP 写入路径已被拦截。

## 常用命令
```bash
# 为工单分配隔离工作区（可选绑定 Scope 与 TTL）
node $(lab path worktree)/worktree.mjs allocate <ticket-id> [--scope "units/foo/**"]

# 全景巡检全部 worktree（含 .codex/worktrees、../<repo>-worktrees 等外部目录）
node $(lab path worktree)/worktree.mjs audit [--strict] [--json]

# 查看当前活跃的工作区（--all 包含外部目录）
node $(lab path worktree)/worktree.mjs list [--all] [--json]

# 为任意 worktree 绑定/查看/清除文件范围声明
node $(lab path worktree)/worktree.mjs scope set <ticket-id> --include "units/foo/**"

# 任务收尾回收工作区
node $(lab path worktree)/worktree.mjs prune <ticket-id> --force
```
