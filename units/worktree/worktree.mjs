#!/usr/bin/env node
/**
 * baton-worktree / units/worktree
 * 基于 Git Worktree 的物理目录隔离调度引擎与全景巡检守卫
 * AEF / Lab Agent Engineering Toolkit
 */

import { statusEntries } from '../../bin/git-status.mjs';
import { inspectDelivery, policy } from './delivery.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readToolkitVersion } from '../../bin/version.mjs';
import { isDirectExecution, maybeDispatchPinnedToolchain } from '../../bin/toolchain-dispatch.mjs';
import { hasHelpFlag, hasVersionFlag, parseCliArgs } from '../../bin/cli-args.mjs';

const SCRIPT_ROOT = path.dirname(fileURLToPath(import.meta.url));
const WORKTREE_VERSION = readToolkitVersion(SCRIPT_ROOT);
if (isDirectExecution(import.meta.url)) {
  maybeDispatchPinnedToolchain({
    binName: 'baton-worktree',
    currentVersion: WORKTREE_VERSION,
    pkgRoot: path.resolve(SCRIPT_ROOT, '..', '..'),
  });
}
const DEFAULT_TTL_HOURS = Number(process.env.BATON_WORKTREE_TTL_HOURS) > 0
  ? Number(process.env.BATON_WORKTREE_TTL_HOURS)
  : 72;
// 托管工作树（create）分支规范：三段式 <type>/<scope>/<desc>，前缀白名单，硬拦截 main/master。
const ALLOWED_BRANCH_PREFIXES = ['feat/', 'fix/', 'docs/', 'test/', 'chore/', 'arch/'];
const PROTECTED_BRANCHES = new Set(['main', 'master']);
// 落位守卫：对外 JSON 用 UPPER_SNAKE 违规码，violations.reason 沿用既有 snake_case。
const MAIN_WORKTREE_BRANCH_CODE = 'MAIN_WORKTREE_NON_MAIN_BRANCH';
const UNREGISTERED_BRANCH_CODE = 'UNREGISTERED_FEATURE_BRANCH';
const MAIN_WORKTREE_BRANCH_REASON = 'main_worktree_branch';
const UNREGISTERED_BRANCH_REASON = 'unregistered_feature_branch';
const MAIN_WORKTREE_POLICIES = new Set(['allow', 'warn', 'block']);
const MANAGED_BRANCH_PATTERN = /^(feat|fix|docs|test|chore|arch)\/[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/;
const WORKTREE_SLUG_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;

function runGit(gitArgs, options = {}) {
  try {
    const out = execFileSync('git', gitArgs, {
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'pipe'],
      ...options,
    });
    return options.raw ? out : out.trim();
  } catch (err) {
    if (options.ignoreError) return null;
    const stderr = err.stderr ? err.stderr.toString() : '';
    throw new Error(`Command failed: git ${gitArgs.join(' ')}\n${stderr || err.message}`);
  }
}

function runGitOk(gitArgs, options = {}) {
  try {
    execFileSync('git', gitArgs, {
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'pipe'],
      ...options,
    });
    return true;
  } catch {
    return false;
  }
}

