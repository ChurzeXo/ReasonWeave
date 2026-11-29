<!-- adr-template v1.0 · tier: frozen · source: ~/Documents/lab/adr/ -->

# ADR-0018: Agent Baton 防角色漂移、命令权能物理白名单与确定性 FSM 授权架构决策 (Role Drift Prevention, Role-Action Command Whitelist & Deterministic FSM Authorization Invariant)

- **状态（Status）**：Accepted (🔒Frozen)
- **生效日期**：2026-11-29
- **决策人**：churze + Agent (AEF 架构委员会 · core/constitution/handoffs/playbook)
- **关联证据**：
  - 真实会话中 `audit` 角色 Agent 审查完代码后出现角色漂移（Role Drift / Role Confusion），发生以下越权与格式颠倒行为：
    1. 审查完成后调用 `baton close` 替发起方关单，甚至自我闭环；
    2. 生成反向交接提示词卡片（`## 交接提示词 ... 请 [发起方] 接单`）将发起方当成下级执行方派发；
  - 源码分析溯源漏洞：`cmdAccept` 在未显式传 `--as` 且环境变量无锁定身份时，存在静默推导逻辑 `if (!cur && fromLanes.length === 1) cur = fromLanes[0]`，使得 `to_lane: audit` 身份的 Agent 能在不知情下伪装为 `from_lane` 自闭环关单；
  - 缺乏 CLI 级别的命令权能白名单，仅依赖 System Prompt 软约束无法 100% 抵御 LLM 注意力漂移。
- **借鉴开源生态**：
  - **MetaGPT**：基于角色的 Action 物理白名单与限定输入输出订阅拓扑；
  - **AutoGen**：对话参与者有向状态图与消息流向约束，禁止执行者自我闭环；
  - **ControlFlow**：状态机动态工具暴露（State-Aware Tool Visibility），非允许阶段完全卸载高危命令；
  - **LangGraph**：静态图编译与边（Edge）转移门禁，执行节点无法向反向节点注入控制流。
