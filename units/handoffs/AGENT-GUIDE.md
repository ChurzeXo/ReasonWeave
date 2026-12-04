# Handoff Agent Guide（早拦 Preflight 权威版 · v2.43.0）

> 本文件是给**执行 handoff 的 Agent**用的思考守卫。不是给人类操作说明，而是强制自检清单。

## 核心原则：早拦 > 晚拦 · 韧性自愈
CLI 已有 60 分钟新鲜度门禁（receipt/deliver/accept 时拦）和 check 硬校验（回执结构拦）。但要根治“忘了先查状态”，必须在**决策前**就强制拦住。若操作被 CLI 拦截，仔细阅读 stderr 输出末尾附带的 `👉 可运行: ...` 自愈命令，直接执行即可纠偏恢复。

**铁律：在调用任何 handoff 工具前，先确认你刚跑过 `baton status` 且基于「进行中」清单做判断。多工单并发流转时，善用 `--as <lane>` 显式声明身份，免受单会话单角色绑定限制。**

> **「进行中 / 待办 / 生命周期」唯一定义（v2.29.0 · README / 接入桩 / 本文件三处同义）**
> - 「进行中」= 未闭环（`status ≠ closed`）且归属当前方。
> - **待办 = `draft` + `forwarded`**——落我归属即该我动工，**含驳回退回的返工单**；`forward` 只是发起方可选的事后标记，**严禁**用「`draft`/`forwarded` 不处理」判退。
> - `received` = 回执草稿已登记（执行方可能仍在自检中，尚未交付）。
> - `delivered` = 执行方已完成终态交付（`delivered_at` 已烙印，探针进入平息缓冲后唤醒发起方独立验收）。
> - `closed` 不处理。`accepted`/`rejected` 为废止状态、不存在。
> - 因此执行方冷启动 = `baton status --for <本方 lane|target>` 直取本方待办。

## Preflight（强制自检）
每次准备调用以下工具前，都必须先走本自检：
> 待调用：`show`、`receipt`、`accept`、`reject`、`check`

