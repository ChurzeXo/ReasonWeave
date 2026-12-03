// adr-bridge.mjs — units/adr 只读架构决策召回桥接 (ADR-0021)
import { resolveBridgeCwd, TOOL_ANNOTATIONS } from '../core/bridge-utils.mjs';
import { matchAdrs } from '../../../adr/scripts/adr-match.mjs';

export function registerAdrBridge(server, bridgeOptions = {}) {
  server.registerTool(
    'adr_match',
    '按改动文件路径（默认读取 git diff --name-only）召回最相关的 Frozen ADR 编号、标题及不变量 H-1..H-n 摘要',
    {
      type: 'object',
      properties: {
        cwd: {
          type: 'string',
          description: '目标项目根目录路径 (全局 MCP 模式下建议显式传入当前仓路径，默认 process.cwd())',
        },
        paths: {
          type: 'array',
          items: { type: 'string' },
          description: '可选，显式指定改动文件路径列表；留空则自动读取 git diff --name-only',
        },
        limit: {
          type: 'number',
          description: '可选，最多返回的 ADR 条数 (默认 5)',
        },
        include_accepted: {
          type: 'boolean',
          description: '可选，是否同时包含 Accepted 状态 ADR (默认 false，仅召回 Frozen)',
        },
      },
    },
    async (args = {}) => {
      const cwd = resolveBridgeCwd(args, bridgeOptions);
      const result = matchAdrs({
        cwd,
        paths: Array.isArray(args.paths) ? args.paths : [],
        includeAccepted: Boolean(args.include_accepted),
        limit: typeof args.limit === 'number' && args.limit > 0 ? args.limit : 5,
      });

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result, null, 2),
          },
        ],
        isError: false,
      };
    },
    { annotations: TOOL_ANNOTATIONS.READ_ONLY }
  );
}
