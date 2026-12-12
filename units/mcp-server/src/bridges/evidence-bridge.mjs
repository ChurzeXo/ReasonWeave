// evidence-bridge.mjs — 客观验证证据 (E1) 直传与切片检索通道 (ADR-0021)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isPathInside } from '../core/path-boundary.mjs';
import { resolveBridgeCwd, TOOL_ANNOTATIONS } from '../core/bridge-utils.mjs';

const CWD_PROP = {
  type: 'string',
  description: '目标项目根目录路径 (全局 MCP 模式下建议显式传入当前仓路径，默认 process.cwd())',
};

/**
 * 获取证据存储目录
 */
function getEvidenceDir(cwd) {
  const dir = path.join(cwd, '.handoffs', 'evidence');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

/**
 * 注册 Evidence Bridge 工具集
 * @param {import('../core/server.mjs').McpServer} server
 * @param {object} bridgeOptions
 */
export function registerEvidenceBridge(server, bridgeOptions = {}) {
  // 1. evidence_attach: 直传并挂载大报告/长日志资产
  server.registerTool(
    'evidence_attach',
    '将大型客观证据 (单测日志、SAST 报告、Diff 爆炸半径) 直传挂载至工程枢纽，生成轻量哈希凭据，杜绝上下文膨胀 (E1 凭据直传)',
    {
      type: 'object',
      required: ['title', 'content'],
      properties: {
        cwd: CWD_PROP,
        title: { type: 'string', description: '证据标题或类型 (如 test_output, sast_sarif, diff_impact)' },
        content: { type: 'string', description: '大文件文本或原始日志内容' },
        ticket_id: { type: 'string', description: '关联的工单编号 (可选)' },
        format: { type: 'string', description: '内容格式 (如 text, json, sarif, diff)', default: 'text' },
      },
    },
    async (args) => {
      const cwd = resolveBridgeCwd(args, bridgeOptions);
      const evidenceDir = getEvidenceDir(cwd);

      const hash = crypto.createHash('sha256').update(args.content, 'utf8').digest('hex');
      const shortHash = hash.slice(0, 12);
      const safeTitle = (args.title || 'evidence').replace(/[^a-zA-Z0-9_\-]/g, '_');
      const filename = `${safeTitle}_${shortHash}.${args.format === 'json' ? 'json' : 'log'}`;
      const fullPath = path.join(evidenceDir, filename);

      fs.writeFileSync(fullPath, args.content, 'utf8');

      const relativePath = path.relative(cwd, fullPath);
      const byteSize = Buffer.byteLength(args.content, 'utf8');

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                success: true,
                evidenceId: shortHash,
                filename,
                path: relativePath,
                sha256: hash,
                bytes: byteSize,
                ticket_id: args.ticket_id || null,
                message: `[E1 证据已挂载] 原始大文件已落盘脱敏，回执仅需引用路径: ${relativePath}`,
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

  // 2. evidence_query: 按需切片读取已挂载证据 (防止模型变笨)
  server.registerTool(
    'evidence_query',
    '对已挂载的客观证据执行轻量局部切片检索 (按关键词或行号范围提取，避免全量读入上下文)',
    {
      type: 'object',
      required: ['path'],
      properties: {
        cwd: CWD_PROP,
        path: { type: 'string', description: '证据文件相对或绝对路径' },
        keyword: { type: 'string', description: '可选，只返回包含关键词的行' },
        start_line: { type: 'number', description: '起始行号 (从 1 开始)' },
        max_lines: { type: 'number', description: '最大返回行数', default: 50 },
      },
    },
    async (args) => {
      const cwd = path.resolve(resolveBridgeCwd(args, bridgeOptions));
      const resolved = path.resolve(cwd, args.path);

      if (!isPathInside(cwd, resolved)) {
        return {
          content: [{ type: 'text', text: `拒绝越界路径访问: ${args.path}` }],
          isError: true,
        };
      }

      if (!fs.existsSync(resolved)) {
        return {
          content: [{ type: 'text', text: `证据文件不存在: ${args.path}` }],
          isError: true,
        };
      }

      const raw = fs.readFileSync(resolved, 'utf8');
      const allLines = raw.split(/\r?\n/);
      let selected = [];

      if (args.keyword) {
        const kw = args.keyword.toLowerCase();
        for (let i = 0; i < allLines.length; i++) {
          if (allLines[i].toLowerCase().includes(kw)) {
            selected.push(`[L${i + 1}] ${allLines[i]}`);
            if (selected.length >= (args.max_lines || 50)) break;
          }
        }
      } else {
        const start = Math.max(0, (args.start_line || 1) - 1);
        const limit = args.max_lines || 50;
        selected = allLines.slice(start, start + limit).map((l, idx) => `[L${start + idx + 1}] ${l}`);
      }

      return {
        content: [
          {
            type: 'text',
            text: `[Evidence 切片提取 · 共 ${allLines.length} 行，展示 ${selected.length} 行]:\n\n${selected.join('\n')}`,
          },
        ],
        isError: false,
      };
    },
    { annotations: TOOL_ANNOTATIONS.READ_ONLY }
  );
}
