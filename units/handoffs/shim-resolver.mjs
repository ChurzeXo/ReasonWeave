import fs from 'node:fs';
import path from 'node:path';

// Retry transient NTFS locks only. Permission denials and exhausted retries propagate.
export function withFileRetry(operation, retries = 3) {
  for (let attempt = 0; ; attempt++) {
    try { return operation(); }
    catch (err) {
      if (!['EBUSY', 'EPERM'].includes(err.code) || attempt >= retries) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50 * 2 ** attempt);
    }
  }
}

/**
 * Normalize a filesystem path for cross-platform comparison.
 * Converts slashes to forward slashes and lowercases Windows or drive-letter paths.
 */
function normalizeForCompare(targetPath, platform = process.platform) {
  const normalized = path.normalize(String(targetPath || '')).replace(/[\\/]+/g, '/').replace(/\/$/, '');
  if (platform === 'win32' || /^[a-z]:\//i.test(normalized)) {
    return normalized.toLowerCase();
  }
  return normalized;
}

/**
 * Check whether `dir` is present in `PATH`, handling Windows case-insensitivity,
 * trailing separators, and quoted PATH segments.
 */
export function isDirInPath(dir, envPath = process.env.PATH || '', platform = process.platform) {
  const target = normalizeForCompare(dir, platform);
  if (!target) return false;
  const sep = (platform === 'win32' && (process.platform === 'win32' || String(envPath).includes(';')))
    ? ';'
    : path.delimiter;
  return String(envPath || '')
    .split(sep)
    .map(s => s.trim().replace(/^"+|"+$/g, ''))
    .filter(Boolean)
    .some(entry => normalizeForCompare(entry, platform) === target);
}

/**
 * Check whether `candidatePath` is inside `parentDir` (case-insensitive on Windows).
 */
export function isUnderDir(candidatePath, parentDir, platform = process.platform) {
  const normCand = normalizeForCompare(candidatePath, platform);
  const normParent = normalizeForCompare(parentDir, platform);
  if (!normCand || !normParent) return false;
  return normCand === normParent || normCand.startsWith(normParent + '/');
}

/**
 * Resolve an executable command in PATH (cross-platform: Windows PATHEXT + .ps1 + extensionless,
 * POSIX executable permission bit).
 */
export function whichBin(binName, options = {}) {
  return binCandidates(binName, options).find(c => !c.error)?.file ?? null;
}

export function binCandidates(binName, options = {}) {
  const results = [];
  const platform = options.platform ?? process.platform;
  const envPath = options.envPath ?? process.env.PATH ?? '';
  const pathext = options.pathext ?? process.env.PATHEXT;
  const isWin = platform === 'win32';
  const sep = (isWin && (process.platform === 'win32' || String(envPath).includes(';')))
    ? ';'
    : path.delimiter;

  let exts;
  if (isWin) {
    exts = pathext
      ? pathext.split(';').map(e => e.trim().toLowerCase()).filter(Boolean)
      : ['.cmd', '.bat', '.ps1', '.exe'];
    if (!exts.includes('.ps1')) exts.push('.ps1');
    if (!exts.includes('')) exts.push('');
  } else {
    exts = [''];
  }

  for (const rawDir of String(envPath || '').split(sep)) {
    const d = isWin ? rawDir.trim().replace(/^"+|"+$/g, '') : rawDir || '.';
    if (!d) continue;
    for (const ext of exts) {
      const file = path.resolve(options.cwd ?? process.cwd(), d, binName + ext);
      try {
        const st = withFileRetry(() => fs.lstatSync(file, { throwIfNoEntry: false }));
        if (!st || !fs.statSync(file).isFile()) continue;
        if (!isWin) fs.accessSync(file, fs.constants.X_OK);
        results.push({ file });
      } catch (err) {
        results.push({ file, error: err.code });
      }
    }
  }
  return results;
}

