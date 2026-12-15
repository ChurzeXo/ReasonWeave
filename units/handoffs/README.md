# 公共交接目录（Handoff Hub / Agent Baton）

> [消费方安装与升级](../../docs/sop/01-installation-and-onboarding-sop.md) · 存量仓先运行 `lab consumer inspect --json` 和 `lab consumer plan --json`。保留自定义载体和已有工单。

先用 `baton link --dry-run` 或 `baton link --remove --dry-run` 检查用户目录入口。不会替换未知文件、遍历 PATH 删除或自动刷新项目桩。仅在缺失或漂移时运行 `baton install --project`。

> 从正式安装或主工作区运行 `baton link`。附加 Git 工作树仅支持检查，避免工作树回收后命令失效。

> **跨仓/同仓 Agent 间任务交割像调 API 一样无损直达**  
> 拒绝人肉传话与上下文衰减。一条命令穿透仓库边界，接口与协作契约严密对齐，独立窗口双盲审计，事件驱动无感闭环。  
> 本地中立的交接枢纽，被 **iggle / Swoop / Prospero / Tappy / 一期一卉花** 与**自动化运营**共用。
> 不属于任何代码仓库；交接不出 iggle 仓库、回执不进 iggle 仓库（仍守 `AGENTS.md` 协作边界：依赖 agent 绝不改 iggle 文件）。
> **契约版本 Lockstep SSOT（ReasonWeave v2.1.6 · 2026-12-02）**：本文件是交接契约的**唯一真相源**——所有行为规则、命名规范、状态机只以这里为准；全仓通过 `package.json` + `bin/version.mjs` 统一 Lockstep 版本号，各仓库 `AGENTS.md` / `GEMINI.md` / `CLAUDE.md` 只允许放接入桩并由 `stub:sha256` 内容指纹解耦校验。
> **完整版本变更历史与踩坑记录已迁至 [`CHANGELOG.md`](CHANGELOG.md)**；本 README 仅保留当前有效契约与操作指南。

---

## 按角色冷启动 5 步速查（双会话模型 · macOS / Linux / Windows）

> **核心铁律**：工单基础 ID 仅关联发起方会话（`origin_session`），**接收方严禁复用工单 ID 当作自己的 `session_id`**，必须使用接收方当前自己的 Agent 会话 ID。

| 角色 | 1. 锁定/查状态 | 2. 建单或读单 | 3. 执行与派发/回执 | 4. 验收或自检 | 5. 收尾规则 |
|---|---|---|---|---|---|
| **发起方 (`impl`/`arch`)** | `baton status --current`（MCP: `baton_status`） | `baton new audit task "<标题>" [--body "<Markdown>"]`（MCP: `baton_new` 可传 `body`） | 正文可在建单时一次写入；随后运行后台监听：`baton forward <id> --wait` | 唤醒后 `baton show <id>` + 独立复核 → `baton accept <id> -n "..."`（MCP: `gate_baton_accept`） | 仅出站末块输出 `## Baton Pass Prompt` 卡片 |
| **接收方 / 审计方 (`audit`)** | **第一步**：`baton lane audit`（MCP: `baton_lane` 传自身 `session_id`） | `baton show <id>`（MCP: `baton_show` 传自身 `session_id`） | 独立实测判据；通过则 `baton receipt <id> --deliver --auto-nonce`（MCP: `baton_receipt`），未过则 `baton reject <id>`（MCP: `gate_baton_reject`） | `baton check <id>`（MCP: `baton_check`） | 末尾仅输出**单行纯文本裁决**，严禁反向建卡片或自闭环 |

### MCP 双会话端到端最短可运行示例

以下展示**接收方（`audit`）使用自身 `session_id`** 完成接单、读取、通过回执（或 NO-GO 驳回）与自检的完整 MCP 调用序列（`cwd` 在 macOS/Linux 下如 `"/Users/you/repo"`，Windows 下如 `"C:\\Users\\you\\repo"`）：

