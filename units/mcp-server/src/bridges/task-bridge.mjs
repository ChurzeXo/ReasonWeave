// task-bridge.mjs — Baton 工单生命周期 ↔ MCP Tools & Tasks 桥接实现
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';

/**
 * 寻找 baton CLI 脚本路径
 * @param {string} cwd
 * @returns {string}
 */
function resolveBatonBin(cwd = process.cwd()) {
  // 1. 尝试环境变量
  if (process.env.BATON_BIN && fs.existsSync(process.env.BATON_BIN)) {
    return process.env.BATON_BIN;
  }

  // 2. 尝试从项目根目录找 units/handoffs/handoff.mjs
  let dir = cwd;
  for (let i = 0; i < 5; i++) {
    const candidate = path.join(dir, 'units', 'handoffs', 'handoff.mjs');
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  // 3. 回退为 global/bin 查找
  return 'baton';
}

/**
 * 安全执行 baton CLI
 * @param {string[]} args
 * @param {object} options
 * @returns {{ stdout: string, exitCode: number, error?: string }}
 */
function runBatonCli(args, options = {}) {
  const cwd = options.cwd || process.cwd();
  const batonScript = resolveBatonBin(cwd);
  const isDirectJs = batonScript.endsWith('.mjs') || batonScript.endsWith('.js');

  const execCmd = isDirectJs ? process.execPath : batonScript;
  const execArgs = isDirectJs ? [batonScript, ...args] : args;

  const env = {
    ...process.env,
    ...(options.env || {}),
  };

  try {
    const stdout = execFileSync(execCmd, execArgs, {
      cwd,
      env,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: options.timeout || 15000,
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
 * 注册 Baton Task Bridge 工具集
 * @param {import('../core/server.mjs').McpServer} server
 * @param {object} bridgeOptions
 */
export function registerTaskBridge(server, bridgeOptions = {}) {
  const getCwd = () => bridgeOptions.cwd || process.cwd();

  // 1. baton_status
  server.registerTool(
    'baton_status',
    '查看当前工作区/全局的工单流转状态与待办项 (Baton Status)',
    {
      type: 'object',
      properties: {
        as: { type: 'string', description: '声明当前执行角色 (如 impl, audit)' },
        current: { type: 'boolean', description: '只查看当前会话绑定的工单待办' },
        active: { type: 'boolean', description: '折叠历史陈旧工单，仅展示当前活跃项' },
        json: { type: 'boolean', description: '是否以 JSON 结构化格式输出' },
      },
    },
    async (args) => {
      const cliArgs = ['status'];
      if (args.as) cliArgs.push('--as', args.as);
      if (args.current) cliArgs.push('--current');
      if (args.active) cliArgs.push('--active');
      if (args.json) cliArgs.push('--json');

      const res = runBatonCli(cliArgs, { cwd: getCwd() });
      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    }
  );

  // 2. baton_new
  server.registerTool(
    'baton_new',
    '在当前工作区新建一张工程工单并锚定会话 (Baton New)',
    {
      type: 'object',
      required: ['to_lane', 'type', 'title'],
      properties: {
        to_lane: { type: 'string', description: '接收方角色 (如 audit, impl)' },
        type: { type: 'string', description: '工单类型 (如 task, bug, arch)' },
        title: { type: 'string', description: '工单业务标题 (母题必须恒定)' },
        from_lane: { type: 'string', description: '发起方角色 (默认推导)' },
      },
    },
    async (args, ctx) => {
      const cliArgs = ['new', args.to_lane, args.type, args.title];
      if (args.from_lane) cliArgs.push('--from', args.from_lane);

      const res = runBatonCli(cliArgs, { cwd: getCwd() });

      // 提取生成的 ticket_id 并注册到 MCP Tasks
      const match = res.stdout.match(/([a-zA-Z0-9_\-]+(?:-\d{8}-\d{4}(?:-\d+)?)?|[a-f0-9\-]{36})/);
      const ticketId = match ? match[1] : null;

      if (ticketId && ctx.server) {
        ctx.server.setTask(ticketId, {
          status: 'running',
          metadata: {
            title: args.title,
            to_lane: args.to_lane,
            from_lane: args.from_lane || 'impl',
            type: args.type,
          },
        });
      }

      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    }
  );

  // 3. baton_show
  server.registerTool(
    'baton_show',
    '读取工单正文、元数据、验收判据与驳回流水 (Baton Show)',
    {
      type: 'object',
      required: ['ticket_id'],
      properties: {
        ticket_id: { type: 'string', description: '工单编号或会话 ID' },
        json: { type: 'boolean', description: '是否以 JSON 格式输出' },
        nonce: { type: 'boolean', description: '仅输出审计挑战令牌 (Nonce)' },
      },
    },
    async (args) => {
      const cliArgs = ['show', args.ticket_id];
      if (args.json) cliArgs.push('--json');
      if (args.nonce) cliArgs.push('--nonce');

      const res = runBatonCli(cliArgs, { cwd: getCwd() });
      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    }
  );

  // 4. baton_forward (核心：同时驱动 MCP Task 状态)
  server.registerTool(
    'baton_forward',
    '将工单正式派发给接收方并开启监听，在 MCP 侧创建/同步后台 Task (Baton Forward)',
    {
      type: 'object',
      required: ['ticket_id'],
      properties: {
        ticket_id: { type: 'string', description: '工单编号' },
        blind: { type: 'boolean', description: '开启双盲脱敏 (脱敏发起方思考自辩与上下文)' },
        wait: { type: 'boolean', description: '挂起后台监听直到回执到达' },
        round: { type: 'number', description: '显式指定整改轮次' },
        as: { type: 'string', description: '声明当前派发身份' },
      },
    },
    async (args, ctx) => {
      const cliArgs = ['forward', args.ticket_id];
      if (args.blind) cliArgs.push('--blind');
      if (args.round) cliArgs.push('--round', String(args.round));
      if (args.as) cliArgs.push('--as', args.as);
      // 在 MCP 协议层通过 Task 状态追踪，默认使用 async 派发避免锁定子进程，若显式要求 wait 则带参数
      if (args.wait) {
        cliArgs.push('--wait');
      } else {
        cliArgs.push('--no-wait');
      }

      const res = runBatonCli(cliArgs, { cwd: getCwd() });

      if (ctx.server) {
        ctx.server.setTask(args.ticket_id, {
          status: 'running',
          metadata: {
            ticket_id: args.ticket_id,
            blind: Boolean(args.blind),
            forwardedAt: new Date().toISOString(),
          },
        });
      }

      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    }
  );

  // 5. baton_receipt
  server.registerTool(
    'baton_receipt',
    '登记或更新工单回执草稿，沉淀实测结论与 E1 证据 (Baton Receipt)',
    {
      type: 'object',
      required: ['ticket_id', 'notes'],
      properties: {
        ticket_id: { type: 'string', description: '工单编号' },
        notes: { type: 'string', description: '回执正文或修改摘要 (必须包含结论硬锚节)' },
        evidence_paths: { type: 'string', description: '客观证据文件物理路径 (以空格或逗号分隔)' },
        deliver: { type: 'boolean', description: '一步完成登记并交付 (直接翻转为 delivered)' },
        as: { type: 'string', description: '声明回执身份 (如 impl, audit)' },
      },
    },
    async (args) => {
      const cliArgs = ['receipt', args.ticket_id, '-n', args.notes];
      if (args.evidence_paths) cliArgs.push('--evidence-paths', args.evidence_paths);
      if (args.deliver) cliArgs.push('--deliver');
      if (args.as) cliArgs.push('--as', args.as);

      const res = runBatonCli(cliArgs, { cwd: getCwd() });
      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    }
  );

  // 6. baton_deliver
  server.registerTool(
    'baton_deliver',
    '终态交付工单至 delivered 状态，触发非空内容与结论硬门禁 (Baton Deliver)',
    {
      type: 'object',
      required: ['ticket_id'],
      properties: {
        ticket_id: { type: 'string', description: '工单编号' },
        evidence_paths: { type: 'string', description: '证据路径' },
        as: { type: 'string', description: '声明交付角色' },
      },
    },
    async (args, ctx) => {
      const cliArgs = ['deliver', args.ticket_id];
      if (args.evidence_paths) cliArgs.push('--evidence-paths', args.evidence_paths);
      if (args.as) cliArgs.push('--as', args.as);

      const res = runBatonCli(cliArgs, { cwd: getCwd() });

      if (res.exitCode === 0 && ctx.server) {
        const existing = ctx.server.getTask(args.ticket_id);
        ctx.server.setTask(args.ticket_id, {
          status: 'completed',
          progress: 100,
          metadata: {
            ...(existing?.metadata || {}),
            deliveredAt: new Date().toISOString(),
          },
          result: { stdout: res.stdout },
        });
      }

      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    }
  );

  // 7. baton_accept
  server.registerTool(
    'baton_accept',
    '发起方验收回执并正式闭环工单 (Baton Accept)',
    {
      type: 'object',
      required: ['ticket_id'],
      properties: {
        ticket_id: { type: 'string', description: '工单编号' },
        notes: { type: 'string', description: '闭环说明' },
        as: { type: 'string', description: '声明发起方身份' },
      },
    },
    async (args, ctx) => {
      const cliArgs = ['accept', args.ticket_id];
      if (args.notes) cliArgs.push('-n', args.notes);
      if (args.as) cliArgs.push('--as', args.as);

      const res = runBatonCli(cliArgs, { cwd: getCwd() });

      if (res.exitCode === 0 && ctx.server) {
        ctx.server.setTask(args.ticket_id, {
          status: 'completed',
          progress: 100,
          metadata: { acceptedAt: new Date().toISOString() },
          result: { stdout: res.stdout },
        });
      }

      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    }
  );

  // 8. baton_reject
  server.registerTool(
    'baton_reject',
    '审计方或发起方行使裁决权打回工单，记录驳回现场并自动递增轮次 (Baton Reject)',
    {
      type: 'object',
      required: ['ticket_id', 'reason'],
      properties: {
        ticket_id: { type: 'string', description: '工单编号' },
        reason: { type: 'string', description: '驳回理由与具体未达标项' },
        as: { type: 'string', description: '声明驳回者角色 (如 audit, impl)' },
      },
    },
    async (args, ctx) => {
      const cliArgs = ['reject', args.ticket_id, '-n', args.reason];
      if (args.as) cliArgs.push('--as', args.as);

      const res = runBatonCli(cliArgs, { cwd: getCwd() });

      if (ctx.server) {
        ctx.server.setTask(args.ticket_id, {
          status: 'running',
          metadata: {
            rejected: true,
            reason: args.reason,
            rejectedAt: new Date().toISOString(),
          },
        });
      }

      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    }
  );

  // 9. baton_check
  server.registerTool(
    'baton_check',
    '体检工单不变量与状态机强一致性，支持自动修复数据漂移 (Baton Check)',
    {
      type: 'object',
      properties: {
        ticket_id: { type: 'string', description: '可选，定向检查单个工单' },
        fix: { type: 'boolean', description: '自动以回执为单一事实源修复漂移' },
      },
    },
    async (args) => {
      const cliArgs = ['check'];
      if (args.ticket_id) cliArgs.push(args.ticket_id);
      if (args.fix) cliArgs.push('--fix');

      const res = runBatonCli(cliArgs, { cwd: getCwd() });
      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    }
  );
}