/**
 * Determine whether a binary path or wrapper shim (.cmd/.bat/.ps1/POSIX shell)
 * resolves to the central ReasonWeave Baton engine.
 * Supports symlinks, literal engine paths, npm/pnpm/yarn relative shims
 * (%dp0%, %~dp0, $basedir, $PSScriptRoot), and Windows junctions via realpathSync.
 */
export function resolvesToEngine(binPath, engine, options = {}) {
  try {
    const target = shimTarget(binPath);
    return normalizeForCompare(target, options.platform) ===
      normalizeForCompare(fs.realpathSync(engine), options.platform);
  } catch {
    return false;
  }
}

// Read wrappers as data. Reject ambiguous branches and commented-out targets.
export function shimTarget(file) {
  const real = fs.realpathSync(file);
  if (real.endsWith('.mjs') || real.endsWith('.exe') || fs.statSync(real).size > 262144) return real;
  const targets = new Set();
  for (const line of withFileRetry(() => fs.readFileSync(real, 'utf8')).split(/\r?\n/)) {
    if (/^\s*(?:#|::|@?rem\b)/i.test(line)) continue;
    if (!/(?:node(?:\.exe)?|%_prog%|\$prog)\b|%_prog%/i.test(line)) continue;
    for (const match of line.matchAll(/"([^"]+?\.mjs)"|'([^']+?\.mjs)'|([^\s"']+\.mjs)(?=\s|$)/gi)) {
      const raw = match[1] || match[2] || match[3];
      const relative = raw.replace(/^(?:%dp0%|%~dp0|\$\{?basedir\}?|\$PSScriptRoot|\$\(dirname\s+["']?\$0["']?\))[\\/]?/i, '');
      const target = relative === raw ? raw : path.resolve(path.dirname(file), relative.replace(/[\\/]+/g, path.sep));
      if (path.isAbsolute(target)) targets.add(fs.realpathSync(target));
    }
  }
  return targets.size === 1 ? [...targets][0] : real;
}

/**
 * Inspect shim health for `baton` or `handoff`, checking PATH resolution first
 * and verifying target content instead of blindly trusting file existence.
 */
export function inspectShimStatus({
  binName,
  dir,
  engine,
  platform = process.platform,
  envPath = process.env.PATH || '',
  pathext = process.env.PATHEXT,
}) {
  const isWin = platform === 'win32';
  const localCand = isWin ? path.join(dir, `${binName}.cmd`) : path.join(dir, binName);
  const inPathBin = whichBin(binName, { platform, envPath, pathext });

  if (inPathBin) {
    if (resolvesToEngine(inPathBin, engine, { platform })) {
      return {
        status: 'ok',
        path: inPathBin,
        engine,
        message: `✅ [Shim 正常] ${inPathBin} → ${engine}`,
      };
    }
    const localOk = fs.existsSync(localCand) && resolvesToEngine(localCand, engine, { platform });
    return {
      status: 'mismatch',
      path: inPathBin,
      engine,
      message: localOk
        ? `⚠️ [Shim 被遮蔽] PATH 命中 ${inPathBin} 未指向本引擎（遮蔽了有效的 ${localCand}）`
        : `⚠️ [Shim 需同步] ${inPathBin} 未指向本引擎`,
    };
  }

  let localExists = false;
  try {
    fs.lstatSync(localCand);
    localExists = true;
  } catch {}

  if (localExists) {
    if (resolvesToEngine(localCand, engine, { platform })) {
      return {
        status: 'not_in_path',
        path: localCand,
        engine,
        message: `⚠️ [Shim 未入 PATH] ${localCand} → ${engine}（当前 PATH 解析不到，请将 ${dir} 加入 PATH）`,
      };
    }
    return {
      status: 'mismatch',
      path: localCand,
      engine,
      message: `⚠️ [Shim 需同步] ${localCand} 未指向本引擎`,
    };
  }

  return {
    status: 'missing',
    path: localCand,
    engine,
    message: `ℹ️ [Shim 未创建] ${localCand}`,
  };
}
