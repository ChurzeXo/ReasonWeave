#!/usr/bin/env node
// mcp-server.mjs — units/mcp-server CLI & Stdio Server Entrance (ADR-0013 / ADR-0021)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readToolkitVersion } from '../../bin/version.mjs';
import { isSameExecutablePath } from './src/core/bridge-utils.mjs';
import { McpServer } from './src/core/server.mjs';
import { registerTaskBridge } from './src/bridges/task-bridge.mjs';
import { registerSkillsBridge } from './src/bridges/skills-bridge.mjs';
import { registerGateBridge } from './src/bridges/gate-bridge.mjs';
import { registerEvidenceBridge } from './src/bridges/evidence-bridge.mjs';
import { registerBacklogBridge } from './src/bridges/backlog-bridge.mjs';
import { registerSessionBriefBridge } from './src/bridges/session-brief-bridge.mjs';
import { registerAdrBridge } from './src/bridges/adr-bridge.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 动态读取统一版本事实源 (Lockstep SSOT: package.json)
export function getVersion() {
  return readToolkitVersion(__dirname);
}

const CORE_PROFILE_TOOLS = Object.freeze([
  'reasonweave_session_brief',
  'baton_status',
  'baton_show',
  'baton_new',
  'baton_forward',
  'baton_receipt',
  'gate_baton_accept',
  'gate_baton_reject',
]);

function resolveMcpProfile(profileOption) {
  const raw = String(profileOption ?? process.env.REASONWEAVE_MCP_PROFILE ?? 'full').trim().toLowerCase();
  if (raw === 'core' || raw === 'minimal') return 'core';
  if (raw === 'full' || raw === '') return 'full';
  throw new Error(`未知 MCP profile: ${raw}（仅支持 full | core）`);
}

export function createReasonWeaveMcpServer(options = {}) {
  const version = getVersion();
  const profile = resolveMcpProfile(options.profile);
  const server = new McpServer({
    name: 'reasonweave-mcp-server',
    version,
    ...options,
  });

  // 挂载 Task Bridge (Baton 工单生命周期)
  registerTaskBridge(server, options);

  // 挂载 Skills Bridge (微观工程技能按需切片动态下发)
  registerSkillsBridge(server, options);

  // 挂载 Gate Bridge (Elicitation 协议级高危动作确认门禁)
  registerGateBridge(server, options);

  // 挂载 Evidence Bridge (客观证据大文件直传与切片提取)
  registerEvidenceBridge(server, options);

  // 挂载 Backlog Bridge (待办捕获与交互式批量拍板 + 原子就绪队列)
  registerBacklogBridge(server, options);

  // 挂载 Session Brief Bridge (ADR-0022 跨窗口只读投影，cwd + lane 必填)
  registerSessionBriefBridge(server, options);

  // 挂载 ADR Bridge (按改动文件召回 Frozen ADR 与不变量摘要)
  registerAdrBridge(server, options);

  if (profile === 'core') {
    const allowed = new Set(CORE_PROFILE_TOOLS);
    for (const name of [...server.tools.keys()]) {
      if (!allowed.has(name)) server.tools.delete(name);
    }
  }

  return server;
}

export function showHelp() {
  const version = getVersion();
  console.log(`
ReasonWeave MCP Server CLI — 智能体工程协议服务器 (units/mcp-server v${version})

用法:
  rw-mcp [命令] [选项]
  lab mcp [命令] [选项]

命令:
  start            在 stdio 上启动 MCP 2.0 服务端 (供 Claude Code, Antigravity, Cursor 等连接)
  inspect          检查并打印当前挂载的所有 MCP 工具与输入 Schema
  help, --help, -h 显示帮助信息
  --version, -v    显示当前版本号

选项:
  --cwd <path>          显式指定工作区根目录 (默认 process.cwd())
  --profile <full|core> 工具暴露档位：full=全部29工具(默认)，core=精简8个高频工具(省~85% schema token；也支持 REASONWEAVE_MCP_PROFILE=core)

设计原则 (ADR-0021):
  • CLI 为体，MCP 为翼: 底层工单与门禁恒基于本地 Git 与文件系统，保持单一事实源不变。
  • Task Bridge: 工单生命周期原生映射为 MCP Tasks 协议，攻克跨宿主唤醒死锁。
`);
}

async function main() {
  const args = process.argv.slice(2);
  const version = getVersion();

  if (args.includes('--version') || args.includes('-v')) {
    console.log(version);
    process.exit(0);
  }

  if (args.length === 0 || args.includes('--help') || args.includes('-h') || args[0] === 'help') {
    showHelp();
    process.exit(0);
  }

  const cmd = args[0];

  // 提取 --cwd 与 --profile
  let customCwd = process.cwd();
  const cwdIdx = args.indexOf('--cwd');
  if (cwdIdx !== -1 && args[cwdIdx + 1]) {
    customCwd = path.resolve(args[cwdIdx + 1]);
  }
  let profileArg;
  const profileIdx = args.indexOf('--profile');
  if (profileIdx !== -1 && args[profileIdx + 1]) {
    profileArg = args[profileIdx + 1];
  } else {
    const inlineProfile = args.find((a) => a.startsWith('--profile='));
    if (inlineProfile) profileArg = inlineProfile.slice('--profile='.length);
  }

  if (cmd === 'inspect') {
    const server = createReasonWeaveMcpServer({ cwd: customCwd, profile: profileArg });
    console.log(`\n🔍 ReasonWeave MCP Server (v${version}) 已注册工具:\n`);
    for (const [name, tool] of server.tools.entries()) {
      console.log(`  • ${name}: ${tool.description}`);
      console.log(`      inputSchema: ${JSON.stringify(tool.inputSchema ?? { type: 'object', properties: {} })}`);
      console.log(`      annotations: ${JSON.stringify(tool.annotations ?? null)}`);
    }
    console.log(`\n  已注册能力: Tools (${server.tools.size} 项), Tasks (原生支持), Skills (${server.skills.size} 项), Elicitation (协议确认门禁)\n`);
    if (server.skills.size > 0) {
      console.log(`  📚 动态微观技能清单 (Skills over MCP):`);
      for (const [sname, s] of server.skills.entries()) {
        console.log(`    - ${sname}: ${s.description.slice(0, 50)}...`);
      }
      console.log('');
    }
    process.exit(0);
  }

  if (cmd === 'start') {
    const server = createReasonWeaveMcpServer({ cwd: customCwd, profile: profileArg });
    server.listen(process.stdin, process.stdout);
    return;
  }

  console.error(`未知命令: ${cmd}。运行 rw-mcp --help 查看帮助。`);
  process.exit(1);
}

// 仅在作为主模块直接执行时运行 main()（兼容 npm link 符号链接与 Windows 盘符/大小写差异）
function isDirectExecution() {
  return isSameExecutablePath(process.argv[1], __filename);
}

if (isDirectExecution()) {
  main().catch((err) => {
    console.error(`mcp-server 启动失败: ${err.message}`);
    process.exit(1);
  });
}
