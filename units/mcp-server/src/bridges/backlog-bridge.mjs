// backlog-bridge.mjs — units/backlog 待办捕获与交互式批量拍板桥接 (ADR-0021)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveBridgeCwd, TOOL_ANNOTATIONS } from '../core/bridge-utils.mjs';
import { verifyOrRequestElicitation } from '../core/elicitation-helper.mjs';

const BACKLOG_CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backlog/backlog-cli.mjs');

const CWD_PROP = {
  type: 'string',
  description: '目标项目根目录路径 (全局 MCP 模式下建议显式传入当前仓路径，默认 process.cwd())',
};

/**
 * 寻找 docs/backlogs 目录
 */
function resolveBacklogsDir(cwd = process.cwd()) {
  let dir = cwd;
  for (let i = 0; i < 5; i++) {
    const candidate = path.join(dir, 'docs', 'backlogs');
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

/**
 * 解析单个 backlog markdown
 */
function parseBacklogFile(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const filename = path.basename(filePath);
    const titleMatch = content.match(/^#\s+(.+)$/m);
    const idMatch = content.match(/-\s+\*\*ID\*\*:\s*([^\r\n]+)/i);
    const statusMatch = content.match(/-\s+\*\*状态\*\*:\s*([^\r\n]+)/i);
    const prioMatch = content.match(/-\s+\*\*优先级\*\*:\s*([^\r\n]+)/i);

    return {
      filename,
      filePath,
      title: titleMatch ? titleMatch[1].trim() : filename,
      id: idMatch ? idMatch[1].trim() : filename.replace(/\.md$/, ''),
      status: statusMatch ? statusMatch[1].trim() : '待排期',
      priority: prioMatch ? prioMatch[1].trim() : 'P1',
    };
  } catch {
    return null;
  }
}

/**
 * 注册 Backlog 桥接工具
 * @param {import('../core/server.mjs').McpServer} server
 * @param {object} bridgeOptions
 */
export function registerBacklogBridge(server, bridgeOptions = {}) {
  // 1. backlog_list: 列出所有捕获的活决策与待办碎片
  server.registerTool(
    'backlog_list',
    '列出 docs/backlogs/ 下的所有活决策与待办捕获条目 (Backlog List)',
    {
      type: 'object',
      properties: {
        cwd: CWD_PROP,
        filter_status: { type: 'string', description: '可选，按状态过滤 (如 待排期, 实施中, 已完成)' },
      },
    },
    async (args) => {
      const cwd = resolveBridgeCwd(args, bridgeOptions);
      const bDir = resolveBacklogsDir(cwd);

      if (!bDir) {
        return {
          content: [{ type: 'text', text: '未找到 docs/backlogs/ 目录。' }],
          isError: false,
        };
      }

      const files = fs.readdirSync(bDir).filter((f) => f.endsWith('.md') && f !== 'IRONRULES.md');
      const items = files.map((f) => parseBacklogFile(path.join(bDir, f))).filter(Boolean);

      let filtered = items;
      if (args.filter_status) {
        filtered = items.filter((it) => it.status.includes(args.filter_status));
      }

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                total: items.length,
                filteredCount: filtered.length,
                backlogs: filtered,
              },
              null,
              2
            ),
          },
        ],
        isError: false,
      };
    },
    { annotations: TOOL_ANNOTATIONS.READ_ONLY }
  );

  // 1b. backlog_ready: 原子就绪队列（复用 backlog CLI 依赖解析，ADR-0022 P1）
  server.registerTool(
    'backlog_ready',
    '列出 docs/backlogs/ 中无未完成前置依赖的可开工条目（只读，复用 backlog CLI 依赖图）',
    {
      type: 'object',
      properties: { cwd: CWD_PROP },
    },
    async (args) => {
      const cwd = resolveBridgeCwd(args, bridgeOptions);
      try {
        const raw = execFileSync(
          process.execPath,
          [BACKLOG_CLI, 'ready', '--dir', cwd, '--json'],
          { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
        );
        const parsed = JSON.parse(raw);
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              source: 'backlog',
              status: parsed.ready_count > 0 ? 'READY' : 'EMPTY',
              ...parsed,
            }, null, 2),
          }],
          isError: false,
        };
      } catch (err) {
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              source: 'backlog',
              status: 'BLOCKED',
              ready_count: 0,
              blocked_count: 0,
              ready: [],
              blocked: [],
              warnings: [`backlog CLI 调用失败: ${err.message}`],
            }, null, 2),
          }],
          isError: true,
        };
      }
    },
    { annotations: TOOL_ANNOTATIONS.READ_ONLY }
  );

  // 2. backlog_triage: 交互式批量拍板与决策流转
  server.registerTool(
    'backlog_triage',
    '对未决待办执行 MCP Elicitation 批量交互式拍板 (采纳/延后/废弃/转为工单)',
    {
      type: 'object',
      required: ['backlog_id'],
      properties: {
        cwd: CWD_PROP,
        backlog_id: { type: 'string', description: '待办条目 ID 或文件名' },
        decision: {
          type: 'string',
          enum: ['ADOPT', 'DEFER', 'DROP', 'CONVERT_TO_BATON'],
          description: '拍板决定: ADOPT(采纳实施), DEFER(延后), DROP(废弃闭环), CONVERT_TO_BATON(转为工单)',
        },
        confirmed: { type: 'boolean', description: '是否已由人类在表单中确认' },
        elicitation_id: { type: 'string', description: '已响应的 Elicitation 请求 ID' },
        notes: { type: 'string', description: '拍板批注或原因' },
      },
    },
    async (args, ctx) => {
      const cwd = resolveBridgeCwd(args, bridgeOptions);
      const bDir = resolveBacklogsDir(cwd);

      if (!bDir) {
        return {
          content: [{ type: 'text', text: '未找到 docs/backlogs/ 目录。' }],
          isError: true,
        };
      }

      // 匹配对应文件
      const files = fs.readdirSync(bDir).filter((f) => f.endsWith('.md'));
      let targetFile = null;
      for (const f of files) {
        if (f.includes(args.backlog_id) || f === args.backlog_id) {
          targetFile = path.join(bDir, f);
          break;
        }
        const parsed = parseBacklogFile(path.join(bDir, f));
        if (parsed && (parsed.id === args.backlog_id || parsed.title.includes(args.backlog_id))) {
          targetFile = path.join(bDir, f);
          break;
        }
      }

      if (!targetFile) {
        return {
          content: [{ type: 'text', text: `未找到匹配的待办条目: ${args.backlog_id}` }],
          isError: true,
        };
      }

      // 核验 Elicitation 交互确认
      const gate = verifyOrRequestElicitation(ctx.server, args, {
        title: `待办拍板确认: ${path.basename(targetFile)}`,
        message: '人类工程师请对该活决策碎片进行批量拍板裁决。',
        requiredMessage: `[Elicitation 拦截] 待办 [${args.backlog_id}] 拍板需要人类裁决。请在表单中选定 decision（或传 confirmed: true / 已确认的 elicitation_id）。`,
        formSchema: {
          type: 'object',
          properties: {
            decision: {
              type: 'string',
              title: '拍板裁决',
              enum: ['ADOPT', 'DEFER', 'DROP', 'CONVERT_TO_BATON'],
              default: args.decision || 'ADOPT',
            },
            notes: { type: 'string', title: '拍板批注', default: args.notes || '' },
          },
          required: ['decision'],
        },
      });

      if (!gate.authorized) {
        return gate.response;
      }

      const finalDecision = gate.data?.decision || args.decision;
      const finalNotes = gate.data?.notes || args.notes;

      if (!finalDecision) {
        return {
          content: [{ type: 'text', text: '缺少拍板决策 decision (ADOPT / DEFER / DROP / CONVERT_TO_BATON)' }],
          isError: true,
        };
      }

      // 执行状态原地翻转
      let raw = fs.readFileSync(targetFile, 'utf8');
      const statusMap = {
        ADOPT: '实施中 (In Progress)',
        DEFER: '已延后 (Deferred)',
        DROP: '已废弃 (Dropped)',
        CONVERT_TO_BATON: '已转工单 (Converted to Baton)',
      };
      const newStatus = statusMap[finalDecision] || finalDecision;

      if (raw.match(/-\s+\*\*状态\*\*:\s*[^\r\n]+/)) {
        raw = raw.replace(/(-\s+\*\*状态\*\*:\s*)[^\r\n]+/, `$1${newStatus}`);
      } else {
        raw = raw.replace(/^#\s+[^\r\n]+/, `$&\n\n- **状态**: ${newStatus}`);
      }

      if (finalNotes) {
        raw += `\n\n> **拍板记录 (${new Date().toISOString().slice(0, 10)})**: [${finalDecision}] ${finalNotes}\n`;
      }

      fs.writeFileSync(targetFile, raw, 'utf8');

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                success: true,
                targetFile: path.basename(targetFile),
                decision: finalDecision,
                updatedStatus: newStatus,
                message: `[Backlog 拍板完成] 待办状态已更新为: ${newStatus}`,
              },
              null,
              2
            ),
          },
        ],
        isError: false,
      };
    },
    { annotations: TOOL_ANNOTATIONS.WRITE_LOCAL }
  );
}