function normalizePathKey(targetPath) {
  let resolved = path.resolve(targetPath);
  try {
    resolved = fs.realpathSync(resolved);
  } catch {}
  resolved = resolved.replace(/\\/g, '/').replace(/\/+$/, '');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function getGitContext() {
  const commonDirRaw = runGit(['rev-parse', '--git-common-dir'], { ignoreError: true });
  const topRaw = runGit(['rev-parse', '--show-toplevel'], { ignoreError: true });

  if (!commonDirRaw && !topRaw) {
    console.error('❌ 错误: 当前目录不在 Git 仓库管理下，无法使用 worktree 隔离。');
    process.exit(1);
  }

  let commonDir = commonDirRaw ? path.resolve(process.cwd(), commonDirRaw) : null;
  if (commonDir) {
    try { commonDir = fs.realpathSync(commonDir); } catch {}
  }

  let repoRoot = null;
  if (commonDir && path.basename(commonDir) === '.git') {
    repoRoot = path.dirname(commonDir);
  } else if (topRaw) {
    repoRoot = path.resolve(topRaw);
  }

  if (!repoRoot) {
    console.error('❌ 错误: 无法解析 Git 主仓库根目录。');
    process.exit(1);
  }
  try { repoRoot = fs.realpathSync(repoRoot); } catch {}
  if (!commonDir) {
    commonDir = path.join(repoRoot, '.git');
  }
  return { repoRoot, commonDir };
}

function sanitizeId(id) {
  if (!id) return '';
  return String(id).trim().replace(/[^a-zA-Z0-9._-]/g, '-');
}

function parsePatterns(raw) {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(',');
  return items
    .map((s) => String(s).trim().replace(/\\/g, '/').replace(/^\.\//, ''))
    .filter(Boolean);
}

function matchGlobSegment(text, pat) {
  let ti = 0;
  let pi = 0;
  let starIdx = -1;
  let matchIdx = 0;
  while (ti < text.length) {
    if (pi < pat.length && (pat[pi] === '?' || pat[pi] === text[ti])) {
      ti++;
      pi++;
    } else if (pi < pat.length && pat[pi] === '*') {
      starIdx = pi;
      matchIdx = ti;
      pi++;
    } else if (starIdx !== -1) {
      pi = starIdx + 1;
      matchIdx++;
      ti = matchIdx;
    } else {
      return false;
    }
  }
  while (pi < pat.length && pat[pi] === '*') pi++;
  return pi === pat.length;
}

function matchGlobPath(filePath, pattern) {
  let normPat = String(pattern || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!normPat) return false;
  if (normPat.endsWith('/')) normPat += '**';
  const normFile = String(filePath || '').replace(/\\/g, '/').replace(/^\.\//, '');
  const pSegs = normPat.split('/').filter(Boolean);
  const fSegs = normFile.split('/').filter(Boolean);

  const memo = new Map();
  function dp(fi, pi) {
    const key = `${fi}:${pi}`;
    if (memo.has(key)) return memo.get(key);
    let res = false;
    if (pi === pSegs.length) {
      res = fi === fSegs.length;
    } else if (pSegs[pi] === '**') {
      res = dp(fi, pi + 1) || (fi < fSegs.length && dp(fi + 1, pi));
    } else if (fi < fSegs.length && matchGlobSegment(fSegs[fi], pSegs[pi])) {
      res = dp(fi + 1, pi + 1);
    }
    memo.set(key, res);
    return res;
  }
  return dp(0, 0);
}

function matchesAnyPattern(filePath, patterns) {
  for (const pat of patterns) {
    if (matchGlobPath(filePath, pat)) return true;
  }
  return false;
}

function getScopesDir(commonDir) {
  return path.join(commonDir, 'reasonweave-worktree-scopes');
}

function getScopeFilePath(commonDir, wtPath) {
  const key = normalizePathKey(wtPath);
  const hash = crypto.createHash('sha256').update(key, 'utf8').digest('hex').slice(0, 16);
  return path.join(getScopesDir(commonDir), `${hash}.json`);
}

function readScopeForWorktree(commonDir, wtPath) {
  const managedFile = getScopeFilePath(commonDir, wtPath);
  if (fs.existsSync(managedFile)) {
    try {
      return JSON.parse(fs.readFileSync(managedFile, 'utf-8'));
    } catch {}
  }
  const localFile = path.join(wtPath, '.worktree-scope.json');
  if (fs.existsSync(localFile)) {
    try {
      return JSON.parse(fs.readFileSync(localFile, 'utf-8'));
    } catch {}
  }
  return null;
}

function writeScopeForWorktree(commonDir, wtPath, scopeData) {
  const scopesDir = getScopesDir(commonDir);
  fs.mkdirSync(scopesDir, { recursive: true });
  const file = getScopeFilePath(commonDir, wtPath);
  const prev = readScopeForWorktree(commonDir, wtPath) || {};
  const nowIso = new Date().toISOString();
  const payload = {
    path: wtPath,
    normPath: normalizePathKey(wtPath),
    ticketId: scopeData.ticketId ?? prev.ticketId ?? path.basename(wtPath),
    branch: scopeData.branch ?? prev.branch ?? '',
    owner: scopeData.owner ?? prev.owner ?? '',
    writerSession: scopeData.writerSession ?? prev.writerSession ?? '',
    include: scopeData.include ?? prev.include ?? [],
    exclude: scopeData.exclude ?? prev.exclude ?? [],
    ttlHours: scopeData.ttlHours !== undefined ? scopeData.ttlHours : (prev.ttlHours ?? null),
    paused: scopeData.paused ?? prev.paused ?? false,
    baseSha: scopeData.baseSha ?? prev.baseSha ?? null,
    createdAt: prev.createdAt || nowIso,
    updatedAt: nowIso,
  };
  const temp = file + '.' + crypto.randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp, JSON.stringify(payload, null, 2) + '\n', {flag:'wx'});
    fs.renameSync(temp,file);
  } finally {
    fs.rmSync(temp,{force:true});
  }
  return payload;
}

function removeScopeForWorktree(commonDir, wtPath) {
  const file = getScopeFilePath(commonDir, wtPath);
  if (fs.existsSync(file)) {
    fs.rmSync(file, { force: true });
    return true;
  }
  return false;
}

function ensureGitignore(repoRoot) {
  const gitignorePath = path.join(repoRoot, '.gitignore');
  const entry = '.worktrees/';
  if (!fs.existsSync(gitignorePath)) {
    fs.writeFileSync(gitignorePath, `# Baton / Lab Worktrees\n${entry}\n`, 'utf-8');
    return;
  }
  const content = fs.readFileSync(gitignorePath, 'utf-8');
  const lines = content.split(/\r?\n/).map((l) => l.trim());
  if (!lines.includes('.worktrees/') && !lines.includes('.worktrees')) {
    const appendContent = content.endsWith('\n')
      ? `\n# Baton / Lab Worktrees\n${entry}\n`
      : `\n\n# Baton / Lab Worktrees\n${entry}\n`;
    fs.appendFileSync(gitignorePath, appendContent, 'utf-8');
  }
}

function setupSharedCaches(repoRoot, targetPath, extraDirs = []) {
  const sharedDirs = [...new Set(['node_modules', 'target', '.venv', ...(extraDirs || [])])];
  const mounted = [];

  for (const dir of sharedDirs) {
    const srcPath = path.join(repoRoot, dir);
    const destPath = path.join(targetPath, dir);

    if (fs.existsSync(srcPath) && !fs.existsSync(destPath)) {
      try {
        fs.symlinkSync(srcPath, destPath, 'dir');
        mounted.push(dir);
      } catch {
        // 软链接创建失败时降级忽略，不阻断主流程
      }
    }
  }
  return mounted;
}

function classifyWorktreeSource(wtPath, repoRoot, isFirstEntry) {
  const normWt = normalizePathKey(wtPath);
  const normRoot = normalizePathKey(repoRoot);
  const normManagedBase = normalizePathKey(path.join(repoRoot, '.worktrees'));

  if (isFirstEntry || normWt === normRoot) {
    return 'main';
  }
  if (normWt.startsWith(normManagedBase + '/')) {
    return 'managed';
  }
  // 存量仓外旧树（~/.codex/worktrees/*、../<repo>-worktrees/* 等）统一归类为 legacy-external，
  // 只读兼容、绝不搬迁/重命名。
  return 'legacy-external';
}

function classifyLegacyKind(wtPath) {
  const normWt = normalizePathKey(wtPath);
  if (normWt.includes('/.codex/worktrees/')) return 'codex';
  const parentName = path.basename(path.dirname(wtPath));
  if (/-worktrees?$/i.test(parentName)) return 'sibling';
  return 'other';
}

function parsePorcelainWorktrees(repoRoot) {
  const rawList = runGit(['worktree', 'list', '--porcelain'], { cwd: repoRoot, ignoreError: true }) || '';
  const blocks = rawList.replace(/\r\n/g, '\n').split('\n\n').filter((b) => b.trim());
  const entries = [];

  for (let i = 0; i < blocks.length; i++) {
    const lines = blocks[i].split('\n');
    let wtPath = '';
    let head = '';
    let branch = '';
    let detached = false;
    let bare = false;
    let locked = false;
    let prunable = false;

    for (const line of lines) {
      if (line.startsWith('worktree ')) wtPath = line.slice('worktree '.length).trim();
      else if (line.startsWith('HEAD ')) head = line.slice('HEAD '.length).trim();
      else if (line.startsWith('branch ')) branch = line.slice('branch '.length).trim();
      else if (line === 'detached') detached = true;
      else if (line === 'bare') bare = true;
      else if (line === 'locked' || line.startsWith('locked ')) locked = true;
      else if (line === 'prunable' || line.startsWith('prunable ')) prunable = true;
    }
    if (!wtPath) continue;

    const source = classifyWorktreeSource(wtPath, repoRoot, i === 0);
    const shortBranch = branch.startsWith('refs/heads/') ? branch.slice('refs/heads/'.length) : branch;
    entries.push({
      ticketId: path.basename(wtPath),
      path: wtPath,
      source,
      legacyKind: source === 'legacy-external' ? classifyLegacyKind(wtPath) : '',
      head: head.substring(0, 7),
      fullHead: head,
      branch,
      shortBranch,
      detached,
      bare,
      locked,
      prunable,
    });
  }

  return entries;
}

function resolveBaseRef(repoRoot, explicitBase) {
  if (explicitBase) {
    const ok = runGitOk(['rev-parse', '--verify', explicitBase], { cwd: repoRoot });
    return ok ? explicitBase : explicitBase;
  }
  const candidates = ['main', 'origin/main', 'master', 'origin/master', 'HEAD'];
  for (const ref of candidates) {
    if (runGitOk(['rev-parse', '--verify', ref], { cwd: repoRoot })) {
      return ref;
    }
  }
  return 'HEAD';
}

function parseStatusPorcelain(wtPath) {
  return statusEntries(wtPath,{scope:true}).map(line=>({status:line.slice(0,2),file:line.slice(3)}));
}

function inspectWorktreeDetails(entry, { repoRoot, commonDir, baseRef, ttlHours, nowMs }) {
  const exists = fs.existsSync(entry.path);
  const dirtyEntries = exists && !entry.bare ? parseStatusPorcelain(entry.path) : [];
  const dirtyFiles = dirtyEntries.map((d) => d.file);

  let ahead = 0;
  let behind = 0;
  if (entry.fullHead && baseRef && runGitOk(['rev-parse', '--verify', baseRef], { cwd: repoRoot })) {
    const counts = runGit(['rev-list', '--left-right', '--count', `${baseRef}...${entry.fullHead}`], {
      cwd: repoRoot,
      ignoreError: true,
    });
    if (counts) {
      const [bStr, aStr] = counts.split(/\s+/);
      behind = Number(bStr) || 0;
      ahead = Number(aStr) || 0;
    }
  }

  const isNonMain = entry.source !== 'main';
  let mergedIntoBase = false;
  if (isNonMain && entry.fullHead && baseRef) {
    mergedIntoBase = runGitOk(['merge-base', '--is-ancestor', entry.fullHead, baseRef], { cwd: repoRoot });
  }
  // 刚从 baseRef 切出且正在产生首批未提交改动（ahead=0, behind=0, dirty>0）的工作树属于在途 WIP，不算僵尸树
  const isFreshWip = behind === 0 && ahead === 0 && dirtyFiles.length > 0;
  const isZombie = isNonMain && mergedIntoBase && !isFreshWip;

  let committedFiles = [];
  if (isNonMain && entry.fullHead && baseRef && ahead > 0) {
    const diffOut = runGit(['diff', '--name-only', `${baseRef}...${entry.fullHead}`], {
      cwd: repoRoot,
      ignoreError: true,
    });
    if (diffOut) {
      committedFiles = diffOut.split(/\r?\n/).map((s) => s.trim().replace(/\\/g, '/')).filter(Boolean);
    }
  }

  const scope = readScopeForWorktree(commonDir, entry.path);
  const effectiveTtlHours = scope && Number(scope.ttlHours) >= 0 ? Number(scope.ttlHours) : ttlHours;

  let commitTsMs = 0;
  if (entry.fullHead) {
    const ct = runGit(['log', '-1', '--format=%ct', entry.fullHead], { cwd: repoRoot, ignoreError: true });
    if (ct && /^\d+$/.test(ct)) {
      commitTsMs = Number(ct) * 1000;
    }
  }
  let dirMtimeMs = 0;
  if (exists) {
    try {
      dirMtimeMs = fs.statSync(entry.path).mtimeMs;
    } catch {}
  }
  const scopeTsMs = scope && scope.updatedAt ? Date.parse(scope.updatedAt) || 0 : 0;
  // 仅当分支相对基准有独立推进提交（ahead > 0）或目录已缺失时才计入 commit 时间，避免刚建树继承主干新提交掩盖目录闲置时长
  const effectiveCommitTsMs = (ahead > 0 || !exists) ? commitTsMs : 0;
  const lastActivityMs = Math.max(effectiveCommitTsMs, dirMtimeMs, scopeTsMs);
  const ageHours = lastActivityMs > 0
    ? Number(((nowMs - lastActivityMs) / (1000 * 60 * 60)).toFixed(2))
    : null;
  const ttlExceeded = isNonMain && ageHours !== null && effectiveTtlHours >= 0 && ageHours > effectiveTtlHours;

  const footprint = [...new Set([...committedFiles, ...dirtyFiles])].sort();
  const scopeViolations = [];
  if (scope && (scope.include?.length > 0 || scope.exclude?.length > 0)) {
    const inc = scope.include || [];
    const exc = scope.exclude || [];
    for (const file of footprint) {
      const outsideInclude = inc.length > 0 && !matchesAnyPattern(file, inc);
      const hitExclude = exc.length > 0 && matchesAnyPattern(file, exc);
      if (outsideInclude || hitExclude) {
        scopeViolations.push({
          file,
          reason: hitExclude ? 'excluded' : 'outside_include',
        });
      }
    }
  }

  return {
    ...entry,
    exists,
    ahead,
    behind,
    mergedIntoBase,
    isZombie,
    dirtyCount: dirtyFiles.length,
    dirtyFiles,
    committedFiles,
    footprint,
    lastActivityAt: lastActivityMs > 0 ? new Date(lastActivityMs).toISOString() : null,
    ageHours,
    ttlHours: effectiveTtlHours,
    ttlExceeded,
    hasScope: Boolean(scope),
    scope: scope ? {
      owner: scope.owner || '',
      writerSession: scope.writerSession || '',
      include: scope.include || [],
      exclude: scope.exclude || [],
      ttlHours: scope.ttlHours ?? null,
    } : null,
    scopeViolations,
  };
}

function lockScope(commonDir,id) {
  const lock = path.join(commonDir,'reasonweave-allocate.lock');
  fs.writeFileSync(lock,JSON.stringify({pid:process.pid,id,started:new Date()}),{flag:'wx'});
  process.once('exit',()=>fs.unlinkSync(lock));
}

function expired(scope) {
  return scope?.ttlHours > 0 && !(Date.parse(scope.updatedAt) + scope.ttlHours * 3600000 > Date.now());
}

function allocationGuard(id, options, commonDir, repoRoot) {
  const current = runGit(['rev-parse','--show-toplevel']);
  const config = path.join(repoRoot,'.reasonweave','delivery.json');
  if (!fs.existsSync(config)) {
    if (fs.existsSync(path.join(current,'.reasonweave','delivery.json'))) throw Error('PRIMARY_POLICY_REQUIRED');
    return null;
  }
  const p = policy(JSON.parse(fs.readFileSync(config,'utf8')));
  const git = (...args) => runGit(args,{cwd:repoRoot});
  for (const flags of [[],['--push']]) {
    const url = git('remote','get-url',...flags,'--all','origin').replace(/\.git$/,'');
    if (!['https://github.com/'+p.repository,'git@github.com:'+p.repository].includes(url))
      throw Error('REMOTE');
  }
  if (!options.owner || !options.include.length || options.base !== 'origin/'+p.base ||
      !(options.ttlHours === undefined || options.ttlHours > 0)) throw Error('OWNER_SCOPE_BASE');
  const base = git('rev-parse','--verify','refs/remotes/'+options.base+'^{commit}');
  lockScope(commonDir,id);
  const entries = parsePorcelainWorktrees(repoRoot);
  if (!entries.length) throw Error('WORKTREE_LIST');
  const target = path.join(repoRoot,'.worktrees',id);
  const existing = entries.find(e=>e.path === target);
  if (!existing && entries.length > p.maxActive) throw Error('QUOTA');
  if (!existing && runGitOk(['show-ref','--verify','refs/heads/ticket/'+id])) throw Error('BRANCH_EXISTS');
  for (const e of entries) {
    const scope = readScopeForWorktree(commonDir,e.path);
    if (e === existing) {
      if (!scope || scope.owner !== options.owner ||
          !(Date.parse(scope.updatedAt)+scope.ttlHours*3600000 > Date.now())) throw Error('OWNER_OR_LEASE');
      continue;
    }
    if (!scope) continue;
    const prefix = pattern => pattern.split(/[?*]/)[0];
    if (scope.ticketId === id || scope.include.some(a=>options.include.some(b=>
      prefix(a).startsWith(prefix(b)) || prefix(b).startsWith(prefix(a))))) throw Error('COLLISION');
  }
  options.ttlHours ??= DEFAULT_TTL_HOURS;
  return base;
}

function allocate(ticketId, options = {}) {
  const cleanId = sanitizeId(ticketId);
  if (!cleanId || cleanId === '.' || cleanId === '..' || cleanId !== ticketId) {
    console.error('❌ 错误: 必须指定工单 ID (ticket-id)。');
    process.exit(1);
  }

  const { repoRoot, commonDir } = getGitContext();
  if (fs.lstatSync(path.join(repoRoot, '.worktrees'), {throwIfNoEntry:false})?.isSymbolicLink()) {
    console.error('IDENTITY: linked workspace root');
    process.exit(1);
  }
  const pinnedBase = allocationGuard(cleanId, options, commonDir, repoRoot);
  if (!pinnedBase) ensureGitignore(repoRoot);
  else if (!runGitOk(['check-ignore','-q','.worktrees/'+cleanId+'/'],{cwd:repoRoot}))
    throw Error('IGNORE_REQUIRED');

  const worktreesDir = path.join(repoRoot, '.worktrees');
  if (!fs.existsSync(worktreesDir)) {
    fs.mkdirSync(worktreesDir, { recursive: true });
  }

  const targetPath = path.join(worktreesDir, cleanId);
  const branchName = `ticket/${cleanId}`;
  const baseBranch = pinnedBase || options.base || 'HEAD';

  const entries = parsePorcelainWorktrees(repoRoot);
  const normTarget = normalizePathKey(targetPath);
  const isAlreadyAllocated = entries.find((e) => normalizePathKey(e.path) === normTarget);

  const registerScope = () => writeScopeForWorktree(commonDir, targetPath, {
        baseSha: pinnedBase,
        ticketId: cleanId,
        branch: branchName,
        owner: options.owner || '',
        writerSession: options.writerSession || '',
        include: options.include || [],
        exclude: options.exclude || [],
        ttlHours: options.ttlHours,
      });

  if (isAlreadyAllocated && fs.existsSync(targetPath)) {
    const savedScope = readScopeForWorktree(commonDir, targetPath);
    if (isAlreadyAllocated.shortBranch !== branchName || isAlreadyAllocated.locked ||
        savedScope?.paused || expired(savedScope) || savedScope?.branch !== branchName || savedScope.ticketId !== cleanId ||
        (options.owner && savedScope.owner !== options.owner) ||
        ['include', 'exclude'].some(k => options[k]?.length && JSON.stringify(options[k]) !== JSON.stringify(savedScope[k]))) {
      console.error('OWNER_OR_SCOPE_MISMATCH: inspect scope before resuming');
      process.exit(1);
    }
    const mounted = [];
    if (options.json) {
      console.log(JSON.stringify({ status: 'existing', path: targetPath, branch: branchName, mounted, scope: savedScope }));
    } else {
      console.log(`ℹ️ 工单隔离区已存在: \x1b[36m${targetPath}\x1b[0m (分支: ${branchName})`);
    }
    return targetPath;
  }

  const branchExists = runGitOk(['rev-parse', '--verify', `refs/heads/${branchName}`], { cwd: repoRoot });

  try {
    if (branchExists) {
      runGit(['worktree', 'add', targetPath, branchName], { cwd: repoRoot });
    } else {
      runGit(['worktree', 'add', '-b', branchName, targetPath, baseBranch], { cwd: repoRoot });
    }
  } catch (err) {
    console.error(`❌ 分配 Worktree 失败: ${err.message}`);
    process.exit(1);
  }

  const mounted = pinnedBase ? [] : setupSharedCaches(repoRoot, targetPath, options.linkRuntime);
  const savedScope = registerScope();

  if (options.json) {
    console.log(JSON.stringify({ status: 'allocated', path: targetPath, branch: branchName, mounted, scope: savedScope }));
  } else {
    console.log(`\n✅ 成功分配物理隔离工作区:`);
    console.log(`  • 路径: \x1b[32m${targetPath}\x1b[0m`);
    console.log(`  • 分支: \x1b[36m${branchName}\x1b[0m (基于 ${baseBranch})`);
    if (mounted.length > 0) {
      console.log(`  • 依赖缓存共享软链: ${mounted.join(', ')}`);
    }
    if (savedScope) {
      console.log(`  • Scope 约束: include=[${savedScope.include.join(', ')}]`);
    }
    console.log(`\n提示: 针对该工单的修改应在上述隔离目录内执行。\n`);
  }

  return targetPath;
}

function deriveWorktreeSlug(branch) {
  return String(branch).replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').toLowerCase();
}

function validateManagedBranch(branch) {
  if (PROTECTED_BRANCHES.has(branch)) {
    return `Blocked: refusing to create a worktree on protected branch '${branch}'.`;
  }
  if (!ALLOWED_BRANCH_PREFIXES.some((p) => branch.startsWith(p))) {
    return `Blocked: branch '${branch}' must start with one of: ${ALLOWED_BRANCH_PREFIXES.join(', ')}.`;
  }
  if (!MANAGED_BRANCH_PATTERN.test(branch)) {
    return `Blocked: branch '${branch}' must follow <type>/<scope>/<desc> (lowercase letters, digits, '.', '_' or '-').`;
  }
  return '';
}

function create(branch, options = {}) {
  if (!branch) {
    console.error('❌ 用法: baton-worktree create <type>/<scope>/<desc> [--slug <slug>] [--base <ref>] [--owner <lane>] [--session-id <id>] [--include <globs>] [--exclude <globs>] [--ttl-hours <n>] [--link-runtime <dir>]... [--json]');
    process.exit(2);
  }
  const invalid = validateManagedBranch(branch);
  if (invalid) {
    console.error(invalid);
    process.exit(1);
  }

  const { repoRoot, commonDir } = getGitContext();
  if (fs.lstatSync(path.join(repoRoot, '.worktrees'), { throwIfNoEntry: false })?.isSymbolicLink()) {
    console.error('IDENTITY: linked workspace root');
    process.exit(1);
  }
  ensureGitignore(repoRoot);
  if (!runGitOk(['check-ignore', '-q', '.worktrees/'], { cwd: repoRoot })) {
    console.error('IGNORE_REQUIRED: .worktrees/ is not git-ignored; add "/.worktrees/" to .gitignore.');
    process.exit(1);
  }

  const slug = options.slug || deriveWorktreeSlug(branch);
  if (!WORKTREE_SLUG_PATTERN.test(slug)) {
    console.error(`Blocked: invalid worktree slug '${slug}'.`);
    process.exit(1);
  }

  const worktreesDir = path.join(repoRoot, '.worktrees');
  fs.mkdirSync(worktreesDir, { recursive: true });
  const targetPath = path.join(worktreesDir, slug);
  if (normalizePathKey(path.dirname(targetPath)) !== normalizePathKey(worktreesDir)) {
    console.error('Blocked: target path escapes .worktrees/.');
    process.exit(1);
  }
  if (fs.existsSync(targetPath)) {
    console.error(`Blocked: worktree path already exists: ${targetPath}`);
    process.exit(1);
  }

  const baseBranch = resolveBaseRef(repoRoot, options.base);
  const branchExists = runGitOk(['rev-parse', '--verify', `refs/heads/${branch}`], { cwd: repoRoot });
  try {
    if (branchExists) {
      runGit(['worktree', 'add', targetPath, branch], { cwd: repoRoot });
    } else {
      runGit(['worktree', 'add', '--no-track', '-b', branch, targetPath, baseBranch], { cwd: repoRoot });
    }
  } catch (err) {
    console.error(`❌ 创建 Worktree 失败: ${err.message}`);
    process.exit(1);
  }

  const mounted = setupSharedCaches(repoRoot, targetPath, options.linkRuntime || []);
  const wantScope = options.owner || options.sessionId
    || (options.include && options.include.length) || (options.exclude && options.exclude.length);
  const scope = wantScope
    ? writeScopeForWorktree(commonDir, targetPath, {
        baseSha: null,
        ticketId: slug,
        branch,
        owner: options.owner || '',
        writerSession: options.sessionId || '',
        include: options.include || [],
        exclude: options.exclude || [],
        ttlHours: options.ttlHours,
      })
    : null;

  if (options.json) {
    console.log(JSON.stringify({ status: 'created', branch, slug, base: baseBranch, path: targetPath, mounted, scope }));
  } else {
    console.log(`\n✅ 成功创建托管 Worktree:`);
    console.log(`  • 路径: \x1b[32m${targetPath}\x1b[0m`);
    console.log(`  • 分支: \x1b[36m${branch}\x1b[0m (基于 ${baseBranch})`);
    if (mounted.length > 0) console.log(`  • 共享运行时软链: ${mounted.join(', ')}`);
    if (scope) console.log(`  • Scope: owner=${scope.owner || '-'} | session=${scope.writerSession || '-'} | include=[${scope.include.join(', ')}]`);
  }
  return targetPath;
}

function pruneLegacyExternal(entry, options, repoRoot, commonDir) {
  const targetPath = entry.path;
  // 只读兼容 + 原地安全清理：绝不搬迁、重命名或触碰历史证据路径。
  if (fs.existsSync(targetPath)) {
    const dirty = runGit(['status', '--porcelain=v1', '--untracked-files=all'], { cwd: targetPath, ignoreError: true });
    if (dirty && !options.force) {
      console.error(`DATA_PRESENT: legacy-external worktree has uncommitted changes (${targetPath})`);
      process.exit(1);
    }
  }
  runGit(['worktree', 'remove', ...(options.force ? ['--force'] : []), targetPath], { cwd: repoRoot });
  let branchDeleted = false;
  if (options.deleteBranch && entry.shortBranch && entry.shortBranch !== '(detached)'
      && !PROTECTED_BRANCHES.has(entry.shortBranch)) {
    if (runGitOk(['branch', '-d', entry.shortBranch], { cwd: repoRoot })) {
      branchDeleted = true;
    } else if (!options.json) {
      console.warn(`⚠️ 分支 [${entry.shortBranch}] 未合并，保留（绝不强删）。`);
    }
  }
  removeScopeForWorktree(commonDir, targetPath);
  if (options.json) {
    console.log(JSON.stringify({ status: 'pruned', kind: 'legacy-external', path: targetPath, branchDeleted }));
  } else {
    console.log(`🧹 已原地回收 legacy-external 工作树: ${targetPath} (branch_deleted=${branchDeleted})`);
  }
}

function prune(ticketIdOrPath, options = {}) {
  if (!ticketIdOrPath) {
    console.error('❌ 用法: baton-worktree prune <ticket-id|路径> [--force] [--delete-branch] [--json]');
    process.exit(2);
  }
  // 拒绝模糊路径（触碰 Git 之前）：既非合法 ticket-id，也非明确指向某 worktree 的完整路径。
  if (ticketIdOrPath === '.' || ticketIdOrPath === '..') {
    console.error('❌ 错误: 托管工作区须指定合法 ticket-id（或传 legacy-external 的完整路径）。');
    process.exit(1);
  }

  const { repoRoot, commonDir } = getGitContext();
  const entries = parsePorcelainWorktrees(repoRoot);
  const managedCandidate = path.join(repoRoot, '.worktrees', sanitizeId(ticketIdOrPath));
  const normInput = normalizePathKey(path.resolve(ticketIdOrPath));
  const entry = entries.find((e) =>
    normalizePathKey(e.path) === normInput || normalizePathKey(e.path) === normalizePathKey(managedCandidate));
  const targetPath = entry ? entry.path : managedCandidate;

  if (entry && entry.source === 'main') {
    console.error('BLOCKED_MAIN: refusing to remove the main worktree');
    process.exit(1);
  }
  if (entry && entry.source === 'legacy-external') {
    pruneLegacyExternal(entry, options, repoRoot, commonDir);
    return;
  }

  const cleanId = sanitizeId(ticketIdOrPath);
  if (!cleanId || cleanId === '.' || cleanId === '..' || cleanId !== ticketIdOrPath) {
    console.error('❌ 错误: 托管工作区须指定合法 ticket-id（或传 legacy-external 的完整路径）。');
    process.exit(1);
  }
  if (fs.existsSync(path.join(repoRoot,'.reasonweave','delivery.json'))) {
    console.error('RETIRE_UNVERIFIED: keep policy-managed tree pending independent review');
    process.exit(1);
  }
  const branchName = `ticket/${cleanId}`;
  const scope = readScopeForWorktree(commonDir, targetPath);
  if (entry || fs.existsSync(targetPath)) {
    if (scope?.paused || !entry || entry.locked || entry.shortBranch !== branchName ||
        scope?.ticketId !== cleanId || scope.branch !== branchName ||
        !fs.existsSync(getScopeFilePath(commonDir, targetPath)) ||
        fs.realpathSync(targetPath) !== targetPath ||
        runGit(['rev-parse','--show-toplevel'], {cwd: targetPath}) !== targetPath) {
      console.error('IDENTITY_OR_LOCK: keep worktree');
      process.exit(1);
    }
    const dirty = runGit(['status', '--porcelain=v1', '--ignored', '--untracked-files=all',
      '--ignore-submodules=none'], {cwd: targetPath});
    const ignored = runGit(['ls-files','--others','--ignored','--exclude-standard','-z'], {cwd:targetPath});
    if (ignored || (dirty && !options.force)) {
      console.error('DATA_PRESENT: keep worktree');
      process.exit(1);
    }
    runGit(['worktree', 'remove', ...(dirty && options.force ? ['--force'] : []), targetPath], {cwd: repoRoot});
  }

  if (!entry && runGitOk(['rev-parse','--verify', 'refs/heads/' + branchName], {cwd:repoRoot}) &&
      (!fs.existsSync(getScopeFilePath(commonDir, targetPath)) || scope?.retainedHead !==
        runGit(['rev-parse','refs/heads/' + branchName], {cwd:repoRoot}))) {
    console.error('IDENTITY: unregistered or changed branch');
    process.exit(1);
  }
  let branchPruned = true;
  let branchPruneError = null;
  const branchExists = runGitOk(['rev-parse', '--verify', `refs/heads/${branchName}`], { cwd: repoRoot });
  if (branchExists) {
    const delFlag = options.force ? '-D' : '-d';
    try {
      runGit(['branch', delFlag, branchName], { cwd: repoRoot });
    } catch (err) {
      branchPruned = false;
      branchPruneError = err.message;
      if (!options.json) {
        console.warn(`⚠️ 临时分支 [${branchName}] 未能自动删除（可能包含未合并改动）: ${err.message}`);
        console.warn(`   若确认丢弃该分支，可运行: git branch -D "${branchName}"`);
      }
    }
  }



  if (branchPruned) removeScopeForWorktree(commonDir, targetPath);
  else if (entry) fs.writeFileSync(getScopeFilePath(commonDir, targetPath),
    JSON.stringify({...scope, retainedHead: entry.fullHead}));

  if (options.json) {
    console.log(JSON.stringify({
      status: branchPruned ? 'pruned' : 'worktree_removed_branch_retained',
      ticketId: cleanId,
      branchPruned,
      branchPruneError,
    }));
  } else if (branchPruned) {
    console.log(`\n🧹 已成功回收工单 [${cleanId}] 的隔离工作区与临时分支。`);
  } else {
    console.log(`\n🧹 已成功回收工单 [${cleanId}] 的隔离工作区，但临时分支保留。`);
  }
}

function list(options = {}) {
  const { repoRoot, commonDir } = getGitContext();
  const baseRef = resolveBaseRef(repoRoot, options.base);
  const ttlHours = options.ttlHours !== undefined ? options.ttlHours : DEFAULT_TTL_HOURS;
  const nowMs = Date.now();
  const rawEntries = parsePorcelainWorktrees(repoRoot);

  const selected = options.all
    ? rawEntries
    : rawEntries.filter((e) => e.source === 'managed');

  const entries = selected.map((e) => inspectWorktreeDetails(e, {
    repoRoot,
    commonDir,
    baseRef,
    ttlHours,
    nowMs,
  }));

  if (options.json) {
    console.log(JSON.stringify(entries, null, 2));
    return;
  }

  const label = options.all ? '全部关联 Worktree' : '活动 Agent 隔离工作区 (.worktrees/)';
  console.log(`\n📋 当前${label} (${entries.length} 个, base=${baseRef}):`);
  if (entries.length === 0) {
    console.log('  (暂无匹配的隔离工作区)\n');
    return;
  }

  console.log('─'.repeat(78));
  for (const e of entries) {
    const flags = [];
    if (e.isZombie) flags.push(e.dirtyCount === 0 ? 'ZOMBIE(可清理)' : 'ZOMBIE(含未提交)');
    if (e.dirtyCount > 0) flags.push(`dirty:${e.dirtyCount}`);
    if (e.ttlExceeded) flags.push(`TTL超期:${e.ageHours}h>${e.ttlHours}h`);
    if (e.prunable) flags.push('prunable');
    if (e.scopeViolations.length > 0) flags.push(`越界:${e.scopeViolations.length}`);
    const flagStr = flags.length > 0 ? ` [${flags.join(' | ')}]` : '';
    console.log(`• [${e.source}] \x1b[36m${e.ticketId.padEnd(18)}\x1b[0m ${e.shortBranch || 'detached'} (${e.head}) ↑${e.ahead}/↓${e.behind}${flagStr}`);
    console.log(`  物理路径: ${e.path}`);
  }
  console.log('─'.repeat(78) + '\n');
}

function runAudit(options = {}) {
  const { repoRoot, commonDir } = getGitContext();
  const baseRef = resolveBaseRef(repoRoot, options.base);
  const ttlHours = options.ttlHours !== undefined ? options.ttlHours : DEFAULT_TTL_HOURS;
  const nowMs = Date.now();

  const rawEntries = parsePorcelainWorktrees(repoRoot);
  const worktrees = rawEntries.map((e) => inspectWorktreeDetails(e, {
    repoRoot,
    commonDir,
    baseRef,
    ttlHours,
    nowMs,
  }));

  const nonMain = worktrees.filter((w) => w.source !== 'main');
  const zombies = nonMain
    .filter((w) => w.isZombie)
    .map((w) => ({
      ticketId: w.ticketId,
      path: w.path,
      source: w.source,
      branch: w.shortBranch || w.branch || 'detached',
      clean: w.dirtyCount === 0,
      dirtyCount: w.dirtyCount,
    }));

  const ttlAlerts = nonMain
    .filter((w) => w.ttlExceeded)
    .map((w) => ({
      ticketId: w.ticketId,
      path: w.path,
      source: w.source,
      ageHours: w.ageHours,
      ttlHours: w.ttlHours,
    }));

  // 仓外(legacy-external)且无 scope 元数据的 worktree：默认巡检告警，--strict 纳入阻断。
  const unregisteredWorktrees = nonMain
    .filter((w) => w.source === 'legacy-external' && !w.hasScope)
    .map((w) => ({
      ticketId: w.ticketId,
      path: w.path,
      source: w.source,
      branch: w.shortBranch || 'detached',
      legacyKind: w.legacyKind,
    }));

  const scopeViolations = [];
  for (const w of nonMain) {
    for (const v of w.scopeViolations) {
      scopeViolations.push({
        ticketId: w.ticketId,
        path: w.path,
        source: w.source,
        branch: w.shortBranch || 'detached',
        file: v.file,
        reason: v.reason,
        include: w.scope?.include || [],
        exclude: w.scope?.exclude || [],
      });
    }
  }

  const fileOwners = new Map();
  for (const w of nonMain) {
    if (!w.exists || w.footprint.length === 0) continue;
    for (const file of w.footprint) {
      if (!fileOwners.has(file)) fileOwners.set(file, []);
      fileOwners.get(file).push({
        ticketId: w.ticketId,
        path: w.path,
        source: w.source,
        branch: w.shortBranch || 'detached',
      });
    }
  }

  const overlaps = [];
  for (const [file, owners] of [...fileOwners.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (owners.length >= 2) {
      overlaps.push({ file, count: owners.length, worktrees: owners });
    }
  }

  const prunableWorktrees = nonMain
    .filter((w) => w.prunable || !w.exists)
    .map((w) => ({ ticketId: w.ticketId, path: w.path, source: w.source, exists: w.exists, prunable: w.prunable }));

  const failTypes = new Set(
    options.failOn
      ? parsePatterns(options.failOn).map((s) => s.toLowerCase())
      : (options.strict ? ['zombie', 'ttl', 'scope', 'overlap', 'prunable', 'unregistered'] : [])
  );

  const triggeredFailures = [];
  if (failTypes.has('zombie') && zombies.length > 0) triggeredFailures.push(`zombie:${zombies.length}`);
  if (failTypes.has('ttl') && ttlAlerts.length > 0) triggeredFailures.push(`ttl:${ttlAlerts.length}`);
  if (failTypes.has('scope') && scopeViolations.length > 0) triggeredFailures.push(`scope:${scopeViolations.length}`);
  if (failTypes.has('overlap') && overlaps.length > 0) triggeredFailures.push(`overlap:${overlaps.length}`);
  if (failTypes.has('prunable') && prunableWorktrees.length > 0) triggeredFailures.push(`prunable:${prunableWorktrees.length}`);
  if (failTypes.has('unregistered') && unregisteredWorktrees.length > 0) triggeredFailures.push(`unregistered:${unregisteredWorktrees.length}`);

  const hasAlerts = zombies.length > 0 || ttlAlerts.length > 0 || scopeViolations.length > 0 || overlaps.length > 0 || prunableWorktrees.length > 0 || unregisteredWorktrees.length > 0;
  const ok = triggeredFailures.length === 0;

  const report = {
    version: WORKTREE_VERSION,
    engine: 'baton-worktree-audit',
    fallback: false,
    repoRoot,
    baseRef,
    ttlHours,
    ok,
    hasAlerts,
    triggeredFailures,
    summary: {
      total: worktrees.length,
      nonMain: nonMain.length,
      managed: nonMain.filter((w) => w.source === 'managed').length,
      external: nonMain.filter((w) => w.source === 'legacy-external').length,
      dirty: nonMain.filter((w) => w.dirtyCount > 0).length,
      zombies: zombies.length,
      ttlExceeded: ttlAlerts.length,
      scopeViolations: scopeViolations.length,
      overlaps: overlaps.length,
      prunable: prunableWorktrees.length,
      unregistered: unregisteredWorktrees.length,
    },
    worktrees,
    zombies,
    ttlAlerts,
    unregisteredWorktrees,
    scopeViolations,
    overlaps,
    prunableWorktrees,
  };

  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
    process.exit(ok ? 0 : 1);
  }

  console.log(`\n🔎 Worktree 全景巡检 (base=${baseRef}, ttl=${ttlHours}h, 共 ${report.summary.total} 个工作树: 主仓 1 + 托管 ${report.summary.managed} + 外部 ${report.summary.external}):`);
  console.log('─'.repeat(78));
  for (const w of worktrees) {
    const flags = [];
    if (w.isZombie) flags.push(w.dirtyCount === 0 ? '🧟 zombie-clean' : '🧟 zombie-dirty');
    if (w.dirtyCount > 0) flags.push(`dirty:${w.dirtyCount}`);
    if (w.ttlExceeded) flags.push(`⏰ ttl:${w.ageHours}h>${w.ttlHours}h`);
    if (w.scopeViolations.length > 0) flags.push(`🚧 out-of-scope:${w.scopeViolations.length}`);
    if (w.source === 'legacy-external' && !w.hasScope) flags.push('🚫 unregistered');
    if (w.prunable || !w.exists) flags.push('💀 prunable');
    const suffix = flags.length > 0 ? ` [${flags.join(', ')}]` : '';
    console.log(`  • [${w.source.padEnd(16)}] ${(w.shortBranch || 'detached').padEnd(32)} (${w.head || 'none'}) ↑${w.ahead}/↓${w.behind}${suffix}`);
    console.log(`    ${w.path}`);
  }
  console.log('─'.repeat(78));

  if (zombies.length > 0) {
    console.log(`\n🧟 已合入 ${baseRef} 的僵尸工作树 (${zombies.length}):`);
    for (const z of zombies) {
      const hint = z.source === 'managed'
        ? `baton-worktree prune ${z.ticketId}`
        : `git worktree remove "${z.path}"`;
      console.log(`  - ${z.branch} (${z.clean ? '干净可清理' : `含 ${z.dirtyCount} 个未提交改动`}) → ${hint}`);
    }
  }
  if (ttlAlerts.length > 0) {
    console.log(`\n⏰ 超期工作树告警 (${ttlAlerts.length}):`);
    for (const t of ttlAlerts) {
      console.log(`  - ${t.ticketId} (${t.source}): ${t.ageHours}h > ${t.ttlHours}h (${t.path})`);
    }
  }
  if (unregisteredWorktrees.length > 0) {
    console.log(`\n🚫 仓外未登记 worktree (${unregisteredWorktrees.length}) — 不在 <repo>/.worktrees/ 且无 scope 元数据:`);
    for (const u of unregisteredWorktrees) {
      console.log(`  - ${u.branch} (${u.legacyKind || 'other'}): ${u.path}`);
    }
    console.log('  👉 baton-worktree scope set --path <dir> --include "<globs>" 补登记，或 baton-worktree prune <dir> 回收。');
  }
  if (scopeViolations.length > 0) {
    console.log(`\n🚧 Scope 越界修改 (${scopeViolations.length}):`);
    for (const v of scopeViolations) {
      console.log(`  - [${v.ticketId}] ${v.file} (${v.reason}; include=[${v.include.join(', ')}])`);
    }
  }
  if (overlaps.length > 0) {
    console.log(`\n🔥 跨 Worktree 热点文件重叠预警 (${overlaps.length}):`);
    for (const o of overlaps) {
      const listStr = o.worktrees.map((w) => `${w.ticketId}(${w.branch})`).join(', ');
      console.log(`  - ${o.file} ← 同时被 ${o.count} 个工作树触及: ${listStr}`);
    }
  }
  if (!hasAlerts) {
    console.log('\n✅ 全景巡检健康：无僵尸树、无超期、无越界且无热点重叠。');
  } else {
    console.log(`\n${ok ? '⚠️ 发现告警（提示模式 Exit 0；加 --strict 可阻断 Exit 1）' : `❌ 巡检阻断 (${triggeredFailures.join(', ')})`}`);
  }
  console.log('');
  process.exit(ok ? 0 : 1);
}

function resolveTargetWorktreePath(repoRoot, idOrPath, explicitPath) {
  if (explicitPath) return path.resolve(explicitPath);
  if (!idOrPath) return process.cwd();
  const entries = parsePorcelainWorktrees(repoRoot);
  const byId = entries.find((e) => e.ticketId === idOrPath || e.shortBranch === idOrPath);
  if (byId) return byId.path;
  const candidate = path.join(repoRoot, '.worktrees', sanitizeId(idOrPath));
  return candidate;
}

function handleScopeCommand(subArgs) {
  const action = subArgs[0] || 'show';
  if (!['set', 'show', 'clear', 'rm', 'check', 'renew', 'pause', 'resume', 'transfer'].includes(action)) {
    console.error(`❌ 未知 scope 子命令: ${action}（须为 set | show | clear | rm | check | renew | pause | resume | transfer）`);
    process.exit(2);
  }
  const opts = parseCliArgsStrict(subArgs.slice(1));
  if (action === 'check') {
    runScopeCheck(opts);
    return;
  }
  const { repoRoot, commonDir } = getGitContext();
  const targetPath = resolveTargetWorktreePath(repoRoot, opts.positionals[0], opts.path);

  if (action !== 'show') lockScope(commonDir,opts.positionals[0]);
  const prior = readScopeForWorktree(commonDir,targetPath);
  if (['pause','resume','renew'].includes(action)) {
    const registered = parsePorcelainWorktrees(repoRoot).find(e => e.path === targetPath);
    if (!prior || !fs.existsSync(getScopeFilePath(commonDir,targetPath)) ||
        !registered || registered.locked || registered.prunable || !registered.shortBranch ||
        registered.shortBranch !== prior.branch || prior.path !== targetPath ||
        !opts.owner || opts.owner !== prior.owner || prior.ticketId !== opts.positionals[0] ||
        (action === 'renew' && prior.paused) || (opts.ttlHours !== undefined && opts.ttlHours <= 0)) {
      console.error('LEASE_IDENTITY_OR_STATE');
      process.exit(1);
    }
    const scope = writeScopeForWorktree(commonDir,targetPath,{
      paused:action === 'pause', ttlHours:opts.ttlHours ?? (prior.ttlHours || DEFAULT_TTL_HOURS),
    });
    console.log(JSON.stringify({ok:true,action,scope}));
    return;
  }
  if (action === 'transfer') {
    // 写者锁移交（ADR-0040）：只改 owner/writerSession，与交付基线（baseSha/作用域）正交，
    // 故在 LEASE_PROTECTED 之前处理——baseSha 非空 / paused 也放行（set 仍保持 LEASE_PROTECTED）。
    if (!opts.owner) {
      console.error('❌ scope transfer 必须指定 --owner <lane>（目标写入方 lane）。');
      process.exit(2);
    }
    if (!prior) {
      console.error('TRANSFER_NO_SCOPE: 目标 worktree 无 Scope 声明，无法移交写者锁。');
      process.exit(1);
    }
    // 授权校验（防抢占）：--force 为协调方授权（handoff 认领流程已验证工单归属，免持锁自证）；
    // 否则须持锁者自证——当前 lane/session 必须匹配 Scope 现有 owner/writerSession，绝不静默让位。
    if (!opts.force) {
      const callerOwner = String(process.env.HANDOFF_LANE || '').trim();
      const callerSession = String(process.env.BATON_SESSION_ID || '').trim();
      if (prior.owner && callerOwner !== prior.owner) {
        console.error('TRANSFER_NOT_AUTHORIZED: 当前 lane 非 Scope owner，拒绝无凭据移交（协调方授权请加 --force）。');
        process.exit(1);
      }
      if (prior.writerSession && callerSession !== prior.writerSession) {
        console.error('TRANSFER_NOT_AUTHORIZED: 当前会话非 Scope writerSession，拒绝无凭据移交（协调方授权请加 --force）。');
        process.exit(1);
      }
    }
    const transferred = writeScopeForWorktree(commonDir, targetPath, {
      owner: opts.owner,
      writerSession: opts.writerSession ?? '',
    });
    if (opts.json) {
      console.log(JSON.stringify({ ok: true, action: 'transfer', scope: transferred }, null, 2));
    } else {
      console.log(`✅ 已移交 Scope 写者锁: ${transferred.path} → owner=${transferred.owner} | writerSession=${transferred.writerSession || '-'}`);
    }
    return;
  }
  if (action !== 'show' && prior && (prior.paused || prior.baseSha)) {
    console.error('LEASE_PROTECTED: use pause, resume or renew');
    process.exit(1);
  }

  if (action === 'set') {
    const entries = parsePorcelainWorktrees(repoRoot);
    const matched = entries.find((e) => normalizePathKey(e.path) === normalizePathKey(targetPath));
    const saved = writeScopeForWorktree(commonDir, targetPath, {
      ticketId: sanitizeId(opts.positionals[0]) || matched?.ticketId || path.basename(targetPath),
      branch: matched?.shortBranch || '',
      owner: opts.owner,
      writerSession: opts.writerSession,
      include: opts.include.length ? opts.include : undefined,
      exclude: opts.exclude.length ? opts.exclude : undefined,
      ttlHours: opts.ttlHours,
    });
    if (opts.json) {
      console.log(JSON.stringify({ ok: true, action: 'set', scope: saved }, null, 2));
    } else {
      console.log(`✅ 已绑定 Worktree Scope: ${saved.path}`);
      console.log(`   include: [${saved.include.join(', ')}] | exclude: [${saved.exclude.join(', ')}]`);
    }
    return;
  }

  if (action === 'clear' || action === 'rm') {
    const removed = removeScopeForWorktree(commonDir, targetPath);
    if (opts.json) {
      console.log(JSON.stringify({ ok: true, action: 'clear', path: targetPath, removed }, null, 2));
    } else {
      console.log(removed ? `🧹 已清除 Scope 声明: ${targetPath}` : `ℹ️ 未找到 Scope 声明: ${targetPath}`);
    }
    return;
  }

  const scope = readScopeForWorktree(commonDir, targetPath);
  if (opts.json) {
    console.log(JSON.stringify({ ok: true, action: 'show', path: targetPath, scope }, null, 2));
  } else if (!scope) {
    console.log(`ℹ️ 暂无 Scope 声明: ${targetPath}`);
  } else {
    console.log(`📌 Worktree Scope (${scope.path}):`);
    console.log(`   owner=${scope.owner || '-'} | writerSession=${scope.writerSession || '-'} | include=[${(scope.include || []).join(', ')}] | exclude=[${(scope.exclude || []).join(', ')}] | ttl=${scope.ttlHours ?? 'default'}`);
  }
}

function resolveExistingRealpath(targetPath) {
  const abs = path.resolve(targetPath);
  try {
    return fs.realpathSync(abs);
  } catch {}
  const pending = [];
  let cur = abs;
  while (true) {
    const parent = path.dirname(cur);
    if (parent === cur) return abs;
    pending.unshift(path.basename(cur));
    cur = parent;
    if (fs.existsSync(cur)) {
      try {
        return path.join(fs.realpathSync(cur), ...pending);
      } catch {
        return abs;
      }
    }
  }
}

function readBranchFromGitDir(gitDir) {
  const headFile = path.join(gitDir, 'HEAD');
  if (!fs.existsSync(headFile)) return '';
  try {
    const raw = fs.readFileSync(headFile, 'utf-8').trim();
    if (raw.startsWith('ref: refs/heads/')) {
      return raw.slice('ref: refs/heads/'.length).trim();
    }
  } catch {}
  return '';
}

function resolveWorktreeFast(startDir) {
  const resolvedStart = resolveExistingRealpath(startDir);

  if (!process.env.GIT_DIR && !process.env.GIT_WORK_TREE) {
    let cur = resolvedStart;
    while (true) {
      const dotGit = path.join(cur, '.git');
      if (fs.existsSync(dotGit)) {
        try {
          const stat = fs.statSync(dotGit);
          if (stat.isDirectory()) {
            const gitDir = resolveExistingRealpath(dotGit);
            return {
              worktreeRoot: cur,
              gitDir,
              commonDir: gitDir,
              branch: readBranchFromGitDir(gitDir),
              usedGitFallback: false,
            };
          }
          if (stat.isFile()) {
            const content = fs.readFileSync(dotGit, 'utf-8');
            const m = content.match(/^gitdir:\s*(.+)$/m);
            if (m && m[1]) {
              const gitDir = resolveExistingRealpath(path.resolve(cur, m[1].trim()));
              const commonDirFile = path.join(gitDir, 'commondir');
              let commonDir = gitDir;
              if (fs.existsSync(commonDirFile)) {
                const relCommon = fs.readFileSync(commonDirFile, 'utf-8').trim();
                if (relCommon) {
                  commonDir = resolveExistingRealpath(path.resolve(gitDir, relCommon));
                }
              }
              return {
                worktreeRoot: cur,
                gitDir,
                commonDir,
                branch: readBranchFromGitDir(gitDir),
                usedGitFallback: false,
              };
            }
          }
        } catch {}
        break;
      }
      const parent = path.dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
  }

  const out = runGit(
    ['-C', resolvedStart, 'rev-parse', '--show-toplevel', '--git-common-dir', '--abbrev-ref', 'HEAD'],
    { ignoreError: true }
  );
  if (!out) {
    console.error(`❌ 错误: 目录不在 Git 仓库管理下: ${resolvedStart}`);
    process.exit(1);
  }
  const lines = out.split(/\r?\n/).map((l) => l.trim());
  const worktreeRoot = resolveExistingRealpath(lines[0] || resolvedStart);
  const commonDir = resolveExistingRealpath(path.resolve(resolvedStart, lines[1] || '.git'));
  const rawBranch = lines[2] || '';
  return {
    worktreeRoot,
    gitDir: commonDir,
    commonDir,
    branch: rawBranch === 'HEAD' ? '' : rawBranch,
    usedGitFallback: true,
  };
}

// 落位守卫：判定「当前树是否主工作树」「分支是否主干」「是否登记 scope」，
// 并按并发托管树数量决定默认策略（有并发→block，单树→warn），显式策略优先。
// 主工作树判定用 worktreeRoot === dirname(commonDir)：主树的公共 .git 直接位于工作树根；
// linked 树位于 <repo>/.worktrees/*。不能用 gitDir === commonDir——Git 钩子会设置 GIT_DIR，
// 此时 resolveWorktreeFast 走 fallback 并把 gitDir 置为 commonDir，会把托管树误判为主树。
function evaluatePlacementGuard(ctx, options = {}) {
  const { worktreeRoot, commonDir, branch, usedGitFallback } = ctx;
  const isMainWorktree = normalizePathKey(worktreeRoot) === normalizePathKey(path.dirname(commonDir));
  const isMainBranch = branch === 'main' || branch === 'master';
  const scope = options.scope ?? readScopeForWorktree(commonDir, worktreeRoot);
  const hasScope = Boolean(scope && (
    (scope.include && scope.include.length) ||
    (scope.exclude && scope.exclude.length) ||
    scope.ticketId || scope.branch
  ));

  const requested = String(options.mainWorktreePolicy || '').toLowerCase();
  let activeManagedWorktrees = 0;
  let policy = MAIN_WORKTREE_POLICIES.has(requested) ? requested : '';
  if (isMainWorktree && !isMainBranch) {
    if (!policy) {
      const { repoRoot } = getGitContext();
      activeManagedWorktrees = parsePorcelainWorktrees(repoRoot).filter((e) =>
        e.source === 'managed' && !e.prunable && !e.locked && fs.existsSync(e.path)
      ).length;
      policy = activeManagedWorktrees > 0 ? 'block' : 'warn';
    }
  } else if (!policy) {
    policy = 'warn';
  }

  const findings = [];
  if (isMainWorktree && !isMainBranch && policy !== 'allow') {
    findings.push({
      code: MAIN_WORKTREE_BRANCH_CODE,
      reason: MAIN_WORKTREE_BRANCH_REASON,
      level: policy,
      branch: branch || 'detached',
      activeManagedWorktrees,
      message: `主工作树停在非主干分支 ${branch || 'detached'}（活跃托管树 ${activeManagedWorktrees}，策略 ${policy}）；请用 baton-worktree create/allocate 隔离任务并将主工作树切回 main。`,
    });
  }
  if (!isMainBranch && !hasScope) {
    findings.push({
      code: UNREGISTERED_BRANCH_CODE,
      reason: UNREGISTERED_BRANCH_REASON,
      level: 'warn',
      branch: branch || 'detached',
      message: `分支 ${branch || 'detached'} 无对应 Scope 元数据，可能绕过 allocate/create 手工建立。`,
    });
  }

  return {
    isMainWorktree,
    isMainBranch,
    hasScope,
    policy,
    activeManagedWorktrees,
    findings,
    blocking: findings.filter((f) => f.level === 'block'),
    warnings: findings.filter((f) => f.level === 'warn'),
    usedGitFallback,
  };
}

function normalizeCheckFilePath(rawFile, worktreeRoot) {
  const trimmed = String(rawFile || '').trim();
  if (!trimmed) return '';
  if (path.isAbsolute(trimmed)) {
    const canon = resolveExistingRealpath(trimmed);
    return path.relative(worktreeRoot, canon).replace(/\\/g, '/');
  }
  return trimmed.replace(/\\/g, '/').replace(/^\.\//, '');
}

function getStagedFiles(worktreeRoot) {
  const out = runGit(
    ['-C', worktreeRoot, 'diff', '--cached', '--no-renames', '--name-only', '-z'],
    { raw: true }
  );
  if (!out) return [];
  return out.split('\0').filter(Boolean);
}

// 被 .gitignore 忽略的文件（.worktrees/、.workbuddy/ 等非仓库资产）不参与 main 保护与 scope include 约束。
function isGitIgnored(worktreeRoot, relFile) {
  if (!relFile) return false;
  return runGitOk(['check-ignore', '-q', '--', relFile], { cwd: worktreeRoot });
}

function findMainRepoRootForSession(directory) {
  const probeDir = resolveExistingRealpath(directory);
  if (!probeDir) return '';
  const common = runGit(['-C', probeDir, 'rev-parse', '--git-common-dir'], { ignoreError: true });
  if (!common) return '';
  let commonDir = path.resolve(probeDir, common);
  try { commonDir = fs.realpathSync(commonDir); } catch {}
  if (path.basename(commonDir) === '.git') return path.dirname(commonDir);
  return commonDir;
}

function readSessionLane(file) {
  try {
    if (!fs.existsSync(file)) return '';
    const data = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
    return data.lane ? String(data.lane).toLowerCase() : '';
  } catch {
    return '';
  }
}

function resolveLaneFromSession(sessionId, startDir) {
  if (!sessionId || !startDir || sessionId === 'global' || String(sessionId).startsWith('ppid-')) return '';
  const key = String(sessionId).replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!key) return '';
  // 两级回退：先读主仓根（老会话向后兼容），未命中再读当前工作树根。
  // 与 scope-hook.mjs / handoff hub 落点对齐。
  const candidates = [];
  const mainRoot = findMainRepoRootForSession(startDir);
  if (mainRoot) candidates.push(path.join(mainRoot, '.handoffs', '.sessions', `${key}.json`));
  candidates.push(path.join(startDir, '.handoffs', '.sessions', `${key}.json`));
  for (const file of new Set(candidates)) {
    const lane = readSessionLane(file);
    if (lane) return lane;
  }
  return '';
}

function resolveScopeCheckSessionId(opts = {}) {
  return String(
    opts.sessionId
    || process.env.BATON_SESSION_ID
    || process.env.CODEX_THREAD_ID
    || process.env.CODEX_SESSION_ID
    || process.env.WORKBUDDY_CONVERSATION_ID
    || process.env.WORKBUDDY_SESSION_ID
    || process.env.ANTIGRAVITY_CONVERSATION_ID
    || ''
  ).trim();
}

function runScopeCheck(opts = {}) {
  if (opts.hasFilesFlag && opts.staged) {
    console.error('❌ --staged 与 --files 不能同时使用，请二选一。');
    process.exit(2);
  }
  const startNs = process.hrtime.bigint();
  let targetDir;
  if (opts.path) {
    targetDir = path.resolve(opts.path);
  } else if (opts.positionals[0]) {
    const { repoRoot } = getGitContext();
    targetDir = resolveTargetWorktreePath(repoRoot, opts.positionals[0], null);
  } else {
    targetDir = process.cwd();
  }

  const { worktreeRoot, gitDir, commonDir, branch, usedGitFallback } = resolveWorktreeFast(targetDir);
  const isMainBranch = branch === 'main' || branch === 'master';

  let mode = 'working-tree';
  let checkedFiles = [];
  if (opts.hasFilesFlag) {
    mode = 'files';
    checkedFiles = [...new Set([...opts.files, ...opts.singleFiles]
      .map((f) => normalizeCheckFilePath(f, worktreeRoot)).filter(Boolean))];
  } else if (opts.staged) {
    mode = 'staged';
    checkedFiles = [...new Set(getStagedFiles(worktreeRoot))];
  } else {
    mode = 'working-tree';
    try {
      checkedFiles = [...new Set(parseStatusPorcelain(worktreeRoot).map((d) => d.file))];
    } catch (error) {
      if (!opts.json) throw error;
      console.log(JSON.stringify({engine:'baton-worktree-scope-check',ok:false,mode,error:error.message}));
      process.exitCode=2;
      return;
    }
  }

  const scope = readScopeForWorktree(commonDir, worktreeRoot);
  const hasScope = Boolean(
    scope && ((scope.include && scope.include.length > 0) || (scope.exclude && scope.exclude.length > 0))
  );

  const violations = [];
  if (scope?.paused) violations.push({file:'',reason:'lease_paused'});
  if (expired(scope)) violations.push({file:'',reason:'lease_expired'});
  if (scope?.baseSha && scope.branch !== branch) violations.push({file:'',reason:'lease_branch'});

  const placement = evaluatePlacementGuard(
    { worktreeRoot, gitDir, commonDir, branch, usedGitFallback },
    { scope, mainWorktreePolicy: opts.mainWorktreePolicy }
  );
  for (const finding of placement.blocking) {
    violations.push({ file: '', reason: finding.reason, code: finding.code });
  }

  const allowMain = opts.allowMain || [];
  let protectMainBlocked = false;

  // 被 .gitignore 忽略的文件（.worktrees/、.workbuddy/ 等非仓库资产）不参与 main 保护与 scope include 约束。
  // 仅显式 --file/--files 模式需要过滤：working-tree/staged 模式的文件来自 git status/diff，本身不含 ignored 文件。
  const trackedFiles = mode === 'files'
    ? checkedFiles.filter((f) => !isGitIgnored(worktreeRoot, f))
    : checkedFiles;

  const actualSession = resolveScopeCheckSessionId(opts);
  if (scope?.owner) {
    const explicitOwner = String(opts.owner || process.env.HANDOFF_LANE || '').trim().toLowerCase();
    // 与 scope-hook.mjs 对齐：显式 owner/HANDOFF_LANE 优先；缺省时从会话锁文件解析 lane。
    // 这样 pre-commit / 适配器在只提供 sessionId（或宿主会话 env）时不会误报 owner_mismatch。
    const actualOwner = explicitOwner || resolveLaneFromSession(actualSession, worktreeRoot);
    // 降级兜底：owner 仍为空意味着「会话 lane 解析失败」（而非确证越权）。若写者锁 session
    // 精确匹配 scope.writerSession，sessionId 本身已证明写者身份，不把解析失败误判成 owner_mismatch。
    // fail-closed 仅在 owner 非空且不匹配、或 session 不匹配时触发，不削弱越界拦截。
    const identityProvenBySession = !actualOwner && Boolean(scope.writerSession) && actualSession === scope.writerSession;
    if (actualOwner !== scope.owner && !identityProvenBySession) {
      violations.push({ file: '', reason: 'owner_mismatch' });
    }
  }
  if (scope?.writerSession) {
    if (actualSession !== scope.writerSession) violations.push({ file: '', reason: 'owner_mismatch' });
  }

  if (opts.protectMain && isMainBranch) {
    for (const file of trackedFiles) {
      const allowed = allowMain.length > 0 && matchesAnyPattern(file, allowMain);
      if (!allowed) {
        protectMainBlocked = true;
        violations.push({ file, reason: 'protected_main' });
      }
    }
  }

  if (hasScope) {
    const inc = scope.include || [];
    const exc = scope.exclude || [];
    const blockedFiles = new Set(violations.map((v) => v.file));
    for (const file of trackedFiles) {
      if (blockedFiles.has(file)) continue;
      const outsideInclude = inc.length > 0 && !matchesAnyPattern(file, inc);
      const hitExclude = exc.length > 0 && matchesAnyPattern(file, exc);
      if (outsideInclude || hitExclude) {
        violations.push({
          file,
          reason: hitExclude ? 'excluded' : 'outside_include',
        });
      }
    }
  } else if (opts.requireScope && !isMainBranch) {
    violations.push({ file: '', reason: 'missing_scope' });
  }

  const ok = violations.length === 0;
  const elapsedMs = Number((Number(process.hrtime.bigint() - startNs) / 1e6).toFixed(2));
  const report = {
    version: WORKTREE_VERSION,
    engine: 'baton-worktree-scope-check',
    fallback: usedGitFallback,
    ok,
    mode,
    worktree: {
      path: worktreeRoot,
      branch: branch || 'detached',
      isMainBranch,
    },
    checkedFiles,
    scope: scope ? {
      owner: scope.owner || '',
      writerSession: scope.writerSession || '',
      include: scope.include || [],
      exclude: scope.exclude || [],
      ttlHours: scope.ttlHours ?? null,
    } : null,
    protectMain: {
      enabled: Boolean(opts.protectMain),
      allow: allowMain,
      blocked: protectMainBlocked,
    },
    requireScope: Boolean(opts.requireScope),
    mainWorktreeGuard: {
      isMainWorktree: placement.isMainWorktree,
      policy: placement.policy,
      activeManagedWorktrees: placement.activeManagedWorktrees,
    },
    findings: placement.findings,
    warnings: placement.warnings.map((f) => ({ code: f.code, reason: f.reason, file: '' })),
    violations,
    elapsedMs,
  };

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
    process.exitCode=ok ? 0 : 1;
    return;
  }

  for (const warning of report.warnings) {
    console.warn(`⚠️ ${warning.code}: ${placement.findings.find((f) => f.code === warning.code)?.message || ''}`);
  }
  if (ok) {
    const note = !hasScope && !opts.protectMain ? '（未声明 scope，默认放行）' : '';
    console.log(`✅ Scope 校验通过 [${mode}] (${checkedFiles.length} 个文件, 分支: ${report.worktree.branch}, ${elapsedMs}ms)${note}`);
    process.exit(0);
  }

  console.error(`❌ Scope 校验阻断 [${mode}] (分支: ${report.worktree.branch}, 违规: ${violations.length} 项):`);
  for (const v of violations) {
    if (v.reason === 'owner_mismatch') {
      console.error('  - [owner_mismatch: 当前 lane 或会话不匹配 Scope 唯一写入方]');
    } else if (v.reason === 'protected_main') {
      console.error(`  - ${v.file} [protected_main: 禁止直接修改主干分支，未命中 --allow-main 白名单]`);
    } else if (v.reason === 'missing_scope') {
      console.error('  - [missing_scope: 当前特性分支未声明 Scope，--require-scope 已阻断]');
    } else if (v.reason === 'main_worktree_branch') {
      console.error(`  - [${MAIN_WORKTREE_BRANCH_CODE}: 主工作树停在非主干分支 ${report.worktree.branch}，存在并发托管树时禁止]`);
    } else if (v.reason === 'excluded') {
      console.error(`  - ${v.file} [excluded: 命中排除规则 exclude=[${(scope?.exclude || []).join(', ')}]]`);
    } else {
      console.error(`  - ${v.file} [outside_include: 超出允许范围 include=[${(scope?.include || []).join(', ')}]]`);
    }
  }
  if (violations.some((v) => v.reason === 'owner_mismatch')) {
    console.error('  👉 由 Scope owner 使用 baton-worktree scope transfer <ticket-id> --owner <lane> [--session-id <id>] 显式移交唯一写入权。');
  } else if (violations.some((v) => v.reason === 'main_worktree_branch')) {
    console.error('  👉 请为任务分配独立工作树: baton-worktree create feat/<scope>/<desc> --scope "<globs>"，并把主工作树切回 main。');
  } else if (protectMainBlocked) {
    console.error('  👉 请为任务分配独立工作树: baton-worktree allocate <ticket-id> --scope "<globs>"');
  } else if (violations.some((v) => v.reason === 'missing_scope')) {
    console.error('  👉 请先声明当前工作树 Scope: baton-worktree scope set --include "<globs>"');
  } else {
    console.error('  👉 查看或调整当前工作树 Scope: baton-worktree scope show');
  }
  process.exit(1);
}

// 落位守卫独立入口：供 repo 级 post-checkout / pre-commit 调用，只做分支与登记判定，不触碰文件。
function runGuard(options = {}) {
  const targetDir = options.path ? path.resolve(options.path) : process.cwd();
  const ctx = resolveWorktreeFast(targetDir);
  const placement = evaluatePlacementGuard(ctx, { mainWorktreePolicy: options.mainWorktreePolicy });
  const ok = placement.blocking.length === 0;
  const report = {
    version: WORKTREE_VERSION,
    engine: 'baton-worktree-guard',
    fallback: ctx.usedGitFallback,
    ok,
    worktree: {
      path: ctx.worktreeRoot,
      branch: ctx.branch || 'detached',
      isMainWorktree: placement.isMainWorktree,
      isMainBranch: placement.isMainBranch,
    },
    policy: placement.policy,
    activeManagedWorktrees: placement.activeManagedWorktrees,
    findings: placement.findings,
    violations: placement.blocking.map((f) => ({ file: '', reason: f.reason, code: f.code })),
    warnings: placement.warnings.map((f) => ({ file: '', reason: f.reason, code: f.code })),
  };

  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = ok ? 0 : 1;
    return;
  }

  for (const finding of placement.warnings) console.warn(`⚠️ ${finding.code}: ${finding.message}`);
  if (ok) {
    console.log(`✅ Worktree 落位校验通过 (${report.worktree.path}, 分支 ${report.worktree.branch}, 策略 ${placement.policy})`);
    process.exit(0);
  }
  for (const finding of placement.blocking) console.error(`❌ ${finding.code}: ${finding.message}`);
  console.error(`  👉 baton-worktree create feat/<scope>/<desc> --scope "<globs>" 隔离任务并切回 main；确需豁免加 --main-worktree-policy allow。`);
  process.exit(1);
}

function status(ticketId) {
  if (!ticketId) {
    console.error('❌ 用法: baton-worktree status <ticket-id>');
    process.exit(2);
  }
  const cleanId = sanitizeId(ticketId);
  const { repoRoot } = getGitContext();
  const targetPath = path.join(repoRoot, '.worktrees', cleanId);

  if (!fs.existsSync(targetPath)) {
    console.error(`❌ 未找到工单 [${cleanId}] 的隔离目录: ${targetPath}`);
    process.exit(1);
  }

  console.log(`\n🔍 工单 [${cleanId}] 隔离区改动状态 (${targetPath}):`);
  const statusOut = runGit(['-C', targetPath, 'status', '--short'], { ignoreError: true });
  if (!statusOut) {
    console.log('  (工作目录干净，无未提交改动)\n');
  } else {
    console.log(statusOut + '\n');
  }
}

function cleanAll(options = {}) {
  const { repoRoot } = getGitContext();
  const worktreeBase = path.join(repoRoot, '.worktrees');
  if (!fs.existsSync(worktreeBase)) {
    console.log('ℹ️ 无隔离目录需要清理。');
    return;
  }

  const items = fs.readdirSync(worktreeBase);
  console.log(`🧹 正在扫描并清理 ${items.length} 个工作区...`);
  for (const item of items) {
    prune(item, options);
  }
  console.log('✅ 全部清理完毕。\n');
}

function findNewerThan(rootDir, markerFile) {
  const markerMtime = fs.statSync(markerFile).mtimeMs;
  const touched = [];
  const walk = (dir) => {
    let items;
    try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const item of items) {
      const p = path.join(dir, item.name);
      try {
        const st = fs.statSync(p);
        if (st.mtimeMs > markerMtime) touched.push(p);
      } catch {}
      if (item.isDirectory()) walk(p);
    }
  };
  walk(rootDir);
  return touched;
}

