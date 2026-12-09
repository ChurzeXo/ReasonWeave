#!/usr/bin/env node
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readToolkitVersion } from '../../bin/version.mjs';
import { hasHelpFlag, hasVersionFlag, parseCliArgs } from '../../bin/cli-args.mjs';

const THIS_FILE = fileURLToPath(import.meta.url);
const UNIT_ROOT = path.dirname(THIS_FILE);
const BACKLOG_VERSION = readToolkitVersion(UNIT_ROOT);

const VALID_TYPES = new Set(['keep', 'decide', 'future']);
const VALID_PRIORITIES = new Set(['low', 'medium', 'high']);

function showHelp() {
  console.log(`
lab-backlog CLI — 待办捕获与活决策管理 (units/backlog v${BACKLOG_VERSION})

用法:
  lab backlog list [--dir <repo>] [--json] [--all] 列出活跃条目（--all 含已关闭）
  lab backlog ready [--dir <repo>] [--json]       只输出未关闭且无未完成前置依赖的可开工列表
  lab backlog status [--dir <repo>] [--json]      输出 open/closed 统计与汇报摘要
  lab backlog show <id> [--dir <repo>]            查看指定条目正文
  lab backlog close <id> [--dir <repo>] [--json]  将指定条目状态标记为 closed
  lab backlog add "<title>" [选项]                新增一条 backlog 文件

add 选项:
  --type <keep|decide|future>    类型 (默认: future)
  --priority <low|medium|high>   优先级 (默认: medium)
  --owner <name>                 负责/拍板方 (默认: 待拍板)
  --dep-on <target|none>         依赖方 (默认: none)
  --body "<line1|line2|line3>"   正文要点（可用 | 分隔多行）
  --dir <repo>                   目标仓库根目录 (默认: 当前目录)
  --all                          仅 list 有效：包含已关闭（归档）条目
  --json                         以 JSON 格式输出
  -v, --version                  显示版本号
  -h, --help                     显示帮助信息
`);
}

function slugify(title) {
  const ascii = String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return ascii || 'item';
}

