import fs from 'node:fs';
import path from 'node:path';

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
    const d = rawDir.trim().replace(/^"+|"+$/g, '');
    if (!d) continue;
    for (const ext of exts) {
      const p = path.join(d, binName + ext);
      try {
        const st = fs.statSync(p);
        if (st.isFile()) {
          if (isWin) return p;
          fs.accessSync(p, fs.constants.X_OK);
          return p;
        }
      } catch {}
    }
  }
  return null;
}

/**
 * Determine whether a binary path or wrapper shim (.cmd/.bat/.ps1/POSIX shell)
 * resolves to the central ReasonWeave Baton engine.
 * Supports symlinks, literal engine paths, npm/pnpm/yarn relative shims
 * (%dp0%, %~dp0, $basedir, $PSScriptRoot), and Windows junctions via realpathSync.
 */
export function resolvesToEngine(binPath, engine, options = {}) {
  if (!binPath || !engine) return false;
  const platform = options.platform ?? process.platform;
  const isWin = platform === 'win32';

  let engineReal = engine;
  try { engineReal = fs.realpathSync(engine); } catch {}
  const normEngine = normalizeForCompare(engineReal, platform);
  const normEngineRaw = normalizeForCompare(engine, platform);

  try {
    const real = fs.realpathSync(binPath);
    const normReal = normalizeForCompare(real, platform);
    if (normReal === normEngine || normReal === normEngineRaw) return true;
  } catch {}

  const ext = path.extname(binPath).toLowerCase();
  const isTextShim = isWin || ['.cmd', '.bat', '.ps1', '.sh', ''].includes(ext);
  if (!isTextShim || ext === '.exe') return false;

  try {
    const stat = fs.statSync(binPath);
    if (!stat.isFile() || stat.size > 256 * 1024) return false;
    const content = fs.readFileSync(binPath, 'utf8');
    if (content.includes('\u0000')) return false;

    const normContent = content.replace(/[\\/]+/g, '/');
    const caseInsensitive = isWin || ext === '.cmd' || ext === '.bat' || ext === '.ps1';
    const contentForLiteral = caseInsensitive ? normContent.toLowerCase() : normContent;
    const targetA = caseInsensitive ? normEngine.toLowerCase() : normEngine;
    const targetB = caseInsensitive ? normEngineRaw.toLowerCase() : normEngineRaw;
    if (contentForLiteral.includes(targetA) || contentForLiteral.includes(targetB)) {
      return true;
    }

    const shimDirs = new Set([path.dirname(binPath)]);
    try { shimDirs.add(path.dirname(fs.realpathSync(binPath))); } catch {}

    const baseVar = '(?:%dp0%|%~dp0|\\$\\{?basedir\\}?|\\$PSScriptRoot|\\$\\(dirname\\s+["\']?\\$0["\']?\\))';
    const relVarRe = new RegExp(
      `(?:"${baseVar}[\\\\/]?([^"\\r\\n]+)"|'${baseVar}[\\\\/]?([^'\\r\\n]+)'|${baseVar}[\\\\/]?([^\\s"'\`;|&<>\\r\\n]+))`,
      'gi'
    );
    let m;
    while ((m = relVarRe.exec(content)) !== null) {
      const relRaw = m[1] || m[2] || m[3];
      if (!relRaw) continue;
      const rel = relRaw.replace(/[\\/]+/g, path.sep);
      for (const shimDir of shimDirs) {
        const candidate = path.resolve(shimDir, rel);
        const normCand = normalizeForCompare(candidate, platform);
        if (normCand === normEngine || normCand === normEngineRaw) return true;
        try {
          const resolved = fs.realpathSync(candidate);
          const normResolved = normalizeForCompare(resolved, platform);
          if (normResolved === normEngine || normResolved === normEngineRaw) return true;
        } catch {}
      }
    }
  } catch {}

  return false;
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
