# ReasonWeave (formerly Lab Agent Toolkit) — 安装与升级指南 (Installation & Upgrade Guide)

> 默认采用当前 Node 环境的 npm 正式安装。先运行 `lab doctor --json` 核对全部命令。源码模式须显式指定 `REASONWEAVE_DEV_ROOT`，仅在获得授权的稳定主检出手动链接。临时工作树使用 `npm test` 或 `node scripts/test-isolated.mjs doctor --json`。详见[隔离验证与恢复](units/playbook/docs/28-runtime-ownership.md)。

> 面向拿到源码压缩包 / Git 仓库的使用者与消费方 Agent：首次安装约 1 分钟（§2）；**已装过旧版本请先读 §4「升级」**，本次有一步必做且容易漏。
> 能力库采用「单一事实源 + 动态指针」模型：规范只存本库，项目里只放 `$(lab path <unit>)` 指针，**不复制规则正文**。
> 🚀 **工业级安装接入流水线请直接查阅：[SOP-01 全仓初始化与业务仓接入 SOP](docs/sop/01-installation-and-onboarding-sop.md)**。

---

## 0. 当前版本快照（2026-12-12 · ReasonWeave Lockstep v2.12.1）

| 组件 | 版本 | 备注 |
|---|---|---|
| **Agent Baton / handoffs** | **v2.12.1** | 全仓 Lockstep 统一版本 + 接入桩 `stub:sha256` 指纹解耦、MCP 双桥优先策略、声明式 Role-Action 权能矩阵、会话-工单互斥粘性锁 (ADR-0019)、Windows 文件锁指数退避自愈、动态角色权能锚定 Banner、防角色漂移物理白名单、确定性 FSM 授权 (ADR-0018)、宿主后台任务契约与自主续办协议、跨客户端交接角色锚定 (ADR-0016)、自主双盲审计分诊协议、`--profile readonly` 生产源码写保护物理硬门禁、密码学审计凭据防伪 |
| **spec-guard / drift-gate** | **v2.12.1** | 架构规约与物理接线守卫（ADR-064 机器信任根验签、三维热力表、约定阈值解耦、增量感知门禁、Lockstep SSOT） |
| **preflight** | **v2.12.1** | 仓库不变量探针（A1~A6 配置化对账防漂移、受保护 tracked 运行态/证据文件守卫、工程落地指引） |
| **orphan** | **v2.12.1** | 全局死代码与孤儿资产清道夫（ADR-0009 / ADR-0011 / ADR-0013）：S1–S3 求解器、L1/L2/L3 正交解耦、`check-deps [--strict]`、`scan-secrets [--strict]` |
| **worktree** | **v2.12.1** | 多 Agent 物理工作树隔离调度、跨来源全景巡检 (`audit` / `list --all`) 与 Scope 越界/热点重叠预警（ADR-0026） |
| **mcp-server / rw-mcp** | **v2.12.1** | ReasonWeave MCP 2.0 智能体工程协议服务器 (ADR-0021 · Tasks / Skills over MCP / Elicitation / Evidence / Backlog / ToolAnnotations 交互门禁与双桥架构) |
| **review-gate** | **v2.12.1** | SAST + 双盲审计独立重跑器（ADR-0011 / ADR-0012 / ADR-0013）：`scan.sh --no-suppress`、OpenGrep `engine: "opengrep"`、Ruff Bandit 诚实降级、macOS bash 3.2 兼容自愈 |
| **specs / playbook** | **v2.12.1** | Spec Kit 活文档模板全集 (`specs/templates/` 01-research 到 05-evidence) 与 RePPIT 五步工程闭环手册 |
| **adr / backlog** | **v2.12.1** | 架构决策记录 (ADR-0011 ~ ADR-0026 + `reserve`/`check` 并发防撞)、待办捕获跟踪 |

