// session-projection.mjs — 跨窗口只读投影的共享核心 (ADR-0022 P2/P3)
// 只汇总既有 SSOT（backlog CLI / handoff 工单 / Git），不复制状态、不改文件。
// MCP 桥与 CLI 入口共用本模块，避免两套实现漂移。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CORE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const BACKLOG_CLI = path.resolve(CORE_DIR, '../../../backlog/backlog-cli.mjs');
// delivered remains active until the originator verifies and closes the ticket.
const OPEN_STATUSES = new Set(['draft', 'forwarded', 'received', 'delivered', 'open']);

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

// 只读抽取 `## 断点摘要`（兼容 `## 断点` / `## Resume Summary`）下的最多 3 行非空正文。
// 不解析 frontmatter 之外的状态，不写任何文件 —— 断点正文的 SSOT 仍是 continuation 工单。
const BREAKPOINT_HEADING = /^##\s+(?:断点摘要|断点|Resume\s+Summary)\s*$/i;

export function extractBreakpointSummary(raw) {
  const lines = raw.split('\n');
  const start = lines.findIndex((line) => BREAKPOINT_HEADING.test(line.trim()));
  if (start === -1) return '';
  const picked = [];
  for (let i = start + 1; i < lines.length && picked.length < 3; i += 1) {
    const text = lines[i].trim();
    if (/^#{1,6}\s/.test(text)) break;
    if (!text || /^<!--/.test(text) || /^---\s*$/.test(text)) continue;
    picked.push(text.replace(/^[-*]\s+/, ''));
  }
  return picked.join(' / ');
}

const PROGRESS_HEADING = /^##\s+Progress Log \(append-only\)\s*$/i;

/** Read only the most recent structured progress entry from the ticket SSOT. */
function extractLatestProgress(raw) {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const heading = lines.findIndex((line) => PROGRESS_HEADING.test(line.trim()));
  if (heading < 0) return null;
  const entries = [];
  let current = null;
  for (const line of lines.slice(heading + 1)) {
    const match = line.trim().match(/^###\s+(\S.*)$/);
    if (match) {
      if (current) entries.push(current);
      current = { recorded_at: match[1], state: '', summary: '', next: '', evidence_paths: [], rejected: '' };
      continue;
    }
    if (!current) continue;
    const field = line.trim().match(/^-\s+(State|Summary|Next|Evidence|Rejected option):\s*(.*)$/i);
    if (!field) continue;
    const key = field[1].toLowerCase();
    if (key === 'state') current.state = field[2].toLowerCase();
    else if (key === 'summary') current.summary = field[2];
    else if (key === 'next') current.next = field[2] === '(none)' ? '' : field[2];
    else if (key === 'evidence') current.evidence_paths = field[2] === '(none)' ? [] : field[2].split(',').map((item) => item.trim()).filter(Boolean);
    else if (key === 'rejected option') current.rejected = field[2] === '(none)' ? '' : field[2];
  }
  if (current) entries.push(current);
  const latest = entries.at(-1);
  if (!latest || !latest.summary || !['in_progress', 'blocked'].includes(latest.state)) return null;
  return latest;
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
  const type = fm.type || fm.task_type || '';
  const progress = extractLatestProgress(raw);
  return {
    id: fm.handoff_id || file.replace(/\.md$/, ''),
    type,
    status: fm.status || '',
    to_lane: fm.to_lane || fm.target || '',
    anchor_commit: fm.anchor_commit || '',
    breakpoint_summary: /^continuation$/i.test(type) ? extractBreakpointSummary(raw) : '',
    progress,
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
 * 单一事实源：生成跨窗口只读投影结果。MCP 桥与 CLI 入口共用。
 * @returns {{schema:string,cwd:string,lane:string,verdict:string,partial:boolean,warnings:string[],sources:object}}
 */
export function buildSessionBrief({
  cwd,
  lane,
  sessionId = null,
  allLanes = false,
  limit = 5,
} = {}) {
  const warnings = [];
  const safeLimit = Math.min(Math.max(Number(limit) || 5, 1), 20);
  const backlog = collectBacklog(cwd, warnings);
  const handoffs = collectHandoffs(cwd, lane, Boolean(allLanes), warnings);
  const git = collectGit(cwd, handoffs.tickets, safeLimit, warnings);
  const partial = !backlog.ok || !handoffs.ok || !git.ok;
  return {
    schema: 'reasonweave_session_brief/v3',
    cwd,
    lane,
    session_id: sessionId,
    all_lanes: Boolean(allLanes),
    verdict: partial ? 'BLOCKED' : 'GO',
    partial,
    warnings,
    sources: { backlog, handoffs, git },
  };
}
