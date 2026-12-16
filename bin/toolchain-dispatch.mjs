import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isUnderDir } from '../units/handoffs/shim-resolver.mjs';

export const EXACT_VERSION_RE = /^\d+\.\d+\.\d+$/;

export function isDirectExecution(importMetaUrl) {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(importMetaUrl));
  } catch {
    return false;
  }
}

export function getVersionsRoot(env = process.env, homedir = os.homedir()) {
  const customHome = env?.REASONWEAVE_HOME && String(env.REASONWEAVE_HOME).trim();
  if (customHome) {
    return path.join(path.resolve(customHome), 'versions');
  }
  return path.join(homedir, '.reasonweave', 'versions');
}

export function getVersionLayout(version, options = {}) {
  const {
    platform = process.platform,
    env = process.env,
    homedir = os.homedir(),
    prefixDir: explicitPrefixDir,
  } = options;
  if (!EXACT_VERSION_RE.test(String(version || ''))) {
    throw new Error(`Invalid exact ReasonWeave version: ${version}`);
  }
  const prefixDir = explicitPrefixDir
    ? path.resolve(explicitPrefixDir)
    : path.join(getVersionsRoot(env, homedir), version);
  const isWin = platform === 'win32';
  const binDir = isWin ? prefixDir : path.join(prefixDir, 'bin');
  const pkgDir = isWin
    ? path.join(prefixDir, 'node_modules', 'reasonweave')
    : path.join(prefixDir, 'lib', 'node_modules', 'reasonweave');
  return { version, prefixDir, binDir, pkgDir, platform };
}

