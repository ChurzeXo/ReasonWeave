// gate-bridge.mjs — MCP Elicitation 协议级交互确认门禁 (ADR-0021)
import {
  buildBatonEnv,
  execUnitCli,
  resolveBridgeCwd,
  resolveUnitBinary,
  SESSION_PROP,
  TOOL_ANNOTATIONS,
} from '../core/bridge-utils.mjs';
import { verifyOrRequestElicitation } from '../core/elicitation-helper.mjs';

const CWD_PROP = {
  type: 'string',
  description: '目标项目根目录路径 (全局 MCP 模式下建议显式传入当前仓路径，默认 process.cwd())',
};

/**
 * 注册带有 Elicitation 门禁保护的高危操作工具
 * @param {import('../core/server.mjs').McpServer} server
 * @param {object} bridgeOptions
 */
export function registerGateBridge(server, bridgeOptions = {}) {
  // 1. gate_baton_accept: 带有 Elicitation 协议确认的工单闭环
  server.registerTool(
    'gate_baton_accept',
    '带有 MCP Elicitation 确认门禁的工单闭环操作 (防止 Agent 自审自闭环与顺从性误关单)',
    {
      type: 'object',
      required: ['ticket_id'],
      properties: {
        cwd: CWD_PROP,
        session_id: SESSION_PROP,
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
      const cwd = resolveBridgeCwd(args, bridgeOptions);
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
      const batonPath = resolveUnitBinary(cwd, ['units', 'handoffs', 'handoff.mjs'], 'baton');
      const cliArgs = ['accept', args.ticket_id];
      if (finalNotes) cliArgs.push('-n', finalNotes);
      if (args.as) cliArgs.push('--as', args.as);

      const res = execUnitCli(batonPath, cliArgs, { cwd, env: buildBatonEnv(args), timeout: 20000 });
      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    },
    { annotations: TOOL_ANNOTATIONS.WRITE_LOCAL }
  );

  // 2. gate_baton_reject: 带有 Elicitation 确认的驳回整改
  server.registerTool(
    'gate_baton_reject',
    '带有 MCP Elicitation 确认门禁的工单驳回操作 (明确整改轮次与打回原因)',
    {
      type: 'object',
      required: ['ticket_id', 'reason'],
      properties: {
        cwd: CWD_PROP,
        session_id: SESSION_PROP,
        ticket_id: { type: 'string', description: '工单编号' },
        reason: { type: 'string', description: '驳回理由与具体未达标项' },
        confirmed: { type: 'boolean', description: '是否确认打回整改' },
        elicitation_id: { type: 'string', description: '已响应的 Elicitation 请求 ID' },
        as: { type: 'string', description: '驳回方身份' },
      },
    },
    async (args, ctx) => {
      const cwd = resolveBridgeCwd(args, bridgeOptions);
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
      const batonPath = resolveUnitBinary(cwd, ['units', 'handoffs', 'handoff.mjs'], 'baton');
      const cliArgs = ['reject', args.ticket_id, '-n', finalReason];
      if (args.as) cliArgs.push('--as', args.as);

      const res = execUnitCli(batonPath, cliArgs, { cwd, env: buildBatonEnv(args), timeout: 20000 });
      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    },
    { annotations: TOOL_ANNOTATIONS.WRITE_LOCAL }
  );

  // 3. gate_baton_cancel: 带有 Elicitation 确认门禁的工单作废
  server.registerTool(
    'gate_baton_cancel',
    '带有 MCP Elicitation 确认门禁的工单作废操作 (仅发起方可用；安全废弃未闭环工单至 cancelled 终态并释放监听/粘性锁)',
    {
      type: 'object',
      required: ['ticket_id', 'reason'],
      properties: {
        cwd: CWD_PROP,
        session_id: SESSION_PROP,
        ticket_id: { type: 'string', description: '工单编号' },
        reason: { type: 'string', description: '作废理由（如需求取消、拆单替换）' },
        confirmed: { type: 'boolean', description: '是否确认作废该工单' },
        elicitation_id: { type: 'string', description: '已响应的 Elicitation 请求 ID' },
        as: { type: 'string', description: '发起方身份' },
        force_session: { type: 'boolean', description: '显式豁免跨会话限制 (--force-session)' },
        prune_worktree: { type: 'boolean', description: '是否强制回收关联 worktree 与临时分支 (--prune-worktree)' },
        keep_worktree: { type: 'boolean', description: '保留关联的隔离工作树 (--keep-worktree)' },
        archive: { type: 'boolean', description: '作废后立即连同回执迁入 archive/YYYY-MM/ (--archive)' },
      },
    },
    async (args, ctx) => {
      const cwd = resolveBridgeCwd(args, bridgeOptions);
      const gate = verifyOrRequestElicitation(ctx.server, args, {
        title: '工单作废确认 (Baton Cancel)',
        message: `即将作废工单 [${args.ticket_id}]（转为 cancelled 终态，并释放活跃监听与会话锁）。`,
        requiredMessage: `[Elicitation 拦截] 作废工单 [${args.ticket_id}] 须由人类确认。请在交互表单中确认（或传 confirmed: true / 已确认的 elicitation_id）。`,
        formSchema: {
          type: 'object',
          properties: {
            confirmCancel: { type: 'boolean', title: '确认作废工单', default: true },
            reason: { type: 'string', title: '作废理由', default: args.reason },
          },
          required: ['confirmCancel'],
        },
      });

      if (!gate.authorized) {
        return gate.response;
      }

      const finalReason = gate.data?.reason || args.reason;
      const batonPath = resolveUnitBinary(cwd, ['units', 'handoffs', 'handoff.mjs'], 'baton');
      const cliArgs = ['cancel', args.ticket_id, '-n', finalReason];
      if (args.as) cliArgs.push('--as', args.as);
      if (args.force_session) cliArgs.push('--force-session');
      if (args.prune_worktree) cliArgs.push('--prune-worktree');
      if (args.keep_worktree) cliArgs.push('--keep-worktree');
      if (args.archive) cliArgs.push('--archive');

      const res = execUnitCli(batonPath, cliArgs, { cwd, env: buildBatonEnv(args), timeout: 20000 });
      if (res.exitCode === 0 && ctx.server) {
        const existing = ctx.server.getTask(args.ticket_id);
        ctx.server.setTask(args.ticket_id, {
          status: 'cancelled',
          metadata: {
            ...(existing?.metadata || {}),
            cancelledAt: new Date().toISOString(),
            reason: finalReason,
            cwd,
          },
          result: { stdout: res.stdout },
        });
      }
      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    },
    { annotations: TOOL_ANNOTATIONS.WRITE_LOCAL }
  );

  // 4. gate_orphan_clean: 带有 Elicitation 确认的死代码与孤儿资产安全清理 (真实桥接 lab-orphan)
  server.registerTool(
    'gate_orphan_clean',
    '带有 MCP Elicitation 符号清单勾选门禁的死代码与孤儿资产安全清理 (防止误杀动态反射与线上代码)',
    {
      type: 'object',
      properties: {
        cwd: CWD_PROP,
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
      const cwd = resolveBridgeCwd(args, bridgeOptions);
      const orphanBin = resolveUnitBinary(cwd, ['units', 'orphan', 'bin', 'lab-orphan.mjs'], 'lab-orphan');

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

      const res = execUnitCli(orphanBin, cliArgs, { cwd, timeout: 20000 });
      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    },
    { annotations: TOOL_ANNOTATIONS.DESTRUCTIVE_LOCAL }
  );
}
