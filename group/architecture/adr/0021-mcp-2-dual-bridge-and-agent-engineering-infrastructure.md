# ADR-0021: ReasonWeave Dual-Bridge 架构与 MCP 2.0 智能体工程基础设施演进

- **状态**: Proposed
- **提出者**: Agent & Human Architecture Team
- **立项日期**: 2026-11-30
- **涉及模块**: `units/handoffs`, `units/skills`, `units/orphan`, `units/review-gate`, `units/backlog`, `units/adr`, `units/preflight`, `units/worktree`, 全局事实层
- **关联合约**: ADR-0001 (异步后台监听), ADR-0010 (身份防伪), ADR-0013 (全 CLI 物理契约), ADR-0015 (微观工程技能), ADR-0016 (角色锚定), ADR-0019 (权能矩阵与粘性锁)

---

## 1. 背景与上下文 (Context)

在 Anthropic MCP 开源两周年（2026-11-24）发布的升级中，MCP 协议完成了从“单轮工具调用协议”向“生产环境智能体协作协议（MCP 2.0）”的关键跨越，推出了四大核心能力：
1. **Skills over MCP (Public Beta)**：服务器自带分步工作流与 Playbook，随工具动态按需下发，消除客户端本地安装负担与上下文过度占用；
2. **Tasks (GA)**：异步长周期任务原生协议，立即返回任务 ID，解放客户端对话交互，支持服务器端运行完整 Agent 循环；
3. **Elicitation (GA)**：高危与关键动作交互门禁，服务端主动暂停并向人类拉起结构化表单或输入确认，获取授权后继续执行；
4. **File Uploads (Draft)**：大文件、报告与日志直传服务端，不挤占 LLM 上下文窗口。

### 1.1 ReasonWeave 现有体系的成效与瓶颈

ReasonWeave（原 lab-agent-toolkit）坚守宪法 T1（`Hooks are Law, Prompts are Requests`）与 ADR-0013（`Universal CLI Contract`），在纯 CLI、本地文件系统与 Git 基础设施之上构建了严密的研发纪律闭环（`baton`, `orphan`, `review-gate`, `spec-guard`）。

然而，面对真实复杂的跨客户端（Antigravity、Claude Code、Cursor、WorkBuddy）协作场景，**纯 CLI + 本地文件系统**的模式触碰到了四层系统性天花板：
1. **异步任务与唤醒死锁（Wakeup Deadlock）**：`units/handoffs` 虽划分了 Tier-1 反应式宿主与 Tier-2 普通 Shell 宿主（v2.42.0），并设立了未监听借据与严禁 `--async` 门禁（v2.34.0），但普通终端客户端受制于无状态限制，依然难以实现跨窗口任务的主动唤回，导致协作链条频频依赖人肉转递提示词卡片；
2. **静态接入桩与上下文污染（Context Pollution）**：`units/skills` 与 Baton 的接入桩必须通过 `baton install` 物理写入消费仓的 `AGENTS.md` / `CLAUDE.md`，不仅存在版本漂移风险，而且长期霸占昂贵的冷启动上下文；
3. **高危决策的口头确认脆弱性（Verbal Authorization Vulnerability）**：在工单闭环（`baton accept`）、终审驳回（`baton reject`）、孤儿批量清除（`orphan clean`）与宪法修改等高危环节，现存 CLI 只能进行硬阻断报错（Exit 1），无法向人类主动发起协议级、结构化的交互确认，极易诱发 Agent 的思维链自我合理化越权；
4. **客观证据（E1）跨环境流转受阻**：回执强制要求的 `--evidence-paths`（测试日志、SAST 报告、Diff 爆炸半径分析）在多容器、多机器或 Worktree 隔离场景下，物理路径无法互通，而直接贴进对话又会导致上下文崩溃。

---

## 2. 核心架构决策 (Decisions)

为融合 MCP 2.0 的协议优势，同时绝对捍卫 ReasonWeave “门禁不可绕过、CI/本地零环境寄生”的宪法基准，决定立项并确立 **ReasonWeave Dual-Bridge（双桥）架构**：

```
                    ┌─────────────────────────────────────────────────────────┐
                    │               AI Coding Clients & Humans                │
                    │  (Claude Code / Antigravity / Cursor / WorkBuddy / UI)  │
                    └─────────────────────┬─────────────────┬─────────────────┘
                                          │                 │
                         MCP 2.0 Protocol │                 │ Native Shell / CI
                        (Tasks/Skills/    │                 │ (Hooks are Law)
                         Elicitation/Files)                 │
                                          ▼                 ▼
                    ┌───────────────────────────┐     ┌───────────────────────┐
                    │  @reasonweave/mcp-server  │     │   ReasonWeave CLI     │
                    │     (Protocol Bridge)     │     │ (Core Engine & Hooks) │
                    └─────────────┬─────────────┘     └───────────┬───────────┘
                                  │                               │
                                  │      Same Core State & FSM    │
                                  └───────────────┬───────────────┘
                                                  ▼
                    ┌─────────────────────────────────────────────────────────┐
                    │           Shared Local SSOT & Hard Guardrails           │
                    │  (.handoffs/ | .git/hooks/ | AST Parser | OpenGrep SAST)│
                    └─────────────────────────────────────────────────────────┘
```