export function findGitRoot(startDir = process.cwd()) {
  let dir = path.resolve(startDir);
  while (true) {
    if (fs.lstatSync(path.join(dir, '.git'), { throwIfNoEntry: false })) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function findRepoPin(startDir = process.cwd()) {
  let dir = path.resolve(startDir);
  while (true) {
    const configPath = path.join(dir, '.reasonweave', 'consumer.json');
    const st = fs.lstatSync(configPath, { throwIfNoEntry: false });
    if (st && st.isFile()) {
      let raw;
      try {
        raw = fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, '');
      } catch (err) {
        return {
          repoRoot: dir,
          configPath,
          config: null,
          version: null,
          valid: false,
          error: `READ_FAILED: ${err.code || err.message}`,
        };
      }
      let config;
      try {
        config = JSON.parse(raw);
      } catch {
        return {
          repoRoot: dir,
          configPath,
          config: null,
          version: null,
          valid: false,
          error: 'INVALID_JSON',
        };
      }
      if (!config || typeof config !== 'object' || Array.isArray(config)) {
        return {
          repoRoot: dir,
          configPath,
          config: null,
          version: null,
          valid: false,
          error: 'INVALID_SCHEMA',
        };
      }
      if ('version' in config) {
        if (typeof config.version !== 'string' || !EXACT_VERSION_RE.test(config.version)) {
          return {
            repoRoot: dir,
            configPath,
            config,
            version: typeof config.version === 'string' ? config.version : String(config.version),
            valid: false,
            error: 'INVALID_VERSION',
          };
        }
        return {
          repoRoot: dir,
          configPath,
          config,
          version: config.version,
          valid: true,
          error: null,
        };
      }
      return {
        repoRoot: dir,
        configPath,
        config,
        version: null,
        valid: true,
        error: null,
      };
    }
    if (fs.lstatSync(path.join(dir, '.git'), { throwIfNoEntry: false })) {
      return null;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function inspectInstalledVersion(version, options = {}) {
  const layout = getVersionLayout(version, options);
  const pkgJsonPath = path.join(layout.pkgDir, 'package.json');
  if (!fs.existsSync(pkgJsonPath)) {
    return { installed: false, valid: false, reason: 'NOT_INSTALLED', ...layout, pkg: null };
  }
  if (!fs.existsSync(layout.binDir)) {
    return { installed: true, valid: false, reason: 'MISSING_BIN_DIR', ...layout, pkg: null };
  }
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  } catch {
    return { installed: true, valid: false, reason: 'INVALID_PACKAGE', ...layout, pkg: null };
  }
  if (!pkg || pkg.name !== 'reasonweave' || typeof pkg.bin !== 'object' || !pkg.bin) {
    return { installed: true, valid: false, reason: 'INVALID_PACKAGE', ...layout, pkg };
  }
  if (pkg.version !== version) {
    return {
      installed: true,
      valid: false,
      reason: 'VERSION_MISMATCH',
      actualVersion: pkg.version || null,
      ...layout,
      pkg,
    };
  }
  return { installed: true, valid: true, reason: null, ...layout, pkg };
}

function resolvePinnedEntry(version, binName, options = {}) {
  const info = inspectInstalledVersion(version, options);
  if (!info.valid) {
    return { ok: false, ...info, entryPath: null };
  }
  const rel = info.pkg.bin?.[binName];
  if (typeof rel !== 'string' || !rel) {
    return { ok: false, ...info, reason: 'UNKNOWN_BIN', entryPath: null };
  }
  const entryPath = path.resolve(info.pkgDir, rel);
  if (!fs.existsSync(entryPath)) {
    return { ok: false, ...info, reason: 'MISSING_ENTRY', entryPath };
  }
  try {
    const realPkg = fs.realpathSync(info.pkgDir);
    const realEntry = fs.realpathSync(entryPath);
    if (!isUnderDir(realEntry, realPkg, info.platform)) {
      return { ok: false, ...info, reason: 'UNSAFE_ENTRY', entryPath };
    }
  } catch {
    return { ok: false, ...info, reason: 'MISSING_ENTRY', entryPath };
  }
  return { ok: true, ...info, entryPath };
}

export function prependPath(binDir, envPath = '', platform = process.platform) {
  const isWin = platform === 'win32';
  const sep = (isWin && (process.platform === 'win32' || String(envPath).includes(';')))
    ? ';'
    : path.delimiter;
  const parts = String(envPath || '').split(sep).filter(Boolean);
  const norm = p => {
    const s = path.normalize(p).replace(/[\\/]+/g, '/').replace(/\/$/, '');
    return isWin ? s.toLowerCase() : s;
  };
  const target = norm(binDir);
  const rest = parts.filter(p => norm(p) !== target);
  return [binDir, ...rest].join(sep);
}

export function buildPinnedEnv(baseEnv, binDir, extra = {}, platform = process.platform) {
  const env = { ...baseEnv, ...extra };
  const pathKey = Object.keys(env).find(k => k.toLowerCase() === 'path') || 'PATH';
  env[pathKey] = prependPath(binDir, env[pathKey] || '', platform);
  return env;
}

export function formatMismatchGuidance({
  currentVersion,
  pinnedVersion,
  configPath,
  reason = 'NOT_INSTALLED',
  prefixDir = '',
}) {
  const detail = reason === 'NOT_INSTALLED'
    ? `本机尚未安装仓库锁定的独立版本前缀 (${prefixDir || `~/.reasonweave/versions/${pinnedVersion}`})`
    : `独立版本前缀校验未通过 (${reason}${prefixDir ? `: ${prefixDir}` : ''})`;
  const fixCmd = reason === 'NOT_INSTALLED'
    ? `rw use`
    : `rw use --reinstall`;
  return [
    `❌ TOOLCHAIN_VERSION_MISMATCH: 仓库锁定 reasonweave@${pinnedVersion}，当前运行版本为 ${currentVersion}。`,
    `   锁定声明: ${configPath}`,
    `   原因: ${detail}`,
    `   对齐方式:`,
    `     1. 安装并启用仓库锁定版本（推荐）: ${fixCmd}  (或 lab use ${pinnedVersion})`,
    `     2. 查看当前版本对齐状态: rw use --status`,
    `     3. 仅在有意跨版本操作（如升级规划）时显式放行: REASONWEAVE_ALLOW_VERSION_MISMATCH=1 <命令>`,
  ].join('\n');
}

export function maybeDispatchPinnedToolchain({
  binName,
  currentVersion,
  pkgRoot,
  argv = process.argv.slice(2),
  cwd = process.cwd(),
  env = process.env,
  skipCommands = [],
}) {
  if (env.REASONWEAVE_ALLOW_VERSION_MISMATCH === '1') {
    return { dispatched: false, reason: 'explicit_allow' };
  }
  if (env.REASONWEAVE_DISPATCHED_VERSION === currentVersion) {
    return { dispatched: false, reason: 'already_dispatched' };
  }
  const devRoot = env.REASONWEAVE_DEV_ROOT;
  if (devRoot && pkgRoot && path.isAbsolute(devRoot) && fs.existsSync(devRoot)) {
    try {
      if (fs.realpathSync(devRoot) === fs.realpathSync(pkgRoot)) {
        return { dispatched: false, reason: 'dev_root' };
      }
    } catch {
      // ignore invalid devRoot
    }
  }
  if (skipCommands.length > 0 && argv.length > 0 && skipCommands.includes(argv[0])) {
    return { dispatched: false, reason: 'exempt_command' };
  }

  const pin = findRepoPin(cwd);
  if (!pin) {
    return { dispatched: false, reason: 'no_pin' };
  }
  if (!pin.valid) {
    console.error(
      `❌ TOOLCHAIN_PIN_INVALID: ${pin.configPath} 校验失败 (${pin.error})。\n` +
      `   .reasonweave/consumer.json 的 version 必须是精确语义化版本 (如 "2.17.3")。\n` +
      `   修复后重试，或仅在排查时显式设置 REASONWEAVE_ALLOW_VERSION_MISMATCH=1。`
    );
    process.exit(1);
  }
  if (!pin.version || pin.version === currentVersion) {
    return { dispatched: false, reason: pin.version ? 'matched' : 'no_version_field' };
  }

  const resolved = resolvePinnedEntry(pin.version, binName, { env });
  if (!resolved.ok) {
    console.error(formatMismatchGuidance({
      currentVersion,
      pinnedVersion: pin.version,
      configPath: pin.configPath,
      reason: resolved.reason,
      prefixDir: resolved.prefixDir,
    }));
    process.exit(1);
  }

  const childEnv = buildPinnedEnv(env, resolved.binDir, {
    REASONWEAVE_DISPATCHED_VERSION: pin.version,
    REASONWEAVE_DISPATCHED_FROM: currentVersion,
    REASONWEAVE_PINNED_ROOT: pin.repoRoot,
  });
  const child = spawnSync(process.execPath, [resolved.entryPath, ...argv], {
    cwd,
    env: childEnv,
    stdio: 'inherit',
  });
  if (child.error) {
    console.error(`❌ 无法拉起锁定版本 reasonweave@${pin.version}: ${child.error.message}`);
    process.exit(1);
  }
  process.exit(child.status ?? (child.signal ? 1 : 0));
}
