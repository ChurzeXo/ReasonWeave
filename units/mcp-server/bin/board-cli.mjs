#!/usr/bin/env node
// board-cli.mjs — `lab board`：跨窗口只读投影的 CLI 等价入口 (ADR-0022 P3)
// 与 MCP `reasonweave_session_brief` 共用 src/core/session-projection.mjs，零双实现。
// BLOCKED 用非零退出码（CLI 通道约定，区别于 MCP 的状态字段）。
import path from 'node:path';
import { readToolkitVersion } from '../../../bin/version.mjs';
import { buildSessionBrief } from '../src/core/session-projection.mjs';

const VERSION = readToolkitVersion();

function arg(name, fallback) {
  const flag = `--${name}`;
  const idx = process.argv.indexOf(flag);
  return idx !== -1 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')
    ? process.argv[idx + 1]
    : fallback;
}

function help() {
  console.log(`用法: lab board [--cwd <dir>] --lane <lane> [--session-id <id>] [--all-lanes] [--limit <n>] [--backlog-limit <n>] [--stale-days <n>] [--full] [--json]

跨窗口冷启动只读投影（与 MCP reasonweave_session_brief 共用实现）：
  聚合 backlog ready + 指定 lane 的 handoff/continuation（含断点摘要与已锁定约束）+ Git 增量。
  任一必需源失败 → verdict=BLOCKED，非零退出码；不写状态、不认领工单。

参数:
  --cwd <dir>          目标仓根目录（默认当前目录）
  --lane <lane>        当前职责 lane（必填，如 impl / audit / arch）
  --session-id <id>    可选，仅作记录，不作过滤键
  --all-lanes          可选，显式 opt-in 跨 lane 只读
  --limit <n>          无 anchor 时最近提交预览条数（默认 5，最大 20）
  --backlog-limit <n>  精简模式下 backlog ready/blocked 最大展示条数（默认 10）
  --stale-days <n>     精简模式下折叠陈旧工单的天数阈值（默认 14）
  --full               按需输出全量 backlog 与全部未关闭工单（关闭默认精简折叠）
  --json               结构化 JSON 输出（默认人类可读摘要）

退出码: 0 = GO；1 = BLOCKED；2 = 参数错误

版本: ${VERSION}
`);
}

const isHelp = process.argv.includes('--help') || process.argv.includes('-h');
if (isHelp) {
  help();
  process.exit(0);
}
if (process.argv.includes('--version') || process.argv.includes('-v')) {
  console.log(VERSION);
  process.exit(0);
}

const lane = arg('lane', '');
if (!lane) {
  console.error('❌ 缺少必填参数 --lane <lane>。');
  process.exit(2);
}

const cwd = path.resolve(arg('cwd', process.cwd()));
const result = await buildSessionBrief({
  cwd,
  lane: lane.toLowerCase(),
  sessionId: arg('session-id', null),
  allLanes: process.argv.includes('--all-lanes'),
  limit: Number(arg('limit', 5)) || 5,
  full: process.argv.includes('--full'),
  backlogLimit: Number(arg('backlog-limit', 10)) || 10,
  staleDays: Number(arg('stale-days', 14)) || 14,
});

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(result, null, 2));
} else {
  const { backlog, handoffs, git } = result.sources;
  console.log(`\n=== 跨窗口断点投影 [${result.verdict}] ===`);
  console.log(`仓: ${cwd}  lane: ${lane}  branch: ${git.branch || '?'}`);
  console.log(`HEAD: ${git.head || '?'}  dirty: ${git.dirty === null ? '?' : git.dirty ? 'YES' : 'no'}`);
  console.log(`\nBacklog: ready ${backlog.ready_count} / blocked ${backlog.blocked_count}${backlog.truncated ? ' (精简摘要，--full 查看全量)' : ''}`);
  for (const e of backlog.ready || []) console.log(`  [ready] #${e.id} ${e.title}`);
  for (const e of backlog.blocked || []) console.log(`  [blocked] #${e.id} ${e.title} (dep_on: ${e.dep_on || '?'})`);
  const foldedNote = [
    handoffs.stale_count ? `折叠陈旧 ${handoffs.stale_count}` : '',
    handoffs.other_branch_count ? `忽略其他分支 ${handoffs.other_branch_count}` : '',
  ].filter(Boolean).join(' / ');
  console.log(`\n工单(${handoffs.count}/${handoffs.total_count ?? handoffs.count}${foldedNote ? ` · ${foldedNote}` : ''}):`);
  for (const t of handoffs.tickets || []) {
    console.log(`  ${t.id} [${t.type}/${t.status}] lane=${t.to_lane}${t.branch ? ` branch=${t.branch}` : ''}`);
    if (t.breakpoint_summary) console.log(`    断点: ${t.breakpoint_summary}`);
    if (t.locked_constraints?.length) console.log(`    已锁定约束: ${t.locked_constraints.join(' | ')}`);
    if (t.anchor_commit) console.log(`    anchor: ${t.anchor_commit}`);
  }
  console.log(`\nGit 增量(${git.commits.length}${git.increment_complete ? ' · 完整' : ' · 有限预览'}):`);
  for (const c of git.commits) console.log(`  ${c.hash.slice(0, 8)} ${c.subject}`);
  if (result.warnings.length) {
    console.log('\n告警:');
    for (const w of result.warnings) console.log(`  ⚠️ ${w}`);
  }
  console.log(`\n裁决: ${result.verdict}${result.partial ? ' (partial)' : ''}`);
}

process.exit(result.verdict === 'BLOCKED' ? 1 : 0);
