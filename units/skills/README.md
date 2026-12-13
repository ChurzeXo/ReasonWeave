# units/skills — 微观工程原子技能库与分发引擎

> [消费方安装与升级](../../docs/sop/01-installation-and-onboarding-sop.md) · 存量仓先运行 `lab consumer inspect --json` 和 `lab consumer plan --json`。检查当前运行时的技能清单，保留项目自定义技能。

**版本**：[VERSION.md](VERSION.md)
**定位**：为 AI Coding Agents（Claude Code, Cursor, Antigravity, WorkBuddy, OpenCode 等）提供开箱即用的微观工程认知规训、代码动作标准与上下文零污染切片原语。

---

## 1. 为什么需要 units/skills？

在 ReasonWeave 的宏观工程防线中：
- `units/handoffs` 解决了任务的跨仓流转、双盲审计与会话亲和性；
- `units/worktree` 解决了工作区物理隔离与缓存共享；
- `units/preflight`、`review-gate` 与 `orphan` 建立了不可逾越的提交门禁法律（Hooks are Law）。

然而，当 Agent **坐下来写每一行代码、定位具体报错或准备提交**时，长篇的 Playbook 文档无法在有限上下文中高频常驻。这导致 Agent 极易退化为大模型原始的“凭直觉猜 Bug、先写实现再补测试、凭感觉说搞定”的浮躁作风。

`units/skills` 填补了这“最后一公里”，提供**即插即用、正文严格小于 20KB、内置心理防合理化阻断表**的官方原子技能库。

---

## 2. 官方原子技能目录 (`catalog/`)

| 技能名称 | 核心铁律 (Iron Law) | 解决的核心痛点 |
| :--- | :--- | :--- |
| **`systematic-debugging`** | `NO FIXES WITHOUT ROOT CAUSE INVESTIGATION FIRST` | 严禁未查明根因前瞎改代码碰运气；4 阶段排查；3 次失败停步反思架构 |
| **`test-driven-development`** | `NO PRODUCTION CODE WITHOUT A FAILING TEST FIRST` | 严禁先写实现再补虚假单测；强制先红后绿，写最小可过代码 |
| **`verification-before-completion`** | `NO COMPLETION CLAIMS WITHOUT FRESH VERIFICATION EVIDENCE` | 严禁使用“应该修好了”臆测；必须当场运行完整测试命令核验 Exit 0 |
| **`brainstorming`** | `EXPLORE INTENT BEFORE BUILDING` | 遇到非简单单行改动，必须先收敛需求，列出方案权衡并形成简明 Design Doc |
| **`goal-driven-execution`** | `ONE WINDOW, ONE VERIFIABLE GOAL` | 长任务持续对照验收证据推进；进度写入项目既有任务事实源；三轮无进展后换假设或明确受阻 |
| **`rw-start`** | `READ THE PROJECT STATE, DECLARE ONE GOAL` | 新窗口先读项目状态并确立唯一目标；按交付物验收并按需回报，等待条件默认留在本窗，满足自动收尾条件后执行 `rw-close` |
| **`rw-close`** | `VERIFY CLEAN STATE, ANCHOR THE BRANCH CONTINUATION, AND STOP THE WINDOW` | 对称关窗入口：核验干净工作树与 Exit 0 证据、写分支绑定 `continuation`（`branch` + `baton anchor` + 断点摘要 + 已锁定约束 + `baton progress`），仅跨窗续办时输出 `/rw-start` 接力卡 |
| **`rw-audit`** | `ONE AUDIT TICKET, ONE WINDOW` | 为一个范围建立一份独立双盲审计工单，按项目自身事实设定验收条件 |
| **`rw-audit-matrix`** | `ONE DIMENSION, ONE TICKET, ONE WINDOW` | 根据当前项目和变更动态推导正交维度，每维度单独建单并派往独立审计窗口 |
| **`session-window-sop`** | `NO WINDOW WITHOUT A DECLARED SINGLE BOUNDARY AND A VERIFIED ANCHOR` | 开窗先取只读投影并声明唯一边界；关窗前门禁 + 原子提交 + `baton anchor` 落印（ADR-0022） |

### 开窗与关窗入口 `rw-start` / `rw-close`

ReasonWeave MCP 服务可通过官方 MCP Skills 扩展发布技能清单与资源；客户端明确支持并实际启用扩展时优先使用宿主的原生 Skill 加载流程。只读取 `SKILL.md` 资源不代表已激活。