```jsonc
// 0. 前提：取你当前审计窗口自己的会话 ID（如 "audit-win-9f2a"），切勿复用工单号（如 "11112222-...-R1"）

// 1. 锁定本会话身份为 audit
{ "tool": "baton_lane", "arguments": { "cwd": "/path/to/repo", "session_id": "audit-win-9f2a", "lane": "audit" } }

// 2. 查看工单摘要与验收判据（只读，不绑死发起方身份）
{ "tool": "baton_show", "arguments": { "cwd": "/path/to/repo", "session_id": "audit-win-9f2a", "ticket_id": "<ticket_id>" } }

// 3a. 独立实测全部通过 → 一步提交回执并终态交付（audit 单自动注入 Nonce）
{
  "tool": "baton_receipt",
  "arguments": {
    "cwd": "/path/to/repo",
    "session_id": "audit-win-9f2a",
    "ticket_id": "<ticket_id>",
    "as": "audit",
    "deliver": true,
    "auto_nonce": true,
    "notes": "## 结论 (Verdict)\n- **结论**：GO — 所有验收命令实测 Exit 0。\n\n## 修复状态\n- 已核验无回归。\n\n## 验收证据\n- npm test: pass",
    "evidence_paths": "tests/example.test.mjs"
  }
}

// 3b. 独立实测未过（NO-GO）→ 退回发起方进入下一轮（自动演进 -R2 并轮转 Nonce）
{
  "tool": "gate_baton_reject",
  "arguments": {
    "cwd": "/path/to/repo",
    "session_id": "audit-win-9f2a",
    "ticket_id": "<ticket_id>",
    "as": "audit",
    "confirmed": true,
    "reason": "NO-GO：Windows 路径归一化用例仍未覆盖 CRLF 边界"
  }
}

// 4. 收尾体检（exit 0 即合规）
{ "tool": "baton_check", "arguments": { "cwd": "/path/to/repo", "session_id": "audit-win-9f2a", "ticket_id": "<ticket_id>" } }
```

---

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
5. **关窗锚点（ADR-0022）**：`continuation` 工单可带 frontmatter `anchor_commit`（上次成功关窗的提交 hash）。用 `baton anchor <id> --commit HEAD [--repo <path>]` 写入，CLI 会先校验该提交存在于目标仓当前历史。下次开窗由只读投影按 `anchor..HEAD` 计算完整增量；anchor 缺失只作有限预览，不可达/不在历史则判 `BLOCKED`，禁止宣布干净交接。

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

### op 参考（脚本子命令 · Baton / Handoff 能力全集）

> CLI 入口为 `baton <op>`（同义别名 `handoff <op>` / `agent-baton <op>`）；若已挂载 `reasonweave` MCP，一律优先调用对应的 MCP 工具（传入显式 `cwd` 与各自窗口的 `session_id`）。

