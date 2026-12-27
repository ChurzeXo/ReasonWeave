// task-bridge.mjs — Baton 工单生命周期 ↔ MCP Tools & Tasks 桥接实现
import {
  buildBatonEnv,
  execUnitCli,
  extractTicketIdFromOutput,
  resolveBridgeCwd,
  resolveUnitBinary,
  SESSION_PROP,
  TOOL_ANNOTATIONS,
} from '../core/bridge-utils.mjs';

const CWD_PROP = {
  type: 'string',
  description: '目标项目根目录路径',
};

/**
 * 安全执行 baton CLI
 * @param {string[]} cliArgs
 * @param {object} options
 * @returns {{ stdout: string, exitCode: number, error?: string }}
 */
function runBatonCli(cliArgs, options = {}) {
  const cwd = options.cwd || process.cwd();
  const batonScript = resolveUnitBinary(cwd, ['units', 'handoffs', 'handoff.mjs'], 'baton');
  return execUnitCli(batonScript, cliArgs, options);
}

/**
 * 注册 Baton Task Bridge 工具集
 * @param {import('../core/server.mjs').McpServer} server
 * @param {object} bridgeOptions
 */
export function registerTaskBridge(server, bridgeOptions = {}) {
  // 1. baton_status
  server.registerTool(
    'baton_status',
    '查看当前工作区/全局的工单流转状态与待办项 (Baton Status)',
    {
      type: 'object',
      properties: {
        cwd: CWD_PROP,
        session_id: SESSION_PROP,
        as: { type: 'string', description: '声明当前执行角色 (如 impl, audit)' },
        current: { type: 'boolean', description: '只查看当前会话绑定的工单待办' },
        active: { type: 'boolean', description: '折叠历史陈旧工单，仅展示当前活跃项' },
        json: { type: 'boolean', description: '是否以 JSON 结构化格式输出' },
      },
    },
    async (args) => {
      const cwd = resolveBridgeCwd(args, bridgeOptions);
      const cliArgs = ['status'];
      if (args.as) cliArgs.push('--as', args.as);
      if (args.current) cliArgs.push('--current');
      if (args.active) cliArgs.push('--active');
      if (args.json) cliArgs.push('--json');

      const res = runBatonCli(cliArgs, { cwd, env: buildBatonEnv(args) });
      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    },
    { annotations: TOOL_ANNOTATIONS.READ_ONLY }
  );

  // 2. baton_new
  server.registerTool(
    'baton_new',
    '在目标工作区新建一张工程工单并锚定会话 (Baton New)',
    {
      type: 'object',
      required: ['to_lane', 'type', 'title'],
      properties: {
        cwd: CWD_PROP,
        session_id: SESSION_PROP,
        to_lane: { type: 'string', description: '接收方角色 (如 audit, impl, arch)' },
        type: { type: 'string', description: '工单类型 (如 task, bug, feature)' },
        title: { type: 'string', description: '工单业务标题 (母题必须恒定)' },
        body: { type: 'string', description: '可选 Markdown 工单正文；提供后直接替代默认模板，由创建工单的 origin_session 一次写入 draft' },
        from_lane: { type: 'string', description: '发起方角色 (默认自动推导)' },
        workspace: { type: 'string', enum: ['same', 'separate', 'worktree'], description: '工作区隔离模式' },
        profile: { type: 'string', enum: ['full', 'readonly'], description: '工具写权限档位' },
        id_format: { type: 'string', enum: ['session', 'timestamp', 'legacy'], description: '可选，显式指定 ID 生成格式' },
        tag: { type: 'string', description: '可选，工单语义后缀标签（如 ui / api / sec / arch），生成 <session>-<tag>-R1' },
      },
    },
    async (args, ctx) => {
      const cwd = resolveBridgeCwd(args, bridgeOptions);
      const cliArgs = ['new', args.to_lane, args.type, args.title];
      if (args.body !== undefined) cliArgs.push('--body', args.body);
      if (args.from_lane) cliArgs.push('--from', args.from_lane);
      if (args.workspace) cliArgs.push('--workspace', args.workspace);
      if (args.profile) cliArgs.push('--profile', args.profile);
      if (args.id_format) cliArgs.push('--id-format', args.id_format);
      if (args.tag) cliArgs.push('--tag', args.tag);

      const res = runBatonCli(cliArgs, { cwd, env: buildBatonEnv(args) });

      // 提取生成的完整 ticket_id（保留 -R1..-RN 后缀）并注册到 MCP Tasks
      const ticketId = extractTicketIdFromOutput(res.stdout);

      if (ticketId && ctx.server) {
        ctx.server.setTask(ticketId, {
          status: 'running',
          metadata: {
            title: args.title,
            to_lane: args.to_lane,
            from_lane: args.from_lane || (args.to_lane === 'impl' ? 'coordinator' : 'impl'),
            type: args.type,
            cwd,
          },
        });
      }

      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    },
    { annotations: TOOL_ANNOTATIONS.WRITE_LOCAL }
  );

  // Append progress to the existing project ticket; do not create an MCP-only ledger.
  server.registerTool(
    'baton_progress',
    '向项目仓既有 Baton 工单追加结构化进度、阻断、证据与下一步；不改变工单状态机，也不创建第二事实源',
    {
      type: 'object',
      required: ['ticket_id', 'as', 'state', 'summary'],
      properties: {
        cwd: CWD_PROP,
        session_id: SESSION_PROP,
        ticket_id: { type: 'string', description: '当前项目工单编号' },
        as: { type: 'string', description: '工单接收 lane（必须与 to_lane 一致）' },
        state: { type: 'string', enum: ['in_progress', 'blocked'], description: '本次进展状态；完成状态仍由 Baton 验收 FSM 决定' },
        summary: { type: 'string', minLength: 1, maxLength: 500, description: '本轮实际进展或阻断事实' },
        next: { type: 'string', maxLength: 300, description: '下一步，或留空' },
        evidence_paths: { type: 'string', description: '项目仓内已存在证据路径，逗号分隔' },
        rejected: { type: 'string', maxLength: 300, description: '被否决方案与原因，或留空' },
      },
    },
    async (args) => {
      const cwd = resolveBridgeCwd(args, bridgeOptions);
      const cliArgs = ['progress', args.ticket_id, '--as', args.as, '--state', args.state, '--summary', args.summary, '--json'];
      if (args.next) cliArgs.push('--next', args.next);
      if (args.evidence_paths) cliArgs.push('--evidence-paths', args.evidence_paths);
      if (args.rejected) cliArgs.push('--rejected', args.rejected);
      const res = runBatonCli(cliArgs, { cwd, env: buildBatonEnv(args) });
      return {
        content: [{ type: 'text', text: res.stdout || res.error || '' }],
        isError: res.exitCode !== 0,
      };
    },
    { annotations: TOOL_ANNOTATIONS.WRITE_LOCAL }
  );

  // 3. baton_show
  server.registerTool(
    'baton_show',
    '读取工单正文、元数据、验收判据与驳回流水 (Baton Show)',
    {
      type: 'object',
      required: ['ticket_id'],
      properties: {
        cwd: CWD_PROP,
        session_id: SESSION_PROP,
        ticket_id: { type: 'string', description: '工单编号（支持裸 base ID 或 -R<N>）' },
        as: { type: 'string', description: '可选，读单前自动绑定本会话执行身份 (省去单独调用 baton_lane)' },
        json: { type: 'boolean', description: '是否以 JSON 格式输出' },
        nonce: { type: 'boolean', description: '仅输出审计挑战令牌 (Nonce)' },
      },
    },
    async (args) => {
      const cwd = resolveBridgeCwd(args, bridgeOptions);
      const env = buildBatonEnv(args);
      if (args.as) {
        const laneRes = runBatonCli(['lane', args.as], { cwd, env });
        if (laneRes.exitCode !== 0) {
          return { content: [{ type: 'text', text: laneRes.stdout }], isError: true };
        }
      }
      const cliArgs = ['show', args.ticket_id];
      if (args.json) cliArgs.push('--json');
      if (args.nonce) cliArgs.push('--nonce');

      const res = runBatonCli(cliArgs, { cwd, env });
      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    },
    { annotations: TOOL_ANNOTATIONS.READ_ONLY }
  );

  // 4. baton_forward (核心：同时驱动 MCP Task 状态)
  server.registerTool(
    'baton_forward',
    '将工单正式派发给接收方并在 MCP 侧创建/同步后台 Task；若需长时间阻塞监听，请由宿主后台任务运行 CLI baton forward <id> --wait',
    {
      type: 'object',
      required: ['ticket_id'],
      properties: {
        cwd: CWD_PROP,
        session_id: SESSION_PROP,
        ticket_id: { type: 'string', description: '工单编号' },
        blind: { type: 'boolean', description: '开启双盲脱敏 (脱敏发起方思考自辩与上下文)' },
        wait: { type: 'boolean', description: '挂起阻塞等待回执到达 (受 RPC 超时限制，长等待建议由宿主后台任务执行 CLI)' },
        round: { type: 'number', description: '显式指定整改轮次' },
        as: { type: 'string', description: '声明当前派发身份' },
        force_session: { type: 'boolean', description: '显式豁免跨会话限制 (--force-session)' },
      },
    },
    async (args, ctx) => {
      const cwd = resolveBridgeCwd(args, bridgeOptions);
      const cliArgs = ['forward', args.ticket_id];
      if (args.blind) cliArgs.push('--blind');
      if (args.round) cliArgs.push('--round', String(args.round));
      if (args.as) cliArgs.push('--as', args.as);
      if (args.force_session) cliArgs.push('--force-session');
      if (args.wait) {
        cliArgs.push('--wait');
      } else {
        cliArgs.push('--no-wait');
      }

      const res = runBatonCli(cliArgs, {
        cwd,
        env: buildBatonEnv(args),
        timeout: args.wait ? 120000 : 15000,
      });

      if (ctx.server) {
        ctx.server.setTask(args.ticket_id, {
          status: res.exitCode === 0 ? (args.wait ? 'completed' : 'running') : 'failed',
          metadata: {
            ticket_id: args.ticket_id,
            blind: Boolean(args.blind),
            cwd,
            forwardedAt: new Date().toISOString(),
          },
        });
      }

      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    },
    { annotations: TOOL_ANNOTATIONS.WRITE_LOCAL }
  );

  // 5. baton_receipt
  server.registerTool(
    'baton_receipt',
    '登记或更新工单回执草稿，沉淀实测结论与 E1 证据 (Baton Receipt)',
    {
      type: 'object',
      required: ['ticket_id', 'notes'],
      properties: {
        cwd: CWD_PROP,
        session_id: SESSION_PROP,
        ticket_id: { type: 'string', description: '工单编号' },
        notes: { type: 'string', description: '回执正文或修改摘要 (必须包含结论硬锚节)' },
        evidence_paths: { type: 'string', description: '客观证据文件物理路径 (以逗号分隔)' },
        evidence_commits: { type: 'string', description: '关联 Git Commit SHA 列表' },
        evidence_repo: { type: 'string', description: '跨仓场景下的目标证据仓 key 或路径' },
        evidence_note: { type: 'string', description: '无代码改动时的纯验证/受阻说明' },
        audit_nonce: { type: 'string', description: '审计工单挑战令牌 (--audit-nonce)' },
        auto_nonce: { type: 'boolean', description: '同工作区审计授权下自动绑定最新 Audit Nonce (--auto-nonce)' },
        needs_change: { type: 'boolean', description: '标记是否仍需发起方/实现方变更 (--needs-change)' },
        deliver: { type: 'boolean', description: '一步完成登记并交付 (直接翻转为 delivered)' },
        check: { type: 'boolean', description: '交付成功后自动执行 baton check 自检（省去额外一次往返）' },
        as: { type: 'string', description: '声明回执身份 (如 impl, audit)' },
        force_session: { type: 'boolean', description: '显式豁免跨会话限制 (--force-session)' },
        force_ticket: { type: 'boolean', description: '紧急强制切换未终态工单 (--force-ticket)' },
      },
    },
    async (args, ctx) => {
      const cwd = resolveBridgeCwd(args, bridgeOptions);
      const env = buildBatonEnv(args);
      const cliArgs = ['receipt', args.ticket_id, '-n', args.notes];
      if (args.evidence_paths) cliArgs.push('--evidence-paths', args.evidence_paths);
      if (args.evidence_commits) cliArgs.push('--evidence-commits', args.evidence_commits);
      if (args.evidence_repo) cliArgs.push('--evidence-repo', args.evidence_repo);
      if (args.evidence_note) cliArgs.push('--evidence-note', args.evidence_note);
      if (args.audit_nonce) cliArgs.push('--audit-nonce', args.audit_nonce);
      if (args.auto_nonce) cliArgs.push('--auto-nonce');
      if (args.needs_change) cliArgs.push('--needs-change');
      if (args.deliver) cliArgs.push('--deliver');
      if (args.as) cliArgs.push('--as', args.as);
      if (args.force_session) cliArgs.push('--force-session');
      if (args.force_ticket) cliArgs.push('--force-ticket');

      const res = runBatonCli(cliArgs, { cwd, env });
      let text = res.stdout;
      let isError = res.exitCode !== 0;
      if (args.deliver && res.exitCode === 0) {
        if (ctx.server) {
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
        if (args.check) {
          const chk = runBatonCli(['check', args.ticket_id], { cwd, env });
          text = `${text.trimEnd()}\n[post-check exit=${chk.exitCode}]\n${chk.stdout}`;
          if (chk.exitCode !== 0) isError = true;
        }
      }
      return {
        content: [{ type: 'text', text }],
        isError,
      };
    },
    { annotations: TOOL_ANNOTATIONS.WRITE_LOCAL }
  );

  // 6. baton_deliver
  server.registerTool(
    'baton_deliver',
    '终态交付工单至 delivered 状态，触发非空内容与结论硬门禁 (Baton Deliver)',
    {
      type: 'object',
      required: ['ticket_id'],
      properties: {
        cwd: CWD_PROP,
        session_id: SESSION_PROP,
        ticket_id: { type: 'string', description: '工单编号' },
        evidence_paths: { type: 'string', description: '证据路径' },
        evidence_commits: { type: 'string', description: '关联 Git Commit SHA 列表' },
        evidence_repo: { type: 'string', description: '跨仓目标证据仓 key' },
        evidence_note: { type: 'string', description: '纯验证/受阻说明' },
        auto_nonce: { type: 'boolean', description: '同工作区审计授权下自动绑定最新 Audit Nonce (--auto-nonce)' },
        as: { type: 'string', description: '声明交付角色' },
        force_session: { type: 'boolean', description: '显式豁免跨会话限制 (--force-session)' },
        force_ticket: { type: 'boolean', description: '仅在上一单仍未终态但需紧急强制切换工单时使用 (--force-ticket；若上一单已 closed/cancelled/archived 会自动解绑，无需传此参数)' },
      },
    },
    async (args, ctx) => {
      const cwd = resolveBridgeCwd(args, bridgeOptions);
      const cliArgs = ['deliver', args.ticket_id];
      if (args.evidence_paths) cliArgs.push('--evidence-paths', args.evidence_paths);
      if (args.evidence_commits) cliArgs.push('--evidence-commits', args.evidence_commits);
      if (args.evidence_repo) cliArgs.push('--evidence-repo', args.evidence_repo);
      if (args.evidence_note) cliArgs.push('--evidence-note', args.evidence_note);
      if (args.auto_nonce) cliArgs.push('--auto-nonce');
      if (args.as) cliArgs.push('--as', args.as);
      if (args.force_session) cliArgs.push('--force-session');
      if (args.force_ticket) cliArgs.push('--force-ticket');

      const res = runBatonCli(cliArgs, { cwd, env: buildBatonEnv(args) });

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
    },
    { annotations: TOOL_ANNOTATIONS.WRITE_LOCAL }
  );

  // 7. baton_accept
  server.registerTool(
    'baton_accept',
    '发起方验收回执并正式闭环工单至 closed 终态 (仅发起方可用；若需 Elicitation 交互确认请优先使用 gate_baton_accept)',
    {
      type: 'object',
      required: ['ticket_id'],
      properties: {
        cwd: CWD_PROP,
        session_id: SESSION_PROP,
        ticket_id: { type: 'string', description: '工单编号' },
        notes: { type: 'string', description: '闭环说明' },
        as: { type: 'string', description: '声明发起方身份' },
        force_session: { type: 'boolean', description: '显式豁免跨会话限制 (--force-session)' },
      },
    },
    async (args, ctx) => {
      const cwd = resolveBridgeCwd(args, bridgeOptions);
      const cliArgs = ['accept', args.ticket_id];
      if (args.notes) cliArgs.push('-n', args.notes);
      if (args.as) cliArgs.push('--as', args.as);
      if (args.force_session) cliArgs.push('--force-session');

      const res = runBatonCli(cliArgs, { cwd, env: buildBatonEnv(args) });

      if (res.exitCode === 0 && ctx.server) {
        ctx.server.setTask(args.ticket_id, {
          status: 'completed',
          progress: 100,
          metadata: { acceptedAt: new Date().toISOString(), cwd },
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

  // 8. baton_reject
  server.registerTool(
    'baton_reject',
    '审计方或发起方行使裁决权打回工单，记录驳回现场并自动递增轮次 (若需 Elicitation 确认请优先使用 gate_baton_reject)',
    {
      type: 'object',
      required: ['ticket_id', 'reason'],
      properties: {
        cwd: CWD_PROP,
        session_id: SESSION_PROP,
        ticket_id: { type: 'string', description: '工单编号' },
        reason: { type: 'string', description: '驳回理由与具体未达标项' },
        as: { type: 'string', description: '声明驳回者角色 (如 audit, impl, arch)' },
        force_session: { type: 'boolean', description: '显式豁免跨会话限制 (--force-session)' },
      },
    },
    async (args, ctx) => {
      const cwd = resolveBridgeCwd(args, bridgeOptions);
      const cliArgs = ['reject', args.ticket_id, '-n', args.reason];
      if (args.as) cliArgs.push('--as', args.as);
      if (args.force_session) cliArgs.push('--force-session');

      const res = runBatonCli(cliArgs, { cwd, env: buildBatonEnv(args) });

      if (ctx.server) {
        ctx.server.setTask(args.ticket_id, {
          status: 'running',
          metadata: {
            rejected: true,
            reason: args.reason,
            cwd,
            rejectedAt: new Date().toISOString(),
          },
        });
      }

      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    },
    { annotations: TOOL_ANNOTATIONS.WRITE_LOCAL }
  );

  // 9. baton_cancel
  server.registerTool(
    'baton_cancel',
    '发起方作废不再推进或已被取代的未闭环工单至 cancelled 终态，同时清理监听与粘性锁 (仅发起方可用；若需 Elicitation 确认请优先使用 gate_baton_cancel)',
    {
      type: 'object',
      required: ['ticket_id', 'reason'],
      properties: {
        cwd: CWD_PROP,
        session_id: SESSION_PROP,
        ticket_id: { type: 'string', description: '工单编号' },
        reason: { type: 'string', description: '作废/废弃理由（必填，例如需求取消、拆单替换）' },
        as: { type: 'string', description: '声明发起方身份' },
        force_session: { type: 'boolean', description: '显式豁免跨会话限制 (--force-session)' },
        prune_worktree: { type: 'boolean', description: '若关联 worktree，是否强制清理隔离工作树与临时分支 (--prune-worktree)' },
        keep_worktree: { type: 'boolean', description: '保留关联的隔离工作树 (--keep-worktree)' },
        archive: { type: 'boolean', description: '作废后立即连同回执迁入 archive/YYYY-MM/ (--archive)' },
      },
    },
    async (args, ctx) => {
      const cwd = resolveBridgeCwd(args, bridgeOptions);
      const cliArgs = ['cancel', args.ticket_id, '-n', args.reason];
      if (args.as) cliArgs.push('--as', args.as);
      if (args.force_session) cliArgs.push('--force-session');
      if (args.prune_worktree) cliArgs.push('--prune-worktree');
      if (args.keep_worktree) cliArgs.push('--keep-worktree');
      if (args.archive) cliArgs.push('--archive');

      const res = runBatonCli(cliArgs, { cwd, env: buildBatonEnv(args) });
      if (res.exitCode === 0 && ctx.server) {
        const existing = ctx.server.getTask(args.ticket_id);
        ctx.server.setTask(args.ticket_id, {
          status: 'cancelled',
          metadata: {
            ...(existing?.metadata || {}),
            cancelledAt: new Date().toISOString(),
            reason: args.reason,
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

  // 10. baton_archive
  server.registerTool(
    'baton_archive',
    '将终态工单（仅限 closed / cancelled）连同回执迁入 archive/YYYY-MM/ 冷归档目录；至少传入 ticket_id 或 older_than 之一 (Baton Archive)',
    {
      type: 'object',
      properties: {
        cwd: CWD_PROP,
        session_id: SESSION_PROP,
        ticket_id: { type: 'string', description: '指定归档的单个终态工单编号（与 older_than 至少传入其一）' },
        older_than: { type: 'string', description: '批量归档阈值，如 "7d" / "30d" / "24h" / "0d"（纯数字默认按天，与 ticket_id 至少传入其一）' },
        status: { type: 'string', description: '批量归档筛选的终态集合，仅支持 closed,cancelled（默认两者均包含）' },
        reason: { type: 'string', description: '归档备注说明' },
        dry_run: { type: 'boolean', description: '仅模拟演练不迁移文件' },
        as: { type: 'string', description: '声明发起方身份' },
        prune_worktree: { type: 'boolean', description: '若关联 worktree，是否强制清理隔离工作树与临时分支 (--prune-worktree)' },
        keep_worktree: { type: 'boolean', description: '归档时保留关联的隔离工作树 (--keep-worktree)' },
      },
    },
    async (args) => {
      const cwd = resolveBridgeCwd(args, bridgeOptions);
      const cliArgs = ['archive'];
      if (args.ticket_id) cliArgs.push(args.ticket_id);
      if (args.older_than !== undefined && args.older_than !== '') cliArgs.push('--older-than', String(args.older_than));
      if (args.status) cliArgs.push('--status', args.status);
      if (args.reason) cliArgs.push('-n', args.reason);
      if (args.dry_run) cliArgs.push('--dry-run');
      if (args.as) cliArgs.push('--as', args.as);
      if (args.prune_worktree) cliArgs.push('--prune-worktree');
      if (args.keep_worktree) cliArgs.push('--keep-worktree');

      const res = runBatonCli(cliArgs, { cwd, env: buildBatonEnv(args) });
      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    },
    { annotations: TOOL_ANNOTATIONS.WRITE_LOCAL }
  );

  // 11. baton_check
  server.registerTool(
    'baton_check',
    '体检工单不变量与状态机强一致性，支持自动修复数据漂移 (Baton Check)',
    {
      type: 'object',
      properties: {
        cwd: CWD_PROP,
        session_id: SESSION_PROP,
        ticket_id: { type: 'string', description: '可选，定向检查单个工单' },
        fix: { type: 'boolean', description: '自动以回执为单一事实源修复漂移' },
      },
    },
    async (args) => {
      const cwd = resolveBridgeCwd(args, bridgeOptions);
      const cliArgs = ['check'];
      if (args.ticket_id) cliArgs.push(args.ticket_id);
      if (args.fix) cliArgs.push('--fix');

      const res = runBatonCli(cliArgs, { cwd, env: buildBatonEnv(args) });
      return {
        content: [{ type: 'text', text: res.stdout }],
        isError: res.exitCode !== 0,
      };
    },
    { annotations: TOOL_ANNOTATIONS.IDEMPOTENT_WRITE_LOCAL }
  );

  // 12. baton_lane (接单身份引导 · 补齐提示词 Action 要求的 lane 切换能力)
  server.registerTool(
    'baton_lane',
    '锁定或查看当前会话的 Baton 身份（接单第一步；接收方 MUST 用工单目标 lane 锁定，如 audit）。派单提示中的 Action: baton lane <lane> 在 MCP 侧通过本工具执行。',
    {
      type: 'object',
      properties: {
        cwd: CWD_PROP,
        session_id: SESSION_PROP,
        lane: { type: 'string', description: '要锁定的身份 (如 impl / audit / arch / coordinator 或 .handoff-hub.json 自定义 lane)；不传则查看当前会话身份状态' },
        clear: { type: 'boolean', description: '清除当前会话身份锁 (--clear)' },
        json: { type: 'boolean', description: '以 JSON 结构化输出当前身份状态 (--json)' },
      },
    },
    async (args) => {
      // v2.1.6：session_id 校验统一由 buildBatonEnv/assertSessionId 集中执行（见 bridge-utils.mjs）
      const cwd = resolveBridgeCwd(args, bridgeOptions);
      const cliArgs = ['lane'];
      if (args.clear) cliArgs.push('--clear');
      else if (args.lane) cliArgs.push(args.lane);
      if (args.json) cliArgs.push('--json');

      const res = runBatonCli(cliArgs, { cwd, env: buildBatonEnv(args) });
      const text = args.clear && args.lane
        ? `⚠️ lane ignored because clear=true\n${res.stdout}`
        : res.stdout;
      return {
        content: [{ type: 'text', text }],
        isError: res.exitCode !== 0,
      };
    },
    { annotations: TOOL_ANNOTATIONS.IDEMPOTENT_WRITE_LOCAL }
  );
}
