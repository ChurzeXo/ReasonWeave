// session-brief-bridge.mjs — 跨窗口只读投影层 (ADR-0022 P1)
// 只汇总既有 SSOT（backlog CLI / handoff 工单 / Git），不复制状态、不改文件。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveBridgeCwd, TOOL_ANNOTATIONS } from '../core/bridge-utils.mjs';

const BRIDGE_DIR = path.dirname(fileURLToPath(import.meta.url));
const BACKLOG_CLI = path.resolve(BRIDGE_DIR, '../../../backlog/backlog-cli.mjs');
const OPEN_STATUSES = new Set(['draft', 'forwarded', 'received', 'open']);

function run(cmd, args, opts = {}) {
  try {
    const stdout = execFileSync(cmd, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      ...opts,
    });
    return { ok: true, stdout };
  } catch (err) {
    return { ok: false, error: err.message, stdout: err.stdout || '' };
  }
}

function resolveHubDir(cwd) {
  const candidates = [
    path.join(cwd, '.handoffs', 'handoffs'),
    path.join(cwd, 'handoffs', 'handoffs'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return null;
}

function readTicket(dir, file) {
  const raw = fs.readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n');
  const fmMatch = raw.match(/^---\n([\s\S]*?)\n---/);
  const fm = {};
  if (fmMatch) {
    for (const line of fmMatch[1].split('\n')) {
      const idx = line.indexOf(':');
      if (idx === -1) continue;
      fm[line.slice(0, idx).trim()] = line.slice(idx + 1).replace(/\s+#.*$/, '').trim();
    }
  }
  return {
    id: fm.handoff_id || file.replace(/\.md$/, ''),
    type: fm.type || fm.task_type || '',
    status: fm.status || '',
    to_lane: fm.to_lane || fm.target || '',
    anchor_commit: fm.anchor_commit || '',
    file,
  };
}

function collectBacklog(cwd, warnings) {
  const res = run(process.execPath, [BACKLOG_CLI, 'ready', '--dir', cwd, '--json']);
  if (!res.ok) {
    warnings.push(`backlog 源不可用: ${res.error}`);
    return { ok: false, status: 'BLOCKED', ready_count: 0, blocked_count: 0, ready: [], blocked: [] };
  }
  try {
    const parsed = JSON.parse(res.stdout);
    return {
      ok: true,
      status: 'OK',
      ready_count: parsed.ready_count,
      blocked_count: parsed.blocked_count,
      ready: parsed.ready,
      blocked: parsed.blocked,
    };
  } catch (err) {
    warnings.push(`backlog 源输出不可解析: ${err.message}`);
    return { ok: false, status: 'BLOCKED', ready_count: 0, blocked_count: 0, ready: [], blocked: [] };
  }
}

function collectHandoffs(cwd, lane, allLanes, warnings) {
  const dir = resolveHubDir(cwd);
  if (!dir) {
    warnings.push('handoffs 源不可用: 未找到 .handoffs/handoffs 或 handoffs/handoffs');
    return { ok: false, status: 'BLOCKED', count: 0, tickets: [] };
  }
  try {
    const all = fs.readdirSync(dir)
      .filter((f) => f.endsWith('.md'))
      .map((f) => readTicket(dir, f))
      .filter((t) => OPEN_STATUSES.has(String(t.status).toLowerCase()));
    const scoped = allLanes ? all : all.filter((t) => String(t.to_lane).toLowerCase() === String(lane).toLowerCase());
    return { ok: true, status: 'OK', count: scoped.length, tickets: scoped };
  } catch (err) {
    warnings.push(`handoffs 源读取失败: ${err.message}`);
    return { ok: false, status: 'BLOCKED', count: 0, tickets: [] };
  }
}

function collectGit(cwd, tickets, limit, warnings) {
  const branchRes = run('git', ['-C', cwd, 'rev-parse', '--abbrev-ref', 'HEAD']);
  const headRes = run('git', ['-C', cwd, 'rev-parse', 'HEAD']);
  const dirtyRes = run('git', ['-C', cwd, 'status', '--porcelain']);
  if (!branchRes.ok || !headRes.ok || !dirtyRes.ok) {
    warnings.push(`git 源不可用: ${(branchRes.error || headRes.error || dirtyRes.error || '')}`);
    return { ok: false, status: 'BLOCKED', branch: '', head: '', dirty: null, commits: [] };
  }

  const anchor = tickets.find((t) => /^continuation$/i.test(t.type) && t.anchor_commit)?.anchor_commit || '';
  let logRes;
  let increment_complete = true;
  if (anchor) {
    const reachable = run('git', ['-C', cwd, 'merge-base', '--is-ancestor', anchor, 'HEAD']);
    if (!reachable.ok) {
      warnings.push(`anchor commit 不可达或不在当前历史: ${anchor}`);
      return {
        ok: false, status: 'BLOCKED', branch: branchRes.stdout.trim(), head: headRes.stdout.trim(),
        anchor_commit: anchor, anchor_valid: false, increment_complete: false, dirty: null, commits: [],
      };
    }
    logRes = run('git', ['-C', cwd, 'log', '--pretty=format:%H%x09%s', `${anchor}..HEAD`]);
  } else {
    increment_complete = false;
    warnings.push('未找到 continuation 的 anchor_commit：最近提交仅为有限预览，不声称覆盖完整增量');
    logRes = run('git', ['-C', cwd, 'log', '-n', String(limit), '--pretty=format:%H%x09%s']);
  }
  if (!logRes.ok) {
    warnings.push(`git log 读取失败: ${logRes.error}`);
    return { ok: false, status: 'BLOCKED', branch: branchRes.stdout.trim(), head: headRes.stdout.trim(), commits: [] };
  }

  const commits = logRes.stdout.split('\n').filter(Boolean).map((line) => {
    const [hash, ...rest] = line.split('\t');
    return { hash, subject: rest.join('\t') };
  });
  const changedFiles = dirtyRes.stdout.split('\n').filter(Boolean);
  return {
    ok: true,
    status: 'OK',
    branch: branchRes.stdout.trim(),
    head: headRes.stdout.trim(),
    anchor_commit: anchor || null,
    anchor_valid: Boolean(anchor),
    increment_complete,
    dirty: changedFiles.length > 0,
    changed_file_count: changedFiles.length,
    commits,
  };
}

/**
 * 注册跨窗口只读投影工具（cwd + lane 必填，失败显式 BLOCKED，不写任何状态）
 */
export function registerSessionBriefBridge(server, bridgeOptions = {}) {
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
      },
    },
    async (args) => {
      const cwd = path.resolve(resolveBridgeCwd(args, bridgeOptions));
      const lane = String(args.lane || '').toLowerCase();
      const warnings = [];
      const limit = Math.min(Math.max(Number(args.limit) || 5, 1), 20);

      const backlog = collectBacklog(cwd, warnings);
      const handoffs = collectHandoffs(cwd, lane, Boolean(args.all_lanes), warnings);
      const git = collectGit(cwd, handoffs.tickets, limit, warnings);
      const partial = !backlog.ok || !handoffs.ok || !git.ok;
      const result = {
        schema: 'reasonweave_session_brief/v1',
        cwd,
        lane,
        session_id: args.session_id || null,
        all_lanes: Boolean(args.all_lanes),
        verdict: partial ? 'BLOCKED' : 'GO',
        partial,
        warnings,
        sources: { backlog, handoffs, git },
      };
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        isError: false,
      };
    },
    { annotations: TOOL_ANNOTATIONS.READ_ONLY }
  );
}
