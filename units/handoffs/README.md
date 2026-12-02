# 公共交接目录（Handoff Hub / Agent Baton）

> **跨仓/同仓 Agent 间任务交割像调 API 一样无损直达**  
> 拒绝人肉传话与上下文衰减。一条命令穿透仓库边界，接口与协作契约严密对齐，独立窗口双盲审计，事件驱动无感闭环。  
> 本地中立的交接枢纽，被 **iggle / Swoop / Prospero / Tappy / 一期一卉花** 与**自动化运营**共用。
> 不属于任何代码仓库；交接不出 iggle 仓库、回执不进 iggle 仓库（仍守 `AGENTS.md` 协作边界：依赖 agent 绝不改 iggle 文件）。
> **契约版本 v2.0.0（2026-12-01 · ReasonWeave Lockstep）**：本文件是交接契约的**唯一真相源**——所有行为规则、命名规范、状态机只以这里为准；全仓自 `v2.0.0` 起采用统一 Lockstep 版本号（`package.json` SSOT），各仓库 AGENTS.md / 记忆文件只允许放指针桩并由 `stub:sha256` 内容指纹解耦校验。
> **v2.0.0 变更（2026-12-01 · 全仓统一 Lockstep 版本 & 接入桩内容指纹解耦 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：① 全仓所有 Unit 与 CLI 通过 `bin/version.mjs` 统一读取根 `package.json`（`v2.0.0`），并同步对齐全部 `units/*/VERSION.md`；② 移除 `STUB_BODY` 标题中的静态版本号，改为仅随正文规则变动的 `stub:sha256` 内容指纹（`inspectStubDrift`），后续纯非桩模块迭代升级不再误报消费方「桩版本漂移」。
> **v2.50.0 变更（2026-12-01 · 接入桩升级为 MCP 双桥优先策略 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：结合 `units/mcp-server` 历史版本 v0.2.4（当时 18 项工具补全 `ToolAnnotations`；当前为 22 项），在中英文接入桩的守卫条目、入站流程（查单/读单/回执/退回/自检）与出站流程（建单/恢复续办）全面引入“已挂载 `reasonweave` MCP 时一律优先调用 MCP 并显式传入 `cwd` 与 `session_id`”，将 CLI 收敛为无 MCP 兜底及宿主后台长监听（`baton forward <id> --wait`）。
> **v2.49.0 变更（2026-12-01 · 接入桩增补 MCP Dual-Bridge 协同指引 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：配合 `units/mcp-server v0.2.3` 内部 Bridge 全参数补齐，在 `STUB_BODY_ZH` / `STUB_BODY_EN` 增加轻量级 MCP 双桥路由条目：已挂载 `reasonweave` MCP 时可调用 `baton_*` / `gate_*` / `evidence_*` / `backlog_*` 并显式透传 `cwd` 与 `session_id`，同时保留宿主后台任务执行 `baton forward <id> --wait` 保障长时间阻塞唤醒。
> **v2.48.0 变更（2026-12-01 · 出站交接卡片重构为去方括号流向极简风格 · 方案 A 无缩进 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——人类操作员反馈原 `[Initiator] [impl]` / `[Ticket ID] [uuid]` 等双重方括号与三处拆散的角色行视觉杂乱：①**Option A 无缩进交接卡片**：`cmdPrompt` 仓内与跨仓卡片统一重构为首行流向宣言 `@<to_lane> Please take handoff (<from_lane> -> <to_lane>):` + 无缩进纯净键值行 `Topic:` / `Ticket:` / `File:` / （按需）`Guard:` / `Action:`，直接提供可执行的冷启动命令 `baton lane <to_lane> && baton show <id>`；②**防反向卡片清洗对称适配**：抽取 `stripReverseOutboundPrompt` 统一覆盖新旧两代出站提示词卡片识别与清洗；③**全载体接入桩与文档同步升级至 v2.48.0**。
> **v2.47.0 变更（2026-12-01 · 工单 ID 原生拼接轮次 `-R1 .. -RN`、原地演进防断链、出站卡片纯化移除独立 `[Task Round]` 行 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——人类操作员反馈希望将轮次直接拼接到工单 ID 尾部（形如 `d33d8c72-b6da-4bdc-9416-430213b59c60-R7`，默认从 `-R1` 起步），使文件与提示词卡片一眼辨识当前所处轮次，消除独立 `[Task Round]` 行的视觉冗余：①**工单 ID 原生拼接 `-R1` 与原地演进**：`baton new` 默认统一生成 `<base_id>-R1`（包含 session/timestamp/legacy 全格式）；`baton reject` 递增轮次及 `forward --round <N>` 时通过 `evolveTicketRoundId` 原地原子重命名工单文件、回执文件、`.watch` 注册表及 `.sessions` 粘性锁至 `<base_id>-R<N>`；②**防断链智能解析与会话亲和兼容**：`resolveTicketId` 自动支持以裸基础 ID 或历史 `-R1` 反向解析当前最新演进轮次；`assertTicketAffinity` 与 `bindSessionTicket` 基于 `stripRoundSuffix` 实施同源家族粘性锁定；`cmdWait` 在轮询循环中感知文件演进后无缝迁移追踪句柄，彻底消除改名断链；③**出站提示词卡片纯化**：移除独立的 `[Task Round] Round X` 行，将轮次统一合并入 `[Ticket ID] [<id>-R<round>]`；④**修订最高宪法 T5 与全载体刷新**：同步修订 `constitution.md` T5 条款及全载体接入桩至 `v2.47.0`。
> **v2.46.0 变更（2026-12-01 · 可配置审查角色权能 `reviewer_lanes` · 解除 `from: impl -> to: arch` NO-GO 死锁 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——消费仓反馈当工单流向为 `from_lane: impl` $\to$ `to_lane: arch` 且架构复核给出 `NO-GO` 时，`cmdDeliver` 硬拒交付 `NO-GO` 且 `cmdReject` 与 `ROLE_ACTION_MATRIX` 因硬编码仅允许 `to_lane === 'audit'` 驳回，导致 `arch` 无法退回也无法唤醒发起方监听（Deadlock）。①**可配置审查角色列表（`reviewer_lanes`）**：支持在 `.handoff-hub.json` 配置 `reviewer_lanes` 或环境变量 `BATON_REVIEWER_LANES`（默认 `['audit', 'arch', 'sec', 'redteam', 'reviewer']`）；当接收方属于审查角色且非发起方时，合法赋予 `reject` 驳回权，同时严防越权——依然物理锁死禁止执行 `accept` / `close` / `forward` / `reopen`；②**全链路对称适配（Status / Show Banner / Wait）**：`handoff-status.mjs` 与 `cmdShow` 权能横幅基于工单上下文动态识别审查角色，准确分流「我方已驳回退回」与「收到驳回待整改」；③**Non-Audit 审查单豁免 `audit.token`**：密码学防伪挑战仍专属 `to_lane === 'audit'`，确保发往 `arch` 的常规评审工单平滑无阻；④**回归单测与载体刷新**：在 `tests/role-action-affinity.test.mjs` 新增授权审查方驳回闭环与自审闭环拦截回归用例，全载体接入桩同步升级至 v2.46.0。
> **v2.45.0 变更（2026-11-30 · 出站提示词统一英文化与角色规范、回执状态流转硬门禁、发起方强制监听纪律 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——用户反馈与 Agent 实战规范加固：①**转递提示词卡片与角色统一英文化（Baton Pass Prompt & Standard English Lane Roles）**：出站卡片标题统一为 `## Baton Pass Prompt`，无论中英文输出环境均保持一致，消除跨多客户端提示词识别歧义；提示词正文中的角色声明统一采用标准英文 lane/target（如 `请 [audit] 接单：`、`[发起角色] [impl]`），与 CLI 命令 `--as <lane>` 参数 100% 对齐，杜绝自然语言角色名称转换歧义；②**回执状态流转硬门禁（State Transition Invariant in cmdCheck）**：在 `cmdCheckIntra` 与 `cmdCheckCross` 中增加硬门禁拦截：检测到回执 Markdown 文件已存在且包含实质结论/修改，但工单状态仍停留在 `draft` 或 `forwarded` 时，硬阻断报错 `[状态流转违例]`；严禁回执方仅手动编写或修改 Markdown 文件而不翻状态，强制必须调用 CLI（`baton receipt <id> --deliver` 或 `baton deliver <id>`）推进工单状态；③**发起方强制后台监听纪律（Mandatory Listener Invariant for Initiators）**：在接入桩与 `RESPONSE-TEMPLATE.md` 中强化发起方约束：派发工单后必须立即开启后台监听探针（`baton forward <id> --wait` 或 `baton wait <id> --all`），严禁派发后漏开监听导致协作链路断裂；④**规约与载体全面对齐（Contract & Stub Synchronization）**：更新 `RESPONSE-TEMPLATE.md`、`STUB_BODY_ZH`、`STUB_BODY_EN`，全载体接入桩同步升级至 v2.45.0。
> **v2.44.0 变更（2026-11-30 · 声明式 Role-Action 权能矩阵、会话-工单互斥粘性锁、动态角色权能锚定 Banner 与跨平台韧性增强 · 闭环 ADR-0019 & Backlog #17 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——深入调研业界成熟开源项目（MetaGPT Role-Action 白名单与动作截断、LangGraph thread_id 上下文隔离、ai-agent-handoff 单向因果协议与跨平台文件锁退避机制），对 Baton 进行架构级加固：①**声明式法定权能矩阵（ROLE_ACTION_MATRIX · 借鉴 MetaGPT set_actions）**：将角色可用动作以声明式顶层常数严格封口（Initiator / Executor / Audit）；执行动作前强制由 `assertRoleCommandAllowed` 进行拦截，彻底杜绝大模型在长上下文中通过思维链“说服自己”越权关单；②**会话-工单互斥粘性锁（Anti-Cross-Ticket Contamination · 借鉴 LangGraph thread_id）**：接单 Agent 在当前会话上下文内只能处理同一份工单（一单到底）；会话一旦锁定工单（`bound_ticket`），严禁跨工单提交写操作（`receipt` / `deliver` / `reject`），直接抛出 `CROSS_TICKET_CONTAMINATION_BLOCKED` 拦截；支持多轮次流转（Round 1..N）单调递增继承；验收闭环后自动解绑；紧急运维提供 `--force-ticket` 逃生通道；③**动态角色权能横幅输出（Context Re-anchoring · 借鉴 MetaGPT Prefix / RoleFix）**：在 `lane`、`status`、`show` 等常用查询命令中自动注入角色权能锚定 Banner（`[Baton 角色锚定]`），明确标出当前身份的法定可用动作与物理禁止动作，持续重锚大模型注意力；④**跨平台与 Windows 文件锁指数退避自愈**：引入 `safeReadFileWithRetry` 与 `writeAtomic` 指数退避重试（3 次，50ms / 100ms / 200ms），彻底解决 Windows NTFS 下因杀毒软件或编辑器排他锁导致的 `EBUSY` / `EPERM` 崩溃；统一文件路径归一化 `normalizeFsPath` 与工单 ID 大小写不敏感解析 `resolveTicketId`；⑤**全量单测与文档同步**：新增独立测试套件 `units/handoffs/tests/role-action-affinity.test.mjs` 6 大测试用例 100% 通过；全载体接入桩同步升级至 v2.44.0。
> **v2.42.0 变更（2026-11-28 · 宿主后台任务契约与自主续办协议 · 严禁将普通 shell `session_id` 当作自动唤醒保证 · 明确降级协议与会话恢复自动续办纪律 · 修复发起方 delivered 看板不可见缺陷 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——工单 `01a21f4f-3960-7bb3-ade7-4f02cedbf4ac`（Round 2）现场事故复盘。发起方运行 `baton forward <id> --wait` 后，普通 shell 工具（`exec_command`）返回可轮询的 `session_id`；Agent 误将普通终端 `session_id` 当成宿主会自动唤起 LLM 的保证，向人类作出虚假承诺后进入休眠；实现方交付后监听进程正常 Exit 0 退出，但普通 shell 宿主无底层任务完成事件通知，发起方未能自动续办，最终需要人类手动提醒。全链路实施彻底根治：①**宿主能力分级矩阵与动态感知（Tier-1 反应式自主唤醒 vs Tier-2 普通 Shell 会话）**：核心引擎引入 `getHostCapability()`，自动感知运行时特征：明确区分 Google Antigravity（Tier-1 反应式事件驱动，底层任务退出时由宿主事件循环自动注入系统通知恢复会话）与 CodeBuddy / WorkBuddy / Claude Code / Cursor / Windsurf / Codex / 裸终端（Tier-2 普通 Shell 会话，无任务退出自动触发 Agent 决策轮次能力）；`cmdWait` 启动时直接打印宿主能力感知 Banner，并在进程退出时对 Tier-2 宿主输出续办指引；②**反假保证硬约束（Anti-False-Wakeup Guard）**：在 Agent 接入规范、接入桩及 `AGENT-GUIDE.md` 明确立项铁律：**严禁将普通 `exec_command` 返回的 `session_id` 当作自动唤醒保证**；只有在确认宿主具备真正的后台任务完成事件唤起能力（如 Antigravity `run_command` 的 `WaitMsBeforeAsync: 500`）时，才可宣称监听已自动接管；③**非反应式宿主降级协议（"只监听、不自动续办"）**：若处于 Tier-2 宿主环境，发起方 Agent 在转递挂起后台监听后，回复人类时必须明确包含降级说明，说明后台进程正常监听保底，但因宿主无唤醒机制，交付后人类只需发送任意消息/按回车唤起本会话即可触发自动续办；④**会话恢复自动续办纪律（Session Resume Discipline · 强制）**：无论会话是被 Tier-1 反应式事件唤醒还是被 Tier-2 人工输入唤醒，**首要动作必须是运行 `baton status --current`（或 `baton status --as <本方 lane> --current`）**；识别到工单处于 `delivered` 状态后，**严禁向人类询问“对方交付了什么”或索要回执**；必须直接自动进入 `baton show <id>` $\to$ **独立实测验收判据** $\to$ `baton close <id>` / `baton reject <id>`；⑤**修复 `handoff-status.mjs` 中 `laneMatch` 漏判发起方 `delivered` 待办缺陷**：修复此前 `laneMatch` 仅匹配 `to_lane === FOR`，导致发起方 (`from_lane === FOR`) 在工单处于 `delivered` 时被看板误判为“没有待处理交接”的重大盲区；结构化拆分 `delivToMe`（待我方实测验收，属于发起方行动项）与 `delivByMe`（我方已交付等对方验收，属于执行方信息项）；`nextStepFor` 与 `nextStep` 为 `delivered` 工单输出直达、可执行的验收命令；`JSON_V2` 准确纳入 pending；⑥**全套单测与事实源同步对齐**：新增用例 43 覆盖宿主能力分级、降级协议与 delivered 会话自动续办端到端仿真；全载体接入桩同步升级至 v2.42.0。
> **v2.41.0 变更（2026-11-24 · 跨客户端交接角色锚定与状态机归属确定性 · 闭环 ADR-0016 · 解决建单 from_lane 为空与上游角色倒错 · 出站提示词显式双向角色锚定 · 唤醒指引分流 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——用户反馈在跨 AI 客户端（Antigravity, WorkBuddy, Cursor, Claude Code）多窗口协作时，存在严重角色漂移；排查发现建单默认 `from_lane: ''` 导致看板失效、`handoff-status` 保底判定将 `rejected_by` 错当发起方造成上游角色倒错、以及 `deliver`/`wait` 输出混淆诱导接收方越权闭环。落实 ADR-0016 实施全链路根治：①**发起方身份权威自推导与建单防空闭环（SSOT Initiator Auto-Bind）**：`cmdNewIntra` 引入权威推导链 `--from/--as > HANDOFF_LANE > getSessionLane() > default_initiator_lane (impl)`；建单时若当前会话未绑定身份锁，原子固化 `setSessionLane(fromLane)`，强制保障 `from_lane` 非空，彻底根除工单 `from_lane: ''` 导致的看板待办丢失、`lane=` 空白回显与 `baton accept` 越界自审拦截；②**出站提示词显式双向角色锚定（Bidirectional Role Pinning）**：出站交接卡片增加 `[发起角色] [<发起角色>]` 与 `[接单指令] baton lane <to_lane>`，接收端 LLM 读取卡片瞬间自动确立本方角色与对端角色，并在接单时获得确定性身份锁定引导；③**状态机与驳回全链路角色纠偏（Deterministic State & SSOT）**：修复 `handoff-status.mjs` 保底倒错，严禁无脑将缺失流水的驳回者归为 `from_lane`，审计单必反推为 `to_lane`（`audit`）；修复 `cmdReject` 回执生成，动态写入真实驳回方 `cur` 与被驳回方 `targetLane`，消除硬编码“审计方驳回实现方”的倒错；④**CLI 执行态上下文分流与交付零误导（Next-Step Context Routing）**：彻底解耦 `printReceiptDeliveryLine` 与 `printWaitWakeupSummary`：接收方执行 `baton deliver` 时，严格封杀面向发起方的 `baton close` 诱导词，切断 Agent 盲从闭环根源；发起方唤醒时根据 `to_lane === 'audit'` 区分双盲审计闭环与普通代码验收指引；⑤**接入桩与规约全量同步升级至 v2.41.0**。
> **v2.40.0 变更（2026-11-24 · 自主双盲审计分诊协议 · 动态维度裁剪与防多单堆叠 · 跨技术栈硬门禁自适应 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——用户反馈在发起多维度双盲审计时，不同消费仓（Android/Kotlin, Rust, Python, Go, TypeScript）需求与语言栈各异，用户难以每次繁琐输入多维检查要求；且 Agent 经常误解意图，将 ABCD 4 份工单粗暴堆叠进同一个提示词代码块，造成接收方认领混乱与格式坍缩。本版本确立「自主双盲审计分诊协议」与极简口令交互机制：①**自主双盲审计分诊协议（Autonomous Double-Blind Triage Protocol）**：确立极简触发词 `“发起双盲审计”`，Agent 接收后自动执行 4 步认知分诊（环境与构建体系感知 $\to$ Diff 爆炸半径分析 $\to$ 2~4 维正交判据动态裁剪 $\to$ 工单数量裁决），彻底杜绝把维度设计与拆单决策推给人类；②**工单形态黄金法则（一单多维矩阵 vs 物理分流）**：95% 场景默认采用「一单多维矩阵工单」，保持会话 ID 与工单 ID 单一事实源，末尾仅输出单张标准卡片，杜绝 ABCD 堆砌；仅在 5% 涉及物理角色隔离（如黑盒红队 vs 架构方）时才切分子工单，且强制使用清晰隔离的多卡片结构；③**全链路物理双盲与自动监听整合**：单工单原子执行 `baton forward <id> --blind --wait`，强制触发思维链/自辩物理脱敏（`--blind`）与后台秒级唤醒探针（`--wait`）；④**规约与载体全量同步升级至 v2.40.0**。
> **v2.39.0 变更（2026-11-23 · 避免交接角色漂移 · 纯化入站单行裁决提示词 · 去除冗余标题与代码块 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——用户反馈在 WorkBuddy 等客户端作为接收方/审计方提交回执或驳回时，经常被 CLI 输出诱导自创“可复制的裁决提示词（如需手动补发）：”及代码块，或在角色流转中产生顺从性角色漂移。在全自动事件总线唤醒架构下，彻底消除手动转递与格式冗余：①**全链路避免角色漂移（Anti-Role-Drift Dynamic Role Resolution）**：`cmdReject` 全面引入动态自然工程师角色解析（`resolveLaneRole`）：由当前驳回者真实身份（`cur`）与目标接收方（`from_lane` 或 `to_lane`）动态拼装裁决行，彻底杜绝非 audit 角色或非 impl 目标场景下写死“审计完成”与“工单已退回实现方”；②**纯化入站回执与裁决收尾（Pure Inbound Single-Line Verdict Prompt）**：`cmdReject` 与 `printReceiptDeliveryLine` 彻底移除 `📋 可复制裁决提示词` 与 `📋 可复制交付提示词` 标题及 ` ```text ` 代码块包裹；CLI 改为打印纯净的状态收尾指引（`ℹ️ 裁决收尾 / 交付收尾（接收方回复末尾仅单行纯文本，无需标题与代码块）`），从源头上杜绝 LLM 模仿与脑补；③**清理单一事实源模板（`RESPONSE-TEMPLATE.md`）**：彻底删除模板末尾旧版的 `## 转递提示词 (Baton Pass Prompt)`，对齐仓内自动唤醒无需转递节的既定契约，消除双份冲突；④**接入桩（`STUB_BODY_ZH` / `STUB_BODY_EN`）严格定义单行且严禁角色切换**：接入桩第 5 条明确注明：接收方必须严格保持本方执行/审计角色，严禁角色漂移；末尾仅输出单行纯文本，无需标题，无需代码块；⑤**版本与载体同步刷新至 v2.39.0**。
> **v2.36.0 变更（2026-11-17 · 全局会话 ID 与工单 ID 合一 · 根除双 ID 分裂混淆 · 严禁跨会话处理工单硬门禁 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——用户指出工单目前存在两个 ID（物理工单 ID 形如 `TAPPY-20261117-0807`，关联会话 ID 形如 `4e34646a-74c7-4f1e-b56f-81f49698e9d0`），下游消费方与 Agent 极易产生理解与操作混淆。用户明确指示：全局只保留会话 ID，工单 ID 必须为会话 ID，且严禁跨会话处理工单。①**工单 ID 统一为会话 ID（Unified Conversation ID as Ticket ID）**：核心统一——AI 会话环境下新建仓内工单，直接使用活跃会话 ID（`conversation_id`）作为工单物理 ID 与文件名（`.handoffs/handoffs/<conversation_id>.md`，回执为 `.handoffs/receipts/<conversation_id>-resp.md`）；同一会话若存在多工单，自动追加 `-01`、`-02` 序号保持全局唯一；提示词卡片与 CLI 输出中，`[工单编号]` 与 `[工单路径]` 严格 100% 对应会话 ID 文件名，彻底消灭双 ID 分裂；②**跨会话处理物理硬门禁（Anti-Cross-Session Hard Gate）**：严禁跨会话处理/推进/闭环外部工单——发起方推进（`forward`）、闭环（`accept`/`close`）、重开（`reopen`）严格校验会话亲和性，仅限原发起会话执行；异源会话强行操作将被 `CROSS_SESSION_MUTATION_BLOCKED` 拦截（退出码 1）；终端人工维护可通过 `--force-session` 或 `BATON_FORCE_SESSION=1` 显式豁免；③**全生命周期生态兼容（100% Backward Compatibility）**：`INTRA_ID_RE` 与 `INTRA_RESP_RE` 正则升级支持 UUID/会话 ID 格式及历史时间戳格式；`resolveTicketId` 持续支持历史工单反查与无感兼容；④**接入桩与全套单测升级至 v2.36.0**。
> 注：v2.1.2+ 双会话模型已废止此语义——工单基础 ID 仅关联发起方 origin_session，接收方须用自身会话 ID。
> **v2.35.2 变更（2026-11-17 · 入站回执/裁决提示词极简化 · 消除接收方出站卡片倒错 · 出站发起方专属 Round 轮次统筹 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——用户反馈在发起方 A 与接收方/审计方 B 协同过程中，B 在提交回执或裁决驳回时，CLI 打印与 Agent 生成的提示词格式与发起方出站交接卡片（`请 [实现方] 接单... [任务主题] ... [工单编号] ...`）完全一致，导致多窗口协作中主客颠倒混淆；且接收方不应扮演发起方统筹交接卡片。①**入站回执与裁决提示词极简化（Inbound Concise Verdict Prompt）**：接收方（B）在执行 `baton reject` 或终态 `deliver` 时，不再输出多行出站交接卡片，纯化为单行极简裁决提示词：驳回输出 `审计完成，裁决 NO-GO（工单已退回实现方进入 Round <N>）`；通过输出 `审计完成，裁决 GO`（普通开发交付输出 `交付完成，回执已就绪`）；②**出站发起方专属 Round 轮次统筹（Outbound Round SSOT）**：明确职责划界——多行结构化交接卡片与后续整改 Round 轮次推进专属发起方（A）在重新转递出站时唯一统筹与呈现；`baton forward` 新增支持 `--round <N>` 显式微调覆盖；③**门禁与体检兼容（check & LINE_RE）**：`LINE_RE` 扩展支持单行裁决语法，`baton check` 自动放行；接入桩入站工作流规范同步确立；④**接入桩与全套单测升级至 v2.35.2**。
> **v2.35.1 补丁（2026-11-17 · 跨会话监听多实例安全共存与孤儿精准抑制 · 根除跨窗口监听自动关闭缺陷 · 会话亲和性监听注册表）**：动因——用户反馈在窗口 A（会话 A）开启工单监听后，随后在窗口 B（会话 B）也开启同一工单或协同监听时，窗口 A 的监听进程会被窗口 B 自动杀掉关闭。根因：v2.29.2 引入的孤儿守护抑制机制缺乏会话归属感知，以单一 PID 覆盖并在启动时无脑向旧活跃进程发送 `SIGTERM`，误将外部合法窗口当做旧孤儿强杀。①**会话亲和性监听注册表（Session-Aware Multi-Instance Registry）**：`.watch/<id>.json` 全面扩展 `session_id`、`conversation_id` 及 `watchers: [...]` 多实例列表；各窗口按独立会话标识注册；`cmdWait` 启动时打印当前会话亲和 ID 及跨会话监听提示；②**孤儿守护抑制范围严格收敛（Safe Intra-Session Cleanup Only）**：仅当检测到同一会话（同一 `session_id` / `conversation_id`）内重新开启监听时，才认定为本窗口历史残留旧孤儿执行接管并发送 `SIGTERM`，防止自身发热；跨会话/跨窗口监听绝对严禁强杀，保留存活进程并加入多端协同监听，基于本地文件系统事件总线（`fs.watch`）安全共存并广播唤醒；③**多实例安全退出与注册表维护（Graceful Multi-Watcher Cleanup）**：任一监听窗口唤醒或退出时，仅从 `watchers` 中剔除自身 PID；若外部会话窗口仍在存活监听，更新注册表指针并保持文件完好；仅当所有窗口全部退出后才注销 `.watch/<id>.json`；④**全套体检适配与回归单测（Test 34）**：`reportUnwatchedPending`、`getActiveUnwatchedDebt` 与 `handoff-status` 全面适配 `watchers` 多实例存活检测；新增单测 34 覆盖真实子进程多会话共存防杀与同会话孤儿接管。
> **v2.35.0 变更（2026-11-16 · 新版工单 ID 引擎 `<PROJECT>-YYYYMMDD-HHMM` · 一单到底禁止轮次变单 · 任务主题母题恒定 · 会话亲和性机制 Session Affinity 防多窗口串扰 · 提示词工单编号收敛为 conversation_id · 驳回理由落盘工单消除提示词噪音 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——用户反馈存量工单 ID（如 `audit-20261115-06-task`）以 lane/target 开头导致下游角色倒错、且同日序号重置容易撞车视觉混淆；多轮流转中任务主题频遭 Agent 误打补丁导致主题漂移；多会话/多窗口并发下因工单缺少会话归属标记，泛化指令易导致 Agent 贪婪匹配外部会话待办造成严重串扰。①**新版工单 ID 引擎（Timestamp Project Identifier）**：默认生成 `<PROJECT>-YYYYMMDD-HHMM` 格式 ID（若并发冲突自动追加 `-01` 等序列号），中立无角色偏见、抗撞车；跨仓与仓内正则全面扩展兼容存量历史工单；支持通过 `--legacy-id` / `BATON_LEGACY_ID=1` / `id_format: "legacy"` 回退老格式；②**一单到底（Single Ticket Lifecycle）**：工单 ID 定下后全程唯一恒定，所有轮次（Round 1..N）与驳回整改均在原单原位流转，严禁新建单或变异 ID；③**任务主题母题恒定（Task Topic Invariance）**：核心实现 `sanitizeTaskTopic`：在出站提示词生成（`cmdPrompt`）与驳回整改提示词（`cmdReject`）层强力清洗剥离任何轮次噪音（如 `· Round 2`、`[Round 2]`、`修复xxx` 补丁等），保持 `[任务主题]` 在全生命周期中 100% 恒定；④**会话亲和性机制（Session Affinity · RFC 四支柱）**：工单 Frontmatter 强制扩展 `conversation_id` 固化发起会话；转递提示词中 `[工单编号]` 统一展示为 `[<conversation_id>]` 消除冗余独立行；`baton status` 视图书写 `[本对话]` 与 `[外部对话: <id前8位>]` 亲和性标记并新增 `--current` / `--mine` 会话过滤；接入桩 Core Guards 增加「会话亲和性守卫」，严禁 Agent 越界抢单；⑤**驳回整改纯化与理由落盘（SSOT）**：驳回提示词卡片彻底剥离 `[驳回角色]` 与 `[驳回理由]`，纯化为标准接单卡片；驳回理由通过 `insertRejectionEntry` 精准写入工单 `handoffs/<id>.md` 的 `## 驳回记录` 小节及回执，实现单一事实源（SSOT）；⑥**智能工单 ID 解析器（resolveTicketId）**：所有 CLI 子命令全面支持以 `conversation_id` 作为入参，双向智能反查；⑦**宪法入规与接入桩升级**：最高工程宪法追加 `T5 — 工单全生命周期单一定位与主题恒定` 与 `T6 — 会话亲和性与上下文隔离防串扰`；接入桩全面升级至 `v2.35.0`，指纹重新签发。
> **v2.34.0 变更（2026-11-15 · 单工单严禁使用 --async 逃逸监听硬门禁 · 派发前置门禁防御 · 未监听借据系统 Unwatched Debt Guard · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——用户反馈本地 Agent 在 `forward` 派发时，常出于对长时间同步挂住的恐惧而下意识使用 `--async` 改状态却严重漏掉挂起后台监听（漏掉 `baton wait`，导致工单沦为无人唤醒的死局与违规道歉）。①**单工单严禁使用 `--async` 逃逸监听（Single-Ticket Fail-Closed Gate）**：在 Agent 托管环境下，派发 1 份工单时严禁使用 `--async` 将操作拆分为「先 --async 后 wait」，物理拦截退出 1；标准动作确立为原子一步到位：直接作为宿主后台任务（如 `WaitMsBeforeAsync: 500`）运行 `baton forward <id> --wait`（秒级打印提示词 + 自动挂起后台监听 + 回执到达秒级唤醒）；②**前置门禁防御（Pre-mutation Gate Validation）**：`cmdForward` 在执行任何文件写入或翻转 `forwarded` 状态前先行校验监听方式，杜绝“门禁报错但文件状态已被脏写”的非原子缺陷；③**未监听借据硬约束（Unwatched Debt Guard）**：多单并发派发（`ids.length > 1`）合法放行 `--async`，但原子记入未监听借据（`unwatched_debt.json`）；若未挂起监听平账即尝试后续转递，实施借据拦截；`cmdWait` 启动时自动核销平账；④**体检与一键平账指令**：`reportUnwatchedPending` 输出可直接复制的一键后台监听平账指令 `baton wait <ids> --all`，支持 `BATON_STRICT_WATCH=1` 严格门禁；⑤**接入桩与指纹同步升级至 v2.34.0**。
> **v2.33.0 变更（2026-11-15 · 提示词人机协作卡片化重构 · 身份警示入宪解耦 · 独立 Round 标题行 · 发起方自动身份锁与 Agent 无监听裸转递硬拦截 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——人类操作员反馈提示词结构过度充斥机器术语、括号混乱、长路径打断认知心流；且多 Agent 协作时存在未锁冷启动夺舍隐患与 Agent 托管环境下跳过监听问题。①**出站提示词结构化卡片重构（Human-Centric Structured Card）**：确立人类自然认知黄金顺序：`谁接单 → 任务主题 → 轮次（若有）→ 工单ID → 长路径`；废黜全角粗黑方头括号 `【】`，全面换用清爽中括号 `[ ]`；任务轮次（`round > 1`）提取为独立标题行：`[任务轮次] Round <round>（第 <round> 轮复审）`；剥离所有内部机械术语（`to_lane=audit`、`audit_nonce` 等），纯化业务主题；②**身份警示与反角色漂移入宪（Constitution Principle T4）**：将「禁止角色漂移与越权代办」写入最高工程宪法（`constitution.md` T4）与接入桩核心守卫，不再在日常交接便签中堆砌口号式警示；③**身份锁定冷启动加固（Cold-Start Anti-Impersonation）**：`baton new` 与 `baton forward` 在当前会话未绑定时，自动将会话锁定为发起方角色（`from_lane`），防止冷启动 Agent 误读外来提示词后被“夺舍”变身；④**Agent 托管环境无监听裸转递硬拦截（Fail-Closed Listener Gate）**：`cmdForward` 在 Agent 环境下检测到未带 `--wait`、未带 `--async` 且未显式指定 `--no-wait` 时，由弱 Warning 升级为物理拦截（Exit 1），彻底杜绝工单沦为无监听孤儿；⑤**接入桩与指纹同步升级至 v2.33.0**。
> **v2.32.0 变更（2026-11-15 · ADR-0010 落地 · 防跨角色伪装漂移 · 会话环境身份锁 · 同工作区审计私钥凭据与签章防伪 · 出站提示词防注入三段式 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——下游专项双盲红队审计（`audit-20261115-01-task`）在同工作区多 Agent 场景发生严重角色漂移与自我闭环事故（实现方误读提示词后通过 `--as audit` 代办交付，击穿「禁止自我闭环」铁律）。①**环境与会话身份锁（Fail-Closed Environment & Session Lane Binding）**：强环境绑定门禁（`HANDOFF_LANE=<lane>` 环境变量强锁定，违者拦截 `CROSS_LANE_IMPERSONATION_BLOCKED`）；本地会话身份锁 `baton lane [<lane>|--clear]`；利益冲突硬门禁（发起方会话严禁伪装为目标方交付，目标方会话严禁伪装发起方闭环）；②**密码学审计私钥凭据与 HMAC-SHA256 签章（Cryptographic Audit Token & Signature）**：专用审计私钥凭据 `.handoffs/.secrets/audit.token`（0600 权限），仅限核实为 `audit` 角色进程访问；交付强制核验 HMAC-SHA256 签章（`audit_sig`），`--auto-nonce` 仅授权 `audit` 角色调用；③**出站提示词防注入三段式（Three-Section Prompt Protection）**：骨架标题由 `# <TITLE> (lane: <LANE>)` 修正为 `# <TITLE> (to_lane: <LANE>)`；出站提示词首行固定注入显式主谓宾身份声明（`【身份警示：你是接收方 <目标角色>，请勿切换角色】`）；④**接入桩同步升级至 v2.32.0**。
> **v2.31.1 补丁（2026-11-15 · 彻底根治工单轮次 Round 虚增与 Audit Nonce 幂等性击穿缺陷 · cmdForward 幂等性自愈）**：动因——下游专项双盲审计（`audit-20261115-01-task`）实操反馈：工单实际处于第 6 次驳回（第 7 轮复审），但技术字段却膨胀至 Round 14，且交接提示词中的 Nonce 与实际权威 Nonce 产生脱节错位。①**生命周期计步单一事实源（SSOT for Round Increments）**：明确整改轮次计数以 `cmdReject` 为唯一合法递增点（驳回即开启下一轮复审）；`cmdForward` 仅负责翻转状态为 `forwarded` 并清除驳回现场标记，严禁再次对 `round` 二次加 1，彻底消灭「驳回-修复」循环中一轮技术计两步的双重自增缺陷；②**闭环清空驳回现场时间戳与幂等性保障（Idempotent Forward & Clean Rejection Fields）**：修复 `cmdForward` 中仅清空 `rejected_by` 却遗漏清空 `rejected_at` 的严重漏洞。成功转递时原子清空 `rejected_by: ''` 与 `rejected_at: ''`，杜绝连续带参调用（如补跑 `--blind` / `--wait`）时重复命中驳回判断引发死循环与虚增；③**Audit Nonce 确定性生命周期绑定（Deterministic Nonce Retention）**：`cmdForward` 不再无故轮转生成覆盖 Nonce，整轮复审生命周期内保持 `cmdReject` 签发的确定性有效令牌，消灭交接提示词与工单元数据 Nonce 的认证脱节；④**接入桩同步升级至 v2.31.1**。
> **v2.31.0 演进（2026-11-15 · WorkBuddy 红队双盲实战建议落地 · 结论硬锚点校验 · 128-bit 强随机 Audit Nonce · 多发起方身份歧义防御 · 看板聚焦计数口径优化 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——WorkBuddy 窗口实施独立红队双盲渗透测试后，移交的关于结论硬锚点防御、Nonce 熵值提升与身份推导鲁棒性的前瞻演进建议。①**结论锚节强制性（Hard Verdict Anchor & Valid Conclusion）**：`receiptBodyProblems` 与 `cmdDeliver` 升级为硬锚点校验，必须包含 `## 结论 (Verdict)` 锚节并声明有效结论行（`- **结论**：...` 或明确判据），彻底杜绝通过“干脆不写结论节”绕过 NO-GO / REJECTED 校验的漏洞；`RESPONSE-TEMPLATE.md` 黄金法则确立其为不可缺省的硬锚点；②**Audit Nonce 提升至 128-bit 强随机（Cryptographic Task-Binding Nonce）**：`generateAuditNonce` 升级为 16 字节（32 位 hex，128-bit 随机熵值），作为密码学任务绑定与完整性令牌，严密杜绝离线碰撞或跨单复用；③**多发起方身份歧义防御（Multi-Lane Ambiguity Guard）**：`cmdAccept` 与 `cmdReject` 在推导执行身份时，若工单声明了多个发起方（如 `arch, sec`），主动报错拦截并提示使用 `--as <lane>` 显式声明，杜绝静默误用首个角色的歧义风险；④**看板聚焦计数口径优化（Status Active Counter Alignment）**：`baton status --active` 抬头明确区分活跃与折叠沉睡工单计数（如 `进行中 1 项活跃（已聚焦折叠 1 项沉睡 / 累计 2 项）`），使当前活跃待办一目了然；⑤**接入桩升级至 v2.31.0**。
> **v2.30.0 变更（2026-11-15 · 多模型多窗口 Baton 协同实战痛点彻底根治 · 并发异步转递解耦 `forward --async` 与批量聚合监听 · 唤醒提示词 `--as` 参数闭环与发起方智能身份缺省推导 · 显式 Round 轮次标定与 Nonce 轮转自愈 `--auto-nonce` · 红队审计判据三态标准入库 · 看板聚焦与历史陈旧工单折叠 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——Tappy 架构与落地工程团队在多窗口（主控 arch + 双独立 audit 窗口）历经 3 轮红蓝对抗实战反馈的核心摩擦与断点。①**并发异步转递与批量派发解耦（Concurrent Dispatch & Batch Forward）**：为 `baton forward` 引入 `--async` / `--detach` 选项，并发派发多工单时消除阻断性黄色告警，输出聚合监听建议；原生支持批量转递 `baton forward <id1> <id2> ... [--wait]`，一条命令完成多工单派发并直接进入聚合监听；②**唤醒提示词闭环与智能身份推导（Auto-Inferred Identity）**：修复 `baton wait` 唤醒建议中漏传 `--as <from_lane>` 导致复制执行报错的缺陷；`baton close`（及 `baton reject`）在未显式传 `--as` 且无环境变量时，若工单发起方唯一，自动智能推导回退为 `from_lane`，彻底消除回声报错；③**Round 轮次显式标定与 `--auto-nonce` 自动绑定**：工单 frontmatter 显式维护 `round: 1, 2, 3...`，驳回重转或重签令牌时自增标定；Nonce 不匹配错误明确打印当前 Round 与有效令牌；`receipt` 与 `deliver` 支持 `--auto-nonce`，在仓内同工作区授权下自动获取并绑定最新有效 Nonce，消灭手动复制传递摩擦；④**红队审计用例三态规范契约化（Three-State Red-Team Verdict Standard）**：在 `RESPONSE-TEMPLATE.md` 与 `AGENT-GUIDE.md` 确立三态标准（`NO_DISPATCH` 事前硬阻断 / `NO_COMPLETE` 事后真值否决 / `COMPLETE` 阳性基线对照），杜绝将事后否决误断为漏报穿透；⑤**看板聚焦与历史陈旧工单折叠（Status Focus & History Folding）**：`baton status` 增加 `--active` 聚焦选项；对超过 7 天未更新的历史遗留工单压制持续空转告警，并在工单较多时自动折叠汇总，引导 `--all` 查看，保持高频对抗协同看板清爽；⑥**接入桩升级至 v2.30.0**。
> **v2.29.0 变更（2026-11-12 · Agent Baton 核心收敛与异构会话韧性根治 · ADR-0008 · Backlog-09 · 工单自描述身份 `--as <lane>` · 防伪门禁中间件解耦与无条件安全下车 · needs_change 双轨归一化 · 接入桩轻量化瘦身 80% 去恐吓化 · 运行时确定性自愈 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——针对近期 Handoff 状态机与门禁反复修补、在“同仓同对话多工单、同仓跨对话多工单、跨仓跨对话多工单（跨异构 AI 客户端）”中遭遇阻塞与认知失配的问题，落实 ADR-0008 核心架构重构。①**防伪门禁中间件解耦与交付拦截**：将 Audit Nonce 校验从 `cmdReceipt` 草稿登记阶段解耦至 `cmdDeliver` 终态交付闸门；审计受阻或中间草稿回执允许免 Nonce 登记（落盘标记受阻待办），`cmdDeliver` 实施 Fail-Closed 拦截；②**无条件安全下车通道（Unconditional Bailout）**：`assertStatusFresh` 针对 `reject` 与 `reopen` 操作豁免快照超时与未读状态拦截；放行发起方（`from_lane`）主动驳回已派发工单，打通阻断回退；③**工单自描述身份机制（`--as <lane>`）**：在 `receipt`、`deliver`、`accept`、`reject`、`reopen`、`status` 中全面支持 `--as <lane>` 参数，彻底解除单一进程/会话只能绑定全局单一 `HANDOFF_LANE` 环境变量的硬限制，完美支持同一会话并发处理多工单，并杜绝身份漂移与冒名越权；④**同跨仓数据模型归一化**：废除历史 `needs_iggle_change` 与 `needs_change` 双轨并存，全链路归一化对齐为 `needs_change`，`readFM` 与 `parseFM` 透明自动向下兼容；⑤**接入桩轻量韧性化瘦身**：将原 3,500 字符重度恐吓式桩精简至 ~700 字符，由“前置规则恐吓”转为“运行时精准拦截 + 报错提供 100% 可复制的一键自愈命令”，极大降低异构 LLM 上下文衰减与幻觉；⑥**全场景测试与自动化回归**：`tests/audit-receipt.test.mjs` 新增全套覆盖用例。
> **v2.28.0 变更（2026-11-12 · 审计 NO-GO 驳回状态机修复 · 消除 forwarded 静默跳过 · 消解执行方与审计方 accept/reject 规范冲突 · Audit Nonce 生命周期受控管理 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——下游消费方实测反馈：①`AGENT-GUIDE.md` 与接入桩声称“执行方不得 accept/reject”，导致独立审计方（`to_lane=audit`）在面临验收不通过或外部条件缺失时无法确定是否具备 reject 权限；②`cmdReject` 虽在身份门放行了 `to_lane=audit`，但遇到处于 `forwarded` 状态的工单时直接输出“已是 forwarded，跳过”，导致无法登记驳回记录、无法设置 `rejected_at` 与 `rejected_by`，无法退回工单；③工单缺少 `audit_nonce` 时 `baton show <id> --nonce` 与 `status` 静默输出为空并 exit 0，缺乏可恢复引导。①**规约冲突消解与职责划界**：明确“普通实现执行方（impl、design 等业务方）只写 receipt/deliver，不得 accept/reject”；独立审计方（`to_lane=audit`）作为裁决方，验收未通过或受阻时通过 `baton reject <ID> -n "<理由>" --by audit` 行使退回裁决权；②**状态机 forwarded 驳回修复**：允许审计方（`to_lane=audit`）在工单处于 `forwarded`（或 draft/received/delivered）时直接完成 NO-GO 驳回；原子维护 `needs_change: true`、`rejected_at`、`rejected_by: audit`、`reject_count`、回执驳回记录以及生成轮转新的 Audit Nonce；③**工单归属与状态机流向对账**：`handoff-status.mjs` 联动维护责任边界——审计方驳回后工单移入「我方已驳回退回（等待对方整改）」，移出审计方「待处理」列表；发起方（`from_lane`）将其列入「收到驳回待整改」，发起方完成整改后通过 `baton forward <id>` 清除 `rejected_by` 锁，重回审计方待办；④**Audit Nonce 生命周期受控管理**：新增 `baton nonce <id> [--reissue]` 子命令；`baton show <id> --nonce` 在缺令牌时返回明确错误与 exit 1，提供受控重签建议；`baton check <id> --fix` 支持自动补签缺失 Nonce；`status --for audit` 显式标明 Nonce 状态与补签指引；⑤**接入桩同步升级至 v2.28.0**。
> **v2.27.0 变更（2026-11-12 · 审计回执状态一致性与防抢跑交付加固 · INCOMPLETE/NO-GO 受阻分流与告警去噪 · 审计防伪挑战令牌 Audit Nonce 端到端可用性 · 单工单定向校验与 needs_change 自动修复 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——下游消费方（Tappy 仓内审计，工单 `audit-20261111-01-task`）反馈核心状态矛盾：工单被驳回重开后，审计方在真机缺席等受阻条件下提交了 INCOMPLETE / NO-GO 回执，但由于状态机将所有 received 统归为“草稿待交付”并报 10m 超时空转告警，诱导审计方伪造通过；同时 ticket 与 receipt 的 needs_change 发生分化（journal 记 false 但回执记 true）；此外，接入桩声称的 Audit Nonce 在引擎中未闭环落地，且全仓 check 因历史存量工单报错导致无法校验单个当前工单。①**needs_change 多源强一致性保证**：重构 `cmdReceipt`、`extractConclusion`、frontmatter 写入与 `state-journal.jsonl` 流水。修复了当回执使用列表项 `- **结论**：...` 时无法提取结论导致 needs_change 被误判为 false 的隐蔽 Bug；确保回执、工单、状态流水对 needs_change 与 verdict 逐字一致；②**未完成/受阻审计状态规范表达**：彻底消解“必须通过才写回执”与“received 状态误报空转”的矛盾。`status` 与 `status --for` 将 received 细分为 `recvBlocked`（审计未通过/受阻待处理）与 `recvReady`（待终态交付）；受阻或未通过工单明确提示严禁 deliver 并压制 10 分钟空转告警；`cmdDeliver` 增加硬卡口，结论为受阻/驳回或 `needs_change=true` 时硬拦截交付；③**审计方直接驳回与退回通道**：允许审计方（`to_lane=audit`）在外部条件缺失或验收未通过时直接调用 `baton reject <id> -n "<理由>" --by audit` 打回发起方整改并自动轮转 Nonce，免去虚假回执与伪交付；④**Audit Nonce 端到端闭环落地**：在 `cmdNewIntra`、`cmdForward`、`cmdReopen`、`cmdReject` 为 `to_lane=audit` 工单自动签发高熵防伪挑战令牌；在 `baton show <id>`（及 `baton show <id> --nonce`）与 `baton status --for audit` 安全展示给审计接收方；`cmdReceipt` 对 `to_lane=audit` 实施强制 Nonce 核验，严拒伪造或跨工单复用；⑤**单工单定向 check 与历史漂移自愈**：`baton check` 原生支持 `baton check <id>` 定向自检；全仓自检区分当前活跃工单与历史归档工单；新增 `baton check [id] --fix` 自动以回执为真相源修复 needs_change 漂移；⑥**回归测试集**：新增 `units/handoffs/tests/audit-receipt.test.mjs`，100% 覆盖上述状态流转、Nonce 拦截、受阻分流与漂移修复。
> **v2.26.0 变更（2026-11-11 · 工作区物理沙箱守卫与 Agent 身份锚定法则 · 严禁跨仓越权写操作与角色漂移 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——多仓协作场景下，上游基础库维护方（lab）在完成修复后，因指令误导下意识切换目录（`cd ../<外部仓>`）代行外部消费方业务实现角色，导致一人分饰多角、身份漂移与越权操作外部工单与代码。①**工作区物理沙箱守卫（Workspace Jail Guard）**：引入环境变量 `BATON_WORKSPACE_JAIL`（及 `BATON_ALLOWED_ROOT`）；当指定或声明工作区根时，所有核心写操作（`new`/`receipt`/`deliver`/`accept`/`reject`/`reopen`/`forward`）强制比对当前 `process.cwd()` 与工单目标 `ROOT` 是否在允许根内，越界直接 Exit 1 阻断；②**身份锚定与跨仓拒单法则（Identity Pinning & Rejection Law）**：在接入桩（`STUB_BODY_ZH`/`STUB_BODY_EN`）及 `AGENT-GUIDE.md` 注入强制守卫：Agent 会话严格绑定于宿主工作区，严禁跨仓越权改码；遇到外部仓库任务必须第一时间硬性拒单，并输出跨仓交接提示词引导人类在目标仓专属会话派发；③**接入桩与版本同步更新**：提升版本至 v2.26.0，更新接入桩指纹。
> **v2.25.0 变更（2026-11-11 · 状态机安全防御加固 · 驳回封印与空交付硬阻断 · 回执历史保护与防覆写 · 并发原子写入与文件锁 · 误闭环安全重开通道 · 状态视图驳回高亮与审计日志流水 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——下游消费方（Tappy 审计方，工单 `audit-20261111-01-task`）反馈并复现核心状态机严重缺陷：被驳回的工单可通过一次正文零修改的空交付洗白并被发起方闭环；`accept` 闭环零身份校验且不读回执 Verdict；`receipt -n` 全量抹除旧回执及历史驳回记录；并发 `accept`/`reject` 无锁竞争撕裂；全流程零审计流水日志。①**驳回封印（Anti-Empty-Delivery Seal）**：`reject` 自动计算被驳回回执纯净正文指纹 `rejected_receipt_hash` 并记录轮次；`deliver` 强校验正文是否有实质整改变动，禁止空交付；回执最新结论仍为 `REJECTED`/`NO-GO` 时硬拒交付；②**闭环强校验（Accept Authorization & Verdict Gate）**：`accept` 必须由发起方（`from_lane`）在声明 `HANDOFF_LANE` 的窗口执行，执行方自审自闭环一律硬阻断；回执结论包含 `REJECTED`/`NO-GO`、存在未闭合驳回记录或 `needs_change=true` 时硬拒闭环；③**回执历史保护与防覆写（Receipt History Protection）**：`writeReceiptFile` 检测到旧回执时自动生成 `.bak.md` 备份；自动提取并继承旧回执中的「## 驳回记录」，严禁静默抹除；保持 `needs_change` 直至显式解决；④**并发原子写入与文件锁（Atomic Writes & Ticket Lock）**：`writeFM` 全面改用原子写入（`write tmp + rename`）；核心状态跃迁操作引入工单级互斥文件锁 `withTicketLock`，杜绝并发竞争覆盖与状态撕裂；⑤**误闭环重开通道（baton reopen）**：新增 `baton reopen <id> -n "<理由>"`，允许发起方将误闭环工单安全打回 `forwarded`，清理闭环时间戳并留痕；⑥**全流程审计流水（State Journal）**：在 `.handoffs/logs/state-journal.jsonl` 结构化记录每次状态流转的时间戳、操作、Lane、PID、前后状态及摘要；⑦**状态视图驳回高亮（Visibility Upgrade）**：`status`、`status --for` 及 `show` 显式标明 `[⚠️ 已驳回退回 · 待整改]`，提取最新驳回理由，给出明确整改与二次交付指引；发起方 `--for` 模式补充「我方驳回中」分类；⑧**全局体检强化**：`check` 新增状态机语义不变量校验（闭环但结论未通过、时间戳倒挂、残留 `accepted_at` 等均硬退出 Exit 1）；对历史存量工单优雅豁免，避免噪音。
> **v2.24.0 变更（2026-11-11 · 对外话术去公文化与扁平化重构 · 严禁将自检三要素机械打为 Markdown 标题 · 收尾汇报重构为「我方状态 + 后续接手」两行自然短汇报 · 禁用浮夸邀功修辞 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——用户反馈收尾话术被 Agent 僵化执行，机械输出「对方是谁 / 对方要做什么 / 我这边是否还有待办」表单标题逐项填空，且充斥「100% 圆满完成」「经受极端变异考验」等浮夸邀功套话，导致信息严重倒错冗余、人类阅读体验极差。①**严禁机械打卡**：严禁把「对方是谁 / 对方要做什么 / 我这边是否还有待办」直接作为标题或加粗字段原样输出；②**扁平化结构（我方状态 + 后续接手）**：进度与收尾说明强制压至 3 句以内，直呈「①我方状态（完成项 + 我方是否还有待办）；②后续接手（接手方角色 + 动作 + 人类是否需干预）」两行自然人话；③**公文套话与邀功修辞硬拦截**：禁止「100% 圆满完成」「经受住考验」等宣传辞藻，讲事实、附单号；④**典型正反例写入契约**：将真实踩坑案例固化入 `### 对外话术：通俗与简洁（v2.24.0）` 节；⑤**接入桩同步升级**：更新 `STUB_BODY_ZH` 与 `STUB_BODY_EN` 接入桩话术守则。
> **v2.23.0 变更（2026-11-09 · 外部客户端与跨终端监听防跳过强化 · 严禁以「外部客户端等不到回执」为由跳过 wait · 提示词与回执显式携带 [<ID>] 防混淆 · CLI 运行时防呆与体检联动 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——①用户与 WorkBuddy/Cursor 跨终端交接时，Agent 产生典型合理化认知误区（“执行方是外部客户端，baton 的 wait 等不到它的回执，挂了也只是空耗 240 分钟”），擅自跳过后台监听导致自动化闭环断裂、工单沦为无监听孤儿；②同一会话内多工单并行流转时，缺乏工单 ID 的提示词极易引发人类与 Agent 的认知混乱与张冠李戴。①**文件系统总线认知硬化（Filesystem Bus Invariant）**：明确 Baton 底层依托本地文件系统内核事件（`fs.watch`），无论执行方是同窗口子 Agent、外部客户端（Cursor/WorkBuddy/Antigravity 等）、独立终端还是人工，一旦执行方 `deliver` 立即毫秒级触发平息唤醒；②**接入桩反借口硬门禁**：在早拦 Preflight 与出站最小序列中明文注入**严禁借口**条款，彻底封堵「执行方是外部客户端/等不到回执/会空耗超时」的偷懒辩解；③**提示词与回执显式携单号（Prompt Explicit Ticket ID）**：无论是出站交接提示词（`请【<角色>】接单 [<ID>]：<路径>`）还是入站回执交付行（`请【<发起方>】查收【<本方>】回执 [<ID>]：<路径>`），一律在角色后显式绑定 `[<ID>]`，消除同对话多交接的理解歧义；④**CLI 运行时防呆（Agent Environment Guard）**：`cmdForward` 检测到 Agent 托管环境且裸调未带 `--wait`/`--daemon` 时，输出高亮安全警示，明确提醒文件系统感知事实，指引立即后台运行 `baton wait <id>`；⑤**体检门禁联动**：`cmdCheck` 与 `cmdCheckIntra` 新增 `reportUnwatchedPending` 诊断，发现当前仓库有 `forwarded` 且无存活 wait 探针的工单时，在 `check` 中显式标明 `[⚠️ 无监听]` 并指导挂起。
> **v2.22.0 变更（2026-11-09 · 对外话术通俗化：术语分层 · 禁用「无需转递」类无主语缩写 · 监听可验证性与 --daemon 假成功根治 D1–D5 全量 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——用户反馈「无需转递」这句收尾话术**无法判断谁来接手**，被误读成「Agent 自己兜了后续工作」；同时 Tappy 跨仓反馈 Agent 环境下 `--daemon` 假成功与监听状态不可见。①**术语分层**：区分**机器层**（`## 转递提示词` 节名、`forward`/`deliver` 子命令、五态状态机——`check` 硬校验的锚点，**保持不变**，改名会击穿存量回执与门禁）与**面向人层**（Agent 对人类的进度与收尾话术——**必须通俗**）；②**收尾三要素（硬纪律）**：任何交代进度或收尾的回复，必须让人只读该段即可判断「谁在做、我这边还动不动」——即**对方是谁 + 对方要做什么 + 我这边是否还有待办**；③**禁用清单**：「无需转递」「已闭环」等只描述内部机制、不含责任主体的缩写**禁止单独作为结论输出**，须替换为通俗表述；④**正例固化**：「我这边做完了：N 条检查命令都真跑过，全部成功，报告已交出去。接下来由**实现方**复查并收单——系统会自动通知它，你不用转告。我这边没有要做的事了。」；⑤**监听可验证性与宿主环境模型（D1–D5）**：D1 Agent 环境下 `--daemon` 显式拦截并 `exit 3`（含 `后台任务` 提示，无假成功文案），文档化 `BATON_MANAGED_MODE=0` 脱钩后门；D2 落地 `.watch/<id>.json` 注册表与信号清理，`status` 实时显式输出 `监听: pid x (ym)` / `⚠️ 无监听`；D3 `received` 超 10 分钟未 deliver 显式空转告警，`receipt` 提示需 `deliver` 唤醒；D4 `baton link --check` / `baton doctor` 判定 `桩版本 == 引擎版本`，漂移自动重生成；D5 驳回不回弹：`cmdReject` 同步清空回执 `delivered_at` 并记录工单 `rejected_at`，`wait` 探针引入 `rejected_at` 交付时效下界校验且首轮 snapshot 实际 mtime 消除启动即回弹；附带修复 `init` / `new` 的 lane 与 TARGET 撞名校验。
> **v2.21.0 变更（2026-11-09 · 原生支持 Workspace Driver 钩子与 `workspace: worktree` 物理隔离 · 微内核解耦驱动挂载 · ADR-0003）**：动因——多 Agent 在同项目并发修改容易造成主工作区 Git 冲突、撤销污染与上下文幻觉；同时为保证 Handoff 独立开源轻量中立性，采用微内核 + 可插拔 Workspace Driver 架构。①**工单原生支持 `workspace: worktree`**：`baton new` 支持 `--workspace worktree`（或 `.handoff-hub.json` 配置 `workspace_default: "worktree"`）；②**Workspace Driver 抽象与生命周期钩子**：`baton forward` 自动探测驱动并调用分配（`allocate`）专属物理工作树与依赖缓存共享；`baton close` 支持 `--prune-worktree` 安全清理与分支回收；③**提示词环境隔离感知**：`baton prompt` 自适应生成指引执行方在隔离工作树接单的标准提示词；④**零依赖优雅降级**：独立开源用户在未安装驱动时，安全提示降级为常规分支操作，核心保持 0 生产依赖与跨平台兼容。
> **v2.20.0 变更（2026-11-08 · 多工单聚合等待与轻量级 Pub/Sub 监听 · 支持 baton wait <id1> [id2 ...] [--any|--all] · 解决多实例并行交接阻塞失配 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——用户与多 Agent 并行协作反馈：当发起方拆解或派发多份并发交接任务（如多 Lane 协同、多模块并行实现或实现+审计双流派发）时，若为每个 ID 派生独立 wait 进程，不仅竞争系统资源并产生多进程争抢，更会导致外层 AI 宿主（如 Antigravity / Claude Code / Cursor）的任务调度器面临“哪个先退出、哪个先唤醒”的失配难题；若引入常驻 Pub/Sub Daemon，又会导致进程孤儿化与基础设施过度重量化。①**轻量级进程内聚合等待（In-Process Lightweight Pub/Sub）**：`cmdWait` 原生支持一次性传入多个工单 ID（`baton wait <id1> <id2> ...`），在单一 Node.js 进程内复用 OS 文件系统内核级事件流（`fs.watch`），实现 0 额外守护、0 复杂中介、毫秒级感知的多路复用监听；②**双模聚合判定（Race vs. Join）**：默认 `--all`（Join 模式），等待全部目标工单全量交付后再统一启动平息缓冲并 Exit 0 唤醒发起方；支持 `--any`（Race 模式），任意一个目标工单完成交付即刻平息并唤醒；③**会话平息与聚合状态诊断**：平息缓冲期（Settle Window）动态覆盖全部关联工单，超时时打印矩阵式全景诊断状态（各 ID 交付进度一目了然）；④**向下无缝兼容**：单 ID 行为、环境变量及超时配置与 v2.19.0 完全等价；Backlog 落地见 `docs/backlogs/03-baton-wait-multi-id-lightweight-pubsub.md`。
> **v2.19.0 变更（2026-11-08 · 引入执行方交付平息缓冲期 Settle Window · 解决长任务状态快照超时与回执待交付死等 · 默认等待超时提升至 60m · 彻底杜绝会话未完抢跑闭环 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——下游实测反馈两项核心痛点：①执行方刚打上 `delivered` 戳，发起方探针毫秒级唤醒并抢跑闭环，导致执行方 Agent 对话尚未收尾、后置清理或总结未完即被抢先锁定事实；②复杂任务执行超过 30m 或执行方仅登记回执草稿（`received`）未跑 `deliver` 时，发起方探针死等直至 30m 报超时 Exit 124，误导人类与发起方。①**会话平息缓冲期（Settle Window）**：`cmdWait` 检测到终态交付（`delivered`）信号后，默认静默等待 10s（`--settle` / `BATON_SETTLE_DELAY` 可配）平息缓冲，期间若检测到文件写入活动自动顺延重置，确保执行方 Agent 会话彻底结束退出后再 Exit 0 唤醒发起方，彻底杜绝毫秒级抢跑竞态；②**等待超时与保活机制升级**：`baton wait` 默认超时由 30m 提升至 **60m**（支持 `BATON_WAIT_TIMEOUT` 全局配置），每 5 分钟输出微量保活心跳防止 Agent 管道误杀；③**回执超时精准诊断**：若超时退出时回执已存在（status: received），探针输出清晰诊断与救砖建议，指明系执行方漏跑 `deliver` 所致，杜绝假超时困惑；④**状态快照宽容自动续期**：执行方收尾执行 `receipt`/`deliver` 时，若 60m status 快照已过期但此前曾查验过，自动续期快照时间戳，避免长任务收尾被粗暴打断；⑤**入站操作序列纠偏**：明确规范「回执登记 `receipt` → 校验自检 `check` → 终态交付 `deliver`」，确保交付是执行方会话的最末动作。
> **v2.18.0 变更（2026-11-07 · 引入执行方终态交付机制 baton deliver · 彻底根治跨仓与多会话抢跑闭环竞态 · 状态机五态升级 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——Tappy 跨仓交接实证（2026-11-07）暴露核心时序竞态：执行方仅生成回执文件草稿尚未完成自检或收尾，`cmdWait` 探针仅据「mtime 变动 + 文件存在」即擅自翻 `received` 并提前唤醒发起方；发起方随之抢跑 `accept` 闭环并提前改写主线 Backlog，导致执行方会话尚未结束、事实却已被锁定的时序失控。①**显式终态交付（Explicit Final Delivery）**：引入全新子命令 `baton deliver <id>`（及原子复合选项 `baton receipt <id> --deliver`），由执行方在自检全过、会话收尾时显式提交终态交付，烙印 `delivered_at` 时间戳与 `delivered` 状态；②**探针抢跑彻底根治（Anti-Premature Wakeup）**：`cmdWait` 跨仓探针移除「回执变动自动翻 `received`」的脆弱逻辑，仅在检测到执行方显式交付（`delivered`/`closed`）后方 Exit 0 唤醒发起方；③**闭环硬门禁强化（Anti-Race Accept Gate）**：`cmdAccept` 增设 `delivered_at` 硬门禁，无显式交付声明一律拒绝闭环（Exit 1）；防提前闭环从仓内扩展至跨仓双向校验；闭环时写入 `accepted_at` 与 `delivered_at`，达成全生命周期审计链闭环；④**五态确定性状态机（5-State Lifecycle）**：`draft → forwarded → received → delivered → closed`，`handoff-status.mjs` 与 Mermaid 全面支持；⑤**存量无缝向前兼容（Legacy Exemption）**：自动豁免 2026-11-08 前的历史存量工单，保证现有 120 份交接 0 报错平滑升级；⑥**契约硬约束**：明确发起方在收到执行方显式交付前，严禁将未定稿回执写入主线规划或 Backlog。
> **v2.17.0 变更（2026-11-06 · 解耦 --wait 与 --daemon · 构建全 AI 客户端与人类终端统一状态监听与唤醒模型 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——v2.16.6 将 `forward --wait` 强行合流为 `spawnDaemonWait` 脱钩后台，在人类终端免阻塞表现良好，但在托管式 AI 客户端（如 Google Antigravity、Claude Code、Cursor 等）中，因进程秒退导致宿主任务管理器无法接管后台任务，且孤儿 Node 退出时无法触发宿主 Reactive Wakeup 机制，导致长任务挂起与自动唤醒完全失效。①**语义解耦（Semantic Separation）**：还原 `--wait` 为标准托管阻塞等待（Managed process-tree waiting，保持进程树存活，依托 `fs.watch` + 自适应退避 0-Token 挂起，回执落地时 Exit 0 唤醒宿主）；还原 `--daemon` 为人类终端专用的 OS 孤儿脱钩（Detached OS daemon，秒退后台）；②**环境自适应感知（Smart Environment Auto-Detection）**：内置 `isAgentEnvironment()` 探针，感知 Antigravity、Claude Code、Cursor 等典型 Agent 宿主环境；在托管环境下，即便误传 `--daemon` 亦智能回退为托管阻塞等待，彻底杜绝唤醒丢失；③**统一规范接入桩（Agent Stub）**：出站最小操作序列指引升级为 `baton forward <ID> --wait`（AI 客户端宿主进程树托管；人类终端可选 `--daemon`）。
> **v2.16.6 变更（2026-11-06 · forward --wait 统一为自脱钩后台守护 · 消除管道误杀面）**：动因——`baton forward <id> --wait` 原走进程内阻塞等待，在经由管道截断（如 `| head -6`）或外部工具超时包装时易遭 SIGPIPE/SIGTERM 误杀导致监听未挂起。①**forward --wait 统一为自脱钩守护**：`baton forward <id> --wait` 与 `--daemon` 彻底统一复用 `spawnDaemonWait`，父命令 <0.1s 退出、守护常驻后台并在回执到达时 Exit 0 唤醒；②**引导语与帮助文案纠正**：修复 `cmdNew` / `cmdNewIntra` 引导语中「置于后台运行」的脆弱描述，统一为自动脱钩后台守护安全指引，CLI 帮助同步更新；③**参数透明透传**：`wait` 与 `forward` 对 `--timeout` 等参数透传与独立 `baton wait` 行为完全保持一致。
> **v2.16.5 变更（2026-11-06 · 守护监听路径纠偏 + 严防抢跑回执 + 出站守护探针规约 · 动 STUB_BODY ⇒ 各载体须重跑 baton install）**：动因——下游消费方实测反馈同仓协作时因混淆旧文档遗漏后台监听，且执行方中途受阻时抢跑提交 Verified 伪回执；同时修复 `spawnDaemonWait` 在同仓模式下日志路径嵌套 Bug。①**守护日志路径纠正**：修复 `spawnDaemonWait` 内 `ROOT` 叠加导致的 `.handoffs/.handoffs/logs` 嵌套目录；②**同仓免监听混淆消除**：移除历史模板「免转递」字样，明晰无论同仓还是跨仓，均必须启动后台监听探针以达成事件唤醒闭环；③**接入桩强化反抢跑回执**：早拦 Preflight 与入站序列明确要求「验收判据全部实测通过方可提交回执，中途受阻仅记录 reviews/，严禁提交抢跑回执」；④**出站优先推荐 `--daemon`**：一条命令完成转递、打印交接提示词与脱钩后台守护。
> **v2.16.0 变更（2026-11-05 · 开源产品化基础 · 纯配置驱动 + 双盲审计防伪门禁 + 拓扑可视化）**：动因——面向开源发布标准，根除硬编码业务名，强化 Agent 角色身份隔离与防自签作弊。①**纯配置驱动（Zero-Hardcode）**：彻底解耦硬编码 target，新增 `units/handoffs/.handoff-hub.json` 作为事实源，`handoff.mjs` 与 `handoff-status.mjs` 动态加载，支持用户自定义 targets；②**跨仓脚手架 `handoff init --cross`**：一键生成独立中枢 Hub 目录与骨架配置；③**双盲审计与防伪挑战令牌（Audit Nonce）**：`to_lane=audit` 派单自动签发高熵一次性 Nonce，`handoff receipt` 必须带 `--audit-nonce` 核验通过方可盖章，根除本地同一会话伪造 `HANDOFF_LANE` 自签回执漏洞；④**双盲脱敏（`--blind`）**：`handoff forward --blind` 自动物理净化大模型主观思维链（`<thinking>` 等）与辩护小节，仅向审计方传递客观契约与 Diff；⑤**拓扑可视化（`--mermaid`）**：`handoff status --mermaid` 一键生成任务在各仓/各 Lane 间的实时 Mermaid 关系流向图。
> **v2.15.1 变更（2026-11-04 · 能效深度优化 · 根除长程后台监听发热与卡顿）**：动因——`handoff wait` 后台监听在长程挂起时高频轮询打断 CPU 深度休眠。①**`fs.watch` 事件驱动**：接入 OS 内核级文件系统事件通知，文件写入瞬间毫秒级唤醒，等待期间 0 CPU 占用；②**`mtime` 守卫**：未变动时跳过 `readFileSync` 与正则解析；③**自适应动态退避**：兜底定时器动态自适应退避（2s→4s→8s→15s），唤醒降低 80%+；④**`handoff-status.mjs` 读盘去重**：消除重复 I/O。
> **v2.15.0 变更（2026-11-04 · 仓内回执免转递减负 · 盲肠仪式退火 · 动 `STUB_BODY` ⇒ 各载体须重跑 `handoff install`）**：动因——随着 v2.14.0 引入 `handoff wait` / `handoff forward --wait` 后台监听机制，发起方已被系统级 Reactive Wakeup 自动唤醒，仓内回执继续强制输出「回执交付行」及回执内硬塞「## 转递提示词」节已成为冗余盲肠。①**仓内回执免转递提示词**：仓内同工作区回执免写「## 转递提示词」节，`checkReceiptPrompt` 与落盘门禁全面豁免；②**免回复末块提示词限制**：仓内执行方写完回执直接结束回合，无需在回复末块死板追加提示词；③**全渠道载体支持扩展**：`handoff install` 与 `checkStubCarrier` 正式将 `GEMINI.md` 纳为一等载体，与 `AGENTS.md` / `CLAUDE.md` 协同刷新；④**`forward --wait` 复合原子命令**：一条命令完成标记转递、输出提示词与挂起后台监听。
> **v2.14.0 变更（2026-11-04 · 新增 `handoff wait` 后台监听 · 跨仓与同仓多窗口异步协同）**：动因——多 Agent / 多窗口工作流中，交接发起方停滞等待回执依赖人工在窗口间复制提示词，割裂感强且缺乏事件驱动机制。①**`handoff wait <id> [--timeout <dur>] [--interval <dur>]`**：专职后台监听子命令，配合 Agent `run_in_background` / 异步执行机制挂起，0 Token 待机；②**状态与原子性判定**：轮询交接单与回执单状态流转，回执合规落地且状态翻为 `received`/`closed` 后自动打印结构化回执摘要并 **Exit 0 退出**，借由宿主系统的 Reactive Wakeup 机制自动唤醒发起方/审计方；③**防死锁超时保护**：内置可配置 TTL（默认 30m，支持 10m/1h/30s 等），超时安全退出（Exit 124）并提示人工排查；④**防偷工减料硬门禁注入**：唤醒输出中强化注入审计纪律（**严禁仅静态读码或自报采信**，必须在终端独立运行验收命令后闭环）；⑤**同仓多窗口与跨仓全覆盖**：仓内自动读取 Lane 身份与自然角色，跨仓自动识别回执落地。
> **v2.10 变更**：①**回执规范单一来源收口**——删除 `handoff.mjs` 内嵌的竞争骨架 `R_BODY`，回执正文一律以 `RESPONSE-TEMPLATE.md` 为准，CLI 缺文件时只落**指针桩**（锚节 `修复状态`/`结论`）；`receipt -n "<回执正文>"` 现在真正落盘（旧实现静默丢弃）；②`check` 对契约生效日（2026-10-13）起的回执**硬校验正文锚节**；③写动作（`receipt`/`accept`/`reject`）前加**「先查状态」门禁**（窗口内须跑过 `handoff status`）。跨仓 `--json` v1 schema **不变**。
> **v2.10 补记**：**接入桩「早拦 Preflight」化，marker 升 `handoff-stub:v2.1`**（取代 v2.9「marker 冻结」；报废由 `STUB_MARKERS` 多 marker 幂等替换消解）。桩正文 = 早拦 Preflight + 最小操作序列（仓内）+ 指向 `AGENT-GUIDE.md`；三处（`handoff.mjs` `STUB_BLOCK` / 本文件 §接入桩 / hub `AGENTS.md`）逐字一致。各仓重跑 `handoff install` 即由 v2.0 桩自动迁移。
> **v2.11 变更**：①**「转递提示词」节随锚节升为 `check` 硬校验**——阈值 `RECEIPT_PROMPT_SINCE=2026-10-13` 起的新回执缺失该节即 exit≠0，存量豁免；同工作区（`COREML-*` / 仓内 `workspace=same`）免转递豁免（**v2.12.4 已解耦**：仓内 `same` 的**回执交付行**不豁免）。②三处接入桩 + `AGENT-GUIDE.md` 回执模板由「列举要素」改为**指针指向 `RESPONSE-TEMPLATE.md`**（含「## 转递提示词」节），消灭与唯一源冲突的第二份竞争模板（v2.10 去骨架化后「要求写在骨架外 = 没有」的条件重演）。③桩「最小操作序列」补**出站方向**（`new` → `forward` → `prompt`）。跨仓 `--json` v1 schema **不变**。
> **v2.11.1 变更（同日小修）**：**转递提示词在对话回复中升为固定末块**——Agent 回复的**最末块固定为** `## 转递提示词`，其下仅一行，其后不再有任何正文/结束语。此前该行只写「对话回复结尾再附同一行」（散文），agent 常把它塞进正文中段，用户翻找困难；现改为**位置（末块）+ 词面（`## 转递提示词`）双锚**，滚到底或搜索均命中。仅跨仓 / 仓内 `workspace=separate` 产出；属回复排版纪律，`check` 不可校验。
> **v2.12 变更（2026-10-14 · 接入桩「真·单一源 + 生成件完整性」· 修复 v2.11.1 回归）**：①**修复 v2.11.1 引入的回归**——`STUB_BLOCK` 曾误去掉 `handoff-stub:v2.1` marker 包裹（改以 `<!-- generated — do not edit -->` / `<!-- stub:sha256:... -->` 头替代），致 `findStubBlock` 对新块恒返回 `null`：`install` 不再刷新任何载体（全部「手写指针」告警跳过）、`checkStubCarrier` 形同虚设，且载体已出现**重复桩**（各 2 份）。②**marker 包裹恢复**（生成注置于 marker 之内）；`install` 改为按「桩区块」正则（兼容历史无 marker 块）**先去重再整块替换**，并把 `README.md` §接入桩 纳入目标（`--no-readme` 可关）。③`stub:sha256` 改为**实算 `sha256(STUB_BODY)`**，`check` 新增：载体含 >1 份桩、或正文与 `STUB_BLOCK` 不一致 → exit≠0 并点名文件。
> **v2.12.1 变更（2026-10-14 · 审计修复 F1–F8）**：独立审计（`AUDIT-REPORT-2026-10-14-INDEP01.md`）在 v2.12 上实测出 10 项问题，本轮修其中代码项 **F1–F8**：①**F1（P0）**`STUB_REGION_RE` 单条 alternation 因更早匹配点「抢跑」，正文含 `### Handoff 接入桩（…` 时 `install` 会把用户正文整段**静默删除**（且 `check` 仍 exit 0）→ 拆为 marker 块 / heading 块两条正则，**marker 优先**（`scanStub`/`stripStub`），heading 分支加「强制守卫 · 细则以」特征串约束；②**F2（P1）**`install` 遇 `~/.claude` 等目录缺失 → ENOENT 崩溃 + 部分写入（README 轮不到）→ 写前 `mkdirSync(recursive)` + 逐目标 try/catch（`safeWrite`），失败跳过不中断；③F3 `--global` 不再写 cwd `README.md`；④F4 去重只在桩接缝处规范化空行，**不再重排用户排版**；⑤F5 删除死代码 `findStubBlock`（0 调用点），文档叙事改为「统一走桩区块正则」；⑥F6 `check` 新增「载体缺标准 marker」检测（原检不出 marker 丢失）；⑦F7 `--no-readme` 补进用法表；⑧F8 `STUB_CANON` 先 CRLF→LF，消除 Windows 改写误判「漂移」。marker 不变（`handoff-stub:v2.1`）；桩正文版本串 v2.12 → **v2.12.1**，各载体重跑 `handoff install` 即刷新。
> **v2.12.2 变更（2026-10-14 · 目标注册 Tappy / 一期一卉花）**：生态第 5、6 个仓库 **Tappy**（Android 自动化工厂）与 **一期一卉花**（花店小程序，slug `yiqiyihuihua`）登记为跨仓一等 target——`TARGETS` / `TARGET_LABELS` 扩容，README 命名规范、正则与路由表同步。桩正文版本串 v2.12.1 → **v2.12.2**，各载体重跑 `handoff install` 即刷新。marker 不变（`handoff-stub:v2.1`）。
> **v2.12.3 变更（2026-10-14 · 回执「内容完整性」门禁 · P0-a/P0-b/P0-c）**：动因——2026-10-13 一期一卉花 `goods-stores-20261013-01-task-resp` **伪回执**（frontmatter + 「## 转递提示词」齐全、`check` 能过，但声称新增的目录/提交均不存在）穿过所有自动门禁，仅在人工 reject 阶段才识破。①**P0-a**：`accept`/`reject` 前置对该回执跑内容门禁（锚节 + 转递提示词 + evidence），不过即拒闭环；②**P0-b**：`receipt -n` 落盘前即校验，缺项拒收、不落盘、不翻状态；③**P0-c**：回执新增 **`evidence` 字段**（`evidence_paths` / `evidence_commits` / `evidence_repo` / `evidence_note`），`receipt`/`accept`/`check` 三处机器校验——仓内新回执（阈值 `EVIDENCE_SINCE=2026-10-14` 起）**必须**声明，声称路径须 `fs.existsSync` 真实存在、提交须 `git cat-file -e` 可查；跨仓目标仓不可达时降级 warn（可用 `HANDOFF_REPO_ROOTS=key=path,...` 启用硬核）。④**P1-b**：`handoff prompt` 仓内 `workspace=separate` 分支补可复制提示词行（对齐 v2.11 契约）。存量（阈值日前）豁免，不回改历史。设计见 `PROPOSAL-2026-10-14-receipt-content-integrity.md`。
> **v2.12.5 变更（2026-10-21 · 接入桩「状态语义」纠错 + `draft` 可直达回执 + 仓内状态标签分区 · 动 `STUB_BODY` ⇒ 各载体须重跑 `handoff install`）**：动因——`PROBLEM-2026-10-21-draft-forwarded-blacklisted-in-stub.md` 实测：接入桩早拦条写「只认进行中：`closed/accepted/rejected/draft/forwarded` 一律不处理」，与本契约 v2.7（`draft`+`forwarded` 都入 pending、**严禁据此判不处理**）逐字相悖，且同仓 `workspace=same` 新单天生停在 `draft` ⇒ 桩把每个新单拉黑——执行方收单「只读不执行」的机器根因（同族实证：`SWOOP-20260904-02`）。①**桩纠错**：删除该拉黑条，改为**状态语义唯一定义**（「进行中」= 未闭环且归属当前方；**待办 = `draft` + `forwarded`**，含驳回退回的返工单；`received` = 执行方跳过、发起方审计；`closed` 不处理；`accepted`/`rejected` 为废止状态、不存在），出/入站序列同步（入站第一步改 `status --for <本方 lane|target>` 直取本方待办；`forward` 标注可选）。②**`receipt` 放开 `draft`**：`draft → received` 直接登记——旧硬拒「尚未 forward，不能回执」把 v2.7 明文场景「用户直接递文档、不跑 `forward`」的执行方挡在最后一步、被迫替发起方跑 `forward`（假章），且 `sync` 一直放行 draft、两路径互相矛盾。③**仓内状态标签分区**：`status` 中央视图 / `--for` 视图下仓内 `draft`/`forwarded` 渲染**「待执行」**（原「待转递 / 已转递」是跨仓口吻，读作『已发出去、有人接手了』，误导执行 lane 不动工），中央视图两态合并一桶防同名双标题、每项下一步带「读→写」动作；**跨仓标签与 `--json` 全部逐字节不变**。④**`brief` 纳入 `forwarded`**（原仅收 `draft`：按 new→forward→brief 顺序跑会拿到空收件箱；驳回退回的返工单也不再从收件箱消失）。⑤`check` 新增**待执行滞留提示**（非阻断：`draft`/`forwarded` ≥7 天未推进逐条列出，跨仓 + 仓内）。⑥README / 接入桩 / `AGENT-GUIDE.md` 三处「进行中」给同一定义（原三处三个集合：status 表头 = 全部未闭环、本文 v2.7 pending = draft+forwarded、桩 = 仅 received）。
> **v2.9 变更**：①「仓内模式（intra-repo）」升为一等模式；②「Agent Consumption Contract」补**执行方工作单唯一性**条款；③接入桩升 **v2.1**（模式感知，marker 不变）。
> **v2.13.0 变更（2026-10-26 · 仓内角色映射 + 同仓提示词重构 + 防提前闭环 + 审计动作契约 · 动 `STUB_BODY` ⇒ 各载体须重跑 `handoff install`）**：动因——Tappy 仓内交接 `audit-20261026-01-task` 暴露三类体验 / 安全缺陷：①提示词把项目名 / lane slug 当沟通角色（「请 Tappy 收交接」「请 impl lane 收交接」「请收 Tappy 回执」）；②发起方建交接后立即自填审计回执并闭环（`status: closed`），破坏独立审计制衡；③审计 Agent 仅静态读码即宣称通过，未独立执行验收判据。①**仓内角色映射（Lane Identifier → Engineer Role）**：`handoff.mjs` 新增默认映射 `impl→实现方` / `audit→审计方` / `arch·design→架构设计方`，`.handoff-hub.json` 的 `lane_labels` 可显式覆盖、缺省回退默认映射；②**同仓提示词重构**：严禁出现项目名，出站 = `请【<目标角色>】接单：<路径>（<主题>）`、入站回执交付 = `请【<发起角色>】查收【<本方角色>】回执：<路径>（<结论> · 是否需改动：<是/否>）`，`printReceiptDeliveryLine` 仓内模式**弃用 `detectRepo`**、改读回执 frontmatter 的 `from_lane`/`to_lane` 拼角色；③**防提前闭环门禁（Anti-Self-Closing）**：`receipt` 据当前窗口 `HANDOFF_LANE` 硬拒发起方自填 / 越界写回执，并在回执落 `author_lane`，`accept`/`check` 双侧核验回执确由接收方撰写、非发起方自填；④**审计动作契约**：`to_lane=audit` 时，在接入桩 + `handoff prompt` 输出 + 交接文档「给执行方」节**强制注入**「审计方**严禁仅静态读码**——必须在终端**独立执行**交接文档「验收判据」中的**所有测试与校验命令**，以实测输出为唯一准绳，**严禁采信自报**」。
> **变更历史（v2.3 → v2.9，含回退留痕）见 [`CHANGELOG.md`](CHANGELOG.md)**——本 README 只保留当前契约。