function parseEntryRaw(fileName, rawText) {
  const raw = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const entry = {
    file: fileName,
    path: `docs/backlogs/${fileName}`,
    id: null,
    title: '',
    type: 'future',
    priority: 'medium',
    status: 'open',
    owner: '待拍板',
    dep_on: 'none',
    handoff_ref: '',
    created: '',
    updated: '',
  };

  const fmMatch = raw.match(/^---\n([\s\S]*?)\n---/);
  if (fmMatch) {
    for (const line of fmMatch[1].split('\n')) {
      const idx = line.indexOf(':');
      if (idx === -1) continue;
      const k = line.slice(0, idx).trim();
      let v = line.slice(idx + 1).replace(/\s+#.*$/, '').trim();
      if ((v.startsWith("'") && v.endsWith("'")) || (v.startsWith('"') && v.endsWith('"'))) {
        v = v.slice(1, -1);
      }
      if (k === 'id') {
        const n = Number(v);
        entry.id = Number.isFinite(n) && v !== '' ? n : v;
      } else if (k in entry) {
        entry[k] = v;
      }
    }
  } else {
    const titleMatch = raw.match(/^#\s+(.+)$/m);
    if (titleMatch) entry.title = titleMatch[1].trim();
  }

  if (entry.id === null) {
    const numMatch = fileName.match(/^(\d+)-/);
    entry.id = numMatch ? Number(numMatch[1]) : fileName;
  }

  return entry;
}

function parseEntry(filePath) {
  return parseEntryRaw(path.basename(filePath), fs.readFileSync(filePath, 'utf8'));
}

const CLOSED_STATUSES = new Set([
  'closed', 'done', 'resolved', 'completed', 'wontfix', 'archived',
  'cancelled', 'canceled', '已关闭', '已完成', '已废弃', '已取消', '已归档',
]);

function isClosedStatus(status) {
  return CLOSED_STATUSES.has(String(status || '').trim().toLowerCase());
}

function parseDepIds(depOn) {
  const raw = String(depOn || '').trim();
  if (!raw || /^(none|无|-|null|nil)$/i.test(raw)) return [];
  const cleaned = raw.replace(/^\[|\]$/g, '');
  const tokens = cleaned.split(/[,，\s]+/).map(s => s.trim()).filter(Boolean);
  const ids = [];
  for (const tok of tokens) {
    if (/^(none|无|-)$/i.test(tok)) continue;
    const numMatch = tok.match(/^(?:B-)?(\d+)(?:-.*)?$/i);
    ids.push(numMatch ? numMatch[1] : tok);
  }
  return ids;
}

function isBacklogEntryFile(fileName, numericOnly) {
  if (!fileName.endsWith('.md')) return false;
  const upper = fileName.toUpperCase();
  if (upper === 'IRONRULES.MD' || upper === 'README.MD' || upper === 'TEMPLATE.MD') return false;
  if (numericOnly && !/^\d+/.test(fileName)) return false;
  return true;
}

function sortEntries(entries) {
  entries.sort((a, b) => {
    const na = Number(a.id);
    const nb = Number(b.id);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    return String(a.id).localeCompare(String(b.id));
  });
  return entries;
}

function readEntries(repoDir, { numericOnly = false } = {}) {
  const backlogsDir = path.join(repoDir, 'docs', 'backlogs');
  if (!fs.existsSync(backlogsDir)) {
    return { backlogsDir, exists: false, entries: [] };
  }
  const files = fs.readdirSync(backlogsDir)
    .filter(f => isBacklogEntryFile(f, numericOnly))
    .sort();
  const entries = sortEntries(files.map(f => parseEntry(path.join(backlogsDir, f))));
  return { backlogsDir, exists: true, entries };
}

function resolveReadyFromEntries(exists, entries) {
  const byId = new Map(entries.map(e => [String(e.id), e]));
  const ready = [];
  const blocked = [];

  for (const e of entries) {
    if (isClosedStatus(e.status)) continue;
    const deps = parseDepIds(e.dep_on);
    const unresolved = [];
    for (const depId of deps) {
      const target = byId.get(String(depId));
      if (target) {
        if (!isClosedStatus(target.status)) {
          unresolved.push({ id: depId, status: target.status, title: target.title });
        }
      } else if (/^\d+$/.test(depId)) {
        unresolved.push({ id: depId, status: 'missing', title: '' });
      }
    }
    if (unresolved.length === 0) {
      ready.push(e);
    } else {
      blocked.push({ ...e, blocked_by: unresolved });
    }
  }

  return {
    version: BACKLOG_VERSION,
    exists,
    ready_count: ready.length,
    blocked_count: blocked.length,
    ready,
    blocked,
  };
}

/**
 * 异步非阻塞计算 backlog ready/blocked（与 `lab backlog ready --json` 同源，供 session-projection 零子进程复用）
 */
export async function collectBacklogReady(repoDir) {
  const backlogsDir = path.join(repoDir, 'docs', 'backlogs');
  let names;
  try {
    names = await fsp.readdir(backlogsDir);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return resolveReadyFromEntries(false, []);
    }
    throw err;
  }
  const files = names.filter(f => isBacklogEntryFile(f, true)).sort();
  const entries = sortEntries(await Promise.all(
    files.map(async (f) => parseEntryRaw(f, await fsp.readFile(path.join(backlogsDir, f), 'utf8')))
  ));
  return resolveReadyFromEntries(true, entries);
}

function nextNumericId(entries, backlogsDir) {
  let maxId = 0;
  for (const e of entries) {
    const n = Number(e.id);
    if (Number.isFinite(n) && n > maxId) maxId = n;
  }
  if (fs.existsSync(backlogsDir)) {
    for (const f of fs.readdirSync(backlogsDir)) {
      const m = f.match(/^(\d+)-/);
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n > maxId) maxId = n;
      }
    }
  }
  return maxId + 1;
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0] || 'help';

  if (cmd === '--version' || cmd === '-v' || cmd === 'version' || hasVersionFlag(args)) {
    console.log(`lab-backlog CLI · v${BACKLOG_VERSION} (units/backlog)`);
    process.exit(0);
  }
  if (cmd === '--help' || cmd === '-h' || cmd === 'help' || hasHelpFlag(args)) {
    showHelp();
    process.exit(0);
  }

  const subArgs = args.slice(1);
  const parsed = parseCliArgs(subArgs, {
    booleanFlags: ['--json', '--all'],
    valueFlags: ['--dir', '--type', '--priority', '--owner', '--dep-on', '--body'],
    allowNegativeValueFlags: ['--body'],
  });
  if (!parsed.ok) {
    console.error(`❌ ${parsed.message}`);
    process.exit(2);
  }

  const isJson = parsed.flags.has('--json');
  const dirArg = parsed.values['--dir'];
  const repoDir = path.resolve(dirArg || process.cwd());

  if (cmd === 'list') {
    const { exists, entries } = readEntries(repoDir);
    const showAll = parsed.flags.has('--all');
    const closed = entries.filter(e => isClosedStatus(e.status));
    const active = entries.filter(e => !isClosedStatus(e.status));
    const shown = showAll ? entries : active;
    if (isJson) {
      console.log(JSON.stringify({
        version: BACKLOG_VERSION,
        exists,
        count: shown.length,
        active_count: active.length,
        closed_count: closed.length,
        show_all: showAll,
        entries: shown,
      }, null, 2));
      return;
    }
    if (!exists || shown.length === 0) {
      console.log(showAll ? '📭 docs/backlogs/ 暂无条目。' : '📭 docs/backlogs/ 暂无活跃待办条目。');
      return;
    }
    console.log(`\n📋 Backlog 列表 (${shown.length} 项，活跃 ${active.length} / 已关闭 ${closed.length}):`);
    for (const e of shown) {
      const suffix = isClosedStatus(e.status) ? ` [${e.status}]` : '';
      console.log(`  [${e.id}] (${e.type}/${e.priority}) ${e.title} — owner: ${e.owner} (${e.file})${suffix}`);
    }
    console.log();
    return;
  }

  if (cmd === 'ready') {
    const result = await collectBacklogReady(repoDir);
    if (isJson) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    if (!result.exists || (result.ready_count === 0 && result.blocked_count === 0)) {
      console.log('📭 docs/backlogs/ 暂无待办条目。');
      return;
    }
    if (result.ready_count === 0) {
      console.log(`⏳ 当前无就绪可开工条目（${result.blocked_count} 项被前置依赖阻塞或已全部关闭）。`);
      return;
    }
    console.log(`\n🟢 就绪可开工 Backlog (${result.ready_count} 项，另有 ${result.blocked_count} 项阻塞):`);
    for (const e of result.ready) {
      console.log(`  [${e.id}] (${e.type}/${e.priority}) ${e.title} — owner: ${e.owner} (${e.file})`);
    }
    console.log();
    return;
  }

  if (cmd === 'close') {
    const targetId = parsed.positionals[0];
    if (!targetId) {
      console.error('❌ 用法: lab backlog close <id> [--dir <repo>] [--json]');
      process.exit(1);
    }
    const { backlogsDir, entries } = readEntries(repoDir);
    const found = entries.find(e => String(e.id) === String(targetId) || e.file.startsWith(`${targetId}-`));
    if (!found) {
      console.error(`❌ 未找到 backlog 条目: ${targetId}`);
      process.exit(1);
    }
    const full = path.join(backlogsDir, found.file);
    const raw = fs.readFileSync(full, 'utf8');
    const eol = raw.includes('\r\n') ? '\r\n' : '\n';
    const today = new Date().toISOString().slice(0, 10);
    let updated = raw.replace(/\r\n/g, '\n');
    if (/^status:\s*.*$/m.test(updated)) {
      updated = updated.replace(/^status:\s*.*$/m, 'status: closed');
    } else if (/^---\n/.test(updated)) {
      updated = updated.replace(/^---\n/, '---\nstatus: closed\n');
    }
    if (/^updated:\s*.*$/m.test(updated)) {
      updated = updated.replace(/^updated:\s*.*$/m, `updated: ${today}`);
    }
    fs.writeFileSync(full, updated.replace(/\n/g, eol), 'utf8');
    if (isJson) {
      console.log(JSON.stringify({ version: BACKLOG_VERSION, closed: true, id: found.id, file: found.file, path: found.path }, null, 2));
      return;
    }
    console.log(`✅ 已关闭 backlog [${found.id}]: ${found.title} (${found.path})`);
    return;
  }

  if (cmd === 'status') {
    const { exists, entries } = readEntries(repoDir);
    const active = entries.filter(e => !isClosedStatus(e.status));
    const closed = entries.filter(e => isClosedStatus(e.status));
    const byType = { keep: 0, decide: 0, future: 0 };
    for (const e of active) {
      if (e.type in byType) byType[e.type]++;
    }
    if (isJson) {
      console.log(JSON.stringify({
        version: BACKLOG_VERSION,
        exists,
        open_count: active.length,
        closed_count: closed.length,
        total_count: entries.length,
        by_type: byType,
        titles: active.map(e => e.title),
      }, null, 2));
      return;
    }
    if (!exists || active.length === 0) {
      console.log('backlog +0（暂无待拍板条目）');
      return;
    }
    console.log(`backlog +${active.length}（待你拍板：${active.map(e => e.title).join('；')}）`);
    return;
  }

  if (cmd === 'show') {
    const targetId = parsed.positionals[0];
    if (!targetId) {
      console.error('❌ 用法: lab backlog show <id> [--dir <repo>]');
      process.exit(1);
    }
    const { backlogsDir, entries } = readEntries(repoDir);
    const found = entries.find(e => String(e.id) === String(targetId) || e.file.startsWith(`${targetId}-`));
    if (!found) {
      console.error(`❌ 未找到 backlog 条目: ${targetId}`);
      process.exit(1);
    }
    const full = path.join(backlogsDir, found.file);
    console.log(fs.readFileSync(full, 'utf8'));
    return;
  }

  if (cmd === 'add') {
    const title = parsed.positionals[0];
    if (!title) {
      console.error('❌ 用法: lab backlog add "<title>" [--type keep|decide|future] [--priority low|medium|high]');
      process.exit(1);
    }
    const type = parsed.values['--type'] || 'future';
    const priority = parsed.values['--priority'] || 'medium';
    const owner = parsed.values['--owner'] || '待拍板';
    const depOn = parsed.values['--dep-on'] || 'none';
    const bodyRaw = parsed.values['--body'] || '待补充具体动作与重开条件';

    if (!VALID_TYPES.has(type)) {
      console.error(`❌ 无效 type: ${type}（须为 keep | decide | future）`);
      process.exit(1);
    }
    if (!VALID_PRIORITIES.has(priority)) {
      console.error(`❌ 无效 priority: ${priority}（须为 low | medium | high）`);
      process.exit(1);
    }

    const { backlogsDir, entries } = readEntries(repoDir);
    fs.mkdirSync(backlogsDir, { recursive: true });
    const id = nextNumericId(entries, backlogsDir);
    const fileName = `${id}-${slugify(title)}.md`;
    const filePath = path.join(backlogsDir, fileName);
    const today = new Date().toISOString().slice(0, 10);

    const bodyLines = bodyRaw.split('|').map(s => s.trim()).filter(Boolean).slice(0, 5)
      .map(s => (s.startsWith('- ') ? s : `- ${s}`));

    const content = `---
id: ${id}
title: ${title}
type: ${type}
priority: ${priority}
status: open
owner: ${owner}
dep_on: ${depOn}
handoff_ref: ''
created: ${today}
updated: ${today}
---

${bodyLines.join('\n')}
`;

    fs.writeFileSync(filePath, content, 'utf8');
    if (isJson) {
      console.log(JSON.stringify({ version: BACKLOG_VERSION, created: true, id, file: fileName, path: `docs/backlogs/${fileName}` }, null, 2));
    } else {
      console.log(`✅ 已创建 backlog #${id}: docs/backlogs/${fileName}`);
    }
    return;
  }

  console.error(`❌ 未知子命令: ${cmd}`);
  showHelp();
  process.exit(1);
}

function isDirectCliRun() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(THIS_FILE);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(THIS_FILE);
  }
}

if (isDirectCliRun()) {
  main();
}