### 2.1 架构铁律：CLI 为体，MCP 为翼 (Dual-Bridge Invariant)
1. **单一事实源不变**：所有工单状态机（FSM）、物理文件存储（`.handoffs/`、`.worktrees/`）、Git Hooks 门禁与倒排索引核心引擎保持 100% 独立于 MCP，由 Node.js CLI 原生驱动；
2. **协议无缝桥接**：构建统一的 `@reasonweave/mcp-server`，将底层 CLI 能力与门禁封装为标准 MCP 工具与扩展，实现“有 MCP 用 MCP 享受无感协作，无 MCP 降级纯 CLI 依然坚不可摧”。

### 2.2 四大工程桥梁体系设计 (Four Bridge Pillars)

#### Pillar 1: Task Bridge（工单与状态机原生任务化）
- **映射映射**：将 Baton 工单生命周期（`forward` $\to$ `received` $\to$ `delivered` $\to$ `accepted`/`rejected`）映射为标准 **MCP Tasks**；
- **消除唤醒死锁**：跨端派发工单时，调用 `baton_forward` 立即返回 `taskId`（与 Baton 的 `conversation_id` / `ticket_id` 对齐），宿主原生接管轮询与事件唤起，彻底摆脱 Tier-2 客户端的假唤醒与人肉回车焦虑；
- **全自动跨 Agent 派发**：支持在 MCP Server 内部调度完整 Agent 循环，实现真正端到端的自动交接。

#### Pillar 2: Skills Bridge（动态 SOP 与微观技能按需下发）
- **规约随需直达**：将 `units/skills`（TDD、排错四步法、先验后报）及各 Unit 的 SOP（双盲审计规范、收尾回报形状）打包为 **Skills over MCP**；
- **消费仓零污染**：逐步废除消费仓根目录强行灌入 700~3,500 字符静态接入桩的做法；消费仓连接 ReasonWeave MCP Server 后，仅在 Agent 即将编写测试、排查 Bug 或提交审查时，动态激活相应 Playbook，上下文常驻开销控制在 ~4%。

#### Pillar 3: Gate Bridge（协议级阻断式人机交互确认）
- **高危跃迁法定确认**：对以下高危操作挂载 **MCP Elicitation** 协议：
  1. `baton accept`：发起方闭环工单时，向人类弹出结构化验收确认卡片；
  2. `baton reject`：审计方 NO-GO 驳回时，弹出驳回理由与重整轮次确认；
  3. `orphan clean`：批量删除疑似死代码与孤儿资产前，强制展示符号差集清单供人类勾选；
  4. `adr accept` / `constitution edit`：宪法级架构变更强制要求人类签名；
  5. `backlog triage`：待办批量拍板交互表单（立项 / 归入 / 废弃）。
- **杜绝口头绕过**：阻断由 MCP 协议物理发起，不受大模型提示词幻觉与顺从性影响。

#### Pillar 4: Evidence Bridge（E1 级客观证据无损直传通道）
- **大报告脱敏直传**：依托 **File Uploads** 协议，将 OpenGrep SAST 报告、行级倒排索引数据、单测全量日志与 Diff 爆炸半径分析作为独立文件流直传给 MCP 服务端；
- **防上下文膨胀**：回执仅保留元数据与摘要锚节，Agent 消费证据时通过 MCP 工具按需局部切片提取，根除长日志引发的上下文衰减与模型智商降级。

---

## 3. 实施演进规划 (Phased Roadmap)

### Phase 1: 协议验证与 MCP Server 最小可行内核 (PoC / MVI)
- [x] 搭建 `units/mcp-server`（支持 `rw-mcp` / `lab mcp`）；
- [x] 实现 `Task Bridge` 原型：打通 `baton_forward` / `baton_status` 等 9 项工具的 MCP Tasks 封装；
- [ ] 验证 Antigravity 与 Claude Code 环境下的原生唤醒与状态推进（已完成 Stdio E2E 握手与工具查询验证）。

### Phase 2: Skills 与 Elicitation 门禁挂载
- [x] 将 `units/skills`（`test-driven-development`, `systematic-debugging` 等 4 套技能）打包为 Skills over MCP 动态下发；
- [x] 为 `baton accept`、`baton reject` 与 `orphan clean` 接入 MCP Elicitation 交互表单与闭环核验；
- [ ] 试行消费仓接入桩精简（提供零静态桩的 MCP 接入模式）。

### Phase 3: File Uploads 证据链与全生态治理
- [x] 落地 Evidence Bridge（`evidence_attach` / `evidence_query`），打通测试报告、SAST 扫描结果的直传挂载与切片检索；
- [x] 落地 `backlog_list` 与 `backlog_triage` 交互式批量拍板工具；
- [ ] 更新最高工程宪法（`constitution.md`），将 Dual-Bridge 协作纪律正式入宪（须经人类审查批准）。

---

## 4. 影响与收益 (Consequences)

### 正向收益
- **跨端协作零断裂**：彻底根除跨异构客户端之间的唤醒死锁与人肉卡片转递；
- **上下文开销锐减**：静态 Markdown 桩从消费仓剥离，微观技能与 SOP 按需注入，节省 80% 以上的规范类 Token；
- **门禁从“报错”升级为“法定交互”**：彻底终结 Agent 越权自审与口头确认的隐患。

### 潜在风险与缓解对策
- **MCP 客户端支持度不均**：部分简易宿主或早期客户端可能尚未完全支持 Tasks 或 Elicitation；
  - *缓解措施*：保持 CLI 为单一事实源底座，MCP 适配层自动探测客户端 capabilities，不支持时优雅降级为 CLI 报错与标准错误自愈指引（Fail-Open / Defensive Probe，符合 ADR-0013）。
