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
const DEFAULT_BACKLOG_LIMIT = 10;
const DEFAULT_STALE_DAYS = 14;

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

function stripQuotes(val) {
  const s = String(val || '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).trim();
  }
  return s;
}

// 只读抽取 `## 断点摘要`（兼容 `## 断点` / `## Resume Summary`）下的最多 3 行非空正文。
// 不解析 frontmatter 之外的状态，不写任何文件 —— 断点正文的 SSOT 仍是 continuation 工单。
const BREAKPOINT_HEADING = /^##\s+(?:断点摘要|断点|Resume\s+Summary)\s*$/i;

export function extractBreakpointSummary(raw) {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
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

// 只读抽取 `## 已锁定约束`（兼容 `## Locked Constraints`）下的最多 3 行非空正文。
// 跨窗口第一屏可见人类已拍板的范围/防踩坑边界，不另建平行数据库。
const LOCKED_CONSTRAINTS_HEADING = /^##\s+(?:已锁定约束|Locked\s+Constraints)\s*$/i;

function extractLockedConstraints(raw) {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((line) => LOCKED_CONSTRAINTS_HEADING.test(line.trim()));
  if (start === -1) return [];
  const picked = [];
  for (let i = start + 1; i < lines.length && picked.length < 3; i += 1) {
    const text = lines[i].trim();
    if (/^#{1,6}\s/.test(text)) break;
    if (!text || /^<!--/.test(text) || /^---\s*$/.test(text)) continue;
    picked.push(text.replace(/^[-*]\s+(?:\[[ xX]\]\s+)?/, ''));
  }
  return picked;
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

function parseTimestampMs(raw) {
  const s = stripQuotes(raw);
  if (!s) return NaN;
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00.000Z` : s;
  return Date.parse(normalized);
}

function readTicket(dir, file) {
  const fullPath = path.join(dir, file);
  const raw = fs.readFileSync(fullPath, 'utf8').replace(/\r\n/g, '\n');
  const stat = fs.statSync(fullPath);
  const fmMatch = raw.match(/^---\n([\s\S]*?)\n---/);
  const fm = {};
  if (fmMatch) {
    for (const line of fmMatch[1].split('\n')) {
      const idx = line.indexOf(':');
      if (idx === -1) continue;
      fm[line.slice(0, idx).trim()] = line.slice(idx + 1).replace(/\s+#.*$/, '').trim();
    }
  }
  const type = stripQuotes(fm.type || fm.task_type || '');
  const isContinuation = /^continuation$/i.test(type);
  const progress = extractLatestProgress(raw);
  const tsCandidates = [
    parseTimestampMs(progress?.recorded_at),
    parseTimestampMs(fm.updated),
    parseTimestampMs(fm.created),
  ];
  const activityMs = tsCandidates.find((ts) => Number.isFinite(ts)) ?? stat.mtimeMs;
  return {
    id: stripQuotes(fm.handoff_id) || file.replace(/\.md$/, ''),
    type,
    status: stripQuotes(fm.status || ''),
    to_lane: stripQuotes(fm.to_lane || fm.target || ''),
    branch: stripQuotes(fm.branch || ''),
    anchor_commit: stripQuotes(fm.anchor_commit || ''),
    breakpoint_summary: isContinuation ? extractBreakpointSummary(raw) : '',
    locked_constraints: isContinuation ? extractLockedConstraints(raw) : [],
    progress,
    file,
    _activityMs: activityMs,
  };
}

function stripInternalTicketFields(ticket) {
  const { _activityMs, ...pub } = ticket;
  return pub;
}

function priorityWeight(priority) {
  const p = String(priority || '').toLowerCase();
  if (p === 'high' || p === 'p0' || p === 'p1' || p === 'critical') return 0;
  if (p === 'medium' || p === 'p2') return 1;
  if (p === 'low' || p === 'p3') return 2;
  return 3;
}

function collectBacklog(cwd, { full, backlogLimit }, warnings) {
  const res = run(process.execPath, [BACKLOG_CLI, 'ready', '--dir', cwd, '--json']);
  if (!res.ok) {
    warnings.push(`backlog 源不可用: ${res.error}`);
    return { ok: false, status: 'BLOCKED', ready_count: 0, blocked_count: 0, truncated: false, ready: [], blocked: [] };
  }
  try {
    const parsed = JSON.parse(res.stdout);
    const rawReady = Array.isArray(parsed.ready) ? parsed.ready : [];
    const rawBlocked = Array.isArray(parsed.blocked) ? parsed.blocked : [];
    if (full) {
      return {
        ok: true,
        status: 'OK',
        ready_count: parsed.ready_count,
        blocked_count: parsed.blocked_count,
        truncated: false,
        ready: rawReady,
        blocked: rawBlocked,
      };
    }
    const sortedReady = [...rawReady].sort((a, b) => priorityWeight(a.priority) - priorityWeight(b.priority));
    const sortedBlocked = [...rawBlocked].sort((a, b) => priorityWeight(a.priority) - priorityWeight(b.priority));
    const ready = sortedReady.slice(0, backlogLimit).map((e) => ({
      id: e.id,
      title: e.title,
      priority: e.priority,
      type: e.type,
      status: e.status,
    }));
    const blocked = sortedBlocked.slice(0, backlogLimit).map((e) => ({
      id: e.id,
      title: e.title,
      priority: e.priority,
      type: e.type,
      status: e.status,
      dep_on: e.dep_on,
    }));
    return {
      ok: true,
      status: 'OK',
      ready_count: parsed.ready_count,
      blocked_count: parsed.blocked_count,
      truncated: rawReady.length > backlogLimit || rawBlocked.length > backlogLimit,
      ready,
      blocked,
    };
  } catch (err) {
    warnings.push(`backlog 源输出不可解析: ${err.message}`);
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

function collectHandoffs(cwd, lane, allLanes, { currentBranch, full, staleDays }, warnings) {
  const dir = resolveHubDir(cwd);
  if (!dir) {
    warnings.push('handoffs 源不可用: 未找到 .handoffs/handoffs 或 handoffs/handoffs');
    return {
      ok: false, status: 'BLOCKED', count: 0, total_count: 0,
      stale_count: 0, other_branch_count: 0, tickets: [], _allScoped: [],
    };
  }
  try {
    const all = fs.readdirSync(dir)
      .filter((f) => f.endsWith('.md'))
      .map((f) => readTicket(dir, f))
      .filter((t) => OPEN_STATUSES.has(String(t.status).toLowerCase()));
    const scoped = allLanes ? all : all.filter((t) => String(t.to_lane).toLowerCase() === String(lane).toLowerCase());
    const sorted = [...scoped].sort((a, b) => {
      const rankDiff = ticketSortRank(a, currentBranch) - ticketSortRank(b, currentBranch);
      if (rankDiff !== 0) return rankDiff;
      const timeDiff = (b._activityMs || 0) - (a._activityMs || 0);
      if (timeDiff !== 0) return timeDiff;
      return String(a.id).localeCompare(String(b.id));
    });

    if (full) {
      return {
        ok: true,
        status: 'OK',
        count: sorted.length,
        total_count: sorted.length,
        stale_count: 0,
        other_branch_count: 0,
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
      ok: true,
      status: 'OK',
      count: visible.length,
      total_count: sorted.length,
      stale_count: staleCount,
      other_branch_count: otherBranchCount,
      tickets: visible,
      _allScoped: sorted,
    };
  } catch (err) {
    warnings.push(`handoffs 源读取失败: ${err.message}`);
    return {
      ok: false, status: 'BLOCKED', count: 0, total_count: 0,
      stale_count: 0, other_branch_count: 0, tickets: [], _allScoped: [],
    };
  }
}

function pickNewestTicket(list) {
  return [...list].sort((a, b) => {
    const timeDiff = (b._activityMs || 0) - (a._activityMs || 0);
    if (timeDiff !== 0) return timeDiff;
    return String(b.id).localeCompare(String(a.id));
  })[0];
}

function selectContinuationAnchor(tickets, currentBranch, warnings) {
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

function collectGit(cwd, tickets, limit, warnings) {
  const branchRes = run('git', ['-C', cwd, 'rev-parse', '--abbrev-ref', 'HEAD']);
  const headRes = run('git', ['-C', cwd, 'rev-parse', 'HEAD']);
  const dirtyRes = run('git', ['-C', cwd, 'status', '--porcelain']);
  const worktreesRes = run('git', ['-C', cwd, 'worktree', 'list', '--porcelain']);
  if (!branchRes.ok || !headRes.ok || !dirtyRes.ok || !worktreesRes.ok) {
    warnings.push(`git 源不可用: ${(branchRes.error || headRes.error || dirtyRes.error || worktreesRes.error || '')}`);
    return { ok: false, status: 'BLOCKED', branch: '', head: '', dirty: null, commits: [], worktrees: [] };
  }

  const worktrees = [];
  let worktree = null;
  for (const line of worktreesRes.stdout.split(/\r?\n/)) {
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

  const currentBranch = branchRes.stdout.trim();
  const { anchor, anchorTicketId, warnedNoAnchor } = selectContinuationAnchor(tickets, currentBranch, warnings);
  let logRes;
  let increment_complete = true;
  if (anchor) {
    const reachable = run('git', ['-C', cwd, 'merge-base', '--is-ancestor', anchor, 'HEAD']);
    if (!reachable.ok) {
      warnings.push(`anchor commit 不可达或不在当前历史: ${anchor}`);
      return {
        ok: false, status: 'BLOCKED', branch: currentBranch, head: headRes.stdout.trim(), worktrees,
        anchor_commit: anchor, anchor_ticket_id: anchorTicketId, anchor_valid: false,
        increment_complete: false, dirty: null, commits: [],
      };
    }
    logRes = run('git', ['-C', cwd, 'log', '--pretty=format:%H%x09%s', `${anchor}..HEAD`]);
  } else {
    increment_complete = false;
    if (!warnedNoAnchor) {
      warnings.push('未找到 continuation 的 anchor_commit：最近提交仅为有限预览，不声称覆盖完整增量');
    }
    logRes = run('git', ['-C', cwd, 'log', '-n', String(limit), '--pretty=format:%H%x09%s']);
  }
  if (!logRes.ok) {
    warnings.push(`git log 读取失败: ${logRes.error}`);
    return { ok: false, status: 'BLOCKED', branch: currentBranch, head: headRes.stdout.trim(), commits: [], worktrees };
  }

  const commits = logRes.stdout.split('\n').filter(Boolean).map((line) => {
    const [hash, ...rest] = line.split('\t');
    return { hash, subject: rest.join('\t') };
  });
  const changedFiles = dirtyRes.stdout.split('\n').filter(Boolean);
  return {
    ok: true,
    status: 'OK',
    branch: currentBranch,
    head: headRes.stdout.trim(),
    anchor_commit: anchor || null,
    anchor_ticket_id: anchorTicketId,
    anchor_valid: Boolean(anchor),
    increment_complete,
    dirty: changedFiles.length > 0,
    changed_file_count: changedFiles.length,
    commits,
    worktrees,
  };
}

/**
 * 单一事实源：生成跨窗口只读投影结果。MCP 桥与 CLI 入口共用。
 * @returns {{schema:string,cwd:string,lane:string,compact:boolean,verdict:string,partial:boolean,warnings:string[],sources:object}}
 */
export function buildSessionBrief({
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

  const branchProbe = run('git', ['-C', cwd, 'rev-parse', '--abbrev-ref', 'HEAD']);
  const currentBranch = branchProbe.ok ? branchProbe.stdout.trim() : '';

  const backlog = collectBacklog(cwd, { full: isFull, backlogLimit: safeBacklogLimit }, warnings);
  const handoffsRaw = collectHandoffs(
    cwd, lane, Boolean(allLanes),
    { currentBranch, full: isFull, staleDays: safeStaleDays },
    warnings
  );
  const { _allScoped, ...handoffs } = handoffsRaw;
  const git = collectGit(cwd, _allScoped, safeLimit, warnings);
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