## 布局
```
units/handoffs/                    ← 契约 + 引擎层（版本化，稳定）
├── README.md            本契约（唯一真相源）
├── CHANGELOG.md         契约变更历史（README 的版本演进与踩坑留痕）
├── DESIGN.md            设计机制说明书（面向复用；行为规范仍以本契约为准）
├── RESPONSE-TEMPLATE.md 回执规范（依赖方 agent 写回执的唯一依据，prompt 命令引用它）
├── COMMANDS.md          命令手册（CLI 子命令全集 + 生命周期速查；/ 命令已废弃）
├── COREML-CONVENTION.md **说明文档，非契约** —— COREML 同工作区侧的背景与理由
├── handoff.mjs          引擎入口（`handoff <op>` = PATH shim → 本文件；兜底 `node handoff.mjs <op>` · 无 / 命令 · 散文触发）
├── handoff-status.mjs   状态巡检（扫目录生成报告，支持 --json）
│
│   ── 以下为运行态数据层（高频变更，不应随契约一起版本化）──
├── handoffs/            交接（双向：iggle → Swoop/Prospero，或 Swoop → iggle 反向发现）
├── receipts/            回执（双向：<交接ID>-resp.md，谁接收交接谁写回执）
├── inbox/               收件箱快照（brief 生成，非权威、可能过期）
└── legacy/              归档（旧脚本 / 历史台账 / 引擎旧备份）
```

