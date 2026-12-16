import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { hasHelpFlag, parseCliArgs } from './cli-args.mjs';
import { readToolkitVersion } from './version.mjs';
import { withFileRetry } from '../units/handoffs/shim-resolver.mjs';
import {
  EXACT_VERSION_RE,
  buildPinnedEnv,
  findGitRoot,
  findRepoPin,
  formatMismatchGuidance,
  getVersionLayout,
  getVersionsRoot,
  inspectInstalledVersion,
} from './toolchain-dispatch.mjs';

function showUseHelp(currentVersion) {
  console.log(`
ReasonWeave 仓库级工具链版本管理 · v${currentVersion}

用法:
  rw use                      按当前仓库 .reasonweave/consumer.json 安装并校验独立版本前缀（不改仓内文件）
  rw use <X.Y.Z>              安装独立版本前缀，并在当前仓库 .reasonweave/consumer.json 声明精确版本
  rw use <X.Y.Z> --install-only  仅安装独立版本前缀，不写入 .reasonweave/consumer.json
  rw use --status [--json]    只读检查当前仓库锁定版本、本地前缀状态与当前运行版本是否对齐
  rw use --print-bin          输出当前仓库锁定版本的 bin 目录绝对路径（未安装则非零退出）
  rw use --exec -- <cmd...>   将锁定版本 bin 置入子进程 PATH 首位并执行命令

选项:
  --install-only              仅安装独立 prefix，不修改仓库内 .reasonweave/consumer.json
  --reinstall                 强制重新安装目标版本的独立 prefix
  --from <tarball|dir>        从本地 npm 包（.tgz）或目录离线安装（用于离线环境/测试）
  --json                      以结构化 JSON 输出结果
  -h, --help                  显示帮助信息

环境变量:
  REASONWEAVE_HOME                     覆盖独立版本前缀存储根目录（默认 ~/.reasonweave）
  REASONWEAVE_ALLOW_VERSION_MISMATCH=1 显式放行版本不一致阻断（默认 fail-closed）
`);
}

