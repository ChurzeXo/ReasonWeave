<!-- adr-template v1.0 · tier: standard · source: reasonweave/units/adr -->
# ADR-0023: 项目事实源上的目标启动、驱动执行与可核验进度

**Status:** Proposed
**Date:** 2026-12-05
**Confidence:** Medium

> 规则：append-only。决策变更时写新 ADR 并标记本条 Superseded；落地进度只更新 Implementation Status。

## Context

ADR-0022 已建立跨窗口只读投影、continuation 断点和 anchor；Baton 已保存任务边界、机器可判验收判据、证据与生命周期状态；Skills 已提供系统排错与先验后报。仍缺少新窗口的统一入口：Agent 尚不能先读项目状态，再稳定判别用户是在续办、讨论功能/逻辑，还是派发新任务；也缺少贯穿目标定义、进展、受阻与完成证据的通用执行指导。

该能力用于任务结果与验证路径不确定、需要多轮推进的工作。它不替代项目里的安全边界、目标细节、验证命令、ADR 或授权要求。功能讨论形成结论时，ADR 记录需要保留的决策，Backlog 记录延期/待拍板/越界事项，当前验收目标记录在项目现有活动任务事实源；三者互相链接，不能把相同内容复制成三份状态。

## Options

### A. 新建独立 Goal 数据库 / checkpoint 文件
- 优点：字段和生命周期可以专门设计。
- 缺点：与项目 Issue / Baton 产生第二事实源，状态容易漂移；与 ADR-0022 的零新状态决策冲突。

### B. 复用项目事实源，以入口 Skill + 执行 Skill + 只读冷启动投影串起目标生命周期
- 优点：覆盖续办、讨论和任务三种入口；状态、约束和证据仍由项目事实源持有；可复用现有 Skill 安装、MCP 工具、Baton 状态机和 ADR-0022 SOP。
- 缺点：非 Baton 项目依赖各自现有 Issue / 任务系统；宿主是否支持从 MCP 原生发现 Skill 仍需单独判断。

### C. 只加一份通用执行提示词
- 优点：实现成本低。
- 缺点：无法安全追加状态，无法验证证据路径和工单是否已终结，也难以让新窗口恢复最新状态。

## Decision

选择 **方案 B**，并保持执行闭环由 Agent 与确定性工具分工：

1. **项目状态 SSOT**：不新建 Goal Unit、goal 文件或 MCP Task 镜像。目标、项目约束和验收标准留在项目现有 issue / Baton 工单中。
2. **入口技能**：`rw-start` 读项目规则和 `reasonweave_session_brief`，判别续办/讨论/执行并声明单一窗口边界。讨论形成决策时，按项目约定登记 ADR；未进入当前执行的工作进入 Backlog；当前窗口的目标写入项目已有活动任务事实源。架构 ADR 保持 Proposed，直至项目规定的接受流程完成。
3. **进度写入**：`baton progress` / MCP `baton_progress` 仅向仓内既有工单追加 append-only 记录，含 `in_progress|blocked`、摘要、下一步、已有证据路径与被否决方案。要求指定接收 lane、通过会话工单互斥锁、拒绝越权/终态工单，并校验证据路径确实存在于项目仓。该操作不改变 Baton FSM。非 Baton 项目继续使用自身任务事实源，不要求新增统一数据库。
4. **完成状态**：进度记录的 `blocked` 表示最新执行状态，不是终态；交付等待验收与最终完成仍分别由既有 `delivered` / `closed` 流程判定。不得通过进度字段宣称任务完成。
5. **冷启动读取**：`reasonweave_session_brief` 从既有来源只读聚合状态；它不写工单、不跨 lane 越权，也不把聚合结果另行持久化。开窗/关窗继续遵循 ADR-0022。
6. **执行技能**：`goal-driven-execution` 规定单目标边界、按证据循环、独立复核、三次连续无进展后重评，以及完成 / BLOCKED / 跨窗交接规则。禁止并行造 Goal 数据库、checkpoint 文件或 MCP-only 状态镜像。
7. **MCP Skills 扩展边界**：服务按 MCP `2026-07-28` 无握手现代协议，通过 `server/discover` 发布 `io.modelcontextprotocol/skills` 能力；每个现代请求携带自身 `_meta`，响应按该请求返回结果类型与 serverInfo，不依赖共享的协商会话状态。SEP-2640 路由提供 `skills/list`、`skills/get`、带 URI/摘要/字节数的完整资源清单及 `resources/read`；旧版 MCP `initialize` 只协商至 `2025-11-25`，继续保留 `reasonweave_skills_*` 与旧 `skills/list/get` 兼容路径。当前打包技能的 frontmatter 采用简单 YAML 标量格式；对于超出受支持语法的 frontmatter 或技能目录内符号链接，服务 fail-closed，而不暴露不完整或不可信清单。宿主只有在明确协商并按自身技能加载/审批机制加载该 Skill 后，Agent 才能把 MCP 原生技能视为已激活；单独调用 `resources/read` 不构成激活证明。Codex 本地技能 `$rw-start` / `/skills` 选择器仍是明确可用的入口。MCP 官方客户端矩阵将 ChatGPT 标为 Partial，未单列 Codex Desktop；不得承诺所有消费客户端会发现 MCP Skill 或将其显示为 `/rw-start`。若宿主不能证明原生加载，则回退到已安装的本地 Skill；在支持 ReasonWeave Skills Bridge 的旧客户端中，可再用 `reasonweave_skills_get` 加载内容，但这同样不代表客户端已自动激活或获得 `/rw-start` 命令。
8. **宿主边界**：ReasonWeave 提供状态接口、证据检查和 SOP，不声称单靠提示词或 MCP 保证 Agent 在空闲时自动续办。当前 Codex 技能显式调用方式是 `$rw-start` 或 `/skills` 选择器；任意 `/rw-start` 斜杠命令仅在宿主明确支持时成立。Codex Goal 或其他宿主续办能力属于可选适配层。
9. **验收方法**：在 `os.tmpdir()` 隔离消费仓验证项目事实源读写、权限拒绝、证据路径拒绝、终态工单拒绝、Skill 发现/兼容回退和跨窗口读取；不使用或修改消费方真实 GPU / 租约 / 外部机器状态。

