# ReasonWeave — Agent 工程能力库 (Agent Engineering Framework & Toolkit)

> 工作区治理试点（v2.13.0，按项目启用）。参见 [安装与升级](INSTALL.md) 和 [工作区交付流程](units/playbook/docs/29-delivery.md)。先确认项目策略和运行时归属，再分配工作树。使用 `baton-worktree delivery --json` 核对当前 SHA 的 CI，另行复核门禁日志、签章与合并授权。

> 默认采用当前 Node 环境的 npm 正式安装。先运行 `lab doctor --json` 核对全部命令。源码模式须显式指定 `REASONWEAVE_DEV_ROOT`，仅在获得授权的稳定主检出手动链接。临时工作树使用 `npm test` 或 `node scripts/test-isolated.mjs doctor --json`。详见[隔离验证与恢复](units/playbook/docs/28-runtime-ownership.md)。

> 一套**可复用的 Agent / AI 辅助工程纪律机件与规范全集**（原 lab-agent-toolkit，现已全面更名并以 ReasonWeave 为唯一权威标准；采用 ZSpec / AEF v1.0 架构）。  
> 每个模块独立、正交，按需挑选接入项目；规范以「单一事实源」方式集中在本库，项目里只放**动态指针 + 一句指令**，规范不内联、不漂移。

---

## 快速导航

- 🚀 **标准作业程序 (SOP 全集)**：👉 [docs/sop/](docs/sop/README.md)（AEF 2.0 工业化执行标准：全仓初始化、日常协同、双盲审计、反未接线排查、PR 合流与版本发布）
- 📥 **安装与配置手册**：👉 [INSTALL.md](INSTALL.md)（1 分钟快速上手；§4 为老版本升级必读）
- 📋 **消费方接入与改造提示词大全**：👉 [docs/CONSUMER-PROMPTS.md](docs/CONSUMER-PROMPTS.md)（新项目接入 / 老项目平滑改造 / **场景五：升级安装**，直接复制给 AI 即可使用）
- 🚢 **标准发布流程提示词（跨项目复用）**：👉 [docs/RELEASE-PIPELINE-PROMPT.md](docs/RELEASE-PIPELINE-PROMPT.md)（从零搭建；单一 tag 入口 + 五项核验 + 幂等发布）；无占位符成品参考包见 [docs/release-pipeline/README.md](docs/release-pipeline/README.md)，**已有成品包时直接投喂 [落地配置提示词](docs/release-pipeline/LANDING-PROMPT.md)**
- 🧰 **WorkBuddy 新设备安装与升级提示词**：👉 [docs/WORKBUDDY-INSTALL-UPGRADE-PROMPTS.md](docs/WORKBUDDY-INSTALL-UPGRADE-PROMPTS.md)（分别配置设备级 ReasonWeave 与项目级 Scope Hook）
- 📖 **详细使用指南**：[使用说明.md](使用说明.md)（ZSpec 思想背景与各模块接入实操）
- 📜 **最高工程宪法**：[constitution.md](constitution.md)（AEF 2.0 宪法：单一事实源、三态裁决、反未接线、防伪凭据）
- 🤖 **Agent 维护守则**：[AGENTS.md](AGENTS.md)（消费方创建与演进规范见 [Playbook §26](units/playbook/docs/26-agents-md-authoring-and-evolution.md)，已有项目审计与消融手册见 [Playbook §27](units/playbook/docs/27-agent-docs-audit-and-ablation.md)）
- 📐 **架构与依赖图**：[group/architecture/dependency-graph.md](group/architecture/dependency-graph.md)
- 📦 **NPM 打包契约**：[group/contracts/npm-packaging.md](group/contracts/npm-packaging.md)

---

## 📦 1 分钟快速安装 (Quick Start)

### 1. 前置依赖要求
- **Node.js** `>= 18.0.0` (推荐 Node 20+)
- **Git** `>= 2.20.0`
- *(可选)* **OpenGrep**（用于 `review-gate` 静态安全扫描，未安装时采取 fail-open 告警不阻断）

### 2. 全局安装 CLI (两种模式)

#### 模式 A：NPM 官方标准全局分发（推荐，零配置 · 零凭据）
面向新电脑、独立工作区或消费方 Agent，无需克隆本仓库，终端一键执行：
```bash
# 1. 全局标准安装（无需任何 GitHub PAT 或账号配置）
npm install -g reasonweave

# 2. 验证安装与环境体检
npm list -g reasonweave
lab doctor
```

