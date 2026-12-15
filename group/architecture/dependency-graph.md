# 依赖与架构拓扑 (Dependency Graph)

## 1. Unit 拓扑架构

各模块处于扁平正交架构，各自独立演进，依赖关系如下：

```mermaid
graph TD
    PLAYBOOK["units/playbook (方法论顶层母版)"]
    
    HANDOFFS["units/handoffs (协作中枢)"]
    WORKTREE["units/worktree (物理隔离引擎)"]
    PREFLIGHT["units/preflight (不变量门禁)"]
    REVIEW["units/review-gate (代码安全质量防线)"]
    ADR["units/adr (架构记忆)"]
    SPECGUARD["units/spec-guard (规约与漂移守卫)"]
    BACKLOG["units/backlog (待办捕获)"]
    ORPHAN["units/orphan (孤儿清道夫与死代码治理)"]
    SKILLS["units/skills (微观原子技能库与切片引擎)"]
    MCPSERVER["units/mcp-server (ReasonWeave MCP 协议服务器)"]
    
    PLAYBOOK -.->|"理论出处"| PREFLIGHT
    PLAYBOOK -.->|"理论出处"| REVIEW
    PLAYBOOK -.->|"理论出处"| ADR
    PLAYBOOK -.->|"理论出处"| SPECGUARD
    PLAYBOOK -.->|"理论出处"| BACKLOG
    PLAYBOOK -.->|"理论出处"| HANDOFFS
    PLAYBOOK -.->|"理论出处"| WORKTREE
    PLAYBOOK -.->|"理论出处"| ORPHAN
    PLAYBOOK -.->|"理论出处"| SKILLS
    
    SKILLS -.->|"提供切片与审查包原语"| HANDOFFS
    WORKTREE -.->|"物理沙箱执行底座"| SKILLS
    SPECGUARD -.->|"对账 Invariant & Status"| ADR
    PREFLIGHT -.->|"可协同编排 (pre-commit.d)"| SPECGUARD
    PREFLIGHT -.->|"可协同编排 (pre-commit.d)"| REVIEW
    PREFLIGHT -.->|"可协同编排 (pre-commit.d)"| ORPHAN
    HANDOFFS -.->|"闭环回执可联动"| BACKLOG
    MCPSERVER -.->|"提供只读会话与 worktree 投影"| SKILLS
    MCPSERVER -.->|"baton_new 正文透传到 CLI"| HANDOFFS
```

## 2. Unit 详细清单与演进节奏

| Unit | 类型 | 版本源 | 外部依赖 | 演进频率 |
|---|---|---|---|---|
| `units/handoffs/` | Node CLI 引擎 | `VERSION.md` / README | Node.js >= 18 | 高频 (协作契约与状态机演进) |
| `units/worktree/` | Node CLI 引擎 | `VERSION.md` / README | git, Node.js >= 18 | 中频 (物理隔离与缓存优化) |
| `units/preflight/` | Shell 脚本 + 探针 | `VERSION.md` | git, POSIX shell | 中频 (探针与门禁项扩充) |
| `units/review-gate/` | Shell 脚本 + SAST | `VERSION.md` | opengrep, git | 低频 (规则与基线优化) |
| `units/adr/` | Shell 引导 + 模板 | `VERSION.md` | bash | 低频 (模板档位演进) |
| `units/spec-guard/` | Node CLI 引擎 | `VERSION.md` / README | Node.js >= 18 | 中频 (规约对账与边界探针演进) |
| `units/orphan/` | Node CLI 引擎 | `VERSION.md` / README | Node.js >= 18 | 中频 (死代码与孤儿依赖/凭证治理) |
| `units/skills/` | Node CLI 引擎 | `VERSION.md` / README | Node.js >= 18, git | 中频 (微观原子技能与切片流水线演进) |
| `units/mcp-server/` | MCP 协议服务器 | `VERSION.md` / README | Node.js >= 18, git | 中频 (MCP 工具与只读投影演进) |
| `units/backlog/` | 规范文档 + 模板 | `VERSION.md` | 无 | 低频 (记录格式演进) |
| `units/playbook/` | 文档与方法论全集 | `VERSION.md` / README | 无 | 持续积累 |

## 3. 版本收口与跨 Unit 变更规则
1. **全仓 Lockstep 统一版本策略（SSOT: 根 `package.json`）**：所有 Unit 共用根目录 `package.json` 的统一版本号（via `bin/version.mjs`），并将各 Unit 下的 `VERSION.md` 同步对齐至该统一版本号；任一 Unit 的逻辑调整，在本 Unit 目录更新 `CHANGELOG.md` 并在发版时整体 bump 统一版本。
2. **接入桩内容指纹解耦**：`handoffs` 接入桩（`AGENTS.md` / `CLAUDE.md` 等）通过 `stub:sha256` 校验正文完整性，不把整包迭代版本写入桩正文；仅当接入桩正文规范发生变化时才要求消费方执行 `baton install`。
3. **跨 Unit 变更流程**：
   - 当 `handoffs` 调度契约变动影响到回执模板或 backlog 联动时，需在 `group/contracts/` 记录契约变更。
   - 跨 Unit 的重大架构与协作决策，须在 `group/architecture/adr/` 沉淀并冻结架构决策记录（ADR）。
   - 禁止在修改一个 Unit 时隐式篡改其他 Unit 的既有行为。
   - MCP `baton_new` 的可选正文参数由 MCP Server 透传给 `units/handoffs` CLI；工单 frontmatter 与 draft 状态仍由 Handoffs 引擎创建并维护。