function verifyZeroWrite(worktreeArg, options = {}) {
  const shadowRel = options.shadow || [];
  const cmd = options.cmd || [];
  const json = Boolean(options.json);
  if (!worktreeArg || cmd.length === 0) {
    console.error('❌ 用法: baton-worktree verify-zero-write <worktree-dir> [--shadow <relpath>]... -- <cmd> [args...]');
    process.exit(2);
  }
  const W = path.resolve(worktreeArg);
  if (!fs.existsSync(W) || !fs.statSync(W).isDirectory()) {
    console.error(`❌ 目标工作树目录不存在: ${W}`);
    process.exit(2);
  }

  const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-write-'));
  try {
    const [home, xdgConfig, xdgCache, tmp, out, shadowDir] = ['home', 'xdg-config', 'xdg-cache', 'tmp', 'out', 'shadow']
      .map((d) => path.join(TMP_ROOT, d));
    for (const d of [home, xdgConfig, xdgCache, tmp, out, shadowDir]) fs.mkdirSync(d, { recursive: true });

    // 影子副本：把可写运行态文件物化到隔离目录，避免校验命令写回目标树。
    for (const rel of shadowRel) {
      const src = path.join(W, rel);
      if (!fs.existsSync(src)) {
        console.error(`❌ shadow 源不存在: ${src}`);
        process.exit(2);
      }
      const dst = path.join(shadowDir, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.cpSync(src, dst, { recursive: true });
    }

    // 标记当前时刻，等效 `find "$W" -newer "$MARKER"`：命令执行后的写入 mtime 严格晚于标记即视为对目标树写入。
    // 高分辨率 mtime（macOS APFS / 现代 ext4 / NTFS）下无需 sleep 即可精确判别。
    const marker = path.join(TMP_ROOT, 'marker');
    fs.writeFileSync(marker, '', 'utf8');
    const now = new Date();
    fs.utimesSync(marker, now, now);

    const env = {
      ...process.env,
      HOME: home,
      XDG_CONFIG_HOME: xdgConfig,
      XDG_CACHE_HOME: xdgCache,
      TMPDIR: tmp,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_OPTIONAL_LOCKS: '0',
      ZERO_WRITE_OUT_DIR: out,
      ZERO_WRITE_SHADOW_DIR: shadowDir,
    };
    let cmdStatus = 0;
    try {
      execFileSync(cmd[0], cmd.slice(1), { cwd: W, env, stdio: 'inherit' });
    } catch (err) {
      cmdStatus = typeof err.status === 'number' ? err.status : 1;
    }

    const touched = findNewerThan(W, marker);
    if (touched.length > 0) {
      if (json) {
        console.log(JSON.stringify({ engine: 'baton-worktree-verify-zero-write', ok: false, worktree: W, touched, cmdStatus }));
      } else {
        console.error(`ZERO_WRITE_VIOLATION: 目标工作树在校验期间被写入 (${W}):`);
        for (const t of touched) console.error(`  - ${t}`);
      }
      process.exit(1);
    }
    if (cmdStatus !== 0) {
      if (json) {
        console.log(JSON.stringify({ engine: 'baton-worktree-verify-zero-write', ok: true, worktree: W, touched: [], cmdStatus }));
      } else {
        console.error(`ZERO_WRITE_PASS (目标工作树零写入)，但校验命令退出码 ${cmdStatus}`);
      }
      process.exit(cmdStatus);
    }
    if (json) {
      console.log(JSON.stringify({ engine: 'baton-worktree-verify-zero-write', ok: true, worktree: W, touched: [], cmdStatus: 0 }));
    } else {
      console.log(`ZERO_WRITE_PASS: verified 0 writes in ${W}`);
    }
  } finally {
    try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }); } catch {}
  }
}

