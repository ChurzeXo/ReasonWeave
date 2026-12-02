import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const UNIT_ROOT = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST_PATH = path.join(UNIT_ROOT, 'opengrep-manifest.json');

function loadManifest() {
  return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
}

function getDefaultInstallDir(platform, env) {
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.join(env.USERPROFILE || os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'ReasonWeave', 'bin');
  }
  return path.join(env.HOME || os.homedir(), '.local', 'bin');
}

function resolveAsset(manifest, platform, arch, overrideAsset) {
  if (overrideAsset) return overrideAsset;
  const key = `${platform}-${arch}`;
  return manifest.assets?.[key] || null;
}

function isExecutableFile(filePath, platform) {
  if (!fs.existsSync(filePath)) return false;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    if (platform === 'win32') return true;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function findBinary(names, extraDirs, platform, env) {
  const pathEnv = env.PATH || env.Path || '';
  const pathSep = platform === 'win32' ? ';' : ':';
  const rawExts = platform === 'win32'
    ? (env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)
    : [''];

  const searchDirs = [
    ...extraDirs.filter(Boolean),
    ...pathEnv.split(pathSep).filter(Boolean),
  ];

  const seenDirs = new Set();
  for (const dir of searchDirs) {
    const normDir = platform === 'win32' ? dir.toLowerCase() : dir;
    if (seenDirs.has(normDir)) continue;
    seenDirs.add(normDir);
    if (!fs.existsSync(dir)) continue;

    for (const name of names) {
      const hasExt = path.extname(name) !== '';
      const candidates = hasExt ? [name] : rawExts.map(ext => `${name}${ext.toLowerCase()}`);
      if (platform === 'win32' && !hasExt) {
        for (const ext of rawExts) candidates.push(`${name}${ext.toUpperCase()}`);
      }
      for (const cand of candidates) {
        const full = path.join(dir, cand);
        if (isExecutableFile(full, platform)) {
          return full;
        }
      }
    }
  }
  return null;
}

function probeVersion(binPath, platform) {
  if (!binPath) return null;
  try {
    const needsShell = platform === 'win32' && /\.(cmd|bat)$/i.test(binPath);
    const res = spawnSync(binPath, ['--version'], {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 5000,
      shell: needsShell,
    });
    if (res.status === 0) {
      const out = (res.stdout || res.stderr || '').trim().split(/\r?\n/)[0] || '';
      return out || 'unknown';
    }
  } catch {
    // ignore probe errors
  }
  return null;
}

function parseSha256Text(raw) {
  const m = String(raw || '').trim().match(/^([a-fA-F0-9]{64})/);
  return m ? m[1].toLowerCase() : null;
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * 探测 OpenGrep 与 Ruff 降级引擎状态（Mac / Linux / Windows）
 */
export function doctorReviewGate(options = {}) {
  const platform = options.platform || process.platform;
  const arch = options.arch || process.arch;
  const env = options.env || process.env;
  const manifest = loadManifest();
  const expectedAsset = resolveAsset(manifest, platform, arch);
  const defaultDir = getDefaultInstallDir(platform, env);

  let ogPath = null;
  if (env.OPENGREP_BIN && isExecutableFile(env.OPENGREP_BIN, platform)) {
    ogPath = env.OPENGREP_BIN;
  } else {
    ogPath = findBinary(['opengrep'], [defaultDir], platform, env);
  }
  const ogVersion = ogPath ? probeVersion(ogPath, platform) : null;
  const ogAvailable = Boolean(ogPath && ogVersion !== null);

  const ruffPath = findBinary(['ruff'], [defaultDir], platform, env);
  const ruffVersion = ruffPath ? probeVersion(ruffPath, platform) : null;
  const ruffAvailable = Boolean(ruffPath && ruffVersion !== null);

  let engine = 'none';
  let version = null;
  let fallback = false;
  let binaryPath = null;

  if (ogAvailable) {
    engine = 'opengrep';
    version = ogVersion;
    fallback = false;
    binaryPath = ogPath;
  } else if (ruffAvailable) {
    engine = 'fallback-ruff-bandit';
    version = ruffVersion;
    fallback = true;
    binaryPath = ruffPath;
  }

  return {
    engine,
    version,
    fallback,
    binary_path: binaryPath,
    platform,
    arch,
    pinned_version: manifest.default_version,
    expected_asset: expectedAsset,
    default_install_dir: defaultDir,
    opengrep: {
      available: ogAvailable,
      path: ogPath,
      version: ogVersion,
    },
    ruff: {
      available: ruffAvailable,
      path: ruffPath,
      version: ruffVersion,
    },
  };
}

/**
 * 跨平台安装 / 离线部署 / SHA-256 校验 OpenGrep 独立二进制
 */
export async function installOpenGrep(options = {}) {
  const platform = options.platform || process.platform;
  const arch = options.arch || process.arch;
  const env = options.env || process.env;
  const manifest = loadManifest();

  const version = options.version || manifest.default_version;
  const asset = resolveAsset(manifest, platform, arch, options.assetName);
  if (!asset) {
    throw new Error(`UNSUPPORTED_PLATFORM: 暂无 ${platform}-${arch} 对应的官方 OpenGrep 二进制资产，请通过 --asset-name 手动指定。`);
  }

  const installDir = options.installDir
    ? path.resolve(options.installDir)
    : getDefaultInstallDir(platform, env);
  const targetBinName = platform === 'win32' ? 'opengrep.exe' : 'opengrep';
  const targetPath = path.join(installDir, targetBinName);

  const downloadUrl = manifest.release_url_template
    .replace('{version}', encodeURIComponent(version))
    .replace('{asset}', encodeURIComponent(asset));

  // 决定预期 SHA-256（优先级：显式参数 > offline 目录旁路 .sha256 > manifest.checksums）
  let expectedSha = options.sha256 ? String(options.sha256).trim().toLowerCase() : null;
  if (expectedSha && !/^[a-f0-9]{64}$/.test(expectedSha)) {
    throw new Error(`INVALID_SHA256: 提供的校验和格式无效 (${options.sha256})，应为 64 位 hex。`);
  }

  let offlineFile = null;
  if (options.offlineDir) {
    const baseOffline = path.resolve(options.offlineDir);
    const candidates = [
      path.join(baseOffline, version, asset),
      path.join(baseOffline, asset),
    ];
    offlineFile = candidates.find(c => fs.existsSync(c) && fs.statSync(c).isFile()) || null;
    if (!expectedSha && offlineFile) {
      const shaSidecar = `${offlineFile}.sha256`;
      if (fs.existsSync(shaSidecar)) {
        expectedSha = parseSha256Text(fs.readFileSync(shaSidecar, 'utf8'));
      }
    }
  }

  if (!expectedSha && manifest.checksums?.[version]?.[asset]) {
    expectedSha = String(manifest.checksums[version][asset]).trim().toLowerCase();
  }

  if (options.dryRun) {
    return {
      installed: false,
      dry_run: true,
      version,
      platform,
      arch,
      asset,
      target_path: targetPath,
      source: options.offlineDir ? 'offline' : 'remote',
      offline_file: offlineFile,
      download_url: downloadUrl,
      expected_sha256: expectedSha,
      require_checksum: Boolean(options.requireChecksum),
      platform_note: manifest.notes?.[`${platform}-${arch}`] || null,
    };
  }

  let dataBuf;
  let source = 'remote';
  if (options.offlineDir) {
    source = 'offline';
    if (!offlineFile) {
      throw new Error(`OFFLINE_ASSET_MISSING: 在离线目录 ${options.offlineDir} 中未找到 ${asset}（亦已检查 ${version}/${asset}）。`);
    }
    dataBuf = fs.readFileSync(offlineFile);
  } else {
    const resp = await fetch(downloadUrl, { redirect: 'follow' });
    if (!resp.ok) {
      throw new Error(`DOWNLOAD_FAILED: 下载 ${downloadUrl} 失败 (HTTP ${resp.status})。离线环境请使用 --offline-dir <dir>。`);
    }
    dataBuf = Buffer.from(await resp.arrayBuffer());
  }

  const actualSha = sha256Buffer(dataBuf);
  let checksumVerified = false;
  if (expectedSha) {
    if (actualSha !== expectedSha) {
      throw new Error(`CHECKSUM_MISMATCH: ${asset} SHA-256 校验失败！预期 ${expectedSha}，实际 ${actualSha}，已阻断写入。`);
    }
    checksumVerified = true;
  } else if (options.requireChecksum) {
    throw new Error(`CHECKSUM_REQUIRED: 已启用 --require-checksum，但未找到 ${asset} (${version}) 的 SHA-256 校验和。请传 --sha256 <hex> 或提供 .sha256 文件。`);
  }

  fs.mkdirSync(installDir, { recursive: true });
  const tmpPath = `${targetPath}.tmp-${process.pid}-${Date.now()}`;
  try {
    fs.writeFileSync(tmpPath, dataBuf);
    if (platform !== 'win32') {
      fs.chmodSync(tmpPath, 0o755);
    }
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {}
    throw err;
  }

  return {
    installed: true,
    dry_run: false,
    version,
    platform,
    arch,
    asset,
    target_path: targetPath,
    source,
    sha256: actualSha,
    checksum_verified: checksumVerified,
    platform_note: manifest.notes?.[`${platform}-${arch}`] || null,
  };
}
