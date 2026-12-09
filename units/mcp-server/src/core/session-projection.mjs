// session-projection.mjs — 跨窗口只读投影的共享核心 (ADR-0022 P2/P3)
// 只汇总既有 SSOT（backlog / handoff 工单 / Git），不复制状态、不改文件。
// MCP 桥与 CLI 入口共用本模块，全异步并行采集，避免阻塞事件循环。
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { collectBacklogReady } from '../../../backlog/backlog-cli.mjs';

const execFileAsync = promisify(execFile);

// delivered remains active until the originator verifies and closes the ticket.
const OPEN_STATUSES = new Set(['draft', 'forwarded', 'received', 'delivered', 'open']);
const DEFAULT_BACKLOG_LIMIT = 10;
const DEFAULT_STALE_DAYS = 14;
const BREAKPOINT_HEADING = /^##\s+(?:断点摘要|断点|Resume\s+Summary)\s*$/i;
const LOCKED_CONSTRAINTS_HEADING = /^##\s+(?:已锁定约束|Locked\s+Constraints)\s*$/i;
const PROGRESS_HEADING = /^##\s+Progress Log \(append-only\)\s*$/i;

async function runAsync(cmd, args, opts = {}) {
  try {
    const { stdout } = await execFileAsync(cmd, args, {
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
      ...opts,
    });
    return { ok: true, stdout };
  } catch (err) {
    return { ok: false, error: err.message, stdout: err.stdout || '' };
  }
}

async function resolveHubDir(cwd) {
  for (const rel of [['.handoffs', 'handoffs'], ['handoffs', 'handoffs']]) {
    const dir = path.join(cwd, ...rel);
    try {
      const st = await fsp.stat(dir);
      if (st.isDirectory()) return dir;
    } catch {}
  }
  return null;
}

function stripQuotes(val) {
  const s = String(val || '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).trim();
  }
  return s;
}

function extractSectionLines(raw, headingRe, maxLines = 3, stripCheckbox = false) {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((line) => headingRe.test(line.trim()));
  if (start === -1) return [];
  const picked = [];
  for (let i = start + 1; i < lines.length && picked.length < maxLines; i += 1) {
    const text = lines[i].trim();
    if (/^#{1,6}\s/.test(text)) break;
    if (!text || /^<!--/.test(text) || /^---\s*$/.test(text)) continue;
    picked.push(text.replace(stripCheckbox ? /^[-*]\s+(?:\[[ xX]\]\s+)?/ : /^[-*]\s+/, ''));
  }
  return picked;
}

// 只读抽取 `## 断点摘要`（兼容 `## 断点` / `## Resume Summary`）下的最多 3 行非空正文。
function extractBreakpointSummary(raw) {
  return extractSectionLines(raw, BREAKPOINT_HEADING, 3, false).join(' / ');
}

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
    const val = field[2];
    if (key === 'state') current.state = val.toLowerCase();
    else if (key === 'summary') current.summary = val;
    else if (key === 'next') current.next = val === '(none)' ? '' : val;
    else if (key === 'evidence') current.evidence_paths = val === '(none)' ? [] : val.split(',').map((s) => s.trim()).filter(Boolean);
    else if (key === 'rejected option') current.rejected = val === '(none)' ? '' : val;
  }
  if (current) entries.push(current);
  const latest = entries.at(-1);
  if (!latest || !latest.summary || !['in_progress', 'blocked'].includes(latest.state)) return null;
  return latest;
}

