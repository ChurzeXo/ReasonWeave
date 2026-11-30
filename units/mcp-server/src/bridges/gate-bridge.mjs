// gate-bridge.mjs — MCP Elicitation 协议级交互确认门禁 (ADR-0021)
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { verifyOrRequestElicitation } from '../core/elicitation-helper.mjs';

/**
 * 安全执行 CLI 辅助函数
 */
function execCli(binPath, args, cwd) {
  try {
    const isJs = binPath.endsWith('.mjs') || binPath.endsWith('.js');
    const cmd = isJs ? process.execPath : binPath;
    const finalArgs = isJs ? [binPath, ...args] : args;

    const stdout = execFileSync(cmd, finalArgs, {
      cwd,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 20000,
    });
    return { stdout, exitCode: 0 };
  } catch (err) {
    const out = (err.stdout ? String(err.stdout) : '') + (err.stderr ? String(err.stderr) : '');
    return {
      stdout: out || err.message,
      exitCode: typeof err.status === 'number' ? err.status : 1,
      error: err.message,
    };
  }
}

/**
 * 在当前目录向上寻找单元脚本路径
 */
function resolveUnitScript(cwd, relativeSegments, fallbackBin) {
  let dir = cwd;
  for (let i = 0; i < 6; i++) {
    const candidate = path.join(dir, ...relativeSegments);
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return fallbackBin;
}

/**
 * 注册带有 Elicitation 门禁保护的高危操作工具
 * @param {import('../core/server.mjs').McpServer} server
 * @param {object} bridgeOptions
 */
export function registerGateBridge(server, bridgeOptions = {}) {
  const getCwd = () => bridgeOptions.cwd || process.cwd();

  // 1. gate_baton_accept: 带有 Elicitation 协议确认的工单闭环
  server.registerTool(
    'gate_baton_accept',
    '带有 MCP Elicitation 确认门禁的工单闭环操作 (防止 Agent 自审自闭环与顺从性误关单)',
    {
      type: 'object',
      required: ['ticket_id'],
      properties: {
        ticket_id: { type: 'string', description: '工单编号' },
        notes: { type: 'string', description: '闭环验收评价' },
        confirmed: {
          type: 'boolean',
          description: '是否已获得人类明确授权 (若为 false 则触发 Elicitation 交互卡片)',
        },
        elicitation_id: { type: 'string', description: '已响应的 Elicitation 请求 ID' },
        as: { type: 'string', description: '发起方身份 (如 impl, arch)' },
      },
    },
    async (args, ctx) => {
      const cwd = getCwd();
      const gate = verifyOrRequestElicitation(ctx.server, args, {
        title: '工单验收闭环确认 (Baton Accept)',
        message: `检测到闭环工单请求 [${args.ticket_id}]。根据最高工程宪法 T4/T9，发起方闭环须经人类明确确认。`,
        requiredMessage: `[Elicitation 拦截] 工单 [${args.ticket_id}] 闭环需要人类授权确认。请在客户端表单中确认（或传入 confirmed: true / 已确认的 elicitation_id）后重试。`,
        formSchema: {
          type: 'object',
          properties: {
            verdictConfirmed: {
              type: 'boolean',
              title: '确认回执结论符合预期且单测已绿灯',
              default: true,
            },
            notes: {
              type: 'string',
              title: '补充闭环说明',
              default: args.notes || '验收通过',
            },
          },
          required: ['verdictConfirmed'],
        },
      });

      if (!gate.authorized) {
        return gate.response;
      }

      const finalNotes = gate.data?.notes || args.notes;
      const batonPath = resolveUnitScript(cwd, ['units', 'handoffs', 'handoff.mjs'], 'baton');
      const cliArgs = ['accept', args.ticket_id];
      if (finalNotes) cliArgs.push('-n', finalNotes);
      if (args.as) cliArgs.push('--as', args.as);

      const res = execCli(batonPath, cliArgs, cwd);
      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    }
  );

  // 2. gate_baton_reject: 带有 Elicitation 确认的驳回整改
  server.registerTool(
    'gate_baton_reject',
    '带有 MCP Elicitation 确认门禁的工单驳回操作 (明确整改轮次与打回原因)',
    {
      type: 'object',
      required: ['ticket_id', 'reason'],
      properties: {
        ticket_id: { type: 'string', description: '工单编号' },
        reason: { type: 'string', description: '驳回理由与具体未达标项' },
        confirmed: { type: 'boolean', description: '是否确认打回整改' },
        elicitation_id: { type: 'string', description: '已响应的 Elicitation 请求 ID' },
        as: { type: 'string', description: '驳回方身份' },
      },
    },
    async (args, ctx) => {
      const cwd = getCwd();
      const gate = verifyOrRequestElicitation(ctx.server, args, {
        title: '工单驳回整改确认 (Baton Reject)',
        message: `即将驳回工单 [${args.ticket_id}] 并打回实现方进入下一轮整改。`,
        requiredMessage: `[Elicitation 拦截] 即将对工单 [${args.ticket_id}] 行使驳回权。请确认整改理由（或传 confirmed: true / 已确认的 elicitation_id）。`,
        formSchema: {
          type: 'object',
          properties: {
            confirmReject: { type: 'boolean', title: '确认驳回', default: true },
            reason: { type: 'string', title: '驳回依据', default: args.reason },
          },
          required: ['confirmReject'],
        },
      });

      if (!gate.authorized) {
        return gate.response;
      }

      const finalReason = gate.data?.reason || args.reason;
      const batonPath = resolveUnitScript(cwd, ['units', 'handoffs', 'handoff.mjs'], 'baton');
      const cliArgs = ['reject', args.ticket_id, '-n', finalReason];
      if (args.as) cliArgs.push('--as', args.as);

      const res = execCli(batonPath, cliArgs, cwd);
      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    }
  );

  // 3. gate_orphan_clean: 带有 Elicitation 确认的死代码与孤儿资产安全清理 (真实桥接 lab-orphan)
  server.registerTool(
    'gate_orphan_clean',
    '带有 MCP Elicitation 符号清单勾选门禁的死代码与孤儿资产安全清理 (防止误杀动态反射与线上代码)',
    {
      type: 'object',
      properties: {
        confirmed: { type: 'boolean', description: '是否已核对差集并确认删除' },
        elicitation_id: { type: 'string', description: '已响应的 Elicitation 请求 ID' },
        dry_run: { type: 'boolean', description: '是否仅模拟演练不写盘 (默认 true)', default: true },
        candidates_file: { type: 'string', description: '可选，指定 candidates.json 路径' },
        symbols: {
          type: 'array',
          items: { type: 'string' },
          description: '确认清理的孤儿符号列表',
        },
      },
    },
    async (args, ctx) => {
      const cwd = getCwd();
      const orphanBin = resolveUnitScript(cwd, ['units', 'orphan', 'bin', 'lab-orphan.mjs'], 'lab-orphan');

      const gate = verifyOrRequestElicitation(ctx.server, args, {
        title: '孤儿资产与死代码批量清理确认 (Orphan Clean)',
        message: '执行清理前请人工确认待删除符号，避免静态分析遗漏动态反射调用。',
        requiredMessage: `[Elicitation 拦截] 死代码物理清理前须由人类明确确认。请在交互表单中确认（或传 confirmed: true / 已确认的 elicitation_id）。`,
        formSchema: {
          type: 'object',
          properties: {
            confirmDelete: { type: 'boolean', title: '确认执行清理', default: false },
            dry_run: { type: 'boolean', title: '仅模拟演练 (Dry-Run)', default: args.dry_run !== false },
            symbolsToDelete: {
              type: 'array',
              items: { type: 'string' },
              title: '勾选待删除符号',
              default: args.symbols || [],
            },
          },
          required: ['confirmDelete'],
        },
      });

      if (!gate.authorized) {
        return gate.response;
      }

      const isDryRun = gate.data?.dry_run !== undefined ? Boolean(gate.data.dry_run) : args.dry_run !== false;
      const cliArgs = ['clean'];
      if (args.candidates_file) {
        cliArgs.push('--candidates', args.candidates_file);
      }
      if (isDryRun) {
        cliArgs.push('--dry-run');
      } else {
        cliArgs.push('--force');
      }

      const res = execCli(orphanBin, cliArgs, cwd);
      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    }
  );
}