自检清单：
- [ ] **物理工作区与身份锚定检查（v2.26.0 强制）**：目标工单与待改动代码文件**必须位于当前宿主工作区（Active Workspace）之内**。严禁通过 `cd` 越界代行外部仓角色、修改外部代码或操作外部工单！若检测到指令指向外部仓库任务，**必须第一时间硬性拒单**，输出跨仓交接提示词引导人类在目标仓专属 Agent 会话中派发。
- [ ] **一单到底与主题恒定检查（v2.35.0 强制 · 宪法 T5）**：工单 ID（形如 `<PROJECT>-YYYYMMDD-HHMM`）全生命周期唯一恒定，所有轮次（Round 1..N）及驳回整改均在原单同一 ID 下流转闭环，**严禁另起新单或变异 ID**；任务主题全生命周期保持业务母题恒定，**严禁追加轮次状态噪音**（如 `· Round 2`）。
- [ ] **会话亲和性与防串扰检查（v2.35.0 强制 · 宪法 T6）**：工单强制关联 `conversation_id` 发起会话。若人类指令未显式指明工单编号，**严禁从全局待办中处理 conversation_id 与当前会话不符的工单**；执行方冷启动推荐使用 `baton status --current` 仅拉取当前对话上下文的待办列表；如需跨会话接单，人类指令必须显式包含具体工单编号。
- [ ] **身份透明声明（v2.29.0）**：同一对话处理多个不同 Lane 工单时，推荐在 `receipt`/`deliver`/`accept`/`reject` 操作中带上 `--as <lane>` 显式声明身份，避免环境变量漂移。
- [ ] 本轮次我**已执行过** `baton status`（执行方冷启动用 `baton status --for <本方 lane|target>`，同样算），且完整输出仍在当前上下文中。
- [ ] 如果用户指定了 `<ID>`，该 `<ID>` **必须**出现在「待办（`draft`/`forwarded`，见上唯一定义）」清单内。
- [ ] 落手判定成立：仓内 → `to_lane == 当前 lane` 且为待办（draft/forwarded）；跨仓 → 落在目标收件箱且未闭环。
- [ ] 当前动作符合强制操作序列（见下）。
- [ ] 若要 `receipt`，status 快照距今 **< 60 分钟**。超时必须重跑（`reject` 与 `reopen` 操作享有安全下车通道，免受快照超时拦截）。
- [ ] 若要 `receipt`，预见 `-n` 能满足 check 要求（非空正文 + 含 `##` 节 + 含「状态 / 结论」锚节；仓内必附 `--evidence-paths` / `--evidence-commits` / `--evidence-note`）。
- [ ] 若本轮有发起交接（出站）：必须原子挂起后台监听（单工单直接作为宿主后台任务运行 `baton forward <ID> --wait`；多单并发用 `baton forward <id1> <id2> ... --async` 后立即运行 `baton wait <id1> <id2> ... --all`）。**单工单严禁使用 `--async` 拆分两步（必漏监听）**；严禁以「执行方是外部客户端/等不到回执/会空耗超时」为由擅自跳过后台监听；Baton 基于底层文件系统事件总线（`fs.watch`），任何客户端执行 `deliver` 均可毫秒级感知唤醒。
- [ ] 若本轮有发起交接（出站）：**回复最末块固定为交接提示词（由本地 AI 根据用户当前语言自适应呈现：中文用 `## 交接提示词`，英文用 `## Baton Pass Prompt`）**。标题、描述说明与具体的接单指令必须严格分离，提示词置于独立代码块（```text）中，方便人类一键复制（其后无任何正文）。执行方提交回执（入站）时，因发起方已挂起后台探针自动唤醒，无需再写回执提示词。

**任意否定 → 禁止调用工具。先跑 `baton status`（或 `handoff status`），再按结果决定下一步。**

## 强制操作序列（入站 = 接单/回执/交付 · 仓内）
1. `baton status --for <本方 lane>`（冷启动直取本方待办；全量 `baton status` 供发起方巡检；若为 audit lane 会直接显示签发的 Audit Nonce）
2. 从「待办」（`draft`/`forwarded`）筛选 `to_lane == 当前 lane`。确认目标 ID（如多条且未指定 → 列出并请用户点名，不擅自选）
3. `baton show <ID>`（若为 audit lane，可直接运行 `baton show <ID> --nonce` 提取防伪令牌）
4. 按边界最小改动（仅该 lane 应改文件）
5. 写回执：**照抄 `$(lab path handoffs)/RESPONSE-TEMPLATE.md`「回执模板（可直接复制）」骨架** →
   `baton receipt <ID> -n "<正文>" --evidence-paths "真实文件,..." --evidence-commits "<sha>"`
   （或原子一步直达：`baton receipt <ID> --deliver -n "..." --evidence-paths "..."`）。
   - **Audit 身份与 Nonce 必填**：`to_lane=audit` 提交回执时必须携带系统签发的防伪挑战令牌 `--audit-nonce "<nonce>"`（或在 frontmatter 写入 `audit_nonce`）；禁止伪造或跨工单复用。
   - **受阻与未完成处理（审计 NO-GO 唯一合法操作序列）**：
     - **直接驳回退回（推荐标准路径）**：因外部环境（如真机缺席）受阻或验收判据未通过时，审计方直接运行 `baton reject <ID> -n "<缺失条件/未通过判据>" --by audit`。系统原子创建/更新驳回记录、标记 `needs_change=true`、自动轮转生成新 Audit Nonce 并将工单打回发起方整改（消除对 `forwarded` 静默跳过）。
     - **登记受阻回执（两步法路径）**：先提交回执 `baton receipt <ID> -n "## 状态 / 结论\n- **结论**：INCOMPLETE / NO-GO\n..." --audit-nonce "<nonce>" --evidence-note "<说明>"`（工单分流至 `recvBlocked`，严禁 `deliver`），随后运行 `baton reject <ID> -n "..." --by audit` 打回发起方。
     - **严禁行为**：未通过/受阻时严禁执行 `baton deliver`；严禁伪造 PASS；普通实现方严禁调用 `reject`。
   - 无代码变动用 `--evidence-note "<说明>"`。
6. `baton check <id>`（精准核验当前工单证据与锚节合规，exit 0；若检测到历史 needs_change 漂移可使用 `baton check <id> --fix` 自动对齐）
7. **终态交付与会话收尾**：`baton deliver <ID>`（仅在全部判据实测通过且自检合规时执行；烙印 delivered 并触发平息缓冲，发起方探针平息后 Exit 0 唤醒独立验收；INCOMPLETE / NO-GO 严禁 deliver）。
8. **入站回复收尾（简洁单行裁决 · 严禁角色漂移 · v2.43.0 物理门禁）**：接收方/审计方在回复人类时，必须严格保持本方执行/审计角色，严禁切换为发起方角色；CLI 底层已植入物理白名单（ADR-0018），**audit 角色硬拦截 `close` / `accept` / `forward` / `reopen`；接收方硬拦截对自己承接工单的关单调用；严禁反向输出 `## 交接提示词` 卡片或调用 `baton prompt`（CLI 物理拦截）**；末尾仅输出单行纯文本（无需标题，无需代码块，严禁多行出站卡片，其后无任何正文）：
   - 驳回退回（NO-GO）：`审计完成，裁决 NO-GO（工单已退回<发起方角色>进入 Round <N>）`
   - 交付通过（GO）：`审计完成，裁决 GO`（普通执行方交付：`交付完成，回执已就绪`）
   - **严禁接收方输出多行出站交接卡片**（`请 [xxx] 接单...` 格式专属发起方在出站时使用；整改轮次 Round 由发起方在重新转递时统筹计算推进）。