function parseTimestampMs(raw) {
  const s = stripQuotes(raw);
  if (!s) return NaN;
  return Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00.000Z` : s);
}

async function readTicketAsync(dir, file) {
  const fullPath = path.join(dir, file);
  const [rawText, stat] = await Promise.all([
    fsp.readFile(fullPath, 'utf8'),
    fsp.stat(fullPath),
  ]);
  const raw = rawText.replace(/\r\n/g, '\n');
  const fmMatch = raw.match(/^---\n([\s\S]*?)\n---/);
  const fm = {};
  if (fmMatch) {
    for (const line of fmMatch[1].split('\n')) {
      const idx = line.indexOf(':');
      if (idx !== -1) fm[line.slice(0, idx).trim()] = line.slice(idx + 1).replace(/\s+#.*$/, '').trim();
    }
  }
  const type = stripQuotes(fm.type || fm.task_type || '');
  const isContinuation = /^continuation$/i.test(type);
  const progress = extractLatestProgress(raw);
  const activityMs = [
    parseTimestampMs(progress?.recorded_at),
    parseTimestampMs(fm.updated),
    parseTimestampMs(fm.created),
  ].find((ts) => Number.isFinite(ts)) ?? stat.mtimeMs;
  return {
    id: stripQuotes(fm.handoff_id) || file.replace(/\.md$/, ''),
    type,
    status: stripQuotes(fm.status || ''),
    to_lane: stripQuotes(fm.to_lane || fm.target || ''),
    branch: stripQuotes(fm.branch || ''),
    anchor_commit: stripQuotes(fm.anchor_commit || ''),
    breakpoint_summary: isContinuation ? extractBreakpointSummary(raw) : '',
    locked_constraints: isContinuation ? extractSectionLines(raw, LOCKED_CONSTRAINTS_HEADING, 3, true) : [],
    progress,
    file,
    _activityMs: activityMs,
  };
}

function stripInternalTicketFields({ _activityMs, ...pub }) {
  return pub;
}

function priorityWeight(priority) {
  const p = String(priority || '').toLowerCase();
  if (p === 'high' || p === 'p0' || p === 'p1' || p === 'critical') return 0;
  if (p === 'medium' || p === 'p2') return 1;
  if (p === 'low' || p === 'p3') return 2;
  return 3;
}

function compactBacklogItems(items, limit, includeDep) {
  return [...items]
    .sort((a, b) => priorityWeight(a.priority) - priorityWeight(b.priority))
    .slice(0, limit)
    .map((e) => (includeDep
      ? { id: e.id, title: e.title, priority: e.priority, type: e.type, status: e.status, dep_on: e.dep_on }
      : { id: e.id, title: e.title, priority: e.priority, type: e.type, status: e.status }));
}

async function collectBacklogAsync(cwd, { full, backlogLimit }, warnings) {
  try {
    const parsed = await collectBacklogReady(cwd);
    const rawReady = Array.isArray(parsed.ready) ? parsed.ready : [];
    const rawBlocked = Array.isArray(parsed.blocked) ? parsed.blocked : [];
    return {
      ok: true,
      status: 'OK',
      ready_count: parsed.ready_count,
      blocked_count: parsed.blocked_count,
      truncated: !full && (rawReady.length > backlogLimit || rawBlocked.length > backlogLimit),
      ready: full ? rawReady : compactBacklogItems(rawReady, backlogLimit, false),
      blocked: full ? rawBlocked : compactBacklogItems(rawBlocked, backlogLimit, true),
    };
  } catch (err) {
    warnings.push(`backlog 源不可用: ${err.message}`);
    return { ok: false, status: 'BLOCKED', ready_count: 0, blocked_count: 0, truncated: false, ready: [], blocked: [] };
  }
}

function ticketSortRank(ticket, currentBranch) {
  const isCont = /^continuation$/i.test(ticket.type);
  if (isCont && currentBranch && ticket.branch === currentBranch) return 0;
  if (isCont && !ticket.branch) return 1;
  if (String(ticket.status).toLowerCase() === 'delivered') return 2;
  if (isCont && ticket.branch && currentBranch && ticket.branch !== currentBranch) return 4;
  return 3;
}

async function readOpenTicketsAsync(cwd, warnings, { silentMissing = false } = {}) {
  const dir = await resolveHubDir(cwd);
  if (!dir) {
    if (!silentMissing) {
      warnings.push('handoffs 源不可用: 未找到 .handoffs/handoffs 或 handoffs/handoffs');
    }
    return { ok: false, missing: true, tickets: [] };
  }
  try {
    const files = (await fsp.readdir(dir)).filter((f) => f.endsWith('.md'));
    const all = await Promise.all(files.map((f) => readTicketAsync(dir, f)));
    return { ok: true, missing: false, tickets: all.filter((t) => OPEN_STATUSES.has(String(t.status).toLowerCase())) };
  } catch (err) {
    warnings.push(`handoffs 源读取失败: ${err.message}`);
    return { ok: false, missing: false, tickets: [] };
  }
}

function shapeHandoffs(rawTicketsResult, lane, allLanes, { currentBranch, full, staleDays }) {
  if (!rawTicketsResult.ok) {
    return {
      ok: false, status: 'BLOCKED', count: 0, total_count: 0,
      stale_count: 0, other_branch_count: 0, tickets: [], _allScoped: [],
    };
  }
  const scoped = allLanes
    ? rawTicketsResult.tickets
    : rawTicketsResult.tickets.filter((t) => String(t.to_lane).toLowerCase() === String(lane).toLowerCase());
  const sorted = [...scoped].sort((a, b) => {
    const rankDiff = ticketSortRank(a, currentBranch) - ticketSortRank(b, currentBranch);
    if (rankDiff !== 0) return rankDiff;
    const timeDiff = (b._activityMs || 0) - (a._activityMs || 0);
    if (timeDiff !== 0) return timeDiff;
    return String(a.id).localeCompare(String(b.id));
  });

  if (full) {
    return {
      ok: true, status: 'OK', count: sorted.length, total_count: sorted.length,
      stale_count: 0, other_branch_count: 0,
      tickets: sorted.map(stripInternalTicketFields),
      _allScoped: sorted,
    };
  }

  const cutoffMs = Date.now() - staleDays * 24 * 60 * 60 * 1000;
  const visible = [];
  let staleCount = 0;
  let otherBranchCount = 0;
  for (const t of sorted) {
    const isCont = /^continuation$/i.test(t.type);
    const isCurrentBranchCont = isCont && Boolean(currentBranch) && t.branch === currentBranch;
    const isOtherBranchCont = isCont && Boolean(t.branch) && Boolean(currentBranch) && t.branch !== currentBranch;
    const isDelivered = String(t.status).toLowerCase() === 'delivered';
    if (isCurrentBranchCont || isDelivered) {
      visible.push(stripInternalTicketFields(t));
    } else if (isOtherBranchCont) {
      otherBranchCount += 1;
    } else if ((t._activityMs || 0) < cutoffMs) {
      staleCount += 1;
    } else {
      visible.push(stripInternalTicketFields(t));
    }
  }
  return {
    ok: true, status: 'OK', count: visible.length, total_count: sorted.length,
    stale_count: staleCount, other_branch_count: otherBranchCount,
    tickets: visible, _allScoped: sorted,
  };
}

function pickNewestTicket(list) {
  return [...list].sort((a, b) => {
    const timeDiff = (b._activityMs || 0) - (a._activityMs || 0);
    if (timeDiff !== 0) return timeDiff;
    return String(b.id).localeCompare(String(a.id));
  })[0];
}

export function selectContinuationAnchor(tickets, currentBranch, warnings) {
  const withAnchor = tickets.filter((t) => /^continuation$/i.test(t.type) && t.anchor_commit);
  if (withAnchor.length === 0) {
    return { anchor: '', anchorTicketId: null, warnedNoAnchor: false };
  }

  const exact = currentBranch && currentBranch !== 'HEAD'
    ? withAnchor.filter((t) => t.branch && t.branch === currentBranch)
    : [];
  if (exact.length > 0) {
    const picked = pickNewestTicket(exact);
    if (exact.length > 1) {
      warnings.push(
        `当前分支 ${currentBranch} 存在 ${exact.length} 张带 anchor_commit 的 continuation 工单，已按最近更新选取 ${picked.id}（建议关闭旧工单）`
      );
    }
    return { anchor: picked.anchor_commit, anchorTicketId: picked.id, warnedNoAnchor: false };
  }

  // 严禁把明确绑定其他分支的 continuation anchor 拿来算当前分支的 merge-base
  const legacy = withAnchor.filter((t) => !t.branch);
  const otherBranchCount = withAnchor.length - legacy.length;
  if (legacy.length > 0) {
    const picked = pickNewestTicket(legacy);
    warnings.push(
      `未找到绑定当前分支 ${currentBranch || '(detached)'} 的 continuation，回退使用无 branch 字段的历史工单 ${picked.id}（请运行 baton anchor 补写 branch）`
    );
    return { anchor: picked.anchor_commit, anchorTicketId: picked.id, warnedNoAnchor: false };
  }

  if (otherBranchCount > 0) {
    warnings.push(
      `未找到当前分支 ${currentBranch || '(detached)'} 的 continuation anchor_commit（已忽略 ${otherBranchCount} 张其他分支工单）：最近提交仅为有限预览，不声称覆盖完整增量`
    );
    return { anchor: '', anchorTicketId: null, warnedNoAnchor: true };
  }

  return { anchor: '', anchorTicketId: null, warnedNoAnchor: false };
}

function parsePorcelainV2Status(stdout) {
  let head = '';
  let branch = '';
  let changedFileCount = 0;
  for (const line of stdout.split(/\r?\n/)) {
    if (!line) continue;
    if (line.startsWith('# branch.oid ')) {
      head = line.slice('# branch.oid '.length).trim();
    } else if (line.startsWith('# branch.head ')) {
      const rawBranch = line.slice('# branch.head '.length).trim();
      branch = rawBranch === '(detached)' ? 'HEAD' : rawBranch;
    } else if (!line.startsWith('#')) {
      changedFileCount += 1;
    }
  }
  return { head, branch, changedFileCount };
}

function parseWorktrees(stdout) {
  const worktrees = [];
  let worktree = null;
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) {
      if (worktree) worktrees.push(worktree);
      worktree = null;
      continue;
    }
    if (line.startsWith('worktree ')) {
      if (worktree) worktrees.push(worktree);
      worktree = { path: line.slice('worktree '.length), branch: null, head: null };
    } else if (worktree && line.startsWith('HEAD ')) {
      worktree.head = line.slice('HEAD '.length).trim();
    } else if (worktree && line.startsWith('branch ')) {
      const ref = line.slice('branch '.length).trim();
      worktree.branch = ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : ref;
    }
  }
  if (worktree) worktrees.push(worktree);
  return worktrees;
}

async function finalizeGitAsync(cwd, statusRes, worktreesRes, previewLogRes, tickets, warnings) {
  if (!statusRes.ok || !worktreesRes.ok) {
    warnings.push(`git 源不可用: ${statusRes.error || worktreesRes.error || ''}`);
    return { ok: false, status: 'BLOCKED', branch: '', head: '', dirty: null, commits: [], worktrees: [] };
  }

  const { head, branch: currentBranch, changedFileCount } = parsePorcelainV2Status(statusRes.stdout);
  const worktrees = parseWorktrees(worktreesRes.stdout);
  if (!head || head === '(initial)' || !currentBranch) {
    warnings.push('git 源不可用: 仓库尚未有有效 HEAD 提交');
    return { ok: false, status: 'BLOCKED', branch: currentBranch, head: '', dirty: null, commits: [], worktrees };
  }

  const { anchor, anchorTicketId, warnedNoAnchor } = selectContinuationAnchor(tickets, currentBranch, warnings);
  let logRes;
  let increment_complete = true;
  if (anchor) {
    const [reachable, anchorLog] = await Promise.all([
      runAsync('git', ['-C', cwd, 'merge-base', '--is-ancestor', anchor, 'HEAD']),
      runAsync('git', ['-C', cwd, 'log', '--pretty=format:%H%x09%s', `${anchor}..HEAD`]),
    ]);
    if (!reachable.ok) {
      warnings.push(`anchor commit 不可达或不在当前历史: ${anchor}`);
      return {
        ok: false, status: 'BLOCKED', branch: currentBranch, head, worktrees,
        anchor_commit: anchor, anchor_ticket_id: anchorTicketId, anchor_valid: false,
        increment_complete: false, dirty: null, commits: [],
      };
    }
    logRes = anchorLog;
  } else {
    increment_complete = false;
    if (!warnedNoAnchor) {
      warnings.push('未找到 continuation 的 anchor_commit：最近提交仅为有限预览，不声称覆盖完整增量');
    }
    logRes = previewLogRes;
  }

  if (!logRes.ok) {
    warnings.push(`git log 读取失败: ${logRes.error}`);
    return { ok: false, status: 'BLOCKED', branch: currentBranch, head, commits: [], worktrees };
  }

  const commits = logRes.stdout.split('\n').filter(Boolean).map((line) => {
    const [hash, ...rest] = line.split('\t');
    return { hash, subject: rest.join('\t') };
  });
  return {
    ok: true,
    status: 'OK',
    branch: currentBranch,
    head,
    anchor_commit: anchor || null,
    anchor_ticket_id: anchorTicketId,
    anchor_valid: Boolean(anchor),
    increment_complete,
    dirty: changedFileCount > 0,
    changed_file_count: changedFileCount,
    commits,
    worktrees,
  };
}

/**
 * 单一事实源：异步并行生成跨窗口只读投影结果。MCP 桥与 CLI 入口共用。
 * @returns {Promise<{schema:string,cwd:string,lane:string,compact:boolean,verdict:string,partial:boolean,warnings:string[],sources:object}>}
 */
export async function buildSessionBrief({
  cwd,
  lane,
  sessionId = null,
  allLanes = false,
  limit = 5,
  full = false,
  backlogLimit = DEFAULT_BACKLOG_LIMIT,
  staleDays = DEFAULT_STALE_DAYS,
} = {}) {
  const warnings = [];
  const safeLimit = Math.min(Math.max(Number(limit) || 5, 1), 20);
  const safeBacklogLimit = Math.min(Math.max(Number(backlogLimit) || DEFAULT_BACKLOG_LIMIT, 1), 100);
  const safeStaleDays = Math.min(Math.max(Number(staleDays) || DEFAULT_STALE_DAYS, 1), 365);
  const isFull = Boolean(full);

  // Stage 1: 并行采集 Git 状态/分支/Worktree/预览日志、Backlog 与 Handoffs（零阻塞、零 Node 子进程冷启）
  const [statusRes, worktreesRes, previewLogRes, backlog, localTicketsResult] = await Promise.all([
    runAsync('git', ['-C', cwd, 'status', '--porcelain=v2', '--branch']),
    runAsync('git', ['-C', cwd, 'worktree', 'list', '--porcelain']),
    runAsync('git', ['-C', cwd, 'log', '-n', String(safeLimit), '--pretty=format:%H%x09%s']),
    collectBacklogAsync(cwd, { full: isFull, backlogLimit: safeBacklogLimit }, warnings),
    readOpenTicketsAsync(cwd, warnings, { silentMissing: true }),
  ]);

  // 本地优先；若当前为 linked worktree 且本地无 .handoffs/handoffs，则复用 Stage 1 的 worktrees[0].path 回退查主工作树
  let rawTicketsResult = localTicketsResult;
  if (rawTicketsResult.missing) {
    const worktrees = worktreesRes.ok ? parseWorktrees(worktreesRes.stdout) : [];
    const mainWorktreePath = worktrees[0]?.path || '';
    if (mainWorktreePath && path.resolve(mainWorktreePath) !== path.resolve(cwd)) {
      rawTicketsResult = await readOpenTicketsAsync(mainWorktreePath, warnings);
    } else {
      warnings.push('handoffs 源不可用: 未找到 .handoffs/handoffs 或 handoffs/handoffs');
    }
  }

  const currentBranch = statusRes.ok ? parsePorcelainV2Status(statusRes.stdout).branch : '';
  const { _allScoped, ...handoffs } = shapeHandoffs(
    rawTicketsResult,
    lane,
    Boolean(allLanes),
    { currentBranch, full: isFull, staleDays: safeStaleDays }
  );

  // Stage 2: 无 anchor 时零额外 git 调用；有 anchor 时并行校验可达性与提取增量
  const git = await finalizeGitAsync(cwd, statusRes, worktreesRes, previewLogRes, _allScoped, warnings);
  const partial = !backlog.ok || !handoffs.ok || !git.ok;
  return {
    schema: 'reasonweave_session_brief/v5',
    cwd,
    lane,
    session_id: sessionId,
    all_lanes: Boolean(allLanes),
    compact: !isFull,
    verdict: partial ? 'BLOCKED' : 'GO',
    partial,
    warnings,
    sources: { backlog, handoffs, git },
  };
}