## Consequences

**正面**
- 目标、约束、进度和证据留在消费项目，不污染 ReasonWeave 的全局记忆或主仓状态。
- 新窗口可以从同一工单恢复最新进度；证据路径、lane 和 FSM 状态由工具做基础校验。
- 可复用的执行循环不把具体项目规则写进 ReasonWeave 通用层。

**代价与边界**
- 非 Baton 消费方仍由其现有 Issue / 工单系统保存结构化进度；ReasonWeave 不引入跨项目数据库。
- 证据存在性只证明路径存在，Agent / 审查者仍须判断证据是否足以支持真实服务或设备结论。
- `in_progress` / `blocked` 进度日志不能取代 delivered / accepted / closed 生命周期。

## Implementation Status

| 项 | 状态 | 说明 |
|---|---|---|
| `baton progress` append-only 仓内接口 | 🟡 已实现 | `progress-log` 独立沙箱用例通过；全仓唯一失败的 wait 回执正文漂移在未修改的 main 上以同一断言复现 |
| MCP `baton_progress` + session brief 最新进度投影 | 🟡 已实现 | schema v3；包含待发起方验收的 `delivered`，排除 `closed`；MCP 沙箱双会话写入、只读投影和阻断语义定向测试通过 |
| `goal-driven-execution` 技能 | 🟡 已接线 | 技能契约测试通过；通用规则，项目事实留在消费仓 |
| `rw-start` 入口技能 | 🟡 已接线 | 本地技能发现与现有 MCP skills 路由测试通过；读摘要并判别续办 / 讨论 / 执行 |
| MCP 官方 Skills 扩展兼容 | 🟡 已实现，待独立复审 | 协商 MCP `2026-07-28` 时暴露 SEP-2640 能力、技能/资源清单与 `resources/read`；旧协议保持兼容。端到端协议测试通过；消费客户端是否加载技能仍须逐客户端核验 |
| 项目内定向验证与双盲审计 | 🟡 定向门禁通过，等待 R2 终裁 | handoffs + progress 46/46；MCP + Skills 68/68（含 block/flow/typed scalar fail-closed 负例）；CLI 契约 44/44。全量 `npm test`：特性分支 120/121、main 117/118；唯一失败均为 `receipt-hash-lock.test.mjs:189` 的同一既有 wait 回执漂移断言。独立复审待完成；不触碰消费方 GPU、租约或外部机器 |

## Related

- ADR-0015 — 微观工程技能库与双核门禁
- ADR-0019 — 会话亲和与工单互斥锁
- ADR-0021 — MCP Dual-Bridge
- ADR-0022 — 跨窗口只读投影、continuation 与 anchor
- `units/skills/catalog/goal-driven-execution/SKILL.md`
- `units/handoffs/README.md`
- [SEP-2640 — MCP Skills extension](https://modelcontextprotocol.io/seps/2640-skills-extension)
- [MCP Skills extension overview](https://modelcontextprotocol.io/extensions/skills/overview)
- [MCP extension client support matrix](https://modelcontextprotocol.io/extensions/client-matrix)
- [OpenAI Skills activation and MCP boundary](https://developers.openai.com/plugins/concepts/skills)