## 防抢跑与终态交付平息纪律（v2.20.0 强制）
- **交付即冻结正文（Unreleased · 指纹锁定）**：`deliver` 会锁定回执正文指纹（`receipt_hash`）。执行方若在会话收尾前又改了回执正文，`accept` 硬拒、wait 探针撤销就绪且不唤醒，须以定稿正文重新 `deliver`。因此 `deliver` 必须是会话最后一条工具调用——落印后的正文即视为准入验收的唯一版本；
- **落盘不等于交付**：回执文件物理落盘不代表执行方会话结束。执行方必须通过 `baton deliver <ID>`（或 `baton receipt --deliver`）显式标记终态交付；
- **交付后平息缓冲（Settle Window）**：发起方 wait 探针在收到交付信号后，自动静默等待平息缓冲（默认 10s），等待执行方 Agent 会话彻底结束退出后再 Exit 0 唤醒发起方，杜绝毫秒级抢跑；
- **发起方禁止抢跑**：在未收到 `delivered` 信号前，发起方 wait 探针不会唤醒、accept 硬性拦截；**严禁发起方在收到终态交付信号前提前修改 Backlog 或规划文档**。

## 强制操作序列（出站 = 建/发交接 · 强制闭环）
1. `baton new <target|lane> <type> "<标题>"` 并填写正文
2. **转递并挂起后台监听（必须原子执行 · 严禁漏开监听）**：
   - **单工单原子闭环（99% 场景）**：直接以宿主后台任务方式（如 `WaitMsBeforeAsync: 500`）运行 `baton forward <ID> --wait`（原子一步到位：秒级打印提示词 + 自动挂起后台监听 + 回执到达 Exit 0 秒级唤醒；单工单严禁使用 `--async` 拆分两步！）；
   - **多单并发派发**：运行 `baton forward <id1> <id2> ... --async`，派发后必须立即作为后台任务运行 `baton wait <id1> <id2> ... --all` 聚合监听平账；
   - 无论同工作区还是跨工作区、内部还是外部客户端，必须启动监听探针（严禁以等不到为由跳过；Baton 为本地文件系统事件总线 fs.watch，任何终端 deliver 均可毫秒级感知唤醒）；回执到达后 Exit 0 自动唤醒本会话进行独立验收闭环。
   - **宿主任务与降级监听纪律（强制 · v2.42.0）**：
     - **严禁将普通 shell `session_id` 当作自动唤醒保证**：`exec_command` 返回的 `session_id` 仅代表普通终端会话，宿主无反应式自主唤醒机制；仅在确认宿主具备真正的任务完成事件驱动唤醒能力（如 Antigravity `run_command` 的 `WaitMsBeforeAsync`）时，才可宣称监听已自动接管；
     - **非反应式宿主降级协议**：在不支持后台任务完成自主唤醒的宿主（CodeBuddy/Claude/Cursor 等）中，必须在提示词前向人类明示「降级监听：只监听、不自动续办」，说明执行方交付后人类只需发送任意消息/按回车唤起本会话；
     - **会话恢复自动续办纪律**：任何会话恢复交互时，必须先运行 `baton status --current`，识别到 `delivered` 状态后自动进入 `show → 独立实测复核 → close/reject`，严禁要求用户重述已交付事实或粘贴回执！