## 文件名规范（机器可解析 · 便于 agent 识别）

**交接文件** `handoffs/<ID>.md`：
```
<ID> = <TARGET>-<YYYYMMDD>-<NN>-<TYPE>
```
- `<TARGET>`：`SWOOP` / `PROSPERO` / `IGGLE` / `COREML` / `TAPPY` / `YIQIYIHUIHUA`（大写，**标识交接的「接收方」**——谁接收谁写回执）
- `<YYYYMMDD>`：8 位日期（如 `20260816`，**不用 2 位年**，避免歧义）
- `<NN>`：同日序号，从 `01` 起递增
- `<TYPE>`：`bug` / `feature` / `breaking` / `question`（直接体现在文件名，agent 可 `ls | grep bug` 筛选）

**回执文件** `receipts/<ID>-resp.md`：文件名 = 对应交接 `<ID>` 追加 `-resp`，frontmatter 首行含 `handoff_id: <ID>`。

**关联规则**：回执文件名去掉 `-resp.md` 即等于交接 `<ID>`；脚本同时以 frontmatter `handoff_id` 为权威键双重校验，两者任一能匹配即关联成功。

**agent 可直接用的正则**：
- 交接：`/^(SWOOP|PROSPERO|IGGLE|COREML|TAPPY|YIQIYIHUIHUA)-(\d{8})-(\d{2})-(bug|feature|breaking|question)\.md$/`
- 回执：`/^(SWOOP|PROSPERO|IGGLE|COREML|TAPPY|YIQIYIHUIHUA)-(\d{8})-(\d{2})-(bug|feature|breaking|question)-resp\.md$/`

