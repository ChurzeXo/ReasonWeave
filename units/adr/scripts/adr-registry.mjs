import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ADR_DIR_CANDIDATES = [
  path.join('group', 'architecture', 'adr'),
  path.join('docs', 'adr'),
  'adr',
];

function runGit(gitArgs, cwd, ignoreError = true) {
  try {
    return execFileSync('git', gitArgs, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch (err) {
    if (ignoreError) return null;
    throw err;
  }
}

function normalizePathKey(p) {
  let resolved = path.resolve(p);
  try { resolved = fs.realpathSync(resolved); } catch {}
  resolved = resolved.replace(/\\/g, '/').replace(/\/+$/, '');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function resolveAdrRepoContext(cwd = process.cwd()) {
  const startDir = path.resolve(cwd);
  const topRaw = runGit(['rev-parse', '--show-toplevel'], startDir);
  const repoDir = topRaw ? path.resolve(topRaw) : startDir;
  const commonRaw = runGit(['rev-parse', '--git-common-dir'], repoDir);
  let commonDir = commonRaw ? path.resolve(repoDir, commonRaw) : null;
  if (commonDir) {
    try { commonDir = fs.realpathSync(commonDir); } catch {}
  }

  let adrInfo = null;
  for (const rel of ADR_DIR_CANDIDATES) {
    const full = path.join(repoDir, rel);
    if (fs.existsSync(full) && fs.statSync(full).isDirectory()) {
      adrInfo = { dir: full, rel: rel.replace(/\\/g, '/') };
      break;
    }
  }

  const branch = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], repoDir) || '';
  const ledgerPath = commonDir
    ? path.join(commonDir, 'adr-reservations.json')
    : (adrInfo ? path.join(adrInfo.dir, '.adr-reservations.json') : path.join(repoDir, '.adr-reservations.json'));

  return {
    repoDir,
    commonDir,
    isGitRepo: Boolean(topRaw),
    branch,
    adrInfo,
    ledgerPath,
  };
}

function parseIndexEntries(rawMarkdown) {
  const entries = [];
  const text = String(rawMarkdown || '').replace(/\r\n/g, '\n');
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const cols = trimmed.split('|').slice(1, -1).map((c) => c.trim());
    if (cols.length < 6) continue;
    const idRaw = cols[0];
    if (!/^\d{3,4}$/.test(idRaw)) continue;
    const title = cols[1] || '';
    const status = cols[2] || '';
    const date = cols[3] || '';
    const scope = cols[4] || '';
    const file = (cols[5] || '').replace(/`/g, '').trim();
    // 跳过 adr-init 生成的空白占位行（| 0002 | | | | | |）
    if (!title && !file && !status) continue;
    entries.push({
      id: idRaw.padStart(4, '0'),
      num: Number(idRaw),
      title,
      status,
      date,
      scope,
      file,
    });
  }
  return entries;
}

function listWorktrees(repoDir) {
  const raw = runGit(['worktree', 'list', '--porcelain'], repoDir);
  if (!raw) return [repoDir];
  const paths = [];
  for (const line of raw.replace(/\r\n/g, '\n').split('\n')) {
    if (line.startsWith('worktree ')) {
      const p = line.slice('worktree '.length).trim();
      if (p) paths.push(p);
    }
  }
  return paths.length > 0 ? paths : [repoDir];
}

function readLedgerUnsafe(ledgerPath) {
  if (!fs.existsSync(ledgerPath)) return { reservations: [] };
  try {
    const data = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    const list = Array.isArray(data?.reservations) ? data.reservations : [];
    return { reservations: list };
  } catch {
    return { reservations: [] };
  }
}

function writeLedgerUnsafe(ledgerPath, reservations) {
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
  const tmp = `${ledgerPath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify({ reservations }, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, ledgerPath);
}

function withReservationLock(ledgerPath, fn) {
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
  const lockPath = `${ledgerPath}.lock`;
  const deadline = Date.now() + 3000;
  let fd = null;

  while (true) {
    try {
      fd = fs.openSync(lockPath, 'wx');
      fs.writeFileSync(fd, `${process.pid}\n${new Date().toISOString()}\n`, 'utf8');
      break;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      try {
        const st = fs.statSync(lockPath);
        if (Date.now() - st.mtimeMs > 30000) {
          fs.rmSync(lockPath, { force: true });
          continue;
        }
      } catch {}
      if (Date.now() >= deadline) {
        throw new Error(`获取 ADR 占号锁超时: ${lockPath}`);
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }

  try {
    return fn();
  } finally {
    try { if (fd !== null) fs.closeSync(fd); } catch {}
    try { fs.rmSync(lockPath, { force: true }); } catch {}
  }
}

function filterActiveReservations(reservations, nowMs = Date.now()) {
  return reservations.filter((r) => {
    if (!r || !r.id) return false;
    if (!r.expiresAt) return true;
    const exp = Date.parse(r.expiresAt);
    return !Number.isFinite(exp) || exp > nowMs;
  });
}

function scanAllSightings(ctx, { includeRemotes = false } = {}) {
  const sightings = [];
  const adrRel = ctx.adrInfo.rel;
  const nowMs = Date.now();

  const record = (item) => {
    sightings.push({
      ...item,
      id: String(item.num).padStart(4, '0'),
    });
  };

  // 1. 当前与所有活跃 worktree 物理目录
  const wtPaths = ctx.isGitRepo ? listWorktrees(ctx.repoDir) : [ctx.repoDir];
  const currentKey = normalizePathKey(ctx.repoDir);

  for (const wt of wtPaths) {
    const wtAdrDir = path.join(wt, adrRel);
    if (!fs.existsSync(wtAdrDir)) continue;
    const isCurrent = normalizePathKey(wt) === currentKey;
    const sourceType = isCurrent ? 'current' : 'worktree';
    const files = fs.readdirSync(wtAdrDir).filter((f) => /^\d{3,4}-.*\.md$/i.test(f)).sort();
    for (const f of files) {
      const m = f.match(/^(\d{3,4})-/);
      if (!m) continue;
      record({
        num: Number(m[1]),
        sourceType,
        sourceName: wt,
        isCurrent,
        kind: 'file',
        file: f,
        title: '',
      });
    }
    const idxPath = path.join(wtAdrDir, 'INDEX.md');
    if (fs.existsSync(idxPath)) {
      for (const row of parseIndexEntries(fs.readFileSync(idxPath, 'utf8'))) {
        record({
          num: row.num,
          sourceType,
          sourceName: wt,
          isCurrent,
          kind: 'index',
          file: row.file,
          title: row.title,
        });
      }
    }
  }

  // 2. 所有本地分支（及可选远程分支）只读树扫描
  if (ctx.isGitRepo) {
    const refPatterns = ['refs/heads'];
    if (includeRemotes) refPatterns.push('refs/remotes');
    const refsRaw = runGit(['for-each-ref', '--format=%(refname:short)', ...refPatterns], ctx.repoDir) || '';
    const refs = refsRaw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

    for (const ref of refs) {
      const treeOut = runGit(['ls-tree', '--name-only', ref, `${adrRel}/`], ctx.repoDir);
      if (treeOut) {
        for (const entryPath of treeOut.split(/\r?\n/)) {
          const base = path.basename(entryPath.trim());
          const m = base.match(/^(\d{3,4})-.*\.md$/i);
          if (!m) continue;
          record({
            num: Number(m[1]),
            sourceType: 'branch',
            sourceName: ref,
            isCurrent: ref === ctx.branch,
            kind: 'file',
            file: base,
            title: '',
          });
        }
      }
      const idxRaw = runGit(['show', `${ref}:${adrRel}/INDEX.md`], ctx.repoDir);
      if (idxRaw) {
        for (const row of parseIndexEntries(idxRaw)) {
          record({
            num: row.num,
            sourceType: 'branch',
            sourceName: ref,
            isCurrent: ref === ctx.branch,
            kind: 'index',
            file: row.file,
            title: row.title,
          });
        }
      }
    }
  }

  // 3. 活跃占号账本
  const ledger = readLedgerUnsafe(ctx.ledgerPath);
  const activeReservations = filterActiveReservations(ledger.reservations, nowMs);
  for (const r of activeReservations) {
    record({
      num: Number(r.number || r.id),
      sourceType: 'reservation',
      sourceName: r.worktree || r.branch || 'reservation',
      isCurrent: r.worktree ? normalizePathKey(r.worktree) === currentKey : false,
      kind: 'reservation',
      file: r.suggestedFile || '',
      title: r.title || '',
      reservation: r,
    });
  }

  return { sightings, activeReservations };
}

function slugifyTitle(title, fallbackId) {
  const ascii = String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return ascii || `adr-${fallbackId}`;
}

export function reserveAdr({
  cwd = process.cwd(),
  title = '',
  scope = 'global',
  tier = 'standard',
  ttlHours = 24,
  create = false,
  includeRemotes = false,
  adrHome = null,
} = {}) {
  const ctx = resolveAdrRepoContext(cwd);
  if (!ctx.adrInfo) {
    return {
      ok: false,
      error: 'ADR_DIR_NOT_FOUND',
      message: '未找到 ADR 目录 (group/architecture/adr, docs/adr, adr)，请先运行 adr-init 初始化。',
    };
  }

  return withReservationLock(ctx.ledgerPath, () => {
    const { sightings, activeReservations } = scanAllSightings(ctx, { includeRemotes });
    let maxNum = 0;
    for (const s of sightings) {
      if (Number.isFinite(s.num) && s.num > maxNum) maxNum = s.num;
    }
    const nextNum = maxNum + 1;
    const padded = String(nextNum).padStart(4, '0');
    const cleanTitle = String(title || '').trim() || `ADR ${padded}`;
    const slug = slugifyTitle(cleanTitle, padded);
    const suggestedFile = `${padded}-${slug}.md`;
    const now = new Date();
    const ttlMs = (Number.isFinite(Number(ttlHours)) && Number(ttlHours) > 0 ? Number(ttlHours) : 24) * 3600 * 1000;

    const record = {
      id: padded,
      number: nextNum,
      title: cleanTitle,
      slug,
      scope: scope || 'global',
      suggestedFile,
      branch: ctx.branch || 'HEAD',
      worktree: ctx.repoDir,
      reservedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
    };

    const nextReservations = [...activeReservations, record];
    writeLedgerUnsafe(ctx.ledgerPath, nextReservations);

    let createdPath = null;
    if (create) {
      const localTpl = path.join(ctx.adrInfo.dir, 'templates', 'adr-template.md');
      const unitTpl = adrHome ? path.join(adrHome, 'templates', `adr-${tier}.md`) : null;
      const tplPath = fs.existsSync(localTpl) ? localTpl : (unitTpl && fs.existsSync(unitTpl) ? unitTpl : null);
      let body = '';
      if (tplPath) {
        body = fs.readFileSync(tplPath, 'utf8').replace(/\r\n/g, '\n')
          .replace(/^# ADR-NNNN: <决策标题>/m, `# ADR-${padded}: ${cleanTitle}`)
          .replace(/^# ADR-XXX: <标题>/m, `# ADR-${padded}: ${cleanTitle}`)
          .replace(/YYYY-MM-DD/g, now.toISOString().slice(0, 10));
      } else {
        body = `# ADR-${padded}: ${cleanTitle}\n\n**Status:** Proposed\n**Date:** ${now.toISOString().slice(0, 10)}\n\n## Context\n\n`;
      }
      createdPath = path.join(ctx.adrInfo.dir, suggestedFile);
      if (!fs.existsSync(createdPath)) {
        fs.writeFileSync(createdPath, body, 'utf8');
      }
    }

    const indexRow = `| ${padded} | ${cleanTitle} | Proposed | ${now.toISOString().slice(0, 10)} | ${scope || 'global'} | \`${suggestedFile}\` |`;

    return {
      ok: true,
      repoDir: ctx.repoDir,
      adrDir: ctx.adrInfo.rel,
      id: padded,
      number: nextNum,
      suggestedFile,
      suggestedPath: `${ctx.adrInfo.rel}/${suggestedFile}`,
      createdPath,
      indexRow,
      reservation: record,
      scannedSources: sightings.length,
    };
  });
}

export function checkAdrCollisions({
  cwd = process.cwd(),
  staged = false,
  includeRemotes = false,
} = {}) {
  const ctx = resolveAdrRepoContext(cwd);
  if (!ctx.adrInfo) {
    return {
      ok: true,
      repoDir: ctx.repoDir,
      adrDir: null,
      collisions: [],
      warnings: ['未找到 ADR 目录，跳过校验'],
    };
  }

  const adrRel = ctx.adrInfo.rel;
  const { sightings } = scanAllSightings(ctx, { includeRemotes });
  const collisions = [];
  const warnings = [];

  // 1. 本工作区文件名重复 ID 检查
  const currentFiles = fs.readdirSync(ctx.adrInfo.dir)
    .filter((f) => /^\d{3,4}-.*\.md$/i.test(f))
    .sort();
  const localFileById = new Map();
  for (const f of currentFiles) {
    const id = f.match(/^(\d{3,4})-/)[1].padStart(4, '0');
    if (!localFileById.has(id)) localFileById.set(id, []);
    localFileById.get(id).push(f);
  }
  for (const [id, files] of localFileById.entries()) {
    if (files.length > 1) {
      collisions.push({
        type: 'duplicate_local_id',
        id,
        message: `当前目录存在多个 ADR-${id} 文件: ${files.join(', ')}`,
        files,
      });
    }
  }

  // 2. INDEX.md 完整性与重复编号检查
  const indexPath = path.join(ctx.adrInfo.dir, 'INDEX.md');
  if (fs.existsSync(indexPath)) {
    const rows = parseIndexEntries(fs.readFileSync(indexPath, 'utf8'));
    const idxSeen = new Map();
    for (const r of rows) {
      if (idxSeen.has(r.id)) {
        collisions.push({
          type: 'duplicate_index_id',
          id: r.id,
          message: `INDEX.md 中存在重复的 ADR-${r.id} 条目`,
        });
      }
      idxSeen.set(r.id, r);
      if (r.file && !fs.existsSync(path.join(ctx.adrInfo.dir, r.file))) {
        collisions.push({
          type: 'missing_index_target',
          id: r.id,
          message: `INDEX.md 指向不存在的文件: ${r.file}`,
          file: r.file,
        });
      }
    }
  }

  // 3. 若传 --staged，限定检查暂存区涉及的 ADR ID；否则检查本工作区所有 ADR ID
  let targetIds = new Set(localFileById.keys());
  if (staged && ctx.isGitRepo) {
    const stagedOut = runGit(['diff', '--cached', '--name-only'], ctx.repoDir) || '';
    const stagedIds = new Set();
    for (const p of stagedOut.split(/\r?\n/)) {
      const norm = p.trim().replace(/\\/g, '/');
      if (!norm.startsWith(`${adrRel}/`)) continue;
      const base = path.basename(norm);
      const m = base.match(/^(\d{3,4})-/);
      if (m) stagedIds.add(m[1].padStart(4, '0'));
    }
    targetIds = stagedIds;
  }

  const currentKey = normalizePathKey(ctx.repoDir);
  for (const id of [...targetIds].sort()) {
    const localFiles = localFileById.get(id) || [];
    const localPrimary = localFiles[0] || '';
    const peers = sightings.filter((s) => s.id === id && !s.isCurrent);

    for (const p of peers) {
      if (p.sourceType === 'reservation') {
        const res = p.reservation;
        const sameBranch = res?.branch && ctx.branch && res.branch === ctx.branch;
        const sameWt = res?.worktree && normalizePathKey(res.worktree) === currentKey;
        if (!sameBranch && !sameWt && res?.suggestedFile && localPrimary && res.suggestedFile !== localPrimary) {
          collisions.push({
            type: 'reservation_conflict',
            id,
            localFile: localPrimary,
            remoteSource: `${p.sourceType}:${p.sourceName}`,
            remoteFile: res.suggestedFile,
            message: `ADR-${id} (${localPrimary}) 与活跃占号 (${res.branch} @ ${res.worktree}: ${res.suggestedFile}) 撞号`,
          });
        }
        continue;
      }

      if (p.file && localPrimary && p.file !== localPrimary) {
        collisions.push({
          type: p.sourceType === 'worktree' ? 'cross_worktree_collision' : 'cross_branch_collision',
          id,
          localFile: localPrimary,
          remoteSource: `${p.sourceType}:${p.sourceName}`,
          remoteFile: p.file,
          message: `ADR-${id} (${localPrimary}) 与 ${p.sourceType} [${p.sourceName}] 中的 ${p.file} 撞号`,
        });
      }
    }
  }

  const deduped = [];
  const seenKeys = new Set();
  for (const c of collisions) {
    const key = `${c.type}|${c.id}|${c.remoteSource || ''}|${c.remoteFile || ''}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    deduped.push(c);
  }

  return {
    ok: deduped.length === 0,
    repoDir: ctx.repoDir,
    adrDir: adrRel,
    branch: ctx.branch,
    collisions: deduped,
    warnings,
    checkedIds: targetIds.size,
  };
}

export function manageReservations({
  cwd = process.cwd(),
  releaseId = null,
  prune = false,
} = {}) {
  const ctx = resolveAdrRepoContext(cwd);
  return withReservationLock(ctx.ledgerPath, () => {
    const ledger = readLedgerUnsafe(ctx.ledgerPath);
    const nowMs = Date.now();
    let list = ledger.reservations;
    let removed = 0;

    if (releaseId) {
      const normId = String(releaseId).replace(/^ADR-/i, '').padStart(4, '0');
      const before = list.length;
      list = list.filter((r) => String(r.id).padStart(4, '0') !== normId);
      removed = before - list.length;
      writeLedgerUnsafe(ctx.ledgerPath, list);
    } else if (prune) {
      const active = filterActiveReservations(list, nowMs);
      const existingIds = new Set();
      if (ctx.adrInfo) {
        for (const f of fs.readdirSync(ctx.adrInfo.dir)) {
          const m = f.match(/^(\d{3,4})-/);
          if (m) existingIds.add(m[1].padStart(4, '0'));
        }
      }
      const kept = active.filter((r) => !existingIds.has(String(r.id).padStart(4, '0')));
      removed = list.length - kept.length;
      list = kept;
      writeLedgerUnsafe(ctx.ledgerPath, list);
    } else {
      list = filterActiveReservations(list, nowMs);
    }

    return {
      ok: true,
      ledgerPath: ctx.ledgerPath,
      removed,
      reservations: list,
    };
  });
}