- **Codex**：在消费项目运行 `lab skills install --project --client codex`，使用 `$rw-start <你的请求>` / `$rw-close` 或 `/skills`。Codex 的旧 Custom Prompts 斜杠命令机制已弃用，不提供受支持的根级 `/rw-start` 注册方式。
- **Claude Code**：运行 `lab skills install --project --client claude-code`；技能安装至 `.claude/skills/`，可直接使用 `/rw-start`、`/rw-close`、`/rw-audit` 和 `/rw-audit-matrix`。用户级安装可加 `--global`。
- **WorkBuddy**：运行 `lab skills install --project --client workbuddy`；技能挂载到 `<项目>/.workbuddy/skills/`，`--global --client workbuddy` 挂载到 `~/.workbuddy/skills/`。WorkBuddy 侧是 **Skill 目录挂载**，调用方式以 WorkBuddy 原生 Skill 加载/选择器为准；不要声称 WorkBuddy 获得字面 `/rw-*` 斜杠命令——字面 `/rw-*` 仍只有 Claude Code 官方支持。
- **其他宿主**：按该客户端实际支持的 Skill 目录和调用机制安装；只在宿主明确支持命名 slash skill 时才声称存在对应 `/rw-*` 命令。

参见 [OpenAI Skills 调用说明](https://developers.openai.com/plugins/concepts/skills)与 [Claude Code Skills 文档](https://code.claude.com/docs/en/skills)。

### 审计入口 `rw-audit` / `rw-audit-matrix`

- `$rw-audit <范围>`：单份工单、一个独立审计窗口。
- `$rw-audit-matrix <范围>`：按本仓结构和实际变更动态设计正交维度；每个维度单独建一份盲审工单并交给独立窗口。
- Codex 使用 `$<skill>` 或 `/skills` 选择器；WorkBuddy 使用其原生 Skill 加载/选择器（目录挂载，不是字面 `/rw-*`）；其他宿主使用其原生 Skill 加载/调用方式。只有宿主明确支持命名 slash Skill 时才使用 `/rw-audit` 或 `/rw-audit-matrix`。
- 多窗口/后台唤醒能力由宿主决定。Skill 不会自行创建客户端窗口；无法确认分派或自动唤醒时必须说明并停在真实边界。

---

## 3. CLI 命令指南 (`lab-skills`)

```bash
# 1. 查看官方原子技能清单及状态
lab skills list
# 或
lab-skills list

# 2. 一键安装/挂载到当前项目（.agents/skills/）
lab skills install --project

# 2a. 安装到 Claude Code 项目目录，启用 /rw-* 原生命令
lab skills install --project --client claude-code

# 2b. 挂载到 WorkBuddy 项目级 Skill 目录（<项目>/.workbuddy/skills/）
lab skills install --project --client workbuddy

# 3. 一键安装/挂载到用户全局目录（~/.agents/skills/）
lab skills install --global

# 3a. 安装到 Claude Code 用户级目录（~/.claude/skills/）
lab skills install --global --client claude-code

# 3b. 挂载到 WorkBuddy 用户级 Skill 目录（~/.workbuddy/skills/）
lab skills install --global --client workbuddy

# 4. 校验当前技能目录的体积（<20KB）与 Markdown 链接有效性
lab skills check
```

---

## 4. 零污染上下文切片工具 (`bin/`)

- **`task-brief.mjs`**：从计划文件中精准提取单个任务的文字与约束落盘为 `task-N-brief.md`，主控派发子任务时仅传文件路径，防止全量长 Plan 污染子 Agent 上下文。
- **`review-package.mjs`**：生成包含 Commit log、文件统计和完整带上下文 Diff 的独立文件 `review.diff`，代码审查时仅传文件路径，防止数十 KB 的 Diff 烧穿主控 Agent 上下文。

---

## 5. 架构原则

1. **体积不变量（<20,000 bytes）**：单个 `SKILL.md` 正文必须小于 20KB，防止宿主上下文压缩（Compaction）时规则被截断。
2. **反合理化阻断（Anti-Rationalization）**：每个技能必须配备大模型常见借口与真实对账表，正面击穿投机心理。
3. **软硬兼备（双核门禁）**：技能引导思维，物理 Hooks 兜底校验。