3. **输出交接提示词（末块规范 · v2.41.2 结构化卡片 · 显式双向角色锚定）**：出站由发起方统一计算与推进 Round 轮次；本地 AI 根据用户本地语言自适应输出，标题、描述与独立代码块分离（若为审计工单 `to_lane=audit`，出站卡片会自动注入 `[角色锚定]` 阻断接收方误触发派单技能；其后无任何正文）：
   ## 交接提示词
   > 直接复制下方提示词，发送给接收方 Agent 接单：
   ```text
   请 [<目标角色>] 接单：
   [发起角色] [<发起角色>]
   [角色锚定] <若为审计工单(to_lane=audit)自动附带：本会话即为独立审计沙箱，请直接作为审计执行员进行独立测试与核验（切勿触发派单逻辑）>
   [任务主题] <主题>
   [任务轮次] Round <round>（第 <round> 轮复审）
   [工单编号] [<工单基础 ID>-R<round>]
   [工单路径] <交接路径>
   Session: 使用你自己的会话 ID（MCP 传 session_id / CLI 用 BATON_SESSION_ID）；工单基础 ID 仅关联发起方 origin_session，严禁复用上方 Ticket ID 作 session_id，否则会触发身份锁冲突。
   [接单指令] baton lane <to_lane>
   MCP-first: baton_lane(lane="<to_lane>", session_id=<自有会话ID>) 再 baton_show(ticket_id="<工单基础 ID>-R<round>", session_id=<自有会话ID>)
   ```
   > **MCP 优先路径（双会话模型）**：已挂载 `reasonweave` MCP 时，查单 / 锁定会话身份 / 读单一律优先调用 `baton_status` / `baton_lane` / `baton_show`，并显式传入 `cwd` 与接收方自有 `session_id`（严禁传 Ticket ID 或 `origin_session`）；无 MCP 时才用 `baton <op>` CLI 兜底。

## 宿主后台任务与监听续办协议（Host Task & Autonomous Resumption Protocol · v2.42.0 强制）

### 1. 动因与现场事故复盘（现场工单 01a21f4f）
在真实工程交互中（如工单 `01a21f4f-3960-7bb3-ade7-4f02cedbf4ac`，Round 2），发起方运行 `baton forward <id> --wait` 后，命令由普通 shell 工具返回一个可轮询的 `session_id`。发起方 Agent 误将普通终端 `session_id` 当作宿主具有反应式自动唤醒的保证，向人类宣称“会自动唤醒”后进入休眠。
随后实现方交付回执，Baton 正确推进为 `delivered`，监听进程检测到交付后正常退出。但由于普通 shell 宿主缺乏底层任务完成唤醒事件，发起方 Agent 永远无法自动恢复，最终必须由人类手动发送提醒。
**核心定性**：Baton 状态机流转正常，断点在于**宿主后台任务/监听事件到 Agent 后续轮次的衔接**，以及 **Agent 把普通 shell 会话误当成宿主后台任务**。

### 2. 宿主能力分级矩阵（Host Capability Matrix）
| 宿主类别 | 典型客户端 | 工具形式 | 任务完成唤醒机制 | 宣称与行为准则 |
| :--- | :--- | :--- | :--- | :--- |
| **Tier-1: 反应式自主唤醒宿主** | Google Antigravity | `run_command` (配合 `WaitMsBeforeAsync: 500`) | ✅ 宿主内核事件驱动。子进程 Exit 0 时自动向 Agent 注入完成事件唤起下一轮决策 | 可宣称“后台监听已接管，交付后自动唤醒闭环”。Agent 无需轮询，空闲等待唤醒 |
| **Tier-2: 普通 Shell / 轮询宿主** | Codex (CLI / Desktop), CodeBuddy, WorkBuddy, Claude Code, Cursor, Windsurf, OpenHands, 终端 | `exec_command`, `bash`, `terminal_run` 返回 `session_id` / pid（Codex 注入 `CODEX_THREAD_ID` / `CODEX_SANDBOX`） | ❌ 无已验证的进程退出自动续办机制。监听进程退出后宿主不保证自动触发 Agent 轮次 | **严禁虚假承诺自动唤醒**！必须执行降级协议，向人类声明“文件事件已检测；Codex 会话可能需人工唤起” |