function showHelp() {
  console.log(`
Baton Worktree CLI — Agent 物理隔离调度引擎 (units/worktree v${WORKTREE_VERSION})

用法:
  baton-worktree allocate <ticket-id> [--base <branch>] [--scope <globs>] [--exclude <globs>] [--ttl-hours <n>] [--owner <lane>] [--link-runtime <dir>]... [--json]
      为指定工单分配独立的物理工作区 (.worktrees/<ticket-id>)，
      自动维护 .gitignore、挂载依赖缓存软链并可选绑定 Scope 约束。

  baton-worktree create <type>/<scope>/<desc> [--slug <slug>] [--base <ref>] [--owner <lane>] [--session-id <id>] [--include <globs>] [--exclude <globs>] [--ttl-hours <n>] [--link-runtime <dir>]... [--json]
      以三段式分支（feat/fix/docs/test/chore/arch）创建托管 Worktree，硬拦截 main/master，
      强制落仓内 .worktrees/<slug> 并软链共享运行时（.venv 及可扩展目录）。

  baton-worktree prune <ticket-id|路径> [--force] [--delete-branch] [--json]
      安全回收指定工作区（托管或 legacy-external 原地清理）、关联分支及 Scope 元数据。

  baton-worktree list [--all] [--base <ref>] [--ttl-hours <n>] [--json]
      列出当前仓库活跃隔离工作区（--all 包含 .codex/worktrees、兄弟目录等外部 worktree）。

  baton-worktree audit [--base <ref>] [--ttl-hours <n>] [--strict] [--fail-on <types>] [--json]
      全景巡检全部 worktree（含外部目录）：ahead/behind、僵尸树、dirty 数、TTL 超期、
      Scope 越界修改与跨 worktree 热点文件重叠预警；--strict 另将仓外且无 scope 元数据的树
      标为 unregistered 阻断（显式 --fail-on 时维持原精确语义）。

  baton-worktree verify-zero-write <worktree-dir> [--shadow <relpath>]... -- <cmd> [args...]
      零写复核：外置 /tmp、隔离 HOME/XDG_*/GIT_CONFIG_GLOBAL、默认 GIT_OPTIONAL_LOCKS=0，
      可选影子副本，并用 find "$W" -newer "$MARKER" 实证目标工作树零写入。

  baton-worktree scope <pause|resume|renew> ID --owner LANE [--path PATH] [--ttl-hours N] [--json]
  baton-worktree scope <set|show|clear> [<ticket-id>] [--path <dir>] [--include <globs>] [--exclude <globs>] [--ttl-hours <n>] [--owner <lane>] [--session-id <id>] [--json]
      管理指定 worktree 的允许修改文件范围声明（存放在 .git 公共目录，零工作区污染）。

  baton-worktree scope transfer <ticket-id> --owner <lane> [--session-id <id>] [--force] [--json]
      仅移交 Scope 写者锁（owner/writerSession），baseSha 非空 / paused 也放行；--force 为协调方授权（免持锁自证）。

  baton-worktree scope check [<ticket-id>] [--path <dir>] [--staged] [--files <p1,p2,...>] [--file <path> ...] [--owner <lane>] [--session-id <id>] [--protect-main] [--allow-main <globs>] [--require-scope] [--main-worktree-policy <allow|warn|block>] [--json]
      单工作树快速 Scope 与主干写保护拦截（适用于 Git pre-commit 与 AI Agent PreToolUse）；
      只校验目标 worktree，绝不因同仓其他并行 worktree 状态误报；附加落位守卫判定。

  baton-worktree guard [--path <dir>] [--main-worktree-policy <allow|warn|block>] [--json]
      落位守卫独立入口（供 post-checkout / pre-commit 调用）：主工作树停在非 main/master 分支时
      给出 MAIN_WORKTREE_NON_MAIN_BRANCH；有活跃 .worktrees/* 并发树默认阻断，单树默认告警；
      非主干且无 Scope 元数据时告警 UNREGISTERED_FEATURE_BRANCH。

  baton-worktree status <ticket-id>
      检视指定隔离区内的代码变更状态。

  baton-worktree clean-all [--force]
      清理当前仓库所有的 Agent 隔离区。

  baton-worktree delivery --json    只读核对策略、工作树、运行时、PR 与 CI
  baton-worktree help
      显示帮助信息。
`);
}