- **引擎版本**：`reasonweave` v1.4.10+ / `units/handoffs` v2.43.0+
- **关联契约**：[`constitution.md`](file:///Users/churze/Documents/lab/constitution.md) v2.0, [`units/handoffs/README.md`](file:///Users/churze/Documents/lab/units/handoffs/README.md), [`units/handoffs/AGENT-GUIDE.md`](file:///Users/churze/Documents/lab/units/handoffs/AGENT-GUIDE.md)

---

## 1. Context（背景与系统性矛盾）

在 ReasonWeave 的多 Agent 协同体系中，Agent Baton 负责跨角色、跨工作区的异步交接与审计。随着多角色协作（例如 `coordinator -> impl -> audit -> coordinator`）的深入，LLM 固有的注意力和思维定势在复杂任务中暴露出严重的**角色漂移（Role Drift）**问题：

### 1.1 审查/执行方角色认知漂移与反向越权关单
- **现象**：当审查方（`to_lane: audit`）或实现方（`to_lane: impl`）完成交付后，LLM 由于上下文窗口中存在发起方派单时的交接卡片模式，极易发生“角色逆转”，自以为是任务主管，直接敲下 `baton close <id> -n "audit pass"`。
- **历史漏洞**：`cmdAccept` 内部缺少严密的调用者与工单流向判定；且在缺失 `--as` 参数时，历史代码曾为了方便交互而盲目回退到 `from_lane`（发起方）执行关单，形成极度危险的安全漏洞，让独立审计机制名存实亡。

### 1.2 反向出站交接提示词泄漏与格式混乱
- **现象**：按 Baton 入站纪律，接收方在完成交付后仅需在最后输出单行裁决纯文本（如 `审计完成，裁决 GO` 或 `交付完成，回执已就绪`）。但 Agent 经常错误复用出站逻辑，在回复末尾附带出站专用的 `## 交接提示词` 卡片，甚至调用 `baton prompt`，导致人类用户困惑于到底谁是发起方、谁应接单。

### 1.3 软约束（Prompt-Only）无法提供工程确定性
- 仅靠在 `AGENTS.md` / `STUB` 中写“严禁关单、严禁输出卡片”等自然语言提示词属于典型弱约束。在大模型长上下文衰减或强对抗样本下，一旦违反约束，若底层 CLI 工具不拦截，破坏性操作就会直接落盘生效。必须在 CLI 物理层推行确定性防线。

---

## 2. Decision（核心架构与纪律决策）

确立 **Baton 四重防角色漂移物理防线（Four-Layer Role Drift Prevention Architecture）**：

```
┌────────────────────────────────────────────────────────────────────────┐
│             Baton Four-Layer Role Drift Prevention Architecture        │
├────────────────────────────────┬───────────────────────────────────────┤
│ Layer 1: CLI 命令权能物理白名单 │ 角色命令硬矩阵（Role-Action Whitelist）│
│    (Role-Action Command Gate)  │ audit 硬拦截 close/accept/forward/reopen│
├────────────────────────────────┼───────────────────────────────────────┤
│ Layer 2: 状态机单向权能与自审拦截│ 杜绝交付会话与接收方自审自结关单       │
│    (FSM Directional Invariant) │ 禁用跨角色静默推导 from_lane           │
├────────────────────────────────┼───────────────────────────────────────┤
│ Layer 3: 反向提示词泄漏与拦截  │ cmdReceipt/cmdDeliver 自动清洗交接卡片 │
│    (Anti-Reverse Prompt Leak)  │ cmdPrompt 接收方调用硬报错拦截         │
├────────────────────────────────┼───────────────────────────────────────┤
│ Layer 4: 接入桩与规约联动      │ 接入桩升版至 v2.43.0，标明物理拦截门禁 │
│    (Stub & Contract Invariant) │ 违背直接 Exit 1 并给出精准自愈引导     │
└────────────────────────────────┴───────────────────────────────────────┘
```

### 2.1 Layer 1: CLI 命令权能物理白名单（Role-Action Command Gate）
在 CLI 执行分发总入口植入 `assertRoleCommandAllowed(op, role, ticketFm)`：
1. **`audit` 角色权能受限**：
   - 允许操作：`status`, `show`, `receipt`, `reject`, `deliver`, `check`, `path`, `doctor`；
   - 物理拦截：严禁调用 `accept`, `close`, `forward`, `reopen`, `new`, `wait`。违者抛出 `ROLE_ACTION_BLOCKED: audit role is read/verify/deliver/reject only` 并以 Exit 1 退出。
2. **接收方 `to_lane` 反向关单拦截**：
   - 当调用 `accept` / `close` 时，若调用方声明身份或会话锁定的身份等于该工单的 `to_lane`，抛出 `ANTI_SELF_CLOSE_BLOCKED: to_lane cannot accept/close its own ticket`。关单权属于且仅属于发起方（`from_lane` / 原发起会话）。

### 2.2 Layer 2: 状态机单向权能与防自审自结门禁（FSM Directional Invariant）
1. **交付会话自闭环拦截**：
   - 在 `baton deliver` 时，元数据自动固化登记 `delivered_by_session: <conversation_id>`；
   - 在 `baton accept` / `baton close` 时，检查当前会话若与 `delivered_by_session` 相同，且非原发起会话（`fm.conversation_id !== currentSess`），抛出 `SESSION_SELF_CLOSE_BLOCKED: session that delivered ticket cannot accept/close it`。
2. **根除跨角色静默身份推导**：
   - 彻底废除无脑回退 `cur = fromLanes[0]` 的逻辑；
   - 仅当且仅当当前会话是工单的发起会话（`fm.conversation_id === currentSess`），且未绑定为接收方身份时，才允许单 lane 缺省推导；其余一切情况必须显式 `--as <from_lane>`，杜绝身份漂移。

### 2.3 Layer 3: 反向提示词泄漏与调用拦截（Anti-Reverse Prompt Leak）
1. **正文反向交接卡片物理清洗**：
   - 在 `baton receipt`、`baton reject` 及 `baton deliver` 写入元数据前，强制执行反向卡片正则清洗：剥离包含 `## 交接提示词`、`请 [...] 接单`、`Please [...] take handoff` 的文本块，防止污染工单历史。
2. **`baton prompt` 命令防反向派发拦截**：
   - 当执行 `baton prompt <id>` 时，若调用方身份为接收方（`to_lane`），物理抛出 `REVERSE_PROMPT_BLOCKED: recipient (to_lane) cannot generate outbound prompt card` 并直接 Exit 1 退出；
   - 内部派发（`baton forward` 内部渲染提示词）通过专属 `--internal-forward` 参数通行。

### 2.4 Layer 4: 接入桩与规约联动（Stub & Contract Invariant）
- 更新 `STUB_BODY_ZH` 与 `STUB_BODY_EN`，强调 v2.43.0 物理门禁机制：
  - 接收方最终回复人类必须为纯文本单行裁决，严禁调用关单与出站提示词；
  - 若误调用，将被 CLI 物理拦截并返回明确错误及自愈命令。

---

## 3. Consequences（后果与收益）

### 3.1 收益（Positive）
- **根治 LLM 认知幻觉**：不再依赖 LLM 的“自觉性”，通过底层 CLI 工具层拦截，保证状态机和审计链路 100% 符合宪法；
- **杜绝自审自结安全隐患**：彻底封堵了实现端或审查端私自闭环工单、逃避人类或主管 Agent 复核的可能；
- **回执与沟通格式纯净化**：回执与回复不再包含误导性出站卡片，降低人类用户的认知负荷。

### 3.2 兼容性与妥协（Trade-offs）
- **发起方合法推导保留**：在发起方本地会话中运行 `baton close <id>` 依然享受单 lane 缺省推导的便利，不影响旧工作流体验；
- **严格报错与退出码**：所有越权行为统一抛出明确的错误码（如 `ROLE_ACTION_BLOCKED`、`ANTI_SELF_CLOSE_BLOCKED`、`REVERSE_PROMPT_BLOCKED`），并输出一键自愈指令，符合 ADR-0013 全 CLI 物理契约。