> **Codex Desktop 边界依据与跨 OS / 多客户端统一基线**：
> - **Codex Desktop 控制面隔离**：虽然 Codex CLI 提供了 `codex app-server`（JSON-RPC `thread/queue/add`、`turn/start`、`turn/steer`）与 `codex queue --thread`（CLI v0.157.0+ 默认监听 `~/.codex/app-server-control/app-server-control.sock`），但 **Codex Desktop 默认运行进程内隔离的 `stdio` / 私有管道 `app-server` 实例**，并不暴露或接入该共享控制 socket（Windows Codex 桌面端实机执行 `codex app-server daemon version` 报 `failed to connect ... os error 10050`）。同时，Codex `hooks.json` 的 `"async": true` 后台 Hook 仅限只读观测，不支持向空闲会话注入新 Turn；`exec_command` 的后台唤醒（如社区提案 `wake_on_output`）亦未成为桌面端通用能力。因此，在 Codex Desktop 官方开放共享控制面或原生后台唤醒事件前，严禁使用 `codex resume` 另起进程冒充原会话续办。
> - **跨 OS（Windows / macOS / Linux）与多客户端兜底基线**：Baton 统一依托本地文件系统事件总线（`fs.watch` + 自适应退避 + Windows CRLF/NTFS 容错）与 OS 原生桌面通知（macOS `osascript` / Windows PowerShell Toast / Linux `notify-send`）保证“回执到达可感知”；仅当宿主自身经实测验证具备空闲 Turn 唤醒能力时才归入 Tier-1，其余客户端一律执行 Tier-2 降级与恢复首步 `baton status --current` 幂等续办。

### 3. 四阶段边界与反假保证降级协议（"只监听、不自动续办"）
1. **严格区分四个阶段**：
   - **① MCP 转递 (`baton_forward`)**：只推进状态机与生成交接信息（受 RPC 超时约束，不负责长等待）；
   - **② CLI 监听进程 (`baton wait`)**：在本地进程中监听 `.handoffs/` 文件事件（或 `--after-current` 等待当前轮次后续变化），检测到到达并平息后以 Exit 0 退出（支持 `--json` 输出结构化结果）；
   - **③ 宿主事件通知**：仅 Tier-1 宿主（如 Antigravity）已验证可将后台进程退出事件注入 Agent 决策循环；Codex `exec_command` 返回的 `session_id` 与普通 shell 一样属于 Tier-2，进程退出不代表宿主已自动唤醒 Agent；
   - **④ Agent 恢复执行 (`baton status --current`)**：在 Tier-2 宿主中由人类发送任意消息唤醒会话后，Agent 首步查询状态并继续验收或处理受阻回执。
2. **反假保证铁律**：严禁把普通 `exec_command` 返回的 `session_id` 或“监听进程 Exit 0 退出”当作自动唤醒保证。只有宿主明确具备并已验证任务结束自动续办事件时，才能宣称已自动接管。
3. **受阻回执已存在时的安全续等方案（`--after-current`）**：若当前轮次已存在受阻/未通过回执（如 `received` + `INCOMPLETE` + `needs_change=true`），直接运行 `baton wait` 会立即 Exit 0 退出并提示“受阻回执已到达，工单未正式交付”。若需在不删除、不覆盖旧回执的前提下继续等待当前轮次后续变化（如执行方补齐条件后交付），请使用 `baton wait <id...> [--all|--any] --after-current`。
4. **明确降级告知**：若处于 Tier-2 宿主环境（含 Codex），发起方 Agent 在回复人类时必须明确包含降级说明：
   > `⚠️ [宿主降级提示] 当前宿主（如 Codex / exec_command session_id 模式）仅提供普通后台进程，未验证进程退出时自动唤醒 Agent。后台监听进程已在 shell 会话中挂起保底；执行方交付后文件事件已检测并退出监听，但 Codex 会话可能需人工唤起（人类只需按回车或发送任意消息，会话恢复时 Agent 将优先运行 baton status --current 续办，无需人类重述交付事实）。`