function runNpmInstall(stageDir, spec, { env = process.env, offline = false, cwd = process.cwd() } = {}) {
  const npmArgs = [
    'install',
    '-g',
    '--ignore-scripts',
    '--prefix',
    stageDir,
    '--no-audit',
    '--no-fund',
  ];
  if (offline) {
    npmArgs.push('--offline');
  }
  npmArgs.push(spec);

  const installEnv = { ...env };
  delete installEnv.npm_config_prefix;
  delete installEnv.NPM_CONFIG_PREFIX;

  let cmd;
  let args;
  if (process.platform === 'win32') {
    const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    if (fs.existsSync(npmCli)) {
      cmd = process.execPath;
      args = [npmCli, ...npmArgs];
    } else {
      cmd = process.env.ComSpec || 'cmd.exe';
      args = ['/d', '/c', 'npm.cmd', ...npmArgs];
    }
  } else {
    cmd = 'npm';
    args = npmArgs;
  }

  return spawnSync(cmd, args, {
    cwd,
    env: installEnv,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function installVersionPrefix(version, options = {}) {
  const {
    from = null,
    reinstall = false,
    env = process.env,
    homedir = os.homedir(),
    platform = process.platform,
    cwd = process.cwd(),
  } = options;

  if (!EXACT_VERSION_RE.test(String(version || ''))) {
    throw new Error(`版本号必须是精确语义化版本 (X.Y.Z)，收到: ${version}`);
  }

  const existing = inspectInstalledVersion(version, { env, homedir, platform });
  if (existing.valid && !reinstall) {
    return { ...existing, reused: true };
  }

  const versionsRoot = getVersionsRoot(env, homedir);
  fs.mkdirSync(versionsRoot, { recursive: true });
  const stageDir = path.join(versionsRoot, `.staging-${version}-${process.pid}-${Date.now()}`);
  fs.mkdirSync(stageDir, { recursive: true });

  const spec = from ? path.resolve(cwd, from) : `reasonweave@${version}`;
  if (from && !fs.existsSync(spec)) {
    fs.rmSync(stageDir, { recursive: true, force: true });
    throw new Error(`--from 指定的包不存在: ${spec}`);
  }

  try {
    const res = runNpmInstall(stageDir, spec, { env, offline: Boolean(from), cwd });
    if (res.error) {
      throw new Error(`执行 npm install 失败: ${res.error.message}`);
    }
    if (res.status !== 0) {
      const detail = (res.stderr || res.stdout || '').trim();
      throw new Error(`安装 reasonweave@${version} 失败 (exit ${res.status}): ${detail}`);
    }

    const stagedCheck = inspectInstalledVersion(version, {
      env,
      homedir,
      platform,
      prefixDir: stageDir,
    });
    if (!stagedCheck.valid) {
      const extra = stagedCheck.actualVersion ? ` (实际版本: ${stagedCheck.actualVersion})` : '';
      throw new Error(`安装产物校验失败: ${stagedCheck.reason}${extra}`);
    }

    const finalLayout = getVersionLayout(version, { env, homedir, platform });
    if (fs.existsSync(finalLayout.prefixDir)) {
      withFileRetry(() => fs.rmSync(finalLayout.prefixDir, { recursive: true, force: true }));
    }
    withFileRetry(() => fs.renameSync(stageDir, finalLayout.prefixDir));

    const verified = inspectInstalledVersion(version, { env, homedir, platform });
    if (!verified.valid) {
      throw new Error(`最终安装校验失败: ${verified.reason}`);
    }
    return { ...verified, reused: false };
  } finally {
    if (fs.existsSync(stageDir)) {
      try {
        fs.rmSync(stageDir, { recursive: true, force: true });
      } catch {
        // best-effort cleanup
      }
    }
  }
}

function writeRepoConsumerPin(repoRoot, version) {
  if (!EXACT_VERSION_RE.test(String(version || ''))) {
    throw new Error(`版本号必须是精确语义化版本 (X.Y.Z)，收到: ${version}`);
  }
  const configDir = path.join(repoRoot, '.reasonweave');
  const configPath = path.join(configDir, 'consumer.json');
  let next = {};
  if (fs.existsSync(configPath)) {
    const raw = fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, '');
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error(`无法解析现有 ${configPath}，请先人工修复 JSON 格式`);
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`${configPath} 必须是 JSON 对象`);
    }
    next = { ...parsed };
  }
  const prevVersion = typeof next.version === 'string' ? next.version : null;
  next.version = version;
  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(configPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return { configPath, prevVersion, version, changed: prevVersion !== version };
}

export function runUseCommand(subArgs = [], options = {}) {
  const cwd = options.cwd || process.cwd();
  const env = options.env || process.env;
  const currentVersion = options.currentVersion || readToolkitVersion();

  const sepIdx = subArgs.indexOf('--');
  const flagPart = sepIdx >= 0 ? subArgs.slice(0, sepIdx) : subArgs;
  const execCmd = sepIdx >= 0 ? subArgs.slice(sepIdx + 1) : [];

  if (hasHelpFlag(flagPart)) {
    showUseHelp(currentVersion);
    return 0;
  }

  const parsed = parseCliArgs(flagPart, {
    booleanFlags: ['--status', '--print-bin', '--install-only', '--reinstall', '--json', '--exec'],
    valueFlags: ['--from'],
  });
  if (!parsed.ok) {
    console.error(`❌ ${parsed.message}`);
    return 2;
  }

  const isJson = parsed.flags.has('--json');
  const isStatus = parsed.flags.has('--status');
  const isPrintBin = parsed.flags.has('--print-bin');
  const isExec = parsed.flags.has('--exec');
  const installOnly = parsed.flags.has('--install-only');
  const reinstall = parsed.flags.has('--reinstall');
  const from = parsed.values['--from'] || null;
  const positionalVersion = parsed.positionals[0] || null;

  if (parsed.positionals.length > 1) {
    console.error(`❌ 参数过多: ${parsed.positionals.join(' ')}`);
    return 2;
  }

  const pin = findRepoPin(cwd);

  if (isStatus) {
    const pinnedVersion = pin?.valid ? pin.version : null;
    const prefixInfo = pinnedVersion ? inspectInstalledVersion(pinnedVersion, { env }) : null;
    const aligned = Boolean(
      !pin ||
      (pin.valid && (!pinnedVersion || pinnedVersion === currentVersion || prefixInfo?.valid))
    );
    const payload = {
      engine: 'toolchain',
      version: currentVersion,
      fallback: false,
      repoRoot: pin?.repoRoot || findGitRoot(cwd) || path.resolve(cwd),
      configPath: pin?.configPath || null,
      pinValid: pin ? pin.valid : true,
      pinError: pin?.error || null,
      pinnedVersion,
      runningVersion: currentVersion,
      installed: Boolean(prefixInfo?.installed),
      prefixValid: Boolean(prefixInfo?.valid),
      prefixReason: prefixInfo?.reason || null,
      prefixDir: prefixInfo?.prefixDir || null,
      binDir: prefixInfo?.binDir || null,
      aligned,
      guidance: !pin?.valid && pin
        ? `修复 ${pin.configPath} (${pin.error})`
        : pinnedVersion && pinnedVersion !== currentVersion && !prefixInfo?.valid
          ? `运行 rw use 安装锁定版本 reasonweave@${pinnedVersion}`
          : null,
    };
    if (isJson) {
      console.log(JSON.stringify(payload, null, 2));
    } else {
      console.log(`ReasonWeave 工具链状态`);
      console.log(`  当前运行版本: ${currentVersion}`);
      console.log(`  仓库锁定版本: ${pinnedVersion || '(未声明)'}${pin?.configPath ? ` (${pin.configPath})` : ''}`);
      if (pinnedVersion) {
        console.log(`  独立前缀状态: ${prefixInfo?.valid ? `已就绪 (${prefixInfo.prefixDir})` : `未就绪 (${prefixInfo?.reason || 'NOT_INSTALLED'})`}`);
      }
      if (payload.guidance) {
        console.log(`  对齐指引: ${payload.guidance}`);
      } else {
        console.log(`  对齐状态: ✅ 已对齐`);
      }
    }
    return 0;
  }

  if (isPrintBin) {
    const targetVersion = positionalVersion || pin?.version;
    if (pin && !pin.valid && !positionalVersion) {
      console.error(`❌ TOOLCHAIN_PIN_INVALID: ${pin.configPath} (${pin.error})`);
      return 1;
    }
    if (!targetVersion) {
      console.error('❌ 当前仓库未声明 .reasonweave/consumer.json version；请先运行 rw use <X.Y.Z>');
      return 1;
    }
    if (!EXACT_VERSION_RE.test(targetVersion)) {
      console.error(`❌ 版本号必须是精确语义化版本 (X.Y.Z)，收到: ${targetVersion}`);
      return 2;
    }
    const info = inspectInstalledVersion(targetVersion, { env });
    if (!info.valid) {
      console.error(formatMismatchGuidance({
        currentVersion,
        pinnedVersion: targetVersion,
        configPath: pin?.configPath || path.join(findGitRoot(cwd) || path.resolve(cwd), '.reasonweave', 'consumer.json'),
        reason: info.reason,
        prefixDir: info.prefixDir,
      }));
      return 1;
    }
    console.log(info.binDir);
    return 0;
  }

  if (isExec) {
    if (!execCmd.length) {
      console.error('❌ --exec 需要通过 -- 指定要执行的命令，例如: rw use --exec -- rw --version');
      return 2;
    }
    const targetVersion = positionalVersion || pin?.version;
    if (pin && !pin.valid && !positionalVersion) {
      console.error(`❌ TOOLCHAIN_PIN_INVALID: ${pin.configPath} (${pin.error})`);
      return 1;
    }
    if (!targetVersion) {
      console.error('❌ 当前仓库未声明 .reasonweave/consumer.json version；请先运行 rw use <X.Y.Z>');
      return 1;
    }
    const info = inspectInstalledVersion(targetVersion, { env });
    if (!info.valid) {
      console.error(formatMismatchGuidance({
        currentVersion,
        pinnedVersion: targetVersion,
        configPath: pin?.configPath || path.join(findGitRoot(cwd) || path.resolve(cwd), '.reasonweave', 'consumer.json'),
        reason: info.reason,
        prefixDir: info.prefixDir,
      }));
      return 1;
    }
    const childEnv = buildPinnedEnv(env, info.binDir, {
      REASONWEAVE_DISPATCHED_VERSION: targetVersion,
      REASONWEAVE_PINNED_ROOT: pin?.repoRoot || findGitRoot(cwd) || path.resolve(cwd),
    });
    const res = spawnSync(execCmd[0], execCmd.slice(1), {
      cwd,
      env: childEnv,
      stdio: 'inherit',
    });
    if (res.error) {
      console.error(`❌ 执行失败: ${res.error.message}`);
      return 1;
    }
    return res.status ?? (res.signal ? 1 : 0);
  }

  // Default mode: install (and optionally declare pin in .reasonweave/consumer.json)
  let targetVersion = positionalVersion;
  if (targetVersion) {
    if (!EXACT_VERSION_RE.test(targetVersion)) {
      console.error(`❌ 版本号必须是精确语义化版本 (X.Y.Z)，收到: ${targetVersion}`);
      return 2;
    }
  } else {
    if (pin && !pin.valid) {
      console.error(`❌ TOOLCHAIN_PIN_INVALID: ${pin.configPath} (${pin.error})`);
      return 1;
    }
    if (!pin?.version) {
      console.error('❌ 当前仓库未声明 .reasonweave/consumer.json 的 version 字段；请指定精确版本，例如: rw use 2.17.3');
      return 2;
    }
    targetVersion = pin.version;
  }

  let installed;
  try {
    installed = installVersionPrefix(targetVersion, { from, reinstall, env, cwd });
  } catch (err) {
    console.error(`❌ ${err.message}`);
    return 1;
  }

  let written = null;
  if (positionalVersion && !installOnly) {
    const repoRoot = pin?.repoRoot || findGitRoot(cwd) || path.resolve(cwd);
    try {
      written = writeRepoConsumerPin(repoRoot, targetVersion);
    } catch (err) {
      console.error(`❌ ${err.message}`);
      return 1;
    }
  }

  const result = {
    engine: 'toolchain',
    version: currentVersion,
    fallback: false,
    targetVersion,
    reused: installed.reused,
    prefixDir: installed.prefixDir,
    binDir: installed.binDir,
    pkgDir: installed.pkgDir,
    configPath: written?.configPath || pin?.configPath || null,
    configUpdated: Boolean(written?.changed),
  };

  if (isJson) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`✅ reasonweave@${targetVersion} 独立前缀已就绪${installed.reused ? '（复用本地缓存）' : ''}`);
    console.log(`   Prefix: ${installed.prefixDir}`);
    console.log(`   Bin:    ${installed.binDir}`);
    if (written) {
      console.log(`   Pin:    ${written.configPath} (${written.changed ? `已更新为 ${targetVersion}` : `已锁定为 ${targetVersion}`})`);
    }
  }
  return 0;
}