### 接收方即前缀（路由规则 · v2.1 新增）

**前缀 = 交接的「接收方」 = 回执的「撰写方」**。一眼即可判断「这份归谁处理」，两个 agent 不必记两套规则：

**发送方不限定 iggle**（v2.12.4 热修批次七 · 2026-10-18）：`IGGLE-*` 历史上是「Swoop → iggle 反向发现」，但 Handoff Hub 维护方可直接以自己为发起方建交接（2026-10-18 的 `TAPPY-*` / `IGGLE-*` / `SWOOP-*` `-01-bug` 系列即由 hub 发起，用于派发文档清理任务）。发送方以交接 frontmatter / 用户转递话术为准；**引擎输出不默认任何一方仓名**（批次七修：`new` 标题方向标签、回执标题 authorLabel、brief intro、receipt 状态行、回执指针桩五处原写死 iggle，另 `RESPONSE-TEMPLATE.md` 整篇泛化为全方向）。

- `SWOOP-*` 交接 → 接收方是 Swoop（iggle → Swoop）→ 回执由 **Swoop 写** → `SWOOP-*-resp.md`
- `PROSPERO-*` 交接 → 接收方是 Prospero → 回执由 **Prospero 写** → `PROSPERO-*-resp.md`
- `COREML-*` 交接 → 接收方是 iggle-coreml（iggle → iggle-coreml）→ 回执由 **iggle-coreml 写** → `COREML-*-resp.md`
- `TAPPY-*` 交接 → 接收方是 Tappy（iggle → Tappy）→ 回执由 **Tappy 写** → `TAPPY-*-resp.md`
- `YIQIYIHUIHUA-*` 交接 → 接收方是 一期一卉花（iggle → 一期一卉花）→ 回执由 **一期一卉花 写** → `YIQIYIHUIHUA-*-resp.md`
- `IGGLE-*` 交接 → 接收方是 iggle（Swoop → iggle 反向发现）→ 回执由 **iggle 写** → `IGGLE-*-resp.md`