function parseCliArgsStrict(argv) {
  const parsed = parseCliArgs(argv, {
    booleanFlags: ['--json', '--force', '-f', '--all', '-a', '--strict', '--staged', '--protect-main', '--require-scope', '--delete-branch'],
    valueFlags: ['--base', '--ttl-hours', '--scope', '--include', '--exclude', '--owner', '--session-id', '--path', '--fail-on', '--files', '--file', '--allow-main', '--slug', '--link-runtime', '--shadow', '--main-worktree-policy'],
  });
  if (!parsed.ok) {
    console.error(`❌ ${parsed.message}`);
    process.exit(2);
  }
  let ttlHours;
  if (parsed.values['--ttl-hours'] !== undefined) {
    const n = Number(parsed.values['--ttl-hours']);
    if (!Number.isFinite(n) || n < 0) {
      console.error(`❌ 无效的 --ttl-hours 取值: ${parsed.values['--ttl-hours']}`);
      process.exit(2);
    }
    ttlHours = n;
  }
  let mainWorktreePolicy;
  if (parsed.values['--main-worktree-policy'] !== undefined) {
    const policy = String(parsed.values['--main-worktree-policy']).toLowerCase();
    if (!MAIN_WORKTREE_POLICIES.has(policy)) {
      console.error(`❌ 无效的 --main-worktree-policy 取值: ${parsed.values['--main-worktree-policy']}（须为 allow | warn | block）`);
      process.exit(2);
    }
    mainWorktreePolicy = policy;
  }
  const include = [];
  for (const val of [...(parsed.multiValues['--scope'] || []), ...(parsed.multiValues['--include'] || [])]) {
    include.push(...parsePatterns(val));
  }
  const exclude = [];
  for (const val of (parsed.multiValues['--exclude'] || [])) {
    exclude.push(...parsePatterns(val));
  }
  const hasFilesFlag = (parsed.multiValues['--files'] || []).length > 0
    || (parsed.multiValues['--file'] || []).length > 0;
  const files = [];
  for (const val of (parsed.multiValues['--files'] || [])) {
    files.push(...parsePatterns(val));
  }
  const singleFiles = (parsed.multiValues['--file'] || []).map((val) => String(val).trim()).filter(Boolean);
  const allowMain = [];
  for (const val of (parsed.multiValues['--allow-main'] || [])) {
    allowMain.push(...parsePatterns(val));
  }
  return {
    json: parsed.flags.has('--json'),
    force: parsed.flags.has('--force') || parsed.flags.has('-f'),
    all: parsed.flags.has('--all') || parsed.flags.has('-a'),
    strict: parsed.flags.has('--strict'),
    staged: parsed.flags.has('--staged'),
    protectMain: parsed.flags.has('--protect-main'),
    requireScope: parsed.flags.has('--require-scope'),
    base: parsed.values['--base'],
    ttlHours,
    mainWorktreePolicy,
    include,
    exclude,
    hasFilesFlag,
    files,
    singleFiles,
    allowMain,
    owner: parsed.values['--owner'],
    writerSession: parsed.values['--session-id'],
    sessionId: parsed.values['--session-id'],
    path: parsed.values['--path'],
    failOn: parsed.values['--fail-on'],
    slug: parsed.values['--slug'],
    linkRuntime: parsed.multiValues['--link-runtime'] || [],
    deleteBranch: parsed.flags.has('--delete-branch'),
    shadow: parsed.multiValues['--shadow'] || [],
    cmd: parsed.passthrough,
    positionals: parsed.positionals,
  };
}

