import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ADR_DIR_CANDIDATES = [
  path.join('group', 'architecture', 'adr'),
  path.join('docs', 'adr'),
  'adr',
];

const STOP_WORDS = new Set([
  'src', 'lib', 'bin', 'tests', 'test', 'docs', 'scripts', 'templates',
  'index', 'mjs', 'js', 'ts', 'py', 'md', 'json', 'yml', 'yaml', 'sh',
]);

function resolveAdrDir(repoDir) {
  for (const rel of ADR_DIR_CANDIDATES) {
    const full = path.join(repoDir, rel);
    if (fs.existsSync(full) && fs.statSync(full).isDirectory()) {
      return { dir: full, rel: rel.replace(/\\/g, '/') };
    }
  }
  return null;
}

function getChangedPaths(repoDir) {
  const seen = new Set();
  const addLines = (out) => {
    for (const line of String(out || '').split(/\r?\n/)) {
      const trimmed = line.trim().replace(/\\/g, '/');
      if (trimmed) seen.add(trimmed);
    }
  };
  try {
    addLines(execFileSync('git', ['diff', '--name-only'], { cwd: repoDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    addLines(execFileSync('git', ['diff', '--cached', '--name-only'], { cwd: repoDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch {
    // not a git repo or git unavailable
  }
  return [...seen];
}

function parseIndexTable(indexPath) {
  const map = new Map();
  if (!fs.existsSync(indexPath)) return map;
  const raw = fs.readFileSync(indexPath, 'utf8').replace(/\r\n/g, '\n');
  for (const line of raw.split('\n')) {
    if (!line.trim().startsWith('|')) continue;
    const cols = line.split('|').slice(1, -1).map(c => c.trim());
    if (cols.length < 6) continue;
    const id = cols[0];
    if (!/^\d{3,4}$/.test(id)) continue;
    const fileCol = cols[5].replace(/`/g, '').trim();
    map.set(id, {
      id,
      title: cols[1],
      status: cols[2],
      date: cols[3],
      scope: cols[4],
      file: fileCol,
    });
  }
  return map;
}

function extractInvariants(markdown) {
  const text = String(markdown || '').replace(/\r\n/g, '\n');
  const invariants = [];
  const seen = new Set();

  const pushInv = (label, summary) => {
    const clean = summary.replace(/\s+/g, ' ').trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    invariants.push(label ? `${label}: ${clean}` : clean);
  };

  // 1. Explicit H-1..H-n tags anywhere in document
  for (const line of text.split('\n')) {
    const m = line.match(/(?:^|\s)[-*`]*(H-\d+)[*`]*\s*[:：\-—]\s*(.+)$/);
    if (m) {
      pushInv(m[1], m[2].slice(0, 160));
    }
  }

  // 2. Section-based invariants (## ... Invariants / 不可变量)
  const secMatch = text.match(/^##\s+[^\n]*(?:Invariants|不可变量)[^\n]*\n([\s\S]*)/m);
  if (secMatch) {
    const rest = secMatch[1];
    const nextHeading = rest.search(/^##\s/m);
    const secBody = nextHeading === -1 ? rest : rest.slice(0, nextHeading);
    let idx = 1;
    for (const line of secBody.split('\n')) {
      const trimmed = line.trim();
      const itemMatch = trimmed.match(/^(?:\d+\.|[-*])\s+(.+)$/);
      if (itemMatch) {
        const body = itemMatch[1];
        const hMatch = body.match(/^(?:[*`]*(H-\d+)[*`]*\s*[:：\-—]\s*)(.+)$/);
        if (hMatch) {
          pushInv(hMatch[1], hMatch[2].slice(0, 160));
        } else {
          pushInv(`H-${idx}`, body.slice(0, 160));
          idx++;
        }
      }
    }
  }

  return invariants.slice(0, 8);
}

function tokenizePaths(paths) {
  const tokens = new Set();
  const dirPrefixes = new Set();
  for (const raw of paths) {
    const norm = String(raw || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
    if (!norm) continue;
    dirPrefixes.add(norm);
    const parts = norm.split('/').filter(Boolean);
    if (parts.length >= 2) {
      dirPrefixes.add(parts.slice(0, 2).join('/'));
    }
    for (const part of parts) {
      const stem = part.replace(/\.[^.]+$/, '');
      if (stem.length >= 2 && !STOP_WORDS.has(stem.toLowerCase())) {
        tokens.add(stem.toLowerCase());
      }
      for (const sub of stem.split(/[-_.]/)) {
        if (sub.length >= 3 && !STOP_WORDS.has(sub.toLowerCase())) {
          tokens.add(sub.toLowerCase());
        }
      }
    }
  }
  return { tokens: [...tokens], dirPrefixes: [...dirPrefixes] };
}

export function matchAdrs({ cwd = process.cwd(), paths = [], includeAccepted = false, limit = 5 } = {}) {
  const repoDir = path.resolve(cwd);
  const adrInfo = resolveAdrDir(repoDir);
  if (!adrInfo) {
    return {
      ok: true,
      repo_dir: repoDir,
      adr_dir: null,
      paths: [],
      matched: [],
      note: '未找到 ADR 目录 (group/architecture/adr, docs/adr, adr)',
    };
  }

  const targetPaths = (Array.isArray(paths) && paths.length > 0)
    ? paths.map(p => String(p).replace(/\\/g, '/'))
    : getChangedPaths(repoDir);

  if (targetPaths.length === 0) {
    return {
      ok: true,
      repo_dir: repoDir,
      adr_dir: adrInfo.rel,
      paths: [],
      matched: [],
      note: '未检测到改动文件 (git diff --name-only 为空)，请显式传入路径参数',
    };
  }

  const indexMap = parseIndexTable(path.join(adrInfo.dir, 'INDEX.md'));
  const files = fs.readdirSync(adrInfo.dir)
    .filter(f => /^\d{3,4}-.*\.md$/i.test(f))
    .sort();

  const { tokens, dirPrefixes } = tokenizePaths(targetPaths);
  const results = [];

  for (const file of files) {
    const id = file.match(/^(\d{3,4})-/)[1];
    const fullPath = path.join(adrInfo.dir, file);
    const content = fs.readFileSync(fullPath, 'utf8').replace(/\r\n/g, '\n');
    const idxMeta = indexMap.get(id);

    const statusMatch = content.match(/\*\*状态[^*]*\*\*\s*[：:]\s*([^\n]+)/);
    const status = idxMeta?.status || (statusMatch ? statusMatch[1].trim() : 'Unknown');
    const isFrozen = /frozen/i.test(status);
    const isAccepted = /accepted/i.test(status);

    if (!isFrozen && !(includeAccepted && isAccepted)) {
      continue;
    }

    const titleMatch = content.match(/^#\s+ADR-\d+\s*[:：]\s*(.+)$/m);
    const title = idxMeta?.title || (titleMatch ? titleMatch[1].trim() : file);
    const scope = idxMeta?.scope || '';
    const scopeLower = scope.toLowerCase();
    const bodyLower = content.toLowerCase();

    let score = 0;
    const reasons = [];

    // Exact path or directory prefix mention in ADR body
    for (const prefix of dirPrefixes) {
      if (bodyLower.includes(prefix.toLowerCase())) {
        score += 15;
        reasons.push(`path:${prefix}`);
      }
    }

    // Scope column match
    for (const tok of tokens) {
      if (scopeLower.includes(tok)) {
        score += 10;
        reasons.push(`scope:${tok}`);
      } else if (bodyLower.includes(tok)) {
        score += 4;
        reasons.push(`keyword:${tok}`);
      }
    }

    if (score === 0) continue;

    const invariants = extractInvariants(content);
    results.push({
      id,
      title,
      status,
      scope,
      file: `${adrInfo.rel}/${file}`,
      score,
      reasons: [...new Set(reasons)].slice(0, 6),
      invariants,
    });
  }

  results.sort((a, b) => b.score - a.score || Number(b.id) - Number(a.id));

  return {
    ok: true,
    repo_dir: repoDir,
    adr_dir: adrInfo.rel,
    paths: targetPaths,
    matched: results.slice(0, limit),
  };
}