| op | 作用 |
|---|---|
| `baton init [--root <dir>] [--lanes a,b] [--types t1,t2] [--project <name>]` | 在项目根初始化仓内子 Hub（`.handoffs/` + `.handoff-hub.json`） |
| `baton lane [<lane> \| --clear] [--json]` | 锁定或查看当前会话角色（接单第一步，防止跨角色伪装或夺舍） |
| `baton new <target\|lane> <type> <标题...> [--body <Markdown>\|--body-file <path>]` | 新建交接（生成 `<conversation_id>-R1` + `origin_session` + frontmatter；可在 draft 创建时一次写入自定义 Markdown 正文） |
| `baton status [--as <lane> \| --for <target>] [--current] [--active] [--json\|--json=v2]` | 查看未闭环待办；`--current` 过滤本会话，`--as <lane>` 显式切换视角 |
| `baton show <ID>` | triage 视图（只读）：frontmatter + 节标题 + 首行 + 权能横幅（含 `origin_session`/`assignee_session`） |
| `baton forward <ID...> [--wait \| --async] [--blind] [--round <N>]` | 转递工单并刷新提示词；单工单在 Agent 环境下强制配合 `--wait` 挂起监听 |
| `baton wait <ID...> [--all \| --any] [--timeout <dur>]` | 后台监听 `delivered` 唤醒信号（支持单单与多单聚合监听） |
| `baton receipt <ID> [-n "<回执正文>"] [--deliver] [--auto-nonce] [--as <lane>] [--needs-change] [--evidence-paths "a,b"] [--evidence-commits "<sha>"]` | 登记回执（`--deliver` 一步直达终态；`audit` 角色可配 `--auto-nonce`）；落盘前校验结论锚节与实测证据 |
| `baton progress <ID> --as <lane> --state in_progress|blocked --summary "..."` | 向开放的仓内工单追加进度；支持 `--next`、`--evidence-paths`、`--rejected`，不改变生命周期状态 |
| `baton deliver <ID> [-n "<交付补充说明>"] [--as <lane>]` | 执行方终态交付并翻 `delivered`（写入 `assignee_session` 与 `delivered_at`，唤醒发起方） |
| `baton accept <ID> -n "<验收结论>" [--as <lane>]` | 发起方验收闭环（同义别名 `close`；校验 `origin_session` 与回执结论，通过即 `closed`） |
| `baton reject <ID> -n "<驳回理由>" [--as <lane>]` | 审查/发起方退回整改（演进轮次 `-R<N+1>`、清空 `assignee_session` 并轮转 Nonce） |
| `baton reopen <ID> -n "<重开理由>"` | 发起方将误闭环工单重开为 `forwarded` |
| `baton cancel <ID> -n "<取消理由>"` | 发起方取消未闭环工单并释放粘性锁 |
| `baton archive <ID> [--reason "..."]` | 归档已闭环/取消工单至 `.handoffs/archive/` |
| `baton check [ID] [--fix]` | 全库/单工单合规体检（exit 0 = 合规；`--fix` 自动修复漂移字段） |
| `baton install (--global \| --project) [--no-readme]` | 安装或刷新轻量接入桩到各工具指令文件（幂等，`stub:sha256` 指纹校验） |
| `baton link [--check \| --remove] [--dry-run]` | 将引擎接入 PATH 或校验桩/版本一致性（`--check`） |
| `baton prompt <ID>` | 打印 Option A 无缩进出站交接卡片（含 `Session:` 隔离声明） |
| `baton brief [target]` / `baton sync` / `baton drift` | 跨仓收件箱快照、自动登记与版本漂移回流标记 |

本地直接跑：`baton <子命令>`（PATH shim → 中央引擎；若缺失跑 `baton link` 或 `node $(lab path handoffs)/handoff.mjs link` 自愈）。

> **「先查状态」门禁**：`baton status` 跑过即落时间戳；`receipt` / `accept` / `reject` 动手前校验窗口内（默认 60 分钟）跑过 status，豁免 `HANDOFF_STATUS_GATE=off`。
> **回执正文（契约 SSOT）**：回执骨架以 `RESPONSE-TEMPLATE.md` 为唯一源，须包含 `## 结论 (Verdict)` 锚节及有效结论与证据声明；入站回复末尾仅输出单行纯文本裁决（已废弃旧版在入站回执中强塞 `## 转递提示词` 节的要求）。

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
- **一致性诊断（严格验收）**：`baton link --check` 比对当前工作区接入桩指纹与中央引擎。桩一致 → `🎉 桩指纹一致` 且 `exit 0`；桩漂移或无桩 → `exit 1` 并给出自愈指引（无桩提示 `baton install`）。`baton doctor` 为体检模式：无桩不失败但如实标注「桩指纹判定未执行」，**不得当验收证据**。仅使用 CLI 工具、不需要接入桩的仓可显式用 `baton link --check --engine-only` 跳过桩判定。

## 注意
- 依赖 agent 仍**不得修改 iggle 任何文件**；本目录是中性落点，不是 iggle 仓库。
- 旧 45 份历史交接仍在 iggle `docs/`（legacy，暂不处理），本枢纽只管往后新的交接（新命名规范从今日起生效，legacy 旧格式 `SWOOP-260811-06` 不强制）。
- 台账不常驻成文件：每次由 `handoff-status.mjs` 扫目录临时生成，目录里只有 `handoffs/` 与 `receipts/`。

### Worktree 策略转递