const args = process.argv.slice(2);
if (hasVersionFlag(args) || args[0] === 'version') {
  console.log(`baton-worktree CLI · v${WORKTREE_VERSION} (units/worktree)`);
  process.exit(0);
}
if (args.length === 0 || hasHelpFlag(args) || args[0] === 'help') {
  showHelp();
  process.exit(0);
}

const command = args[0];
const parsedOpts = command === 'scope' ? null : parseCliArgsStrict(args.slice(1));

switch (command) {
  case 'delivery': {
    const {repoRoot,commonDir} = getGitContext();
    const root = fs.realpathSync(runGit(['rev-parse','--show-toplevel']));
    const result = inspectDelivery({root,scope:readScopeForWorktree(commonDir,root),
      entries:parsePorcelainWorktrees(repoRoot),matches:matchesAnyPattern,version:WORKTREE_VERSION});
    console.log(JSON.stringify(result));
    process.exitCode = result.ok ? 0 : 1;
    break;
  }
  case 'allocate':
  case 'alloc':
    try { allocate(parsedOpts.positionals[0], parsedOpts); }
    catch (e) {
      console.error(JSON.stringify({ok:false,error:e.code || e.message}));
      process.exitCode = 1;
    }
    break;
  case 'create':
    try { create(parsedOpts.positionals[0], parsedOpts); }
    catch (e) {
      console.error(JSON.stringify({ok:false,error:e.code || e.message}));
      process.exitCode = 1;
    }
    break;
  case 'verify-zero-write':
    verifyZeroWrite(parsedOpts.positionals[0], {
      shadow: parsedOpts.shadow,
      cmd: parsedOpts.cmd,
      json: parsedOpts.json,
    });
    break;
  case 'prune':
  case 'rm':
    prune(parsedOpts.positionals[0], parsedOpts);
    break;
  case 'list':
  case 'ls':
    list(parsedOpts);
    break;
  case 'audit':
    runAudit(parsedOpts);
    break;
  case 'guard':
    runGuard(parsedOpts);
    break;
  case 'scope':
    handleScopeCommand(args.slice(1));
    break;
  case 'status':
    status(parsedOpts.positionals[0]);
    break;
  case 'clean-all':
    cleanAll(parsedOpts);
    break;
  default:
    console.error(`❌ 未知命令: ${command}`);
    showHelp();
    process.exit(2);
}