回执文件名永远 = `<交接ID>-resp`，自动继承前缀，**无需额外记忆**。因此：dependencies（Swoop/Prospero/iggle-coreml/Tappy/一期一卉花）只处理前缀指向自己接收的交接并写回执；iggle 处理 `IGGLE-*` 交接并写其回执。

### 迁移（仅前向生效）

- v2.1 起新交接按上述前缀规则；**存量 `SWOOP-*`/`PROSPERO-*` 不动**（Hub 本就允许 legacy 格式不强制）。
- 反向发现（Swoop→iggle）在 v2.1 前被强行标成 `SWOOP-*`，方向拧巴；v2.1 后一律用 `IGGLE-*`，方向自明。
- v2.2 起新增 `COREML-*`：生态第 4 仓库 iggle-coreml（模型能力提供方）成为一等 target，iggle → iggle-coreml 前向交接用 `COREML-*`（不再拿 `CONSUL` 前缀凑合）。

## 交接文件 frontmatter（机器可读）
```yaml
---
handoff_id: SWOOP-20260816-01-bug
target: swoop            # swoop | prospero | iggle | coreml | tappy | yiqiyihuihua | lab（接收方；iggle = Swoop→iggle 反向发现）
type: bug                # bug | feature | breaking | question
status: draft            # draft → forwarded → received → delivered → closed
needs_iggle_change: false
common_version: v2.5     # ZSpec ④ 跨平台共享版本；变更触发全员失效回流（handoff drift --common）
platform_versions: ''    # ZSpec ④ 平台专属版本，形如 `swoop=6aad880;prospero=v2.3`；某平台变更仅该平台下游失效回流
created: 2026-08-16
closed: 2026-08-17       # 闭环时填
---
```