日常维护与升级命令：
```bash
npm update -g reasonweave    # 一键升级到最新发布版本
npm list -g --depth=0        # 查询当前全局包状态
npm uninstall -g reasonweave # 干净卸载
```

#### 模式 B：源码开发者模式（默认隔离验证）
解压或克隆本仓库到本地任意目录（例如 `~/Documents/lab` 或 `C:\Users\<you>\Documents\lab`），在根目录运行：
```bash
cd lab
node scripts/test-isolated.mjs doctor --json
```

> **未安装全局 `lab` shim 时的首次引导（macOS / Linux & Windows）**：
> 若终端报 `lab: command not found`（或尚未执行 `npm install -g` / `npm link`），可直接用 `node` 指向仓库中的 `bin/lab.mjs` 完成路径探测与环境体检：
> - **macOS / Linux / Git Bash**：`node <toolkit-dir>/bin/lab.mjs path preflight && node <toolkit-dir>/bin/lab.mjs doctor`
> - **Windows PowerShell**：`node <toolkit-dir>\bin\lab.mjs path preflight; node <toolkit-dir>\bin\lab.mjs doctor`
> 安装后运行 `lab doctor` 与 `lab list --pointers` 确认全局 shim 生效。

正式安装后，系统全局即可直接使用以下核心 CLI 工具链（`package.json` 的 `bin` 字段为唯一清单）：

| CLI | 作用 |
|---|---|
| 🌐 `reasonweave` / `lab` / `rw` | 能力库总管、`lab init` 全套一键初始化、`lab list --pointers` 精简接入指针生成、环境体检、路径动态解析、`lab backlog` / `lab board`（跨窗口只读投影 CLI）/ `lab preflight inspect` / `lab review-gate doctor`、ZSpec 脚手架、下游一键全量同步分发 (`sync-consumers`) |
| 🔄 `baton` / `agent-baton` / `handoff` | 工作流交割中枢、MCP 双桥优先策略、声明式 Role-Action 权能矩阵与会话-工单互斥粘性锁 (ADR-0019)、Windows 文件锁指数退避自愈与跨平台路径归一化、动态角色权能锚定 Banner、防角色漂移物理白名单、确定性 FSM 授权与反向提示词拦截 (ADR-0018)、宿主后台任务契约与自主续办协议、continuation 同 lane progress、严禁将普通 shell `session_id` 当作自动唤醒保证、明确降级协议与会话恢复自动续办纪律、修复发起方 delivered 看板不可见缺陷、跨客户端角色锚定与状态机归属确定性 (ADR-0016)、根治建单 from_lane 为空与上游角色倒错、出站提示词双向锚定、自主双盲审计分诊协议、避免交接角色漂移、纯化入站单行裁决提示词、Rule 8 分级 SDD 验收与先红后绿负向测试证明、`--profile readonly` 生产源码写保护物理硬门禁、会话身份锁、密码学审计凭据防伪、防注入出站提示词、一单到底、严禁跨会话处理工单、静默管道与事件唤醒（Lockstep v2.13.0） |
| 🌳 `baton-worktree` | 基于 Git Worktree 的多 Agent 物理目录隔离调度、跨来源全景巡检 (`audit` / `list --all`) 与 Scope 越界/热点重叠预警（v2.13.0） |
| 🛡️ `baton-audit-runner` | 双盲审计自动化运行器与 SAST 引擎跨平台管理（`doctor --json` / `install-opengrep --sha256` / `run`，Exit Code 真实裁决，v2.13.0） |
| 🧹 `lab-orphan` | 全局死代码与孤儿资产清道夫、反未接线与反假接线三层治理门禁（S1–S3 求解器、L1/L2/L3 正交解耦、`check-deps [--json] [--strict]` 支持 `pyproject.toml` + Python AST，与 `scan-secrets [--strict]` 零调用假凭证探针，v2.13.0） |
| 🛡️ `spec-guard` / `drift-gate` | 架构规约与物理接线守卫（P3' 三元映射对账、三维热力表、ADR 机器信任根验签、约定阈值解耦，v2.13.0） |
| ⚡ `lab-skills` / `skills` | 微观工程原子技能库与分发引擎（TDD、Systematic Debugging、先验后报、需求澄清，以及 `rw-start` 每轮目标回报、唯一匹配 worktree 自动续办与达标后自动执行 `rw-close`，v2.13.0） |
| 🔌 `rw-mcp` / `reasonweave-mcp` | MCP 2.0 智能体工程协议服务器（Dual-Bridge 架构：Task Bridge / Skills over MCP / Elicitation 交互门禁 / Evidence / Backlog 拍板 / ToolAnnotations；只读 session brief 暴露 Git worktree 的 path、branch、head 供续办发现，v2.13.0） |
| 📐 `adr-init` | 架构决策记录 (ADR) 快速引导初始化 |