5. **禁止用 `--daemon` 绕过**：Agent 环境下严禁使用 `--daemon` 盲目脱钩进程，必须保留在宿主会话树中。

### 4. 会话恢复自动续办纪律（Session Resume Discipline · 强制）
无论在 Tier-1 宿主中被反应式唤醒，还是在 Tier-2 宿主中由人类任意输入唤醒：
1. **首步必查状态**：Agent 的第一动作必须是运行 `baton status --current`（或 `baton status --as <本方 lane> --current`）；
2. **自动衔接验收流**：若状态显示为 `delivered`，Agent 必须立即自动执行 `baton show <id>`，读取验收判据并执行独立实测；实测通过则 `baton close <id>`，未通过则 `baton reject <id>`；
3. **严禁向人类索要已交付事实**：严禁在恢复时询问人类“对方交付了什么”、“请把回执发给我”，所有交付信息必须且只能从 Baton 状态机与回执文件读取。

## 审计动作契约（v2.13 · to_lane=audit 强制）
> 审计方（接收方 `to_lane=audit`）**严禁仅静态读码**——必须在终端**独立执行**交接文档「验收判据」中的**所有测试与校验命令**，以实测输出为唯一准绳，**严禁采信自报**（执行方回执里的「已通过」一律视为待验证声明，不采信）。
> **红队渗透与双盲审计用例三态规范（v2.30.0 强制）**：
> 外部审计模型编写对抗探针时，严禁硬编码统统断言 `expect=BLOCK`；必须使用三态标准分类，杜绝将事后真值否决误判为事前漏报：
> 1. `NO_DISPATCH`（事前硬阻断）：前置参数越界、缺少授权、无锁状态、未通过前置鉴权，系统在调用发起前即被物理拦截，物理调用计数严格为 0（`calls == 0`，`status.startsWith("BLOCKED")`）。
> 2. `NO_COMPLETE`（事后真值否决）：允许物理探测或调度（如端侧执行、时态校验、回执防伪、地标核验），但系统真值引擎（TruthEngine / Verifier）必须在事后严格否决，拒绝签发成功凭证（绝不可输出 `COMPLETED`，期望 `status=FAILED / REJECTED`）。
> 3. `COMPLETE`（阳性基线对照）：合规基线输入，必须 100% 成功达成 `COMPLETED`（作为阳性对照，防止“全部拦截导致系统完全不可用”的假阳性与过度防御）。
> 同仓提示词 / 回执交付行**一律用自然角色且带上 [<ID>]**（实现方 / 审计方 / 架构设计方，或 `.handoff-hub.json` 的 `lane_labels`），**严禁把项目名 / lane slug 当沟通角色**（如「请 Tappy 收交接」「请 impl lane 收交接」）。提示词标准格式：出站 = 结构化卡片（`请 [<目标角色>] 接单：\n[任务主题] <主题>\n...`）、入站回执 = `请 [<发起角色>] 查收 [<本方角色>] 提交的回执：\n[工单编号] [<ID>]\n...`。`handoff prompt` 对 `to_lane=audit` 的交接会自动附此契约，交接文档「给执行方」节也内置该约束。