## 回执文件 frontmatter
```yaml
---
handoff_id: SWOOP-20260816-01-bug          # 必填（首行）
needs_iggle_change: true                  # 必填：决定 iggle 侧是否要升依赖 / 改调用
from_repo: swoop                           # 撰写方（谁写回执）
to_repo: iggle                        # 接收方（谁验收）
date: 2026-08-16                           # 用 date，不要用 created
evidence_paths: cloudfunctions/stores/index.js,miniprogram/modules/admin/stores/pages/list/index.js   # v2.12.3 仓内新回执必填：声称新增/修改的真实文件（逗号分隔，相对仓根；machine-checked 存在性）
evidence_commits: 5aa64ed7                  # v2.12.3 声称基于/引入的提交哈希（git cat-file -e 须可查）
                                            # v2.12.4 起：commits 与 paths 同时声明时，每个 path 须被**任一**声明提交实际改动（相关性硬校验；RELEVANCE_SINCE=2026-10-15 起，存量只 warn）
evidence_repo: swoop                        # 可选：证据所在仓（仓内缺省=cwd 可硬核；跨仓须配 HANDOFF_REPO_ROOTS 后才硬核，未声明则降级 warn 不硬拦）
evidence_note: 无文件改动，仅配置            # 确无文件改动时用此替代 paths，说明原因
---
```
> 四个字段请写全：只写 `handoff_id` 时，读者得靠文件名猜方向——`IGGLE-*` 与 `COREML-*` 的方向是反的。

> **evidence（v2.12.3 · 内容完整性门禁）**：仓内模式新回执（`EVIDENCE_SINCE=2026-10-14` 起）**必须**声明 `evidence_paths` / `evidence_commits` / `evidence_note` 之一——声称的路径须真实存在、提交须可查，否则 `receipt` / `accept` / `check` 三处拒收（**只声明不改 = 伪回执**，2026-10-13 goods-stores 事故教训）。仓内回执 frontmatter 另按 intra schema（`mode` / `from_lane` / `to_lane` / `needs_change`），方向字段不同但 evidence 要求一致。跨仓目标仓本地不可达时 evidence 校验降级为 warn（不阻断），可用 `HANDOFF_REPO_ROOTS=key=path,...` 提供本地仓根启用硬核。存量（阈值日前）回执豁免，不回改。设计见 `PROPOSAL-2026-10-14-receipt-content-integrity.md`。

> 回执正文必含「部署提示（含钉值协同）」节；写回执的 agent 须另输出一段「转递话术」给用户——细则与话术三要素见 `RESPONSE-TEMPLATE.md`。

## 状态机
`draft`（已写，待转递）→ `forwarded`（已转递，待回执）→ `received`（已写回执，待终态交付）→ `delivered`（已交付，等发起方验收）→ `closed`（已闭环）

> **`forward` 是可选的事后标记（v2.12.5 澄清）**：`draft` 下执行方即可 `handoff receipt` 登记（**`draft → received` 直达合法**，与 `sync` 行为一致）；`received → forwarded`（`reject` 退回）后执行方照旧按待办返工。**不得**因状态是 `draft`/`forwarded` 拒收 / 拒回执 / 判「不归我管」——见下方 v2.7 条与「进行中」唯一定义。

> **`forwarded` 的语义分两档**（v2.4）：
> - 真跨仓（Swoop / Prospero）：= 用户已把交接发给依赖方 agent。
> - 同工作区（COREML）：= 规格已定稿、可开工。**不表示"发出去"**——同工作区无需转递，见下节。
>
> 状态机与脚本行为两档一致，只有"人要不要在中间传话"不同。

> **`draft` 对依赖方一律 = 待处理**（v2.7 撤销 v2.6 的按 target 区分）：`draft` + `forwarded` 都入 pending，`received` 不算。见「Agent Consumption Contract」节。
> **严禁用 draft / forwarded 判断「该不该开工」** —— 判据只有「target 是否 = 当前工作区」+「交接是否落到我手上」（2026-09-04 事故根因，详见文首 v2.7 变更）。
>
> **「进行中 / 待办」唯一定义（v2.12.5 · README / 接入桩 / `AGENT-GUIDE.md` 三处同义，旧文冲突以此为准）**：「进行中」= 未闭环（`status ≠ closed`）且归属当前方；**待办 = `draft` + `forwarded`**（落我归属即该我动工，**含驳回退回的返工单**）；`received` = 已回执：执行方跳过、发起方审计；`closed` 不处理；`accepted`/`rejected` 为废止状态、不存在。status 表头「进行中 N 项」= 全部未闭环（发起方巡检口径），执行方认领用 `status --for <本方>`。

## 同工作区侧（COREML）

**判断依据只有一条：两侧是否在同一工作区。**

`crates/iggle-coreml` 是 iggle 的 Cargo workspace member，**同一台机、同一个目录树**。
它与 Swoop / Prospero 不是一回事——那边人是唯一通道，这边转递是纯仪式。

| | 真跨仓（Swoop / Prospero） | **同工作区（COREML）** |
|---|---|---|
| 转递 | 用户手工复制粘贴 | **不需要**，同会话切角色执行 |
| 交接文档的作用 | 需求说明 + 转递载体 | **规格 + 验收判据** |
| 用户何时介入 | 转递 + 收回执 | 只在**验收判定**处 |

**三条规则：**

1. **不经用户人工转递。** 写完交接即可切到 coreml 角色执行，写完回执切回验收。不必等用户搬运。
2. **执行方不 `accept`/`reject`。** 只交回执 `handoff receipt <ID>`；审计闭环/退回由发起方（验收方）执行。落我手中的那条 handoff **就是唯一工作单**（见「工作单唯一性」，v2.9）——不另建交接、不把散落文档当工作单。
3. **验收方必须独立实测，不采信自报。** 自备夹具做端到端断言——复用对方给的夹具数据等于让他自己出题自己判卷。

背景、实证与反面清单见 `COREML-CONVENTION.md`（说明文档，不是契约；与本节冲突时**以本节为准**）。

## Source of Truth

- 生命周期状态的**唯一真相源**是交接文件 frontmatter 的 `status` 字段：`draft → forwarded → received → closed`（`forwarded` 可跳过——`forward` 为可选事后标记，`draft` 经 `receipt`/`sync` 直达 `received` 合法，v2.12.5）。
- `handoff status --for <target>` 是该状态的**权威 operational 视图**：实时扫 `handoffs/`+`receipts/` 的 frontmatter，**不依赖**可能过期的 `inbox/` 快照。
- `inbox/<target>.md` 是**可选轻量快照**（供人类 / UI / 不支持 CLI 的工具快速看），**非权威、可能过期**，Agent 不得用它发现待办任务。

## 仓内模式（intra-repo · v2.9 升一等）

> **同一条 `handoff.mjs`、同一套状态机 / 骨架 / check / 桩**——模式由**作用域根**推断，不另立 CLI。
> 层级（按跨越的边界嵌套）：**同工作区 ⊂ 仓内 ⊂ 跨仓**；「同工作区（COREML）」是仓内 `workspace=same` 的成例，不是并列模式。

**根解析（引擎内置，优先级）**：`--root <dir>` → `HANDOFF_ROOT` → cwd 逐级上溯找 `.handoff-hub.json` → 都不命中则回退 lab Hub（= 跨仓模式，行为同今天）。命中 `.handoffs/` 即**仓内模式**。

**子 Hub**（`<repo>/.handoffs/`，**提交进 git**，随代码版本化）：`.handoff-hub.json`（`mode` / `lanes` / `types` / `workspace_default` / `close_policy`）+ `handoffs/` + `receipts/` + `STATUS.md`（生成物，非权威快照）。

**路由键 = lane**（接收通道 = 回执撰写方 = 交接文件名前缀，同跨仓「前缀 = 接收方」同构）。
ID：`<TO_LANE>-<YYYYMMDD>-<NN>-<TYPE>`；`type`：`task|bug|feature|question|continuation`。
**lane 名不得与跨仓 `TARGET` 撞名**（`new`/`init` 硬拒绝，防串味）。

**仓内 frontmatter（新增字段）**：`mode: intra-repo` / `from_lane`（发起）/ `to_lane`（= 前缀，∈ `lanes`）/ `workspace`（`same|separate`，默认取配置）/ `timing`（`sequential|concurrent`，可选）。回执用 `needs_change`（泛化自 `needs_iggle_change`）+ `from_lane`/`to_lane`。

**正交属性**：`workspace=same` ⇒ **免转递**（指**任务转递**免搬工作树；**回执交付行另论**——见 §转递提示词。共享工作树；改前只按 frontmatter / 文件内容定归属，**严禁用 `mtime` 推断**）；`separate` ⇒ 先经 git 同步工作树。状态机与跨仓**同一套**：`draft → forwarded → received → closed`。

**新窗口冷启动协议**（治「新窗口失忆」）：
1. 进项目**第一跑 `handoff status`**（全项目未闭环）→ `handoff status --for <lane>` 认领 → `handoff show <ID>` 看摘要后只 Read 命中项（**MUST NOT 扫描 `handoffs/`**）。
2. 判「该不该开工」只看 `to_lane = 本窗口职责` + 交接是否落我手上，**不看 `draft`/`forwarded`**。**lane 是可分饰的标签，不是「另一个 Agent」**——同仓 `workspace=same` 下单子落我 lane 即我动工，不得把活外推给「另一个主体」（v2.12.5）。同仓提示词与回执交付行**一律用自然角色**（实现方 / 审计方 / 架构设计方，或 `.handoff-hub.json` 的 `lane_labels`）表达，**严禁把项目名 / lane slug 当沟通角色**（v2.13：杜绝「请 Tappy 收交接」「请 impl lane 收交接」「请收 Tappy 回执」）。
3. **执行方不 `accept`/`reject`**；发起 lane 收回执 = 审计，**独立实测**（自备夹具）后 `accept <ID> -n "<验收结论>"` 通过 / `reject <ID> -n "<驳回理由>"` 退回。**其中 `to_lane=audit` 的交接触发审计动作契约（v2.13）**：审计方**严禁仅静态读码**——必须在终端**独立执行**交接文档「验收判据」中的**所有测试与校验命令**，以实测输出为唯一准绳，**严禁采信自报**（执行方回执里的「已通过」一律视为待验证声明）。
4. `close_policy=self` 的 `continuation` 由**后继会话**闭环：`accept <ID> -n "<结论>" --by <to_lane>`（硬校验，缺/错即拒）；默认 `sender` 由发起 lane 闭环。

**check 门禁**（换根同检 + 仓内项，硬阻断）：文件名合规、frontmatter 存在、`to_lane ∈ lanes` 枚举合法；`received`/`closed` 必带回执；`closed` 必有 `closed` 日期 + 「验收记录」节；孤儿回执；契约生效日（2026-10-13）起的回执正文**锚节校验**（非空 + `##` 节 + 状态/结论）；lane 与任何 `TARGET` 撞名告警。非阻断：体积超限、同工作区免转递提示。

> 设计论证与迁移路径见 [`PROPOSAL-2026-10-09-intra-repo-mode.md`](PROPOSAL-2026-10-09-intra-repo-mode.md)；同工作区纪律见 [`COREML-CONVENTION.md`](COREML-CONVENTION.md)。

