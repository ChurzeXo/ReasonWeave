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

/**
 * 解析 ADR 文件名（兼容 NNN-*.md、NNNN-*.md、ADR-NNN-*.md 与 ADR-NNNN-*.md），
 * 并归一化为纯数字编号与 4 位零填充 ID。
 */
export function parseAdrFilename(filename) {
  const base = path.basename(String(filename || '').trim());
  const m = base.match(/^(?:ADR-)?(\d{3,4})-.*\.md$/i);
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num)) return null;
  return {
    file: base,
    num,
    id: String(num).padStart(4, '0'),
  };
}

function normalizeIndexFileRef(raw) {
  let s = String(raw || '').replace(/`/g, '').trim();
  if (!s) return '';
  const linkMatch = s.match(/^\[([^\]]*)\]\(([^)]+)\)$/);
  if (linkMatch) {
    s = linkMatch[2].trim();
  }
  s = s.split(/\s+/)[0].replace(/^<|>$/g, '').split('#')[0];
  return s.replace(/^\.\//, '');
}

function extractIndexIdAndLink(col0) {
  const raw = String(col0 || '').trim().replace(/^[*_`]+|[*_`]+$/g, '').trim();
  if (!raw) return null;
  const linkMatch = raw.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
  const label = (linkMatch ? linkMatch[1] : raw).trim().replace(/^[*_`]+|[*_`]+$/g, '').trim();
  const linkTarget = linkMatch ? linkMatch[2].trim() : '';
  const idMatch = label.match(/^(?:ADR-)?(\d{3,4})(?:$|[:：\s])/i);
  if (!idMatch) return null;
  const num = Number(idMatch[1]);
  if (!Number.isFinite(num)) return null;
  return {
    id: String(num).padStart(4, '0'),
    num,
    linkFile: normalizeIndexFileRef(linkTarget),
  };
}

export function parseIndexEntries(rawMarkdown) {
  const entries = [];
  const text = String(rawMarkdown || '').replace(/\r\n/g, '\n');
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const cols = trimmed.split('|').slice(1, -1).map((c) => c.trim());
    if (cols.length < 3) continue;
    const parsedId = extractIndexIdAndLink(cols[0]);
    if (!parsedId) continue;
    const title = cols[1] || '';
    const status = cols[2] || '';
    const date = cols.length >= 4 ? (cols[3] || '') : '';
    const scope = cols.length >= 5 ? (cols[4] || '') : '';
    const explicitFile = cols.length >= 6 ? normalizeIndexFileRef(cols[5]) : '';
    const file = explicitFile || parsedId.linkFile;
    // 跳过 adr-init 生成的空白占位行（| 0002 | | | | | | 或 | ADR-002 | | |）
    if (!title && !file && !status) continue;
    entries.push({
      id: parsedId.id,
      num: parsedId.num,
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
  const seenKeys = new Set();
  const seenSourceIds = new Set();
  const adrRel = ctx.adrInfo.rel;
  const nowMs = Date.now();

  const record = (item) => {
    const num = Number(item.num);
    if (!Number.isFinite(num)) return;
    const id = String(num).padStart(4, '0');
    const file = item.file || '';
    const sourceIdKey = `${item.sourceType}|${item.sourceName}|${id}`;
    if (item.kind === 'index' && !file && seenSourceIds.has(sourceIdKey)) {
      return;
    }
    const dedupKey = `${sourceIdKey}|${file}`;
    if (seenKeys.has(dedupKey)) return;
    seenKeys.add(dedupKey);
    seenSourceIds.add(sourceIdKey);
    sightings.push({
      ...item,
      num,
      id,
      file,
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
    const parsedFiles = fs.readdirSync(wtAdrDir)
      .map((f) => parseAdrFilename(f))
      .filter(Boolean)
      .sort((a, b) => a.num - b.num || a.file.localeCompare(b.file));
    for (const pf of parsedFiles) {
      record({
        num: pf.num,
        sourceType,
        sourceName: wt,
        isCurrent,
        kind: 'file',
        file: pf.file,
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
        const parsedBranchFiles = treeOut.split(/\r?\n/)
          .map((entryPath) => parseAdrFilename(entryPath))
          .filter(Boolean)
          .sort((a, b) => a.num - b.num || a.file.localeCompare(b.file));
        for (const pf of parsedBranchFiles) {
          record({
            num: pf.num,
            sourceType: 'branch',
            sourceName: ref,
            isCurrent: ref === ctx.branch,
            kind: 'file',
            file: pf.file,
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

  sightings.sort(
    (a, b) => a.num - b.num
      || a.sourceType.localeCompare(b.sourceType)
      || a.sourceName.localeCompare(b.sourceName)
      || a.file.localeCompare(b.file)
  );

  return { sightings, activeReservations };
}

function detectAdrStyle(adrDir) {
  let adrPrefixedCount = 0;
  let bareCount = 0;
  let threeDigitCount = 0;
  let fourDigitCount = 0;

  if (adrDir && fs.existsSync(adrDir)) {
    for (const f of fs.readdirSync(adrDir)) {
      const m = f.match(/^(ADR-)?(\d{3,4})-.*\.md$/i);
      if (!m) continue;
      if (m[1]) adrPrefixedCount++;
      else bareCount++;
      if (m[2].length === 3) threeDigitCount++;
      else fourDigitCount++;
    }
  }

  let threeColCount = 0;
  let sixPlusColCount = 0;
  let linkCol0Count = 0;
  let indexAdrPrefixCount = 0;
  let indexThreeDigitCount = 0;
  let indexFourDigitCount = 0;

  const idxPath = adrDir ? path.join(adrDir, 'INDEX.md') : '';
  if (idxPath && fs.existsSync(idxPath)) {
    const raw = fs.readFileSync(idxPath, 'utf8').replace(/\r\n/g, '\n');
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('|')) continue;
      const cols = trimmed.split('|').slice(1, -1).map((c) => c.trim());
      if (cols.length < 3 || /^[-:\s]+$/.test(cols[0])) continue;
      const parsedId = extractIndexIdAndLink(cols[0]);
      if (!parsedId) continue;
      if (cols.length === 3) threeColCount++;
      else if (cols.length >= 6) sixPlusColCount++;
      if (parsedId.linkFile) linkCol0Count++;
      if (/\bADR-\d{3,4}\b/i.test(cols[0])) indexAdrPrefixCount++;
      const numToken = cols[0].match(/(\d{3,4})/);
      if (numToken) {
        if (numToken[1].length === 3) indexThreeDigitCount++;
        else indexFourDigitCount++;
      }
    }
  }

  const useAdrPrefix = (adrPrefixedCount + bareCount > 0)
    ? adrPrefixedCount > bareCount
    : indexAdrPrefixCount > 0;
  const idWidth = (threeDigitCount + fourDigitCount > 0)
    ? (threeDigitCount > fourDigitCount ? 3 : 4)
    : (indexThreeDigitCount > indexFourDigitCount ? 3 : 4);
  const useThreeColIndex = threeColCount > 0 && threeColCount >= sixPlusColCount;
  const useLinkCol0 = linkCol0Count > 0 || (useThreeColIndex && useAdrPrefix);

  return {
    useAdrPrefix,
    idWidth,
    useThreeColIndex,
    useLinkCol0,
  };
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
  dryRun = false,
  includeRemotes = false,
  adrHome = null,
} = {}) {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) {
    return {
      ok: false,
      error: 'MISSING_TITLE',
      message: '缺少 ADR 标题，请提供非空标题（例如: lab adr reserve "My Decision"）。',
    };
  }
  if (!['light', 'standard', 'frozen'].includes(tier)) {
    return {
      ok: false,
      error: 'INVALID_TIER',
      message: `未知档位: ${tier}（须 light|standard|frozen）`,
    };
  }
  const ttlNum = Number(ttlHours);
  if (!Number.isFinite(ttlNum) || ttlNum <= 0) {
    return {
      ok: false,
      error: 'INVALID_TTL',
      message: `无效的 --ttl-hours 取值: ${ttlHours}（须为大于 0 的数字）`,
    };
  }

  const ctx = resolveAdrRepoContext(cwd);
  if (!ctx.adrInfo) {
    return {
      ok: false,
      error: 'ADR_DIR_NOT_FOUND',
      message: '未找到 ADR 目录 (group/architecture/adr, docs/adr, adr)，请先运行 adr-init 初始化。',
    };
  }

  const computeReservation = () => {
    const { sightings, activeReservations } = scanAllSightings(ctx, { includeRemotes });
    let maxNum = 0;
    for (const s of sightings) {
      if (Number.isFinite(s.num) && s.num > maxNum) maxNum = s.num;
    }
    const nextNum = maxNum + 1;
    const padded = String(nextNum).padStart(4, '0');
    const style = detectAdrStyle(ctx.adrInfo.dir);
    const displayNum = String(nextNum).padStart(style.idWidth, '0');
    const displayId = style.useAdrPrefix ? `ADR-${displayNum}` : displayNum;
    const slug = slugifyTitle(cleanTitle, displayNum);
    const suggestedFile = `${displayId}-${slug}.md`;
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const ttlMs = ttlNum * 3600 * 1000;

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

    const indexRow = style.useThreeColIndex
      ? (style.useLinkCol0
          ? `| [${displayId}](./${suggestedFile}) | ${cleanTitle} | Proposed (${today}) |`
          : `| ${displayId} | ${cleanTitle} | Proposed (${today}) |`)
      : `| ${displayId} | ${cleanTitle} | Proposed | ${today} | ${scope || 'global'} | \`${suggestedFile}\` |`;

    if (dryRun) {
      return {
        ok: true,
        dryRun: true,
        repoDir: ctx.repoDir,
        adrDir: ctx.adrInfo.rel,
        id: padded,
        number: nextNum,
        suggestedFile,
        suggestedPath: `${ctx.adrInfo.rel}/${suggestedFile}`,
        createdPath: null,
        indexRow,
        reservation: record,
        scannedSources: sightings.length,
      };
    }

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
          .replace(/^# ADR-NNNN: <决策标题>/m, `# ADR-${displayNum}: ${cleanTitle}`)
          .replace(/^# ADR-XXX: <标题>/m, `# ADR-${displayNum}: ${cleanTitle}`)
          .replace(/YYYY-MM-DD/g, today);
      } else {
        body = `# ADR-${displayNum}: ${cleanTitle}\n\n**Status:** Proposed\n**Date:** ${today}\n\n## Context\n\n`;
      }
      createdPath = path.join(ctx.adrInfo.dir, suggestedFile);
      if (!fs.existsSync(createdPath)) {
        fs.writeFileSync(createdPath, body, 'utf8');
      }
    }

    return {
      ok: true,
      dryRun: false,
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
  };

  if (dryRun) {
    return computeReservation();
  }
  return withReservationLock(ctx.ledgerPath, computeReservation);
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
  const currentParsed = fs.readdirSync(ctx.adrInfo.dir)
    .map((f) => parseAdrFilename(f))
    .filter(Boolean)
    .sort((a, b) => a.num - b.num || a.file.localeCompare(b.file));
  const localFileById = new Map();
  for (const pf of currentParsed) {
    if (!localFileById.has(pf.id)) localFileById.set(pf.id, []);
    localFileById.get(pf.id).push(pf.file);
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
    const stagedOut = runGit(['diff', '--cached', '--name-only', '--diff-filter=ACMR'], ctx.repoDir) || '';
    const stagedIds = new Set();
    for (const p of stagedOut.split(/\r?\n/)) {
      const norm = p.trim().replace(/\\/g, '/');
      if (!norm.startsWith(`${adrRel}/`)) continue;
      const pf = parseAdrFilename(norm);
      if (pf) stagedIds.add(pf.id);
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
          const pf = parseAdrFilename(f);
          if (pf) existingIds.add(pf.id);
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
