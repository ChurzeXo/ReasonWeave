# Backlog — 待办捕获（独立可复用模块）

> 本目录是「待办捕获（backlog）」制度的**单一事实源**，独立于任何具体项目 / playbook。
> **实现入口**：跨平台 CLI `lab backlog <list|ready|status|show|add|close>`（位于 `$(lab path backlog)/backlog-cli.mjs`，`list` 支持 `--all`）及 MCP 工具 `backlog_list` / `backlog_triage`；本地全局 skill 如有安装亦须与本 README 对齐，冲突时**以本 README 为准**。

## 0. 这是什么 / 为什么独立

多 Agent 长任务里，Agent 不断发现「有意保留 / 待拍板 / 未来功能」。处理只有两种：停下来问（打断、丢上下文）或沉默跳过（碎片永远丢失）。backlog 让 Agent **当场识别 → 低成本确认 → 简洁入库 → 事后批量拍板**。

本模块从 playbook 的 `07-backlog.md` 抽离，因为：

- 它**正交**：不依赖 AEF 七层 / spec-kit / constitution，任何项目都能用；
- 它**可复用**：有真实实现（skill + CLI）；
- 抽离前规范已**漂移**：playbook 旧稿与 skill 实际约定在「编号 / 存储 / 关闭」三处相反，需要单一真相源。

## 1. 捕获契约（什么该写 / 不该写）

| 判据 | 该写 | 不该写 |
|---|---|---|
| 有意保留（调研结论 / 临时绕行 / 设计豁免） | ✅ | — |
| 待拍板（多方案待决策 / 范围裁剪 / 依赖方行为不确定） | ✅ `type: decide` | — |
| 未来功能（超出本次范围的想法） | ✅ 一句话 | — |
| 越界发现（修 A 时注意到 B 隐患） | 先问一句再记录 | — |
| 当前任务在途事项 | — | ❌ 留在当前任务跟踪 |
| 根因在依赖方的缺口 | — | ❌ 走 handoff（见 §4） |
| 已落地的代码改动 | — | ❌ 走 reviews |
| 一句话说不清该不该写 | 宁可少写，不污染信号 | — |

## 2. 捕获与入库决策表（三情形，禁无序静默写入）

| 触发情形 | 是否可直接写入 `docs/backlogs/` | 交互要求与回报动作 |
|---|---|---|
| **1. 人类明确要求**（「记进 backlog」「待办一下」） | ✅ 直接入库 | 运行 `lab backlog add`（或写文件），回复给出新增 `#id` 与文件路径。 |
| **2. 交互会话中 Agent 主动发现越界/待拍板** | ⏸️ **先问一句，确认后再写** | 简短确认「记进 backlog？「<标题>」」，或放到本轮末尾呈批（见下例），不打断主线。 |
| **3. 无人可问（Headless / Subagent / 批量收尾）** | ✅ 允许先入库（不静默吞掉） | Agent 主动提出的技术隐患 / 债务须遵循「技术风险四问」去噪；其他事项按本节记录要求处理，并在任务汇报末尾**显式列出新增清单**。 |

> 禁止第 1、3 情形外自动静默写入。信号稀释比没有 backlog 更糟。

**示例：本轮不打断主线、在回报末尾呈批**：
```markdown
已完成主线任务：...
建议沉淀项（未擅自写入，回「可/准」后入库）：
- [decide] `lab orphan` 对 Poetry optional-deps 是否默认纳入 `--strict`（待你拍板）
```
或（已明确授权 / headless 收尾入库时）：
```text
backlog +1（待你拍板：#4 Poetry optional-deps 是否纳入 --strict）
```

## 3. 存储格式

- 位置：`docs/backlogs/<id>-<slug>.md`，**一任务一文件**，入库 git（禁 `.gitignore`）。
- **关闭保留文件 + terminal `status`**（不物理删除；git 留史）。依赖解析需区分「已满足」与「缺失依赖」，删文件会让下游永久阻塞（ADR-0022）。
- **id**：仓库内递增数字，**不复用**。取号前先 `ls docs/backlogs/`，已关闭条目仍占用 id；`lab backlog list` 默认只列活跃条目，`--all` 查看归档。

frontmatter：

```yaml
---
id: 3
title: 截流告警加跨平台去重
type: future   # keep(有意保留) | decide(待拍板) | future(未来功能)
priority: medium   # low | medium | high
status: open   # open | closed/cancelled 等终态（保留文件；终态统一判定见 ADR-0022）
owner: 待拍板   # 人类/等待方；留「待拍板」=等你
dep_on: none   # 依赖方；值域由项目铁律声明（docs/backlogs/IRONRULES.md），无依赖填 none
handoff_ref: ''   # 已建交接 ID；无则空
created: 2026-08-31
updated: 2026-08-31
---
```

正文 ≤5 行要点式：

```
要做什么（一句话）
当时为什么没做 / 卡在哪
重开会话条件 / 谁拍板
```

> 语言硬规则：简洁易懂、禁止复述对话过程。接手 Agent 重开会话只读这一条，写不清 = 白记。

## 4. 依赖方铁律规范