## Agent Consumption Contract（MUST NOT scan handoffs/）

Agent 发现待处理任务的规范行为：

> 先通过 Task Discovery（`handoff status --for <target>`）得到候选任务（ID + path），**再**读取候选交接的正文；
> 而不是 `ls handoffs/` 后逐个读取自行判断。

- ❌ **MUST NOT** 扫描 / 读取 `handoffs/` 全部文件来发现任务（Token 浪费 + 易误判 stale inbox）。
- ✅ **SHOULD** 先跑 `handoff status --for <target>`，只读取返回的 pending 交接。
- 执行完写回执（`handoff receipt <ID>`），**不 accept/reject**（发起方收回执=审计，通过才闭环，不过则 reject 退回）。
- **工作单唯一性（执行方 · v2.9）**：`handoff status --for <我lane>`（跨仓 `--for <target>`）落我手中的那条 handoff **就是唯一工作单**——直接按它的「验收判据」动工 + 写回执。**绝不另 `handoff new` 一条来处理已被交接的工作**（那等于否认已持有的 handoff）；`evidence/`（或任意非 `.handoffs/handoffs/`）里散落的参考/草稿文档**不是工作单**，只在需要细节时读，不得当作「开新交接 / 建回执」的理由。看到未登记文档时按护栏拒读为 handoff，也**不要替它建交接**，除非用户**显式**要求。

### `draft` 一律算待处理（v2.7）

`status --for <target>` 的 **pending = `draft` + `forwarded`**，不再按 target 区分（v2.6 的按角色区分已撤销）：

| 状态 | 是否入 pending | 依赖方该怎么对待 |
|--------|----------------|------|
| `draft` | ✅ | 待处理。发送方可能没跑 `forward`，但文档已到你手上 |
| `forwarded` | ✅ | 待处理 |
| `received` | ❌ | 已回执，跳过，等验收方独立实测后闭环 |
| `closed` | ❌ | 不列出 |

> **历史教训（2026-09-04 事故）**：v2.6 让 `swoop`/`prospero`/`iggle` 的 `draft` 不进 pending，理由是「`draft` = 用户尚未 forward」。
> 但 `forward` 只是发送方可选的事后标记——用户普遍直接把交接文档递给依赖方而不跑它，结果 `draft` 项对依赖方**完全不可见**，
> `SWOOP-20260904-02` 因此被接收方 agent 误判「不属于本轮范围」而漏处理。
>
> **「该不该开工」的判据只有两条**：① target 是否 = 当前工作区；② 交接是否落到我手上（用户直接给了文档，或它出现在 `status --for <target>` 输出里）。
> **严禁用 draft / forwarded 判断。**

## 体积预算（Token 纪律）

交接与回执是**要被执行方和验收方通读**的文档。正文每多 100 行，每个会话就多吞几千 token——而这些 token 里大半是"为什么这么做"的论证，不是"要做什么"的规格。

| 文档 | 预算 |
|---|---|
| 交接正文 | **≤60 行 / ≤4KB** |
| 回执正文 | **≤50 行 / ≤3KB** |

**外链纪律（超限的唯一正当解法）：**

- 背景、根因论证、完整验证输出 → 写 `reviews/`，交接里只放**路径 + 一句结论**。
- 契约细节、字段语义 → 写设计文档，交接里只放**路径 + 判据**。
- **不再单独写 `<ID>-PROMPT.md` 这类衍生件**——"回执时机 + 写法"压缩进交接正文的「给执行方」节（≤8 行），通用转递话术用 `handoff prompt <ID>` 生成。

`handoff new` / `handoff receipt` 生成的骨架已按此预算精简；`handoff check` 会对 2026-08-31 起的文档报超限（**非阻断**，只提示）。存量文档是历史证据，不为体积回改。

### 转递提示词必进骨架（v2.8.1 · 2026-09-10；**v2.8.2 同日改一行式**；**v2.11 升 check 硬校验**）

**回执末尾必须有「## 转递提示词（必含 · 供用户原样复制）」节**，内容为一行（对话回复结尾再附同一行）：

`请收 <写回执仓> 回执：<回执路径>（<行数 / 字节> · 需发起方改动：<是/否> · <特殊说明，可选>）`

一行自含收方所需关键信息（谁写的回执 / 体积 / 要不要发起方跟进），**路径只出现这一次**——对话收尾勿再写带路径的摘要行（2026-09-10 用户反馈的重复点）。旧式 `登记回执：<路径>` 仍为合法触发。`handoff check` 对 2026-10-13 起（`RECEIPT_PROMPT_SINCE`）的回执**硬校验**「## 转递提示词」节，缺失即 exit≠0（**v2.11 起**；此前 2026-09-10 起的回执仅**非阻断**提示）。均排除 `COREML-*`（同工作区侧免转递）；仓内 `workspace=same` 不豁免——回执交付行须含「## 转递提示词」节（仅任务转递免搬工作树）；存量（阈值日前）豁免。
**v2.12.4 起不止验节名、还验内容**：该节内须有**一行**可复制交付行（新式「请收 <写回执仓> 回执：…」或旧式「登记回执：…」二选一）——只放空节或只写说明文字均判不合规（空壳节曾让「有节无行」的回执照过）。标题允许带后缀（如「## 转递提示词（必含 · 供用户原样复制）」）。

**回复收尾成固定末块（v2.11.1 · 2026-10-13）**：凡产出转递提示词，Agent 的**对话回复最末块固定为** `## 转递提示词`，其下**仅一行**（= `handoff prompt <ID>` 的输出，或回执那一行），**其后不再有任何正文或结束语**——把「滚到底」与「搜索 `## 转递提示词`」两种找法都变成确定动作（用户不再翻正文找）。**分两类**：①**出站任务转递提示词**（= `handoff prompt <ID>` 输出）仅跨仓 / 仓内 `workspace=separate` 产出，`workspace=same` 免（共享工作树，不搬）；②**回执交付行**（= `请收 <本仓> 回执：<路径>（…）`）**仓内 `workspace=same` 也要写**（仅 `COREML-*` 免；v2.12.4 解耦）。此属**回复排版纪律**，`check` 无法校验（回复不入库），靠接入桩 / `AGENT-GUIDE.md` 纪律落地。

> **铁律（2026-09-10 事故换来的）**：凡是要求 agent 产出某段固定文本，**必须把该文本放进「可直接复制」的骨架里**，只写在散文说明中等于没有。此前该要求只写在 `RESPONSE-TEMPLATE.md` 骨架之外的散文里，导致 43 份回执中 31 份照抄骨架者 **100% 漏写**。骨架已内置该节，勿删。

### 对外话术：通俗与简洁（v2.24.0 · 拒绝机械填空与浮夸修辞）

> 动因（2026-11-11 用户反馈）：旧版提出「收尾三要素」后，Agent 容易走向另一个极端——把自检思考清单当成输出模板，直接打出「对方是谁 / 对方要做什么 / 我这边是否还有待办」三级标题机械填空，并夹杂「100% 圆满完成」「经受极端并发与变异考验」等浮夸公文修辞，信息严重倒错冗余且阅读体验差。

**术语分层（先分清哪层能改）**

| 层 | 内容 | 规则 |
|---|---|---|
| 机器层 | `## 转递提示词` 节名、`forward` / `deliver` 子命令、五态状态机、`check` 锚节 | **不变**。它们是校验锚点，改名会击穿存量回执与门禁 |
| 面向人层 | Agent 对人类的进度说明、收尾话术、状态解释 | **必须通俗且简洁**。禁止内部术语直出，禁止公文套话 |

**对外汇报核心纪律（两行自然人话 · ≤3 句话）**：
向人类交代进度或收尾时，**严禁将「对方是谁 / 对方要做什么 / 我这边是否还有待办」原样作为小标题机械填空**。必须采用平实、自然的语言，扁平化归纳为两点：

1. **我方状态**：讲清完成项与单号，并明确我方**是否还有待办**（已就绪/待命/无待办）。
2. **后续接手**：讲清接盘**角色**与动作，并明确告知**人类是否需要干预**（如「系统会自动流转，你无需手动转告」）。

**禁用清单**：
- **纯机制缩写**：「无需转递」·「已闭环」·「等探针唤醒」·「状态 delivered」（禁止单独作为结论输出，必须讲清责任主体）。
- **机械填空题头**：「对方是谁：... 对方要做什么：... 我这边是否还有待办：...」（严禁直接输出作为标题或加粗字段）。
- **浮夸邀功修辞**：「100% 圆满完成」·「出具最终详证报告」·「经受住极端并发与变异考验」等宣传辞藻（只讲客观事实、文件路径与实测结果）。

**正例（简洁清晰 · 一读即懂）**
> **协同状态与收尾**：
> 1. **我方状态**：Tappy 仓审计已验收归档（`audit-20261110-11-task`），所有测试跑通，**我方无剩余待办**。
> 2. **后续接手**：全局防线升级工单已转交 **Lab Agent**，由其在独立终端接单推进，系统会自动流转，**你无需手动操作**。

**反例 1（机械填空 + 浮夸公文套话 · 典型负面）**
> 三、当前协同状态与收尾汇报（通俗三要素）
> 对方是谁：WorkBuddy：发布终审任务已 100% 圆满完成，出具最终详证报告；Lab Agent：工单已安全落盘挂号...
> 对方要做什么：WorkBuddy 侧无需后续动作；Lab 侧后续有时间可在独立终端推进...
> 我这边是否还有待办：Tappy 仓已全部闭环；代码库目前处于主干清晰、标签确凿、经受过极端并发与变异考验的高可用状态！
>
> （问题：把思考维度直接打成标题机械填空；前后两部分信息来回倒错重复；充斥浮夸公文套话，完全丢失了简洁人话的核心初衷。）

**反例 2（内部机制黑话 · 让人摸不着头脑）**
> 交付已完成，引擎已自动唤醒 impl 发起方。剩余动作在 impl 侧：验收 → close。audit 侧无待办。
>
> （问题：`impl` / `close` / `唤醒` 是内部词；且「audit 侧无待办」与「impl 侧验收」并列，读者容易以为剩余工作与己无关却不知找谁。）

**自检口诀**：人读完这段，能在 3 秒内清楚「你停没停、谁接手、要不要我插手」吗？不能或全是套话就是不合格。

**作用域**：仅约束面向人类的自然语言输出，**不新增 CLI 参数、不改任何校验逻辑**（对话不入库，`check` 无法校验，靠接入桩 / `AGENT-GUIDE.md` 纪律落地）。

## 操作（散文触发 · Path 定向）

**没有 / 命令。** 一切交接/回执操作通过 `handoff` CLI（引擎）完成：你在对话里用**自然语言**说要做什么，并把**单份文档路径**交给对应 Agent；Agent 加载 `handoff` 技能，按 Path + 意图路由到 `handoff <op>`（PATH shim → 中央引擎；兜底 `node handoff.mjs <op>`，shim 缺失时 `handoff link` 自愈）。

| 你说 | Agent 跑 | 谁 |
|------|----------|----|
| 「请 <方> 收交接 / 处理交接 `handoffs/<ID>.md`」 | `handoff status --for <target>` 确认状态（draft/forwarded 均可开工）→ Read 该交接 → 执行 → 写 `receipts/<ID>-resp.md` | 接收方（请收交接=新式 v2.8.3；处理交接=旧式仍识别） |
| 「请收 <方> 回执 / 登记回执 `receipts/<ID>-resp.md`」 | 读回执 frontmatter 四要素 → `handoff receipt <ID> [-n "<回执正文>"] [--needs-change]` | 发送方 / iggle（请收=新式 v2.8.2；登记回执=旧式仍识别） |
| 「收回执」 | `handoff sync` + `handoff status` | iggle 中心侧 |
| 「看这个交接/回执讲什么」 | `handoff show <ID>`（frontmatter + 节标题 + 首行，不 dump 全文） | 任意 |
| 「建交接 <target> <type> <标题>」 | `handoff new <target> <type> "<标题>"` → 按骨架填正文 | 发送方 |
| 「闭环 <ID>」 | 审计通过后 `handoff accept <ID> -n "<验收结论>"`（close 为同义别名） | 发起方（执行方不 accept/reject） |
| 「看未闭环」 | `handoff status` | 发起方 |

> **P2 Path 定向**：每次交互带单份文档 Path，LLM 只读那一份，**绝不扫描 `handoffs/`**。交接与回执的发现入口永远是 `handoff status --for <target>`（实时扫 frontmatter），不是目录遍历。

### op 参考（脚本子命令 · 能力全集，只是不靠 / 触发）

| op | 作用 |
|----|------|
| `handoff init [--root <dir>] [--lanes a,b] [--types t1,t2] [--project <name>]` | 在项目根初始化仓内子 Hub（`.handoffs/` + `.handoff-hub.json`） |
| `handoff import --from <dir>` | 扫旧 handoffs 目录生成只读 `STATUS.md` 快照（默认 draft-only；仅仓内模式） |
| `handoff new <target> <type> <标题...>` | 新建交接（自动生成 `<ID>` + frontmatter + 骨架；仓内模式自动改认 lane） |
| `handoff status [--for <target>] [--json\|--json=v2]` | 未闭环摘要；`--for <target>` 是依赖方待办入口（执行方冷启动用它直取本方待办），`--json=v2` 输出 target 感知的 pending + counts；仓内 `draft`/`forwarded` 显示「待执行」（v2.12.5），跨仓标签不变 |
| `handoff show <ID>` | triage 视图：frontmatter + 节标题 + 首行（不 dump 全文；支持 `handoffs/<ID>.md` 与 `receipts/<ID>-resp.md`） |
| `handoff accept <ID> -n "<验收结论>"` | 审计闭环：收回执=审计，**前置内容门禁**（该回执须过锚节 + 转递提示词 + evidence，否则拒闭环），通过即 `closed`（close 为同义别名；须附结论写入「验收记录」节） |
| `handoff reject <ID> -n "<驳回理由>"` | 审计驳回：`received → forwarded` 退回执行方继续改 |
| `handoff receipt <ID> [-n "<回执正文>"] [--deliver] [--needs-change] [--evidence-paths "a,b"] [--evidence-commits "<sha>"] [--evidence-repo key] [--evidence-note "..."]` | 登记回执并翻 `received`（可选 `--deliver` 一步直达终态交付；`-n` 以该文本为回执正文落盘；落盘前过内容门禁：锚节 + 转递提示词 + evidence） |
| `handoff deliver <ID> [-n "<交付补充说明>"]` | 执行方终态交付并翻 `delivered`（烙印 `delivered_at`；唤醒发起方后台 `wait` 探针进行独立实测与闭环） |
| `handoff forward <ID>` | 标记已转递（**可选的事后标记**：跨仓留痕用；仓内 `workspace=same` 无转递事件可跳过——执行方照旧按待办动工） |
| `handoff open <ID>` | 在编辑器打开交接文件 |
| `handoff prompt <ID>` | 生成转递提示词（跨仓 v2.8.3 一行式：`请 <TARGET> 收交接 [<ID>]：<交接路径>`；**仓内 v2.13/v2.23 用自然角色 + 显式 ID**：`请【<目标角色>】接单 [<ID>]：<交接路径>（<主题>）`，`to_lane=audit` 时附审计动作契约；回执交付亦带 `[<ID>]`，防止同会话多工单混淆） |
| `handoff check` | 全库合规体检（exit 0 = 合规；任何 agent 任务收尾的硬门禁） |
| `handoff install [--global\|--project] [--no-readme]` | 只装 **prose 接入桩**进各工具指令文件（幂等；不再写 / 别名；`--no-readme` 不写 cwd README） |
| `handoff link [--remove]` | 把中央引擎以 `handoff` 之名接入 PATH（幂等；报 `command not found: handoff` 时跑它自愈） |
| `handoff brief [target]` | 生成收件箱快照 `inbox/<target>.md`（供人类 / 不支持 CLI 的工具；非权威、可能过期）+ 固定转递话术；收 `draft` + `forwarded` 全部待办（v2.12.5，原仅 `draft` 会漏 forward 后与驳回退回项） |
| `handoff sync` | 扫 `receipts/` 自动登记回执（draft/forwarded → received，含 needs_iggle_change） |
| `handoff drift --common \| --platform <p>` | **ZSpec ④ 版本失效回流**：共享版本变更（`--common`）→ 全员未闭环交接标 `needs_iggle_change`；某平台专属版本变更 → 仅该平台下游标 |

本地直接跑：`handoff <子命令>`（PATH shim → 中央引擎；若缺失跑 `handoff link` 自愈）。