> **单一版本事实源（Lockstep SSOT）**：全仓所有 Unit 与 CLI 统一对齐根目录 `package.json`（当前 `2.12.1`，通过 `bin/version.mjs` 动态解析，各 `units/<unit>/VERSION.md` 同步保持一致）；接入桩漂移通过 `stub:sha256` 内容指纹解耦检测。本机仍是**单一 lab 仓 + 软链 / 动态指针**模型，没有 submodule 或 commit 钉值。

---

## 1. 系统前提要求 (Prerequisites)

| 工具 | 最低版本 | 作用 | 验证命令 |
|---|---|---|---|
| **Node.js** | `>= 18.0.0`（推荐 20+） | 全部 CLI 引擎运行环境 | `node -v` |
| **Git** | `>= 2.20.0` | 版本控制、门禁 hooks、worktree 隔离 | `git --version` |
| **OpenGrep**（可选） | 最新版本 | `review-gate` 静态代码安全扫描 (L1) | `opengrep --version` |

> 引擎为纯 Node 原生模块，**零第三方生产依赖**。未装 `opengrep` 时门禁 fail-open（仅告警不阻断），`lab`、`baton`、`preflight`、`adr` 等核心能力不受影响；macOS 可用 `brew install opengrep`。

---

## 2. 首次安装 (Installation)

### 2.1 模式 A：NPM 官方标准全局安装（推荐，零配置 · 零凭据）
面向新电脑、CI/CD 环境或下游消费方 Agent，完全通过标准 npm 生命周期管理（支持 `install`、`update`、`list`、`uninstall`）：

1. **全局安装（无需任何 GitHub PAT 或账号配置）**：
   ```bash
   npm install -g reasonweave
   ```

2. **查询与验签**：
   ```bash
   npm list -g reasonweave
   lab doctor  # 或 reasonweave doctor
   ```

3. **后续一键升级**：
   ```bash
   npm update -g reasonweave
   ```

### 2.2 模式 B：源码开发者模式（默认隔离验证）
将仓库解压 / 克隆到任意目录（例如 `~/Documents/lab`），在仓库根目录运行：

```bash
cd /path/to/lab
node scripts/test-isolated.mjs doctor --json
```

隔离验证只在子进程挂载以下 CLI。正式安装按 `package.json` 的 `bin` 字段注册全部命令：

| CLI | 作用 |
|---|---|
| `reasonweave`（别名 `lab`, `rw`） | 能力库总管、`lab init` 全套一键初始化、`lab list --pointers` 按已接入集合生成指针、路径动态解析、环境体检 (`lab doctor`)、`lab backlog`、`lab preflight inspect`、ZSpec 脚手架、下游一键同步分发 (`sync-consumers`) (v2.12.1，支持 `--version`) |
| `baton`（别名 `agent-baton` / `handoff`） | 跨仓 / 仓内任务交割中枢、MCP 双桥优先策略、声明式权能矩阵、会话-工单互斥锁、防角色漂移物理白名单、确定性 FSM 授权、双会话模型（工单基础 ID 关联发起方 `origin_session`，接收方使用自身会话 ID）、防跨会话硬门禁、会话锁、密码学防伪回执、事件驱动唤醒（v2.12.1） |
| `baton-worktree` | 为工单分配 / 回收独立物理工作树、跨来源全景巡检 (`audit` / `list --all`) 与 Scope 越界/热点重叠预警（v2.12.1，支持 `--version`） |
| `baton-audit-runner` | 无上下文独立进程重跑验收测试与跨平台 OpenGrep 安装/自检（`doctor` / `install-opengrep` / `run`）（v2.12.1，支持 `--version`） |
| `lab-orphan` | 死代码与孤儿资产清道夫（支持 `pyproject.toml` + Python AST 与 `--json`/`--strict`，v2.12.1，支持 `--version`，也可 `lab orphan <cmd>`） |
| `spec-guard`（别名 `drift-gate`） | 架构规约与物理接线守卫、ADR 机器信任根验签、三维热力表（v2.12.1，支持 `--version`） |
| `lab-skills`（别名 `skills`） | 微观工程原子技能库与上下文零污染切片引擎（v2.12.1，支持 `--version`，也可 `lab skills <cmd>`） |
| `rw-mcp`（别名 `reasonweave-mcp`） | MCP 2.0 智能体工程协议服务器：Task Bridge / Skills over MCP / Elicitation / Evidence / Backlog / ToolAnnotations（v2.12.1，也可 `lab mcp <cmd>`） |
| `board`（经 `lab board` 调用） | 跨窗口只读投影 CLI：与 MCP `reasonweave_session_brief` 同源，聚合 backlog ready + lane 工单断点摘要 + Git 增量；`BLOCKED` 用非零退出码（v2.12.1） |
| `adr-init` | 架构决策记录 (ADR) 跨平台脚手架、`match` 召回与并发 `reserve`/`check` 撞号预检（纯 Node.js，Mac/Linux/Windows 通用，v2.12.1，支持 `--version`） |

