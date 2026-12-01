# units/mcp-server — ReasonWeave MCP 2.0 智能体工程协议服务器

**版本**: v2.0.0 (ReasonWeave Lockstep · SSOT: package.json)  
**定位**: 将 ReasonWeave 研发纪律机件（Baton、Skills、Review-Gate、Orphan、Backlog、ADR）无缝桥接为标准 MCP 2.0 服务的适配引擎。  
**关联合约**: ADR-0021 (ReasonWeave Dual-Bridge 架构与 MCP 2.0 演进)

---

## 1. 为什么需要 units/mcp-server？

ReasonWeave 坚持 **CLI 为体，MCP 为翼（Dual-Bridge Invariant）**：
- **CLI 物理门禁不可动摇**：本地 Git Hooks 门禁与 Node CLI 保障在无 UI 环境与 CI 环境下的确定性；
- **MCP 协议赋予无感交互**：借助 MCP 2.0 的 **Tasks、Skills over MCP、Elicitation、File Uploads**，让 Claude Code、Antigravity、Cursor、WorkBuddy 等现代 AI 客户端获得：
  1. **异步长任务不卡顿（Task Bridge）**：工单派发与流转原生转化为 MCP Tasks，客户端不再死锁，告别 Tier-2 假唤醒；
  2. **微观技能动态下发（Skills Bridge）**：SOP 与原子技能按需加载，无需在消费仓根目录堆放冗余的静态接入桩；
  3. **高危动作协议级确认（Gate Bridge）**：通过 Elicitation 阻断式弹出确认表单，根除 Agent 口头伪造与自审闭环；
  4. **客观证据无损流转（Evidence Bridge）**：大型构建日志与 SAST 报告直传挂载并按需切片检索，彻底解决上下文膨胀；
  5. **待办交互批量拍板（Backlog Bridge）**：通过交互卡片一键采纳、延后、废弃或转工单。

---

## 2. 安装、客户端挂载与 CLI 使用指南

### 2.1 前置准备（二选一）

- **方式 A（推荐）：全局安装 / `npm link` 后直接使用 `rw-mcp`**
  ```bash
  # 在线 NPM 标准全局安装（推荐）
  npm install -g reasonweave
  # 或在 lab 源码根目录执行
  npm link
  ```
- **方式 B（免全局安装）：直接通过 Node 路径启动**
  若当前机器未做全局 `npm install -g` / `npm link`，可直接使用 `node` 运行本单元入口脚本 `units/mcp-server/mcp-server.mjs`。

### 2.2 AI 客户端 MCP 配置示例（Stdio）

以下配置适用于 Claude Code、Cursor、Antigravity、WorkBuddy / CodeBuddy 及 Claude Desktop 等支持标准 `stdio` MCP 的客户端：

- **Claude Code CLI 一键注册**：
  ```bash
  # 用户级挂载（推荐，需先完成方式 A 全局安装/link）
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
  > **提示**：
  > - 若未全局挂载 `rw-mcp`，将 `"command"` 改为 `"node"`，`"args"` 改为 `["/path/to/lab/units/mcp-server/mcp-server.mjs", "start", "--cwd", "/path/to/your-project"]`。
  > - 若宿主客户端拉起 MCP 子进程时的工作目录本身即为目标项目根目录，可省略 `"--cwd", "/path/to/your-project"` 参数（默认使用 `process.cwd()`）。

### 2.3 CLI 命令与安装验真

```bash
# 查看支持的 MCP 工具、动态技能与协议能力（安装后推荐先跑一次验真）
rw-mcp inspect --cwd /path/to/your-project
# 或
lab mcp inspect

# 手动在 stdio 上启动 MCP 2.0 Server
lab mcp start
# 或直接通过二进制入口
rw-mcp start

# 契约帮助与版本查询 (遵循 ADR-0013)
rw-mcp --help
rw-mcp --version
```

---

## 3. 架构设计 (v0.2.1 · Dual-Bridge 全能力)

```
units/mcp-server/
├── VERSION.md                    # 单一事实源版本号 (0.2.1)
├── CHANGELOG.md                  # 模块变更记录
├── README.md                     # 本说明文档
├── AGENTS.md                     # 面向 Agent 的开发与接入规范
├── mcp-server.mjs                # 核心 CLI 入口与 stdio 服务端入口
├── src/
│   ├── core/                     # 轻量级原生 JSON-RPC 2.0 / MCP 协议内核
│   │   ├── protocol.mjs          # MCP 协议常量、请求解析与响应编码
│   │   ├── server.mjs            # StdioServer 实现，支持 Tools / Tasks / Skills / Elicitation
│   │   └── elicitation-helper.mjs# Elicitation 交互授权核验与闭环辅助
│   └── bridges/                  # 各 Unit 的工程桥梁 (21 项工具)
│       ├── task-bridge.mjs       # Baton 工单生命周期 ↔ MCP Tools & Tasks 映射
│       ├── skills-bridge.mjs     # units/skills ↔ Skills over MCP 动态下发
│       ├── gate-bridge.mjs       # Elicitation 交互门禁 (accept / reject / cancel / orphan clean)
│       ├── evidence-bridge.mjs   # E1 客观证据直传与局部切片检索
│       └── backlog-bridge.mjs    # docs/backlogs/ 待办捕获与交互式批量拍板
└── tests/
    └── mcp-server.test.mjs       # 隔离沙箱集成测试套件
```