---

### 可复用 Agent 工作流 Skills

ReasonWeave 的 Skills 可按宿主安装。**Codex 使用 `$rw-start` 或 `/skills`；Claude Code 可把同一批 Skills 暴露为字面 `/rw-start`、`/rw-audit` 和 `/rw-audit-matrix`；WorkBuddy 通过 Skill 目录挂载，按 WorkBuddy 原生 Skill 加载/选择器调用。**不同客户端的命令注册机制不通用；字面 `/rw-*` 仍只有 Claude Code 官方支持，WorkBuddy 侧不是斜杠命令。

```bash
cd /path/to/your-project
lab skills install --project --client codex       # Codex: $rw-start 或 /skills
lab skills install --project --client claude-code # Claude Code: /rw-start 等
lab skills install --project --client workbuddy   # WorkBuddy: .workbuddy/skills 目录挂载
```

Codex 目前不提供受支持的根级自定义 `/rw-*` 注册方式；其旧 [Custom Prompts](https://developers.openai.com/codex/custom-prompts) 机制已弃用。不要把 `/prompts:rw-start` 或 Skill 名称误称为 Codex 的 `/rw-start` 命令。

安装细节、客户端激活边界及审计入口区别见 [Skills 使用与安装指南](units/skills/README.md#新窗口入口-rw-start) 和 [INSTALL.md](INSTALL.md#skills-安装与客户端调用)。

---

### 3. 在新老项目中一键引入 AEF 全套规范 (10 秒闭环)

进入任意项目根目录执行：
```bash
cd /path/to/my-project
lab init
```
脚手架自动就绪：
- 📜 **最高宪法与业务事实源** (`constitution.md`, `group/product`, `group/architecture`, `group/contracts`)
- 🤖 **全 AI 客户端支持与接入桩** (`AGENTS.md`, `CODEBUDDY.md`, `.cursorrules`, `.github/copilot-instructions.md`)
- 🔄 **任务交接中枢** (`.handoffs/` 与 `.handoffs/.handoff-hub.json`)
- 🛡️ **仓库不变量探针与配置** (`scripts/preflight.sh`, `preflight.conf`)
- 🚪 **Git 提交物理门禁** (`.githooks/pre-commit` 分发器，自动挂载 `core.hooksPath`)
- 🧹 **死代码与孤儿防线** (`30-orphan-guard`)
- 📐 **架构决策记录** (`docs/adr/INDEX.md`, 起步 ADR-0001)
- 📋 **待办捕获跟踪** (`docs/backlogs/IRONRULES.md`, 单条任务模板)

---

### 4. 环境自检 (Doctor)
在终端执行自检，确认依赖就绪：

```bash
lab doctor        # Node / Git / OpenGrep
baton doctor      # 体检：引擎版本 + shim 指向 + 接入桩版本（无桩不失败；验收用 baton link --check）
baton check       # 交接 / 回执合规自检
npm test          # 可选：全量回归
```

---

## 🪟 Windows 平台适配与使用说明 (Windows Compatibility)

ReasonWeave 与 Agent Baton 对 Windows 10/11 提供原生跨平台兼容支持，无需管理员权限或开启 Developer Mode：

1. **安装方式与终端选择**：
   - 推荐直接全局安装 `npm install -g reasonweave`（或在源码仓执行 `npm link`），npm 会在全局目录（默认 `%APPDATA%\npm\`，亦支持 nvm-windows / fnm / volta / 自定义 `npm prefix`）生成 `.cmd`、`.ps1` 与 Git Bash 脚本；
   - 推荐使用 **PowerShell** 或 **Windows Terminal**（原生支持 `$(lab path <unit>)` 动态路径展开），**Git Bash** 与 **CMD** 亦可直接运行 `baton` / `lab` 核心命令；
   - 若不想走 npm 全局安装，运行 `node units/handoffs/handoff.mjs link` 也可自动生成免管理员权限的 `.cmd` 与 `.ps1` 启动脚本。
2. **CLI Shim 校验与环境变量排查**：
   - `baton check` 与 `baton doctor` 已原生兼容 npm 生成的相对变量 shim（`%dp0%\node_modules\...` / `%~dp0` / `$basedir`）以及 `npm link` 的目录 junction，并对实际指向进行内容验真（不再仅凭 `.cmd` 文件存在判定正常）；
   - 若提示「不在当前 `PATH`」或「被遮蔽」，请运行 `npm prefix -g` 确认全局 bin 目录已加入系统 `PATH` 且优先级高于旧工具残留目录，修改后重开终端并执行 `baton doctor && baton check` 复核。
3. **CRLF 换行、NTFS 文件锁与原生通知**：
   - 底层内置 `CRLF (\r\n)` 与 `LF (\n)` 自动识别、NTFS 杀毒软件/编辑器占用导致的 `EBUSY`/`EPERM` 指数退避重试，以及 Windows 原生托盘气泡通知；
   - 若在 Windows 桌面端挂载 `rw-mcp` 时客户端未继承终端 `PATH`，可将 MCP 配置中的 `"command"` 设为 `node.exe` 绝对路径、`"args"` 设为 `["<全局或源码路径>\\units\\mcp-server\\mcp-server.mjs", "start"]`。更多细节见 [`INSTALL.md §2.4`](INSTALL.md)。

---

## 🛠️ 核心 CLI 工具速查

### 1. `lab` — 架构与路径总管
```bash
lab --version               # 查看能力库版本 (ADR-0013)
lab list                    # 列出所有可用的工程单元 (Units)
lab path [unit]             # 动态获取 Unit 绝对路径 (如: lab path handoffs)
lab doctor                  # 本地前置环境健康自检（支持物理文件与 PATH 状态区分）
lab sync-consumers [dir]    # 一键全自动批量同步与体检所有下游消费仓（核验 PATH、刷新接入桩、架构配置就绪与合规自检）
lab zspec init "<项目名>"    # 为新项目一键初始化 ZSpec (AEF v1.0) 工业架构
lab zspec add-unit <端名>   # 为多端项目添加工程单元 (如: ios, android, web)
lab zspec guide             # 查看面向 AI Agent 的 ZSpec 实施指南
lab migrate [项目路径]      # 将老项目中硬编码的路径一键平滑升级
```

### 2. `baton` / `handoff` — 任务交割与注意力节流引擎 (v2.13.0)
> **跨仓/同仓 Agent 间任务交割像调 API 一样无损直达**  
> 拒绝人肉传话与上下文衰减。一条命令穿透仓库边界，接口与协作契约严密对齐，独立窗口双盲审计，事件驱动无感闭环。

五态生命周期 `draft → forwarded → received → delivered → closed`；支持物理工作树隔离（`--workspace worktree`）、静默管道（`throttle`）、双盲脱敏（`--blind`）、会话环境身份锁（`baton lane` / `HANDOFF_LANE` fail-closed 防漂移）、利益冲突防自我闭环门禁、密码学审计凭据与 HMAC-SHA256 签章（`.handoffs/.secrets/audit.token` & `audit_sig`）、出站提示词防注入三段式（`【身份警示：你是接收方 <目标角色>，请勿切换角色】`）、并发异步转递（`--async`）与批量派发、双会话模型（工单基础 ID 关联发起方 origin_session，接收方使用自身会话 ID）、严禁跨会话处理工单硬门禁（`CROSS_SESSION_MUTATION_BLOCKED`）、接收方入站回执极简裁决提示词、出站 Round 轮次单一事实源、受阻无条件下车（`reject`）与 0-Token 后台唤醒（`--wait`）：
```bash
baton status --as <lane|target>     # 冷启动直取本方待办（等价 --for；加 --active 聚焦活跃）
baton lane [<lane>|--clear]         # 绑定当前会话身份锁，防跨角色漂移
baton new <目标> <类型> "<标题>" [--workspace worktree]
baton progress <ID> --as <lane> --state in_progress|blocked --summary "..." [--next "..."] [--evidence-paths "..."] [--rejected "..."] # 追加进度到项目工单，不另建状态库
baton forward <ID> [--async] [--wait] # 转递并挂起监听；可多工单批量派发与聚合监听
baton show <ID> --nonce             # 审计工单取防伪令牌；baton nonce <ID> --reissue 重签
baton receipt <ID> -n "<正文>" --deliver --as <lane> --evidence-paths "真实文件,..." [--auto-nonce]
baton deliver <ID> --as <lane>      # 执行方终态交付并翻 delivered（校验结论硬锚点与 HMAC 签章）
baton reject <ID> -n "<理由>" --as <lane>   # 实测未过 / 受阻：直接退回整改（轮次唯一自增点）
baton accept <ID> -n "<结论>" --as <lane>   # 发起方独立实测后闭环（close 为同义别名）
baton check [ID] [--fix]            # 闭环状态、回执证据与 needs_change 漂移核验
baton install / baton link --check  # 刷新接入桩 / 严格校验桩指纹与引擎版本 (v2.13.0，无桩 exit 1)
```

### 3. `baton-worktree` — 多工作区与 Scope 管理

按任务并发程度选择工作区：简单只读检查可留在当前目录；并行、长时间或跨会话任务使用独立 Worktree。新工作区登记任务负责人、允许路径和复查期限：

```bash
# 先盘点仓库与所有宿主的工作区
git status --short --branch
git worktree list --porcelain
baton-worktree list --all --json

# 创建隔离目录并登记 Scope
baton-worktree allocate <ID> --scope "src/**,tests/**" --owner "<负责人>" --ttl-hours 72
baton-worktree scope show <ID> --json

# 写入前核对目标文件；提交前核对暂存区
baton-worktree scope check --files "<目标路径>" --require-scope --json
baton-worktree scope check --staged --require-scope --protect-main --allow-main "docs/**,*.md" --json

# 整合前巡检；验收后再回收
baton-worktree audit --strict --json
baton-worktree prune <ID>
```

四锁各有责任边界：ReasonWeave 提供 Worktree/Scope 原语和 Codex、WorkBuddy、Antigravity 的写入前 Hook 适配器模板；消费方把 Scope 检查接入 Git `pre-commit`，按实际 Agent/IDE 安装并验证 Hook，同时记录 Bash / 未识别 MCP 等旁路；消费方仓库维护者在 GitHub/GitLab 配置并核验 `main` 的 PR/MR 保护。Hook 未加载或未完成信任审阅、远端规则未读取核验时都应标为未验证，不能只凭配置文件声称已生效。

完整接入步骤、状态表和回收安全约束见 [多工作区管理与四锁接入 SOP](units/playbook/docs/24-workspace-management-four-locks.md)。

#### 让 Agent 自助配置写入前 Hook

在消费方项目中，可让当前 Agent 检查并配置项目级 Hook。Agent 应先确认全局 ReasonWeave 已包含 `$(lab path worktree)/hooks/scope-hook.mjs`，再为当前项目实际使用的 Codex、WorkBuddy 或 Antigravity 合并对应模板；用户要求全客户端接入时再配置三者。保留现有 Hook，不覆盖用户级配置。Codex Hook 还需在 `/hooks` 审阅并信任；各客户端都要按其要求重载并实测拦截。模板、检查步骤和可复制的 Agent 指令见[《使用说明》的多宿主 Hook 自助接入章节](使用说明.md#multi-host-scope-hook-setup)。

### 4. `baton-audit-runner` — 双盲审计自动化运行器
```bash
baton-audit-runner run <ID> [--auto-receipt] # 在无上下文隔离进程中自动重跑测试命令，Exit 0 自动签发回执
```

### 5. `adr-init` — 架构决策记录脚手架
```bash
adr-init <目标目录> <档位: light|standard|frozen> "<项目名>"
```

### 6. `rw-mcp` — MCP 2.0 智能体工程协议服务器 (v2.13.0)
```bash
rw-mcp inspect [--cwd <项目路径>]   # 检视已挂载的 26 项 MCP 工具、Tasks 与 Skills 能力
rw-mcp start [--cwd <项目路径>]     # 启动 stdio MCP 2.0 服务端（等价 lab mcp start）
```

---

## 🧩 模块清单 (Units)

| 模块 (Unit) | 路径 | 核心作用 |
|---|---|---|
| **adr** | [`units/adr/`](units/adr/) | 架构决策记录（ADR），三档强度 light / standard / frozen，支持 `match` 召回与并发 `reserve`/`check` 撞号预检 |
| **spec-guard** | [`units/spec-guard/`](units/spec-guard/) | 全局架构漂移与规约守卫（v2.13.0），ADR 机器信任根验签、物理接线探针、P3' 三元映射对账（三维热力表）、自定义发现规则与 overlay、约定阈值语义解耦、零覆盖假绿防卫、暂存区增量感知门禁（<0.05s） |
| **orphan** | [`units/orphan/`](units/orphan/) | 死代码与孤儿资产清道夫、反假接线三层正交治理（v2.13.0，ADR-0009 / ADR-0011），只读 Git HEAD + S1–S3 求解器 + L1/L2/L3 规范、`check-deps [--strict]` 孤儿依赖分析、`scan-secrets [--strict]` 假凭证探针 |
| **backlog** | [`units/backlog/`](units/backlog/) | 待办捕获：越界 / 待拍板 / 未来功能，一任务一文件，不打断当前工作流 |
| **preflight** | [`units/preflight/`](units/preflight/) | 仓库不变量探针 + Git 提交门禁（v2.13.0），A1~A6 探针（含单一事实源对账与受保护 tracked 运行态污染守卫），防止“做完才发现还有一件事” |
| **review-gate** | [`units/review-gate/`](units/review-gate/) | 本地 SAST 扫描 (OpenGrep) + review 门禁 + 双盲审计自动化重跑器 (`baton-audit-runner`，v2.13.0)，支持 `--no-suppress` 穿透扫描、Ruff Bandit 诚实降级结构化 JSON 标记与 macOS bash 3.2 兼容自愈、顶层同构 engine 元数据 |
| **handoffs** | [`units/handoffs/`](units/handoffs/) | 跨仓 / 同仓任务交割中枢（v2.13.0），MCP 双桥优先策略、接入桩 `stub:sha256` 内容指纹解耦、声明式 Role-Action 权能矩阵与会话-工单互斥粘性锁 (ADR-0019)、Windows 文件锁指数退避自愈、动态角色权能锚定 Banner、双会话模型（工单基础 ID 关联发起方 `origin_session`，接收方使用自身会话 ID）、防跨会话硬门禁、会话身份锁、防角色漂移物理白名单、确定性 FSM 授权、宿主后台任务契约与自主续办协议、自主双盲审计分诊协议、`--profile readonly` 生产源码写保护物理硬门禁、密码学审计凭据签章、五态状态机与事件唤醒 |
| **worktree** | [`units/worktree/`](units/worktree/) | 基于 Git Worktree 的物理目录隔离调度引擎（v2.13.0，ADR-0026），支持跨来源全景巡检、Scope 越界与热点重叠预警，以及 Codex / WorkBuddy / Antigravity 写入前 Scope Hook 适配器 |
| **skills** | [`units/skills/`](units/skills/) | 微观工程原子技能库与分发引擎（v2.13.0，ADR-0015 / ADR-0023 / ADR-0024），含 `rw-start` 每轮目标回报、唯一匹配 worktree 自动定位与达标后执行 `rw-close`，以及 `rw-audit` / `rw-audit-matrix` 入口、`task-brief` 与 `review-package` 零污染切片流水线 |
| **mcp-server** | [`units/mcp-server/`](units/mcp-server/) | MCP 2.0 智能体工程协议服务器（v2.13.0，ADR-0021 Dual-Bridge 架构：Task Bridge / Skills over MCP / Elicitation 交互门禁 / Evidence 切片 / Backlog 拍板 / ToolAnnotations；session brief 只读列出 Git worktree 的 path、branch、head） |
| **specs** | [`specs/`](specs/) | Spec Kit 活文档模板全集（`specs/templates/` 01-research 到 05-evidence），赋能 RePPIT 5 步规约驱动开发闭环 (ADR-0012) |
| **playbook** | [`units/playbook/`](units/playbook/) | Agent Engineering Framework (AEF) 完整方法论手册与模板库（v2.13.0，含第 20–27 章战法手册：安全/分支/多工作区四锁/自主 Git/`AGENTS.md` 编写与消融审计） |

> **代码图谱辅助支持**：代码探索索引见 [`docs/codegraph-readiness-check.md`](docs/codegraph-readiness-check.md)；变更审查与爆炸半径分析见 [`docs/code-review-graph-guide.md`](docs/code-review-graph-guide.md)。
> **向后兼容保证**：根目录下保留了指向各 Unit 的软链接（`adr`、`preflight`、`handoffs`、`orphan`、`spec-guard`、`skills` 等），无论通过 `$(lab path <unit>)` 还是旧绝对路径均可无缝兼容。
> **全仓统一 Lockstep 版本控制**：所有 Unit 共用根 `package.json` 版本号（各 Unit `VERSION.md` 同步对齐）；`lab list` 可随时列出全部 11 个单元。

---

## 🚀 如何在你的项目中使用

规范以单一事实源存在于本能力库，**你的项目不需要复制代码，只放指针**：

### 场景 A：新项目从 0 搭建标准架构（推荐）
在你的新项目根目录下运行：
```bash
lab zspec init "My Project"
```
会自动生成：`constitution.md`（宪法）、`group/`（共享事实层）、`specs/`（规格区）以及门禁脚本。

### 场景 B：给 AI Agent (Cursor, Claude, Windsurf, Trae) 挂载纪律门禁
在项目的 `AGENTS.md` 或系统规则中添加指针指令：
```markdown
- 架构决策：按 $(lab path adr)/README.md 记录架构变更。
- 提交门禁：按 $(lab path preflight)/README.md 执行不变量检查（支持通过 preflight.conf 配置 A5 事实源对账防漂移）。
- 代码质量：按 $(lab path review-gate)/README.md 执行提交前安全扫描。
- SSOT 铁律：动任何“种子/默认值/派生镜像/配置”前必认单一事实源，改源与迁移脚本必须同 commit 提交。
```

### 场景 C：多 Agent / 多端跨仓协作
多个 Agent 各自独立工作，不直接修改对方代码，通过 `handoff` 离线派发与证据回执闭环。详见 [units/handoffs/AGENT-GUIDE.md](units/handoffs/AGENT-GUIDE.md)。

### 场景 D：消费方如何接入、维护与升级接入桩（Baton Stub）
本能力库更新后动态指针会自动指向最新引擎，但消费方项目根目录与全局载体内的接入桩（`AGENTS.md` / `CLAUDE.md` / `GEMINI.md` / `README.md`）按以下规则维护：

1. **首次接入**：
   - 全新或完整规范接入：在消费方根目录运行 `lab init`；
   - 仅刷新或补充任务交接接入桩：运行 `baton install --project`（如需固定英文桩加 `--lang en`，连同全局载体一起刷则省略 `--project`）。
2. **消费方维护禁忌与手写载体对齐**：
   - **禁止手工修改** `handoff-stub:v2.1`（HTML 注释 `begin` ~ `end`）区间内的正文，也**禁止在同一文件内保留两份重复桩**；
   - 若老载体原本是手写指针（缺少标准 `handoff-stub:v2.1` 标记导致 `baton install` 提示跳过），请移除手写的旧版 Baton 规则段或用 `$(lab path handoffs)/README.md` 「接入桩」段占位替换后，再重跑 `baton install`；
   - `baton install` 默认只写/刷新接入桩区块，**不会覆写**消费方自己定制的业务规则、`.githooks/`、`scripts/preflight.sh` 或 `review-gate/scan.sh`。
3. **基于 `stub:sha256` 的升级与自愈（v2.0.0+ 解耦）**：
   - 自 ReasonWeave `v2.0.0` 起，`baton link --check` / `baton doctor` 通过 `<!-- stub:sha256:... -->` 内容指纹校验接入桩：**后续仅发包升级（未改桩正文规则）时，消费方无需重刷接入桩**；
   - 当桩正文规则有更新、或提示「桩内容漂移」时，更新包后在消费方仓根目录执行一次自愈对齐即可：

```bash
# 1. 升级能力库（二选一）
npm update -g reasonweave                                  # NPM 全局安装模式
node scripts/test-isolated.mjs doctor --json               # 源码根目录验证

# 2. 刷新消费方接入桩并验真（在各消费方仓根目录运行；或用 lab sync-consumers 一键批量同步）
baton link --check && baton check  # 缺桩或内容漂移时先执行 baton install --project
```

可直接复制给消费方 Agent 的完整升级提示词见 [docs/CONSUMER-PROMPTS.md 场景五](docs/CONSUMER-PROMPTS.md)；升级坑位与命令差异见 [INSTALL.md §4](INSTALL.md)。

### 场景 E：接入全栈“反未接线”（Anti-Orphan）Fast Gate 本地门禁 (ADR-0009)
为根治 AI 辅助开发中“底层原语/函数/组件已实现，但上层未接线（Dead Code / Wiring Gap）”的恶习，在消费方项目根目录下按技术栈软链极速物理门禁（执行耗时 $\le 2\text{s}$）：

```bash
# 1. Node.js / Web 栈（L1 语法检查 + L2 增量孤儿代码拦截）
ln -sf ~/dev-templates/hooks/pre-commit-node .git/hooks/pre-commit

# 2. Python 栈（Agent/Planner 架构，毫秒级内存对等集合断言）
ln -sf ~/dev-templates/hooks/pre-commit-python .git/hooks/pre-commit

# 3. Rust 栈（cargo check 穷尽模式匹配与 #![deny(dead_code)]）
ln -sf ~/dev-templates/hooks/pre-commit-rust .git/hooks/pre-commit

# 4. SwiftUI / iOS 客户端栈（暂存代码语法校验，CI 引导 Periphery）
ln -sf ~/dev-templates/hooks/pre-commit-swift .git/hooks/pre-commit

# 5. 微信小程序栈（纯 Node 原生 app.json 页面/组件闭环 AST 探针）
ln -sf ~/dev-templates/hooks/pre-commit-miniprogram .git/hooks/pre-commit
```

- **统一模板库**：位于 `$HOME/dev-templates/hooks/`，各技术栈最佳实践与参考实现见 [`$(lab path orphan)/templates/wiring/README.md`](units/orphan/templates/wiring/README.md)。
- **路径映射创建时机与职责（`orphan v1.3.0`）**：`AGENTS.md`（`<= 12` 行）/ `GEMINI.md`（`<= 6` 行）反假接线本地路径映射**仅在有真实业务代码的下游消费方仓创建**，一般由**消费方 Agent** 探测本仓真实路径后写入（模板见 `$(lab path orphan)/templates/wiring/project-agents-gemini-templates.md`）；全局安装/升级 `lab-agent-toolkit` 或 0 代码空目录不创建该映射。
- **紧急豁免机制**：生产紧急 Hotfix 支持通过 `SKIP_WIRING_GATE=1 git commit -m "..."` 临时跳过。

### 场景 F：在 AI 客户端安装与重载 ReasonWeave MCP 2.0（ADR-0021）
完成全局安装（`npm install -g reasonweave` 或源码仓 `npm link`）后，只需**全局单实例挂载一次 `reasonweave` MCP Server**——所有 23 个工具均原生支持显式传入 `cwd` 与 `session_id`，可在同一客户端中无缝跨仓操作全部消费方仓库：

```bash
# 1. Claude Code CLI 一键用户级注册
claude mcp add reasonweave -s user -- rw-mcp start

# 2. Codex CLI 一键注册（或手动写入 ~/.codex/config.toml 的 [mcp_servers.reasonweave]）
codex mcp add reasonweave -- rw-mcp start
```

对于 **Cursor / Antigravity / WorkBuddy** 等桌面客户端，在客户端 MCP 配置文件（如 `.cursor/mcp.json`、`~/.gemini/config/mcp_config.json`、`~/.workbuddy/mcp.json`）或项目 `.mcp.json` 的 `mcpServers` 中加入：
```json
{
  "mcpServers": {
    "reasonweave": {
      "command": "rw-mcp",
      "args": ["start"]
    }
  }
}
```
> **桌面 GUI 客户端必读提示 & 常见坑位**：
> 1. **未全局安装或 GUI 找不到 `PATH`**：若桌面端未继承 nvm / Homebrew `PATH`，请将 `"command"` 改为 `node` 绝对路径（如 `/Users/<you>/.nvm/versions/node/v26.8.1/bin/node`），`"args"` 改为 `["/path/to/lab/units/mcp-server/mcp-server.mjs", "start"]`（或全局包对应路径），并在 `"env"` 中显式补充 `PATH` 与 `BATON_BIN`。
> 2. **安装后验真**：终端运行 `rw-mcp inspect --cwd .` 确认 26 项工具、MCP `ToolAnnotations`、Tasks 与 Skills over MCP 均已就绪。
> 3. **升级后必须重载客户端**：每次升级 `reasonweave` 后，请在对应桌面端（Antigravity / WorkBuddy / Cursor）的 MCP 面板点击 **Refresh / Restart** 重启服务进程，使客户端刷新最新工具 Schema。完整说明见 [units/mcp-server/README.md](units/mcp-server/README.md)。

---

## 🔒 纯净能力库说明 (Clean Distribution)

为了保护用户隐私与控制分发体积，本仓库的分发与压缩包严格遵循以下纪律：
- **运行态数据物理隔离**：不包含任何本机的交接票据、回执与审查历史（`handoffs/`、`receipts/`、`archive/` 等在使用时会自动按需创建）。
- **零脏文件**：已排除所有 `.git/`、`.DS_Store`、`.workbuddy/` 缓存与本地开发日志。
- 开箱即可直接打包分发（`npm pack` 或 `zip`），开箱即用。

---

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