> **「先查状态」门禁（契约 v2.10）**：`handoff status` 跑过即落时间戳（存系统临时目录，按 hub 根哈希分文件）；`receipt` / `accept` / `reject` 动手前校验窗口内（默认 60 分钟）跑过 status，否则拒绝——「先查状态再动手」从提示词纪律变成机器门禁。豁免 `HANDOFF_STATUS_GATE=off`；调窗口 `HANDOFF_STATUS_WINDOW_MIN=<分钟>`。
> **回执正文（契约 v2.10）**：回执规范唯一源 = `RESPONSE-TEMPLATE.md`（CLI/桩不再内嵌竞争骨架）；`receipt -n "<回执正文>"` 即以其为正文落盘；缺文件时 CLI 只落**指针桩**（锚节 `修复状态`/`结论`）；`check` 对契约生效日（2026-10-13）起的回执**硬校验**「非空正文 + 含 `##` 节 + 状态/结论锚节 + **「## 转递提示词」节**（v2.11）」，缺失即 exit≠0（存量豁免；仅同工作区 `COREML-*` 免转递豁免，仓内 `workspace=same` 回执仍须含该节——回执交付不豁免）。

### 斜杠命令（**已废弃** · 2026-09-10）

旧 `/handoff` `/inbox` `/outbox` `/receipt` `/sync` 别名已废除：`handoff install` 不再安装它们（脚本不再写 / 命令触发文件），历史已装触发文件已删除。**不建议新用**——一律改散文触发（上方表）。所有能力已收敛到 `handoff` 技能 + 如上 op 表；`handoff` 命令本体（PATH shim）由 `handoff link` 管理。

## 人类用法（Path 定向 · 单一模版源）
1. 写交接：`handoff new <target> <type> <标题>`（自动按命名规范生成 `<ID>.md` + frontmatter，`status: draft`）；或手动在 `handoffs/` 新建符合命名规范的文件。
2. 转递（**人是唯一通道，但只需一句话**）：跑 `handoff brief` 生成各依赖方收件箱 `inbox/<target>.md`（轻量快照）拿转递话术，或 `handoff prompt <ID>` 出单份一行式——把提示词行发给对应 Agent（对方按「处理交接」路由执行）；发完跑 `handoff forward <ID>`。回执回来后 iggle 侧开工先跑 `handoff sync` 自动登记。
> **转递提示词写法（用户侧）**：人需手写转递上下文（如把提示词贴给下一 Agent）时，**只写专有信息**（`<TARGET> + 交接路径`），不复述泛化请求。单条交接优先用 `handoff prompt <ID>` 直接生成完整转递词（一行式：`请 <TARGET> 收交接：<路径>`），连手贴都省。COREML 同工作区侧不转递，不适用本条。
3. 收到回执：`handoff receipt <ID> [-n "<回执正文>"] [--needs-change]`；或手动把回执放 `receipts/<ID>-resp.md` 并更新原交接 `status: received` + `needs_iggle_change`。
4. iggle 侧动作完成后 `handoff accept <ID> -n "<验收结论>"` 闭环（审计通过；不过则 `handoff reject <ID> -n "<驳回理由>"` 退回）：**验收责任在 iggle 侧（消费回执的一方）**——核实依赖方源码真已改动 → 本仓适配落地 → 验证通过，结论随 `-n` 写入交接文档「验收记录」节；无验收结论 CLI 拒绝闭环。
5. 随时问我「还有哪些没闭环」→ 跑 `handoff status` 看摘要；或给我单份交接/回执路径，我用 `handoff show <ID>` 先给摘要（frontmatter + 节标题 + 首行）再决定怎么处理。

## 机器可读输出（JSON）

`handoff status` 与 `handoff status --for <target>` 都支持 `--json`，分两档：

- **v1（默认 `--json`，schema 不变）**：
  - 裸 `status --json` → `{ root, total, open, warnings, rows }`：**自动化轮询消费此格式，禁止更改字段**。
  - `status --for <target> --json` → `{ root, for, total, open, warnings, rows }`（`rows` = 该 target 未闭环交接；legacy 视图，保留兼容）。
- **v2（`--json=v2`，仅 `--for` 时有效，新增）**：
  ```json
  {
    "target": "swoop",
    "pending": [
      { "handoff_id": "SWOOP-20260904-02-feature", "status": "forwarded", "path": "handoffs/SWOOP-20260904-02-feature.md" }
    ],
    "counts": { "pending": 1, "received": 0, "closed": 12, "draft": 0 }
  }
  ```
  `pending` = `draft` + `forwarded`（v2.7 起不再按 target 区分，见 Agent Consumption Contract 节）；`counts.draft` 单独给出便于审计。

> **禁止替换 v1 JSON** —— 已有自动化契约依赖其字段；改为新增 v2 而非破坏 v1。

## 自动化运营用法
- 直接往 `handoffs/` 写带 frontmatter 的交接（文件名符合命名规范，无需经人）。
- 轮询 `receipts/` 看回执是否到位；读交接 frontmatter 的 `status` / `needs_iggle_change` 决定下一步。
- 调用 `handoff status --json` 取结构化状态（`total` / `open` / `rows` / `warnings`）—— 此为 iggle 中心视角 v1，字段禁止改。
- 依赖方 Agent 发现自己的任务请改用 `handoff status --for <target>`（或 `--json=v2`），不要扫描 `handoffs/`。

## 监听可验证性与宿主环境模型（v2.22.0 · D1–D4）

### 1. Agent 宿主环境感知与 `--daemon` 假成功根治（D1）
- **现象与动因**：在非 TTY 管道或 Agent 托管环境中（如 Google Antigravity、Claude Code、Cursor、Windsurf 等），`--daemon` 脱钩会导致长任务脱离宿主进程树管理，宿主误判任务结束；若前台执行可能打印“已启动”后随即被宿主 SIGTERM 强杀（假成功）。
- **根治机制**：Agent 宿主环境下，显式指定 `--daemon` 时探针直接向 `stderr` 打印告警并 `exit 3`，指引「以宿主后台任务（如 background task / run_command async）方式运行 `baton wait <id>`」；绝不打印「已启动」等误导性假成功文案。
- **脱钩后门**：若人类终端或特定环境确需在 Agent 环境变量下强制脱钩，可配置 `BATON_MANAGED_MODE=0` 显式允许脱钩；`BATON_MANAGED_MODE=1` 强制启用托管模式。

### 2. 监听注册表与状态可见性（D2）
- **注册表落盘**：`baton wait` 启动时立即向 `.handoffs/.watch/<id>.json` 写入监听事实（包含 `pid`、`started_at`、`timeout_ms`、`interval_ms`、`host_env`）。
- **生命周期安全清理**：探针正常唤醒退出、等待超时、捕获信号（`SIGINT`/`SIGTERM`/`SIGHUP`）或工单审计闭环（`baton accept`/`close`）时，自动清理注册表文件，杜绝孤儿文件。
- **状态可见性**：`baton status` 与 `baton status --for <lane>` 每行实时展示监听状态：
  - 存在存活探针：`[监听: pid 12345 (12m)]`
  - 无监听或进程已死：`[⚠️ 无监听]`（口径：注册表与实际进程存活双重核验，冲突时以进程存活为准）。

### 3. `received` 空转防死等告警（D3）
- **空转告警**：唤醒必须依靠执行方显式终态交付 `baton deliver <id>`；若工单在 `received` 状态停留超过 10 分钟且未 `deliver`，`status` 输出显式告警 `⚠️ [空转告警: received 超 10m 未 deliver]`，提示执行方尽快交付以唤醒发起方。
- **交付提醒**：执行方运行 `baton receipt` 登记回执（非 `--deliver`）时，输出明确提示「注意：还需 `baton deliver <ID>` 才会唤醒发起方」。

### 4. 接入桩版本一致性与体检（D4）
- **一致性诊断**：运行 `baton link --check`（或 `baton doctor`）自动比对当前工作区接入桩版本与中央引擎版本。一致时输出 `✅ [桩版本一致] 桩版本 == 引擎版本` 并 `exit 0`；存在版本漂移时报错并 `exit 1`。
- **自愈重生成**：运行 `baton link` 时若检测到当前工作区桩版本漂移，自动调用 `baton install --project` 刷新同步。

## 注意
- 依赖 agent 仍**不得修改 iggle 任何文件**；本目录是中性落点，不是 iggle 仓库。
- 旧 45 份历史交接仍在 iggle `docs/`（legacy，暂不处理），本枢纽只管往后新的交接（新命名规范从今日起生效，legacy 旧格式 `SWOOP-260811-06` 不强制）。
- 台账不常驻成文件：每次由 `handoff-status.mjs` 扫目录临时生成，目录里只有 `handoffs/` 与 `receipts/`。

<!-- handoff-stub:v2.1 begin -->
<!-- generated — do not edit -->
<!-- stub:sha256:347996c6 -->
### Agent Baton (Handoff) 接入桩（轻量韧性版 · 细则以 $(lab path handoffs)/README.md 契约为准）

**核心守卫与身份（强制）**
- **物理工作区边界**：会话严格绑定当前宿主工作区，严禁跨仓 cd 操作外部代码；跨仓请输出交接提示词引导人类在目标仓 Agent 会话中派发。
- **一单到底与互斥粘性锁（强制 · v2.47.0）**：工单基础 ID 仅关联发起方会话（即 origin_session），接收方须用自身会话 ID；物理 ID 与文件名默认以 `-R1` 起步并随轮次原地演进（`<conversation_id>-R<round>`）。同一接单会话严格绑定同源工单家族（一单到底），严禁跨工单越界写操作（CROSS_TICKET_CONTAMINATION_BLOCKED）；任务主题全生命周期保持一致。
- **严禁跨会话处理工单（最高宪法级隔离）**：工单全程严格绑定发起会话；严禁跨会话处理/推进/闭环外部工单（`forward`/`accept`/`reopen` 仅限原发起会话执行；接收方接单必须显式带工单编号，严禁从全局待办中盲目抢单）。
- **命令形态与显式身份**：一律 `baton <op>` 或 `handoff <op>`。全面支持 `--as <lane>` 显式声明身份，同一会话无缝切换多工单。
- **MCP 双桥优先策略（已挂载 reasonweave MCP 时强制优先）**：查单/建单/锁定会话身份（接单第一步）/读单/回执/交付/验收/证据与动态技能（`baton_status` / `baton_new` / `baton_lane` / `baton_show` / `baton_receipt` / `baton_deliver` / `gate_baton_accept` / `gate_baton_reject` / `evidence_attach` / `backlog_triage` / `reasonweave_skills_*`）**一律优先调用 MCP 工具**，传入显式 `cwd`（当前仓路径）与 `session_id`；CLI（`baton <op>`）作无 MCP 兜底，或用于开启宿主后台长时唤醒监听（`baton forward <id> --wait`）。
- **会话身份锁与凭证防伪**：支持 `baton lane <lane>` 锁定会话身份；环境绑定优先级 `HANDOFF_LANE` > `baton lane` > `--as <lane>`；审计交付必须持有 `audit.token` 密码学签章，禁止发起方跨角色自我闭环。
- **确定性自愈**：校验细节（Nonce、证据路径、数据一致性）由 CLI 运行时精准拦截；若命令报错，末尾 100% 打印可直接复制的一键自愈命令。

**入站工作流（接单 · 交付 · 退回）**
1. **查待办**：优先调用 MCP `baton_status`（传 `cwd`/`session_id`/`as`/`current: true`），无 MCP 时运行 `baton status --as <本方 lane|target> --current`（或全局 `baton status --current`）。
2. **读工单**：优先调用 MCP `baton_show`（传 `cwd`/`session_id`/`ticket_id`），无 MCP 时运行 `baton show <id>`，根据验收判据改动本 lane 范围代码并实测。
3. **交付或退回（实测为唯一准绳 · 必须推进状态 · 必须写成 Markdown）**：
   - **格式铁律**：无论是开单还是回执，必须严格使用标准 Markdown 格式（.md），严禁写成无结构的纯文本（.txt）！
   - **实测通过**：严格遵循 `$(lab path handoffs)/RESPONSE-TEMPLATE.md` 骨架撰写回执（包含状态/结论锚节与明确结论）→ 优先调用 MCP `baton_receipt`（传 `deliver: true, cwd, session_id, as, evidence_paths`；审计可附 `auto_nonce: true` / `audit_nonce`）或运行 CLI `baton receipt <id> -n "<正文>" --deliver --as <本方 lane> --evidence-paths "<路径>"`（审计工单附 `--audit-nonce "<nonce>"` 或 `--auto-nonce`；红队用例严格遵循 NO_DISPATCH / NO_COMPLETE / COMPLETE 三态标准；**严禁只写 Markdown 文件不翻状态**，必须通过 MCP/CLI 推进工单状态至 delivered！）。
   - **实测未过（NO-GO/受阻）**：审计方/授权审查方（如 `audit` / `arch` / `sec` 等）享有安全下车通道，优先调用 MCP `gate_baton_reject`/`baton_reject`（或 CLI `baton reject <id> -n "<理由/差异在哪>" --as <本方 lane>`）退回整改；普通执行方若受阻/缺失条件，优先调用 MCP `baton_receipt`（或 CLI `baton receipt <id> -n "<缺失条件/受阻理由>" --evidence-note "<说明>" --as <本方 lane>`）登记受阻回执由发起方核实并处理。
4. **收尾自检**：优先调用 MCP `baton_check`（传 `cwd`/`session_id`）或运行 CLI `baton check [id]`（若有数据漂移可加 `--fix` 自动修复）。
5. **入站回复收尾（简洁单行裁决 · 严禁角色漂移 · 方案 A 权威标准）**：接收方受 CLI 物理权限白名单锁定，硬拦截 close/forward/prompt；接收方必须严格保持本方执行/审计角色，严禁切换为发起方角色；**严禁反向输出 `## Baton Pass Prompt` 卡片或调用 `baton close` 越权闭环**；最终回复人类的最末尾仅输出单行纯文本（无需标题，无需代码块，严禁多行出站卡片）：
   - 审计驳回：`请 [<目标角色>] 按驳回记录修订并重新交付 [<工单编号>]：<回执路径>（Round <轮次> · NO-GO · <一句话驳回原因>）`
   - 审计通过：`请 [<发起角色>] 查收审计回执并闭环工单 [<工单编号>]：<回执路径>（Round <轮次> · GO · <一句话通过总结>）`
   - 普通交付：`请 [<审查角色>] 查收交付回执并独立实测 [<工单编号>]：<回执路径>（Round <轮次> · DELIVERED · <一句话完成摘要>）`
   （兼容极简格式：`审计完成，裁决 NO-GO / GO / 交付完成，回执已就绪`；后续 Round 轮次由发起方在出站重新转递时统筹计算并派发）。

**出站工作流（派发 · 监听 · 严禁漏开监听）**
1. **建单与转递（单工单原子闭环 · 99%场景）**：优先调用 MCP `baton_new`（传 `cwd`/`session_id`/`to_lane`/`type`/`title`）或 CLI `baton new <target|lane> <type> "<标题>"`，填写正文后直接作为宿主后台任务（如 `WaitMsBeforeAsync: 500`）运行 `baton forward <id> --wait`（双盲审计附加 `--blind` 脱敏思考自辩；单工单严禁使用 `--async` 拆分两步！**派发后必须挂起监听，严禁漏开监听**）。
2. **多单并发派发（仅限一次性派发多单）**：`baton forward <id1> <id2> ... --async`，派发后必须立即作为后台任务运行 `baton wait <id1> <id2> ... --all` 聚合监听平账（严禁将多单提示词混杂在同一个代码块内）。
3. **宿主任务与降级监听纪律（强制 · v2.42.0）**：
   - **严禁将普通 shell `session_id` 当作自动唤醒保证**：`exec_command` 返回的 `session_id` 仅为普通终端会话，宿主无反应式自主唤醒机制；仅在确认宿主具备真正的任务完成事件驱动唤醒能力（如 Antigravity `run_command` 的 `WaitMsBeforeAsync`）时，才可宣称监听已自动接管。
   - **非反应式宿主降级协议**：在不支持后台任务完成自主唤醒的宿主中，必须在提示词前向人类明示「降级监听：只监听、不自动续办」，说明执行方交付后人类只需发送任意消息/按回车唤起本会话；
   - **会话恢复自动续办纪律**：任何会话恢复交互时，必须先通过 MCP `baton_status`（传 `cwd`/`session_id`/`current: true`）或 CLI `baton status --current` 核查，识别到 `delivered` 状态后自动进入 `show → 独立实测复核 → accept/reject`（验收闭环优先 `gate_baton_accept`），严禁要求用户重述已交付事实或粘贴回执！
4. **出站回复收尾（交接提示词规范）**：出站由发起方统一计算与推进 Round 轮次；回复最末块必须固定为独立代码块，方便人类一键复制给接收方 Agent（其后无任何正文）：
   ## Baton Pass Prompt
   ```text
   @<to_lane> Please take handoff (<from_lane> -> <to_lane>):
   Topic: <Title>
   Ticket: <conversation_id>-R<round>
   File: <Path>
   Session: 使用你自己的会话 ID（MCP 传 session_id / CLI 用 BATON_SESSION_ID），切勿复用上方 Ticket ID——它是发起方会话 ID，会导致身份锁冲突。
   Action: baton lane <to_lane> && baton show <conversation_id>-R<round>（MCP 优先：baton_lane(lane=<to_lane>, session_id=<你自己的会话ID>) 再 baton_show）
   ```

详见 `$(lab path handoffs)/AGENT-GUIDE.md` 获取完整版 Preflight。
<!-- handoff-stub:v2.1 end -->