> **未安装全局 `lab` shim 时的首次引导（macOS / Linux & Windows）**：
> 若新终端尚未运行 `npm install -g reasonweave` 或 `npm link` 而报 `command not found`，先直接用 `node` 指向仓库 `bin/lab.mjs` 自检与解析路径：
> - **macOS / Linux / Git Bash**：`node <toolkit-dir>/bin/lab.mjs path preflight && node <toolkit-dir>/bin/lab.mjs doctor`
> - **Windows PowerShell**：`node <toolkit-dir>\bin\lab.mjs path preflight; node <toolkit-dir>\bin\lab.mjs doctor`
> 无全局写权限时，把 `bin` 与 `units/handoffs` 加入 `PATH`，或运行 `node <toolkit-dir>/units/handoffs/handoff.mjs link` 自愈 `~/.local/bin`。

---

## 2.3 新项目引入 AEF 规范（面向小白 · 10 秒一键初始化）

在任意新老业务项目根目录中，只需运行一条命令：

```bash
cd /path/to/your-project
lab init
```

脚手架全自动非破坏性完成以下 7 项配置，无需任何手动繁琐配置：
1. **最高宪法与业务事实源**：自动生成 `constitution.md`、`group/product/intent.md`、`group/architecture/dependency-graph.md` 与 `group/contracts/api.md`。
2. **多 AI 客户端全覆盖**：自动生成 / 更新 `AGENTS.md`、`CODEBUDDY.md` (WorkBuddy)、`.cursorrules` (Cursor)、`.github/copilot-instructions.md` (Copilot) 并一键注入 Baton 接入桩。
3. **工作流交接中枢**：自动初始化 `.handoffs/` 目录结构与 `.handoffs/.handoff-hub.json` 仓内配置。
4. **仓库不变量探针**：自动安装 `scripts/preflight.sh` 与开箱即用的 `preflight.conf`。
5. **Git 物理门禁自动激活**：自动生成 `.githooks/pre-commit` 分发器与 `20-preflight`、`30-orphan-guard`，并自动执行 `git config core.hooksPath .githooks`。
6. **架构决策记录 (ADR)**：自动初始化 `docs/adr/INDEX.md`、起步决策 `0001-bootstrap.md` 与规范模板。
7. **待办捕获机制 (Backlog)**：自动就绪 `docs/backlogs/IRONRULES.md` 与单任务单文件模板。

### 2.4 Windows 平台专属说明 (Windows Setup & Best Practices)

Baton 引擎与 Lab 工具链对 Windows (10/11) 提供了原生跨平台兼容与免配置支持：

1. **终端推荐**：
   - **PowerShell (推荐)** 或 **Windows Terminal**：原生支持所有 `baton`、`lab` 子命令及 `$(lab path <unit>)` 动态路径展开语法。
   - **Git Bash**：完全兼容 POSIX shell 语法与 `preflight.sh` 提交门禁。
   - **CMD**：支持 `baton` 与 `lab` 核心命令（动态路径建议直接写绝对路径或使用 PowerShell）。