先核对主检出策略、origin 与远端 SHA，再执行 `baton forward ID --scope 'src/**,tests/**' --base origin/main --wait`。基准替换为项目策略指定分支，owner 取目标 lane。每张票据单独核验，范围不同请分开转递。WORKSPACE_BLOCKED 时核查票据状态、驱动输出及 scope show，保留现场，不可假设已派发。策略树用 workspace_id 延续首次登记，旧项目仍按轮次分配。

<!-- handoff-stub:v2.1 begin -->
<!-- generated — do not edit -->
<!-- stub:sha256:8f1709bd -->
### Agent Baton (Handoff) 接入桩（轻量韧性版 · 细则以 $(lab path handoffs)/README.md 契约为准）

**工作区治理（按项目启用）**：发现 .reasonweave/delivery.json 时，先核对任务、Scope、负责人和远端基准。worktree 票用 baton forward ID --scope GLOB --base origin/BASE --wait。交付前调用 reasonweave_delivery_status 或 baton-worktree delivery --json。CI 通过不授予合并、发布或回收权限。详见 ReasonWeave Playbook §29。

**核心守卫与身份（强制）**
- **物理工作区边界**：会话严格绑定当前宿主工作区，严禁跨仓 cd 操作外部代码；跨仓请输出交接提示词引导人类在目标仓 Agent 会话中派发。
- **一单到底与互斥粘性锁（强制 · v2.47.0）**：工单基础 ID 仅关联发起方会话（即 origin_session），接收方须用自身会话 ID；物理 ID 与文件名默认以 `-R1` 起步并随轮次原地演进（`<conversation_id>-R<round>`）。同一接单会话严格绑定同源工单家族（一单到底），严禁跨工单越界写操作（CROSS_TICKET_CONTAMINATION_BLOCKED）；任务主题全生命周期保持一致。
- **严禁跨会话处理工单（最高宪法级隔离）**：工单全程严格绑定发起会话；严禁跨会话处理/推进/闭环外部工单（`forward`/`accept`/`reopen` 仅限原发起会话执行；接收方接单必须显式带工单编号，严禁从全局待办中盲目抢单）。
- **命令形态与显式身份**：一律 `baton <op>` 或 `handoff <op>`。全面支持 `--as <lane>` 显式声明身份，同一会话无缝切换多工单。
- **MCP 双桥优先策略（已挂载 reasonweave MCP 时强制优先）**：查单/建单/锁定会话身份（接单第一步）/读单/进度/回执/交付/验收/证据与动态技能（`baton_status` / `baton_new` / `baton_lane` / `baton_show` / `baton_progress` / `baton_receipt` / `baton_deliver` / `gate_baton_accept` / `gate_baton_reject` / `evidence_attach` / `backlog_triage` / `reasonweave_skills_*`）**一律优先调用 MCP 工具**，传入显式 `cwd`（当前仓路径）与 `session_id`；Baton 项目长任务有实质进展时，使用 `baton_progress` / `baton progress` 追加记录，不改变工单生命周期；CLI（`baton <op>`）作无 MCP 兜底，或用于开启宿主后台长时唤醒监听（`baton forward <id> --wait`）。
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
2. **多单并发派发（多窗口同步实现 / 多维度双盲审计）**：
   - **多窗口实现**：主管统一 `--as coordinator`（或 `baton lane coordinator`），并行改同仓代码时加 `--workspace worktree`，建单可用 `--tag <窗口/模块>` 区分（生成 `<session>-<tag>-R1`）。
   - **多维度双盲审计**：发起双盲审计前主动扫描技术栈与变更影响面，判定需拆分的正交审计维度（如契约/接线/安全/UI），每维度建独立工单（写清各自 `## 验收判据`）并加 `--blind` 派发。
   - **并发命令与提示词隔离**：`baton forward <id1> <id2> ... [--blind] --async`，随后立即作为后台任务运行 `baton wait <id1> <id2> ... --all` 聚合监听平账；**一单一独立代码块**输出多段提示词（以 `---` 分隔，严禁混杂在同一个代码块内）。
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

存量项目先运行 `lab consumer inspect --json` 和 `lab consumer plan`。只有首次初始化可执行 `baton install --project`。用户载体须单独指定 `--global`。详见 Playbook 30。