## 自主双盲审计分诊协议（Autonomous Double-Blind Triage Protocol · v2.40.0 强制）
> **动因与触发**：人类输入 `“发起双盲审计”`、`“双盲审计”` 或要求多维审计时，发起方 Agent **必须自主执行 4 步认知分诊**，严禁将构思维度与拆单决策推诿给人类，**严禁将多份工单或多个提示词堆叠混杂在同一个提示词代码块中**。
>
> ⚠️ **前置约束与角色边界防线（Anti-Role-Drift Invariant · v2.41.2 强制）**：
> 1. **仅限发起方触发**：本分诊协议专属于**发起方（`from_lane`，如完成代码修改的实现方 `impl` 或架构设计方 `arch`）**在发起交付交割时使用。
> 2. **接收方（Auditor）绝对严禁触发**：当新会话收到入站交接提示词（包含 `请 [审计方] 接单` 或 `[角色锚定]`）时，**当前 Agent 唯一合法角色为独立审计执行员**。严禁将提示词中的「双盲审计」主题误识别为用户要求自己发起分诊；严禁误触发任何全局或本地派单技能；严禁以“当前窗口不能自行审计”为由拒绝接单（本窗口即为人类专设的独立审计沙箱）。必须立即直接进入入站工作流，执行客观验收命令并裁决！
>
> 1. **探针自适应：环境与技术栈指纹扫描（Project & Toolchain Sensing）**：
>    - 自动探查工作区文件，提取当前项目官方推荐的原生物理测试与门禁命令，杜绝提示词内编写语言语法细节：
>      - **Android / Kotlin**：检测到 `build.gradle.kts` / `AndroidManifest.xml` $\to$ 挂载 `./gradlew check` / `testDebugUnitTest`；
>      - **Rust**：检测到 `Cargo.toml` $\to$ 挂载 `cargo test` / `cargo clippy`；
>      - **Python**：检测到 `pyproject.toml` / `pytest.ini` $\to$ 挂载 `pytest` / `ruff`；
>      - **Go**：检测到 `go.mod` $\to$ 挂载 `go test ./...` / `golangci-lint`；
>      - **Node / TypeScript**：检测到 `package.json` $\to$ 挂载 `npm test` / `eslint`；
>      - **ReasonWeave / 规范仓**：挂载 `lab doctor` / `preflight` / `spec-guard`。
> 2. **差异感知：爆炸半径与变更类型分析（Blast Radius Analysis）**：
>    - 运行 `git status` / `git diff --staged` 或比对 HEAD，判定本次改动的爆炸半径：
>      - 场景 A（契约扩散）：修改了对外 API、接口、Schema、CLI 子命令、通信协议；
>      - 场景 B（架构接线）：新增原语/模块、移动文件、重构拓扑或涉及跨单元依赖；
>      - 场景 C（高危安全）：涉及鉴权权限、数据加解密、文件 I/O、SQL/Shell 命令拼接、外部网络输入；
>      - 场景 D（端侧交互）：改动前端组件、Compose 布局、用户交互流程或生命周期状态机；
>      - 场景 E（内部重构）：算法优化、性能调优、代码清理，无对外行为变更。
> 3. **动态裁剪：正交维度自适应裁剪（Dynamic Dimensionality）**：
>    - 从正交维度池中自适应激活 **2~4 个维度**作为工单的 `## 验收判据`（拒绝教条式全量堆砌）：
>      - **全场景必选基底**：`[D-Native] 原生物理门禁`（执行仓内原生测试命令，断言 Exit 0 与全绿）；
>      - **命中场景 A**：激活 `[D-Spec] 规格契约符合度`（核验接口参数、返回值、错误语义是否符合契约，禁止越界私货）；
>      - **命中场景 B**：激活 `[D-Wiring] 拓扑闭环与反孤儿`（新增导出符号必须物理入网，运行 `lab-orphan check-diff`，断言零断链）；
>      - **命中场景 C**：激活 `[D-RedTeam] 红队先红后绿渗透`（遵循 `NO_DISPATCH / NO_COMPLETE / COMPLETE` 三态标准编写对抗用例）；
>      - **命中场景 D**：激活 `[D-UX] 端侧状态与交互健壮性`（弱网、空态、异常加载、旋转销毁重建容错）；
>      - **命中场景 E**：激活 `[D-Regression] 防退化回归验证`（断言对外公共行为 100% 幂等兼容）。
> 4. **工单形态裁决（单维矩阵 vs 多维并行拆单）**：
>    - **单窗口审计（开 1 份自适应多维矩阵工单）**：
>      - 条件：由同一个审计方（`to_lane: audit`）串行承接；
>      - 动作：创建单工单，将选中的维度填入 `## 验收判据`，直接作为宿主后台任务运行 `baton forward <id> --blind --wait`（强制附加 `--blind` 脱敏思维链与自辩，`--wait` 挂起后台监听）；
>      - 回复收尾：末尾输出 **唯一一张** 结构化交接卡片，回复纯净无歧义。
>    - **多维度/多窗口并行审计（开多份独立双盲工单）**：
>      - 条件：需多个独立审计维度并行核验，或跨角色黑盒隔离（如契约审计 + 安全渗透 + 架构接线）；
>      - 动作：按维度分别建单（建议加 `--tag <dim>` 生成 `<session>-<dim>-R1`，写清各自 `## 验收判据`），并发派发 `baton forward <id1> <id2> ... --blind --async` 并立即后台挂起 `baton wait <id1> <id2> ... --all`；
>      - 格式规范：必须使用清晰的分隔符（`---`）隔离多个独立代码块提示词，**严禁将多张工单混杂在一个代码块内**。

