// session-brief-bridge.mjs — 跨窗口只读投影的 MCP 桥 (ADR-0022 P1/P3)
// 聚合逻辑复用 src/core/session-projection.mjs，与 CLI 入口共用单一实现。
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { assertSessionId, SESSION_PROP, execUnitCli, resolveBridgeCwd, TOOL_ANNOTATIONS } from '../core/bridge-utils.mjs';
import { buildSessionBrief } from '../core/session-projection.mjs';

/**
 * 注册跨窗口只读投影工具（cwd + lane 必填，失败显式 BLOCKED，不写任何状态）
 */
export function registerSessionBriefBridge(server, bridgeOptions = {}) {
  server.registerTool(
    'reasonweave_consumer_verify',
    '按宿主固定策略在线核验 GitHub CI 和限定文件审查。不会授权执行、合并或发布。',
    { type:'object', required:['cwd','session_id'], additionalProperties:false,
      properties:{cwd:{type:'string',minLength:1},session_id:SESSION_PROP} },
    async args => {
      assertSessionId(args);
      const bin = fileURLToPath(new URL('../../../handoffs/handoff.mjs',import.meta.url));
      const result = execUnitCli(bin,['consumer','verify','--json'],{
        cwd:resolveBridgeCwd(args,bridgeOptions),timeout:150000,maxBuffer:64*1024*1024,
      });
      return {content:[{type:'text',text:result.stdout}],isError:result.exitCode !== 0};
    },
    {annotations:{...TOOL_ANNOTATIONS.READ_ONLY,openWorldHint:true}}
  );
  server.registerTool(
    'reasonweave_consumer_inspect',
    '只读检查接入桩、版本约束、策略和任务树。结果不授予合并或回收权限。',
    { type:'object', required:['cwd','session_id'], additionalProperties:false,
      properties:{cwd:{type:'string',minLength:1},session_id:SESSION_PROP} },
    async args => {
      assertSessionId(args);
      const bin = fileURLToPath(new URL('../../../handoffs/handoff.mjs',import.meta.url));
      const result = execUnitCli(bin,['consumer','inspect','--json'],{
        cwd:resolveBridgeCwd(args,bridgeOptions),timeout:150000,maxBuffer:64*1024*1024,
      });
      return {content:[{type:'text',text:result.stdout}],isError:result.exitCode !== 0};
    },
    {annotations:{...TOOL_ANNOTATIONS.READ_ONLY,openWorldHint:false}}
  );
  server.registerTool(
    'reasonweave_delivery_status',
    '只读核对当前任务树与 GitHub CI。结果不授予合并或回收权限。',
    { type:'object', required:['cwd','session_id'], additionalProperties:false,
      properties:{cwd:{type:'string',minLength:1},session_id:SESSION_PROP} },
    async args => {
      assertSessionId(args);
      const bin = fileURLToPath(new URL('../../../worktree/worktree.mjs',import.meta.url));
      const result = execUnitCli(bin,['delivery','--json'],{
        cwd:resolveBridgeCwd(args,bridgeOptions),timeout:150000,
      });
      return {content:[{type:'text',text:result.stdout}],isError:result.exitCode !== 0};
    },
    {annotations:{...TOOL_ANNOTATIONS.READ_ONLY,openWorldHint:true}}
  );
  server.registerTool(
    'reasonweave_session_brief',
    '新窗口冷启动只读投影：汇总本仓 backlog ready、指定 lane 的 handoff/continuation 与 Git 增量；失败显式 BLOCKED，不写状态、不认领工单',
    {
      type: 'object',
      required: ['cwd', 'lane'],
      properties: {
        cwd: {
          type: 'string',
          description: '目标项目根目录（必填，避免全局 MCP 模式误判仓库）',
        },
        lane: {
          type: 'string',
          description: '当前窗口职责 lane（必填，如 impl / audit / arch；跨窗口稳定身份，不用 session_id 过滤）',
        },
        session_id: { type: 'string', description: '可选，仅作身份/门禁校验记录，不作投影过滤键' },
        all_lanes: { type: 'boolean', description: '可选，显式 opt-in 跨 lane 只读；默认只汇总指定 lane' },
        limit: { type: 'integer', description: '无 anchor 时最近提交的预览条数（默认 5，最大 20）' },
        full: { type: 'boolean', description: '可选，默认 false 返回高信噪比精简投影（Top N backlog + 折叠陈旧/其他分支工单）；传 true 按需取全量' },
        backlog_limit: { type: 'integer', description: '精简模式下 backlog ready/blocked 各返回的最大条数（默认 10，最大 100）' },
        stale_days: { type: 'integer', description: '精简模式下将非当前分支 continuation 且非 delivered 的超期工单折叠计数的天数阈值（默认 14）' },
      },
    },
    async (args) => {
      const cwd = path.resolve(resolveBridgeCwd(args, bridgeOptions));
      const result = await buildSessionBrief({
        cwd,
        lane: String(args.lane || '').toLowerCase(),
        sessionId: args.session_id || null,
        allLanes: Boolean(args.all_lanes),
        limit: Number(args.limit) || 5,
        full: Boolean(args.full),
        backlogLimit: Number(args.backlog_limit) || 10,
        staleDays: Number(args.stale_days) || 14,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        isError: false,
      };
    },
    { annotations: TOOL_ANNOTATIONS.READ_ONLY }
  );
}