**本模块不预设任何依赖方**——每个项目在自己的 `docs/backlogs/IRONRULES.md` 声明本项目的依赖方名单与最少本地约束；规则本体仍在本节，**勿在项目里重抄规则**（防漂移）。项目自建铁律模板见 `templates/project-ironrules.md`。

**不变量（所有项目都守）**：条目一旦涉及「本仓之外、需要他方改动或提供能力」，只写「记一笔」会让接手 Agent 不知动哪个仓、等谁。正文尾部必须加**三行依赖声明**：

```
涉及仓: <本项目铁律声明的依赖方>（可多选）
依赖方需要什么: 明确到 API/字段/行为，一句话
现状: 已交接 <handoff_id> | 待交接 | 仅构想、暂不动作
```

**路由判据（通用）**：

- **根因在依赖方且现在就要解决** → 不写 backlog，走项目的交接机制（本机多仓生态即 `handoff new`，唯一出口）。
- **未来构想依赖依赖方能力** → 可写 backlog，`依赖方需要什么` 具体到「哪个模块、缺哪个能力」，留 `待拍板`（排期时再转交接）。
- **依赖方行为不确定** → `type: decide`，写清两种可能差异，等拍板。

> 接入：把依赖方铁律泛化到本项目的提示词见 `docs/existing-project-ironrules-prompt.md`。

## 5. 回顾节奏

- **上下文注入**：默认只注入活跃项的 `list` / `ready` 摘要；执行某条目时再 `show` 该条全文。已关闭条目和无关条目保留在事实源中，不默认灌入每个会话。
- **任务收尾**：汇报末尾一行 `backlog +N（待你拍板：<标题列表>）`。
- **批量拍板**：用户说「清一下 backlog」→ 列全部活跃条目（按 priority）+ owner；用户给结论 `do / defer / cancel（status: cancelled，保留文件）/ 转 handoff`。
- **跨 session**：不硬性清零；open 数量增长触发抽查。

## 6. 实现与跨平台调用（macOS / Linux / Windows）

- **公开 CLI**：`lab backlog <add|list|ready|status|show|close>`（物理文件 `$(lab path backlog)/backlog-cli.mjs`，纯 Node.js 原生实现，macOS / Linux / Windows 通用）。`list` / `status` 默认只统计活跃条目，`list --all` 查看含终态的归档；`ready` 输出无未完成依赖的可开工项。
  - macOS / Linux / Git Bash：`node "$(lab path backlog)/backlog-cli.mjs" list`
  - Windows PowerShell：`node "$((lab path backlog))\backlog-cli.mjs" list`
- **MCP 工具**：若已挂载 `reasonweave` MCP，可直接调用 `backlog_list` 与 `backlog_triage`（支持 Elicitation 拍板确认）。
- **无 skill 也能用**：在根 `AGENTS.md` 写一句「识别到越界/待拍板/未来功能时按 `$(lab path backlog)/README.md` 格式或 `lab backlog add` 记入 `docs/backlogs/`，不打断、不丢弃」。

## 7. 分发提示词（接入用）

把下面三份提示词复制给对应项目的 Agent 会话即可，无需每个项目重写接入说明：

- **新项目** → `docs/new-project-prompt.md`：加 AGENTS.md 一句指令 + 校验 CLI。
- **已用 playbook 的旧项目** → `docs/existing-project-prompt.md`：核对本地 `docs/backlogs/` 约定、清理旧稿引用、补指令。
- **已接入、需把依赖方铁律泛化** → `docs/existing-project-ironrules-prompt.md`：自建项目铁律、移除照抄的生态仓名。

维护本模块的 Agent 请看 `AGENTS.md`（核心约定 / 与 ADR 差异 / 版本化 / 红线）。

## 8. 参考

- SI-IC/backlog-skill（三情形记录 / 仓库内文件；其关闭删除策略不适用本规范，以本文的终态保留规则为准）。
- terryc21/unforget（机器可读状态、防假 done）。

## 9. 自主治理与隐患嗅探协议（v1.1.0 增补）

> 技术隐患 / 债务提案的完整规约详见 [`AUTONOMOUS-GOVERNANCE.md`](AUTONOMOUS-GOVERNANCE.md)（三态分流漏斗 / 立项合理性四问 / 单句呈批制 / 领域插座）。四问只用于 Agent 主动提出的技术风险 / 债务，不作为用户明确要求、待决策项或普通未来构想的统一准入门槛；这些情形按 §1–§2 的捕获规则处理。

- **三态分流**：当前边界内直接修复并补测（`In-Scope`）➔ 团队规范与事实变动立 `ADR` ➔ 跨边界隐患与长跑风险提议立 `Backlog`。
- **技术风险四问**：仅 Agent 主动提出技术隐患 / 债务时，核对边界、事实依据、跟踪价值和验收条件；用户要求、待决策项与普通未来构想按 §1–§2 处理。
- **单句呈批**：汇报末尾呈现《建议沉淀项》，人类单句“可/准/驳”防线，严禁静默自创待办。
- **领域插座**：公共机制中立零硬编码；各下游消费方在自身 `docs/backlogs/IRONRULES.md` 声明其高敏感嗅探雷区。