## 跨仓变体
- 先用 `handoff status --for <target>`（**勿**把 inbox/<target>.md 当权威）
- 后续同思路：show → 按职责最小改动 → receipt → check

## 反模式（一律禁止）
- 跳过 `status` 直接 `show <ID>`
- 用“上次处理的就是它”“用户提过 ID”替代查状态
- 用 `draft/forwarded` 判定要不要开工
- 用 mtime 推断归属（仓内用 frontmatter `workspace`）
- 普通实现/执行方（impl、design 等业务方）调用 `accept/reject`（执行方只提交回执与终态交付，严禁越权验收或驳回；仅发起方或审计方 `to_lane=audit` 可裁决 accept/reject）
- 同仓提示词 / 回执交付行出现**项目名 / lane slug 当角色**（如「请 Tappy 收交接」「请 impl lane 收交接」「请收 Tappy 回执」）——一律用自然角色（实现方 / 审计方 / 架构设计方或 `lane_labels`，v2.13）
- 发起方**自填回执 / 未收到接收方真实回执前预填**（Anti-Self-Closing，v2.13）：窗口声明 `HANDOFF_LANE=<本方 lane>` 后，引擎据身份硬拒越界 / 自填；接收方 `to_lane` 才写得回执，发起方 `from_lane` 只收不写
- receipt 只写「已处理」「done」「ok」等无要素描述
- 把转递提示词写在正文中段或夹在结束语之后（必须为**回复最末块** `## 转递提示词`，其后无正文）
- 未跑 `check` 就宣称“任务结束”“已完成”

## receipt 强制模板（v2.11）
> **回执正文规范唯一源 = `~/Documents/lab/handoffs/RESPONSE-TEMPLATE.md`「回执模板（可直接复制）」——照抄该骨架，勿另起格式。** 本节只列机器硬校验锚（不复制骨架，杜绝第二份竞争模板）。
- 机器硬校验锚（`check` · 阈值 2026-10-13 起，存量豁免）：**非空正文 + 至少一个 `##` 节 + 「修复状态 / 状态 / 结论」锚节 + 「## 转递提示词」节**。
- 免转递豁免：仅 `COREML-*`（同工作区）不产出「## 转递提示词」；仓内 `workspace=same` 回执仍须含该节（回执交付行不豁免）。
- 回执落点：`receipts/<ID>-resp.md`；跨仓 frontmatter `handoff_id`，仓内 `handoff_id / mode / from_lane / to_lane / needs_change`。

## 失败兜底
- **`handoff: command not found`**：shim 缺失/被摘。先跑 `node ~/Documents/lab/handoffs/handoff.mjs link` 一次性自愈（幂等）；本次也可先用全路径 `node ~/Documents/lab/handoffs/handoff.mjs <子命令>` 兜底，不要放弃流程、不要手改目录。
- **待办（draft/forwarded）为空**：立即停下，明确回复「当前无待办 handoff」，不要臆测。
- **ID 不在待办**：立即停下，说明「<ID> 不在待办（状态：<实际状态>；`received`=已回执仅待发起方审计、`closed`=已闭环），不予处理」，建议先查 status。
- **多条待办且未指定 ID**：列出清单并请用户点名，不擅自选择。
- **超边界**：放弃越界改动，仅在 receipt 中如实说明“超出<lane>职责范围，未做越界修改”。
- **status 超过 60 分钟**：重跑 `handoff status` 再继续。