2. **免管理员权限 CLI 注册与 Shim 校验**：
   - 在 Windows 上以普通用户权限运行 `npm install -g reasonweave` 或 `npm link`，npm 会自动在全局 bin 目录（默认 `%APPDATA%\npm\`，亦兼容 nvm-windows / fnm / volta / 自定义 `npm prefix`）生成 `baton.cmd`、`baton.ps1`、`lab.cmd` 等包装脚本；`baton check` 与 `baton doctor` 原生兼容 `%dp0%` / `%~dp0` / `$basedir` 相对路径 shim 与 `npm link` 目录 junction 穿透校验。
   - 若不使用 npm 全局安装，运行 `node units/handoffs/handoff.mjs link` 亦会自动为当前用户生成 `.cmd` 与 `.ps1` 启动脚本，**无需开启 Windows 开发者模式 (Developer Mode) 或管理员权限**。
3. **换行符 (CRLF vs LF) 无感兼容**：
   - 工单与审计解析器在解析前兼容 CRLF (`\r\n`) 和 LF (`\n`)；Windows 敏感的解析改动须以两种换行格式分别覆盖测试。Git `core.autocrlf` 的具体设置不改变这项要求，也不应把某一条解析路径的测试结果当成所有解析器的保证。
4. **桌面系统通知**：
   - 在 Windows 上，工单交付（Yellow Interrupt）与系统阻断（Red Interrupt）会自动调用 Windows 原生托盘气泡通知 (NotifyIcon / Toast)，无需安装第三方通知插件。

### 2.5 配置 AI 客户端 MCP 2.0 服务（可选 · ADR-0021）

完成全局安装（`npm install -g reasonweave` 或源码仓 `npm link`）后，可通过标准 `stdio` 将 `rw-mcp` 挂载到 Claude Code、Cursor、Antigravity、WorkBuddy 等支持 MCP 的客户端：

- **Claude Code CLI**：
  ```bash
  claude mcp add reasonweave -s user -- rw-mcp start
  ```
- **通用 `.mcp.json` / `.cursor/mcp.json` / 客户端 `mcpServers` 配置**：
  ```json
  {
    "mcpServers": {
      "reasonweave": {
        "command": "rw-mcp",
        "args": ["start", "--cwd", "/path/to/your-project"]
      }
    }
  }
  ```
> **无全局安装时**：将 `"command"` 改为 `"node"`，`"args"` 改为 `["/path/to/lab/units/mcp-server/mcp-server.mjs", "start", "--cwd", "/path/to/your-project"]`。更多客户端说明详见 `$(lab path mcp-server)/README.md`。

---

## Skills 安装与客户端调用

Skill 安装和客户端激活是两个步骤。安装把技能文件放入项目可发现目录；具体调用语法、是否显示斜杠命令、是否可由 MCP 原生加载，取决于客户端。不要把 `rw-start` 等名称当作跨客户端统一 slash command 的保证。

### Codex

在消费项目根目录安装：

```bash
lab skills install --project
```

然后使用 `$rw-start <请求>`、`$rw-audit <范围>`、`$rw-audit-matrix <范围>`，或打开 `/skills` 选择器选取对应 Skill。Codex 的旧自定义提示词命令已弃用，不支持在 `/` 菜单中注册根级 `/rw-*` 别名；Codex 的 Skill 文档可通过 `$<skill-name>` 或 `/skills` 激活。

### Claude Code（字面 `/rw-*` 命令）

在消费项目根目录安装到 Claude Code 的本地 Skills 目录：

```bash
lab skills install --project --client claude-code
```

Claude Code 将这些工作流作为原生斜杠技能提供：`/rw-start`、`/rw-audit`、`/rw-audit-matrix`。也可用 `--global --client claude-code` 安装到用户级 `~/.claude/skills/`。如果目标目录已存在同名技能，安装器会拒绝覆盖。

### WorkBuddy（Skill 目录挂载）

WorkBuddy 只读取 `~/.workbuddy/skills` 与 `<项目>/.workbuddy/skills`。在消费项目根目录挂载：

```bash
lab skills install --project --client workbuddy   # <项目>/.workbuddy/skills/
lab skills install --global --client workbuddy    # ~/.workbuddy/skills/
```

WorkBuddy 侧是 **Skill 目录挂载**，调用方式以 WorkBuddy 原生 Skill 加载/选择器为准；不要声称 WorkBuddy 获得字面 `/rw-*` 斜杠命令，字面 `/rw-*` 仍只有 Claude Code 官方支持。若目标目录已存在同名技能，安装器同样拒绝覆盖。

### 其他支持 Skills 的客户端

- 如果客户端明确支持并启用了 MCP Skills 扩展，可按其原生审批和加载流程激活 ReasonWeave 提供的 Skill；仅能读取 `SKILL.md` 资源不代表已加载或已激活。
- 否则按客户端要求把 Skill 安装到它实际扫描的目录，再用其原生技能选择器/调用语法。先核对该客户端文档，不要假设它使用 `.agents/skills/` 或支持 `/rw-*`。
- 若客户端没有 Skill 加载入口，可将 `SKILL.md` 按需交给 Agent，或用 ReasonWeave Skills MCP 工具读取指引；这不会注册客户端命令。

Skill 目录和单项工作流见 [`units/skills/README.md`](units/skills/README.md)。

## 工作区治理试点（ADR-0033，按项目选择）

**先确认安装能力。** 已发布的 2.12.1 不含本试点。不要仅凭版本号判断开发副本。运行以下只读检查，确认命令同根、帮助列出 delivery、pause、--scope 和 --base。MCP 客户端刷新后核对 tools/list 中的 reasonweave_delivery_status。缺件时停止启用，保留旧配置。

```sh
lab doctor --json
baton-worktree --help
baton forward --help
baton link --check
```

1. **预览。** 在隔离副本使用临时 HOME、prefix 和缓存，比较升级前后的文件。空项目执行一次 `baton init`。存量项目保留原 Hub 和手写区，使用 `baton install --project` 在副本刷新桩。检查 git diff 和新增文件，核对自定义 Hook、CI、宪法、ADR、忽略规则及真实入口。此命令会写文件，不能当作只读预览。
2. **选择模式。** 未配置策略时保留旧分配行为。试点要求 GitHub.com、已认证的 gh 和已核验的 origin。参考包内 [示例](units/worktree/delivery.example.json) 在消费方任务分支准备 .reasonweave/delivery.json。字段 version 固定为 1，repository 填 owner/repo，base 填本项目基准分支，checks 填实际 GitHub Actions 作业名，gates 填必需 pre-commit.d 文件名，maxActive 填附加树配额。不得删减必需检查。非 GitHub 项目不启用此适配器。未知版本须人工迁移。
3. **启用。** 用该项目独立 PR 审查策略与 .worktrees/ 忽略规则，主检出采纳后再分配。已有树先核验归属与租期。不得让临时树执行全局安装。核对 fetch 和 push URL、远端 SHA、同源票和已有 PR，运行 `git fetch origin main` 后按下例选一条路径。替换 main、ID、impl 和范围。

   ```sh
   # worktree 工单，由发起会话转递并监听
   baton forward ID --scope 'src/**,tests/**' --base origin/main --wait
   # 无工单的独立开发任务，单独分配
   baton-worktree allocate ID --owner impl --scope 'src/**,tests/**' --base origin/main --json
   ```
4. **核验。** 在任务树运行 `baton-worktree delivery --json`。读 checkedSha 和 blockers。即使 ciPassed 为 true，必需 Hook 执行证据无法验证时仍返回 1。按 [§29](units/playbook/docs/29-delivery.md) 复核日志、独立审计与人工授权。策略模式保留工作树，禁止自动强删。
5. **升级与回退。** 桩指纹按中英文分别生成。仅在获授权的消费方任务树应用已预览的改动，复跑安装并确认无二次差异。部分失败时保留现场，从备份逐项恢复本次修改并复核指纹，已合入的改动通过回退 PR 处理。勿覆盖并行修改、手写配置或正式运行时。

## 3. 验证安装 (Health Check)

```bash
lab doctor        # Node / Git / OpenGrep 环境体检
baton doctor      # 体检：引擎版本 + shim 指向 + 接入桩版本（无桩不失败；验收用 baton link --check）
baton --help      # 确认交接引擎可用
baton check       # 交接 / 回执合规自检（exit 0 = 合规）
rw-mcp inspect    # 检视 26 项 MCP 工具、Tasks、Skills over MCP 与 Elicitation 能力清单
```

`baton doctor` 期望输出：`✅ [桩指纹一致] ... 🎉 判定结果: 桩指纹一致 (...) · 桩版本 == 引擎版本 (v2.12.1)`。
仓内还有全量回归自检：`npm test`（Node 内置 test runner，无额外依赖，含全 CLI 物理契约门禁）。

---

## 4. 升级：已安装老版本的消费方（本次必读）

### 4.0 批量同步（写操作，仅限逐仓授权后）

先运行 `lab doctor`。如果任一正式命令缺失或指向其他安装，体检与同步将退出 1。按输出核对命中路径和期望引擎，备份并移开旧链接，把同一安装的 bin 目录置于 PATH 首位。Windows 可用 `Get-Command lab,baton,handoff -All`，macOS/Linux 可用 `type -a lab baton handoff`。

同步不会调用全局 `npm link`。仅在长期使用的源码主目录手动挂载。附加 Git 工作树禁止用 `baton link` 写入用户命令，可用 `baton link --check` 验证。同步中 CLI 可达性失败会使汇总退出 1，业务合规提示和文档硬编码提示单独展示。

下列命令扫描默认目录或指定路径下的消费仓、刷新接入桩 (`baton install`) 与一致性检查 (`baton doctor`)、就绪 `spec-matrix.overlay.yml` 并执行全仓合规自检 (`baton check`)：

```bash
lab sync-consumers      # 或 npm run sync:consumers
# 若消费仓分布在其他目录：
lab sync-consumers /path/to/parent_dir
```

---

### 4.1 为什么必须做两件事（手动逐仓升级原理）

1. **安装或重跑 `npm link`**：全局 bin shim 只在 `npm link` / `npm install -g` 时生成；发布新增命令后，旧的软链不会凭空多出新命令。
2. **重跑 `baton install`**：当 `STUB_BODY` 接入桩正文规则变动时（`stub:sha256` 变更），旧桩留在 `AGENTS.md` / `CLAUDE.md` / `GEMINI.md` / `README.md` 及全局载体里会被 `baton link --check` 判「桩内容漂移」并 **exit 1**；若后续只是其余 Unit 小步发版未动桩正文，`stub:sha256` 保持不变，消费方无需重刷。

> 本试点更换了中英文桩指纹。旧项目需要先预览差异，确认后执行 `baton install --project`。仅需刷新项目载体时不得写入全局配置。

### 4.2 上游 lab 仓（整台机器做一次）

```bash
npm install -g reasonweave@latest  # 仅限已授权的正式升级
lab doctor && baton doctor
npm test                  # 可选：全量回归，确认引擎无损
```

### 4.3 每个消费方仓（逐仓根目录执行）

```bash
# 仅在缺桩或指纹漂移时执行 baton install --project
baton link --check        # 必须 RC=0 且显示「桩指纹一致」；无桩会 exit 1（不再是假绿灯）
baton check               # 本仓交接 / 回执合规自检
```

- `baton install` 默认写 `AGENTS.md`、`CLAUDE.md`、`GEMINI.md`（若已存在）、`README.md`，外加全局载体 `~/.claude/CLAUDE.md`、`~/.config/opencode/AGENTS.md`；只刷项目用 `--project`，只刷全局用 `--global`，不写 README 用 `--no-readme`，指定语言用 `--lang zh`。
- 带接入桩的载体只需**重刷一次**，重复执行返回「已是最新」；`baton link` 仅管理用户入口。
- **无桩不再静默通过**（v2.11.2）：`baton link --check` 在未检出接入桩时 `exit 1` 并提示先跑 `baton install`；确实只使用 CLI 工具、不需要接入桩的仓，显式跑 `baton link --check --engine-only`（仅版本对账 + shim 验真，桩判定不执行，RC=0）。`baton doctor` 是体检命令，无桩仍 RC=0 但标注「桩指纹判定未执行」，**不可当验收证据**。

### 4.4 升级注意事项（踩过的坑）

- **不要覆盖消费方定制模板**：项目里 `review-gate/scan.sh`、`scripts/preflight.sh` 等副本多为项目定制（RULESETS、校准值），只要已用动态指针就**不要用 lab 源模板覆盖**。
- **`lab migrate --help` 不是只读帮助**，会立即执行单向有损替换；查用法请读 `bin/lab.mjs`，预览只能用 `lab migrate <dir> --dry-run`，且不要在 lab 仓根执行。
- **字段归一化**：同跨仓数据模型统一为 `needs_change`，引擎对历史 `needs_iggle_change` 透明向下兼容；若消费方有脚本自行解析该字段，需自行核对。
- **接入桩已切换为 `stub:sha256` 内容指纹校验**：不再受 `package.json` 版本递增牵连，但不要手工修改 `<!-- handoff-stub:v2.1 begin --> ... end` 区间内的正文。
- **行为变化**：写操作全面支持 `--as <lane>` 显式身份；`reject` / `reopen` 享无条件下车通道；`receipt --deliver` 一步直达终态交付；审计工单须带 `--audit-nonce`（用 `baton show <id> --nonce` / `baton nonce <id>` 取令牌）；`baton check <id> --fix` 可修复历史 `needs_change` 漂移。细则以 `$(lab path handoffs)/README.md` 契约为准。
- **新单元按需接入**：`orphan`、`spec-guard` 的门禁模板属于可选增强，不是升级必做项；接入用 `$(lab path orphan)/README.md`、`$(lab path spec-guard)/README.md` 指针，不复制正文。其中 `orphan v1.3.0` 的 `AGENTS.md`（`<= 12` 行）/ `GEMINI.md`（`<= 6` 行）反假接线路径映射**仅在已有真实业务代码的下游项目仓创建，一般由消费方 Agent 探测本仓真实路径后写入**；全局安装/升级 `lab-agent-toolkit` 或 0 代码空目录无需创建。

---

## 5. 常用命令速查 (Quick Reference)

### 5.1 能力库总管 `lab` (v2.12.1)

```bash
lab --version                   # 打印当前 Toolkit 引擎版本
lab list                        # 列出全部 11 个工程单元
lab path [unit]                 # 动态解析 Unit / lab 根绝对路径
lab doctor                      # 防御性环境体检（包含 Node/Git/OpenGrep 候选目录嗅探与各 Unit CLI 完备性）
lab sync-consumers [dir]        # 一键批量同步与体检所有下游消费仓（核验 PATH、刷桩与体检）
lab mcp <start|inspect>         # 启动或检视 MCP 2.0 协议服务器（等价 rw-mcp）
lab board --lane impl           # 跨窗口冷启动只读投影（BLOCKED 时非零退出）
lab orphan <cmd>                # 死代码与孤儿资产清道夫（等价 lab-orphan）
lab spec-guard <cmd>            # 规约守卫（等价 spec-guard / drift-gate）
lab migrate [dir] --dry-run     # 预览硬编码路径迁移（不带 --dry-run 即真写）
lab zspec init "<项目名>"        # 新项目初始化 ZSpec / AEF 架构骨架
lab zspec add-unit <端名>       # 新增工程端
lab zspec guide                 # 面向 Agent 的 ZSpec 实施规范
```

### 5.2 交接中枢 `baton`（别名 `handoff`，v2.12.1）

```bash
baton status [--for <lane|target> | --as <lane|target>]   # 待办入口（两者等价；加 --active 聚焦活跃）
baton lane [<lane>|--clear]     # 绑定/清空当前终端会话身份锁，防跨角色漂移
baton show <id> [--nonce]       # triage 摘要；审计工单取防伪令牌
baton progress <id> --as <lane> --state in_progress|blocked --summary "..." [--next "..."] [--evidence-paths "a,b"] [--rejected "..."] # 追加项目工单进度，不改变生命周期状态
baton new <target|lane> <type> "<标题>" [--workspace worktree]
baton forward <id> [--async] [--wait] # 转递并挂起监听；支持多工单批量派发与聚合监听
baton wait <id1> [id2 ...] [--any|--all]                  # 多工单聚合监听
baton receipt <id> -n "<正文>" --deliver --as <lane> --evidence-paths "真实文件,..." [--auto-nonce]
baton deliver <id> --as <lane> # 终态交付（唤醒发起方独立验收，校验结论硬锚点与 HMAC 凭据）
baton reject <id> -n "<理由>" --as <lane>                # 受阻 / NO-GO 安全下车（轮次唯一自增点）
baton accept <id> -n "<结论>" --as <lane>                # 发起方独立实测后闭环
baton reopen <id> -n "<理由>"  # 误闭环/误作废重开
baton cancel <id> -n "<理由>"  # 主动废弃未闭环工单（转为 cancelled 终态并解绑监听/会话锁）
baton archive [<id>|--older-than 7d] [--dry-run]          # 归档终态工单及回执至 archive/YYYY-MM/
baton nonce <id> [--reissue]   # 查看 / 重签 Audit Nonce
baton check [id] [--fix]       # 全库或单工单合规体检
baton throttle <id> -- <cmd>   # 静默管道跑长任务
baton install / baton link / baton doctor                # 接入桩 / shim / 一致性诊断
```

### 5.3 隔离、审计与新单元

```bash
baton-worktree allocate <id>            # 兼容模式。策略模式须附 owner、scope 和 base
baton-worktree delivery --json          # 试点，核对当前提交与 CI
baton-audit-runner run <id> --auto-receipt   # 无上下文重跑验收，Exit 0 才签发回执
lab orphan test-solver                 # S1–S3 求解器自检
lab orphan scan [--stack auto|android|python|web] [--out candidates.json]
lab orphan check-diff --staged         # 增量提交门禁
lab orphan clean --dry-run             # 安全清理（只读 Git HEAD）
spec-guard check --full                # 全景三维热力表（断言 ↔ 证据 ↔ 接线）
spec-guard check --incremental         # 暂存区增量感知（<0.05s 放行）
spec-guard verify-evidence [ADR-ID]    # 校验实测数据机器签名与凭据完整性（ADR-064 机器信任根）
spec-guard check-wiring [ADR-ID]       # 探测决策在生产代码中的真实接线（拦截孤儿决策）
spec-guard audit-adr ADR-060 [--out report.md]
spec-guard mutate --file <file> --cmd "<test-command>"
rw-mcp inspect [--cwd <path>]           # 检视 26 项 MCP 2.0 工具、Tasks 与 Skills 清单
rw-mcp start [--cwd <path>]             # 启动 stdio MCP 2.0 服务端
adr-init <项目目录> <light|standard|frozen> "<项目名>"
```

---

## 6. 在你的项目中接入能力库

规范只在本库，**项目里只放动态指针 + 一句指令**：

1. **全新项目**：在项目根运行 `lab zspec init "<项目名>"`，自动生成 `constitution.md`、`group/`、`specs/` 与门禁配置。
2. **给 AI Agent 挂载纪律**：在 `AGENTS.md` 中写指针，例如
   ```markdown
   按 $(lab path preflight)/README.md 接入不变量门禁。
   按 $(lab path adr)/README.md 记录架构决策。
   按 $(lab path handoffs)/README.md 执行任务交割（细则以该文件为准，勿在正文写死版本号）。
   ```
3. **升级 / 排障 / 逐场景可复制提示词**：见 [docs/CONSUMER-PROMPTS.md](docs/CONSUMER-PROMPTS.md)（场景五 = 已接入消费方升级安装）。
4. **详细使用指南**：[使用说明.md](使用说明.md)；交接权威细则：`$(lab path handoffs)/AGENT-GUIDE.md` 与 `COMMANDS.md`。
