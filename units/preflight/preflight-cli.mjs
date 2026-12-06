#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readToolkitVersion } from '../../bin/version.mjs';
import { hasHelpFlag, hasVersionFlag, parseCliArgs } from '../../bin/cli-args.mjs';

const UNIT_ROOT = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATES_DIR = path.join(UNIT_ROOT, 'templates');
const PREFLIGHT_VERSION = readToolkitVersion(UNIT_ROOT);

const MANAGED_TEMPLATES = [
  { template: 'preflight.sh', target: 'scripts/preflight.sh', executable: true },
  { template: 'pre-commit', target: '.githooks/pre-commit', executable: true },
  { template: 'pre-commit.d/20-preflight', target: '.githooks/pre-commit.d/20-preflight', executable: true },
  { template: 'wrap-up.md', target: 'docs/templates/wrap-up.md', executable: false },
  { template: 'check.sh', target: 'scripts/check-wrapup.sh', executable: true },
];

const PREFLIGHT_VARS = [
  'RUNTIME_PATHS',
  'DOC_BUDGETS',
  'BACKLOG_DIR',
  'BACKLOG_HEAD',
  'BACKLOG_TYPE',
  'RECONCILE_PAIRS',
  'RECONCILE_CMD',
  'EXCLUDE_MANAGED_STUB',
  'PROTECTED_TRACKED_PATHS',
  'PROTECTED_TRACKED_MODE',
];

function showHelp() {
  console.log(`
lab-preflight CLI — 仓库不变量探针与模板漂移检测器 (units/preflight v${PREFLIGHT_VERSION})

用法:
  lab preflight inspect [--dir <repo>] [--json]           只读比对仓内副本与源模板指纹/定制状态
  lab preflight update [--dry-run | --apply] [--dir <repo>] [--json]
                                                          预览或安全同步未定制的模板（默认 --dry-run，绝不静默覆盖定制块）
  lab preflight run [--dir <repo>] [--json] [--verbose] [--exclude-managed-stub]
                                                          执行项目 scripts/preflight.sh（跨平台 Bash 自动探测）
  lab preflight --version / --help                        显示版本或帮助

状态说明:
  synced       内容与当前源模板严格一致（自动忽略 Windows CRLF / LF 换行差异）
  customized   检测到项目自定义变量或 # CUSTOM / <!-- CUSTOM --> 标记（update 严格保留不覆盖）
  drifted      与当前源模板存在差异（无定制标记，可安全同步）
  missing      目标文件尚未安装
`);
}

function normalizeLF(text) {
  return String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function sha12(normText) {
  return crypto.createHash('sha256').update(normText, 'utf8').digest('hex').slice(0, 12);
}

function extractVarLine(normText, varName) {
  const re = new RegExp(`^${varName}="\\$\\{${varName}:-([^}]*)\\}"`, 'm');
  const m = normText.match(re);
  if (m) return m[1];
  const plainRe = new RegExp(`^${varName}=(.*)$`, 'm');
  const pm = normText.match(plainRe);
  return pm ? pm[1].trim() : null;
}

function detectCustomization(templateName, targetNorm, templateNorm) {
  const reasons = [];
  if (/^\s*#\s*CUSTOM\b/m.test(targetNorm) || /<!--\s*CUSTOM\b/.test(targetNorm)) {
    reasons.push('CUSTOM marker');
  }
  if (templateName === 'preflight.sh') {
    for (const v of PREFLIGHT_VARS) {
      const tVal = extractVarLine(templateNorm, v);
      const rVal = extractVarLine(targetNorm, v);
      if (rVal !== null && rVal !== tVal) {
        reasons.push(`var:${v}`);
      }
    }
  }
  return reasons;
}

function countChangedLines(aNorm, bNorm) {
  const aLines = aNorm.split('\n');
  const bLines = bNorm.split('\n');
  const aSet = new Set(aLines);
  const bSet = new Set(bLines);
  let diff = 0;
  for (const l of aLines) if (!bSet.has(l)) diff++;
  for (const l of bLines) if (!aSet.has(l)) diff++;
  return diff;
}

export function inspectRepo(repoDir) {
  const hasConf = fs.existsSync(path.join(repoDir, 'preflight.conf'));
  const items = [];
  const summary = { synced: 0, customized: 0, drifted: 0, missing: 0 };

  for (const spec of MANAGED_TEMPLATES) {
    const srcPath = path.join(TEMPLATES_DIR, spec.template);
    const dstPath = path.join(repoDir, spec.target);
    const srcNorm = normalizeLF(fs.readFileSync(srcPath, 'utf8'));
    const srcHash = sha12(srcNorm);

    if (!fs.existsSync(dstPath)) {
      summary.missing++;
      items.push({
        template: spec.template,
        target: spec.target,
        status: 'missing',
        source_version: PREFLIGHT_VERSION,
        source_sha256: srcHash,
        target_sha256: null,
        customized: false,
        customization_reasons: [],
        changed_lines: srcNorm.split('\n').length,
        executable: spec.executable,
      });
      continue;
    }

    const dstNorm = normalizeLF(fs.readFileSync(dstPath, 'utf8'));
    const dstHash = sha12(dstNorm);

    if (dstHash === srcHash) {
      summary.synced++;
      items.push({
        template: spec.template,
        target: spec.target,
        status: 'synced',
        source_version: PREFLIGHT_VERSION,
        source_sha256: srcHash,
        target_sha256: dstHash,
        customized: false,
        customization_reasons: [],
        changed_lines: 0,
        executable: spec.executable,
      });
      continue;
    }

    const customReasons = detectCustomization(spec.template, dstNorm, srcNorm);
    const isCustomized = customReasons.length > 0;
    const status = isCustomized ? 'customized' : 'drifted';
    summary[status]++;

    items.push({
      template: spec.template,
      target: spec.target,
      status,
      source_version: PREFLIGHT_VERSION,
      source_sha256: srcHash,
      target_sha256: dstHash,
      customized: isCustomized,
      customization_reasons: customReasons,
      changed_lines: countChangedLines(dstNorm, srcNorm),
      executable: spec.executable,
    });
  }

  return {
    version: PREFLIGHT_VERSION,
    engine: 'preflight-inspector',
    fallback: false,
    repo_dir: repoDir,
    has_preflight_conf: hasConf,
    summary,
    templates: items,
  };
}

function findBashBin() {
  if (process.platform !== 'win32') {
    return 'bash';
  }
  try {
    const res = spawnSync('where', ['bash'], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
    if (res.status === 0 && res.stdout) {
      const first = res.stdout.split(/\r?\n/).map(s => s.trim()).find(Boolean);
      if (first && fs.existsSync(first)) return first;
    }
  } catch {}
  const candidates = [
    'C:\\Program Files\\Git\\bin\\bash.exe',
    'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
  ];
  return candidates.find(c => fs.existsSync(c)) || null;
}

function main() {
  const args = process.argv.slice(2);
  const cmd = args[0] || 'help';

  if (cmd === '--version' || cmd === '-v' || cmd === 'version' || hasVersionFlag(args)) {
    console.log(`lab-preflight CLI · v${PREFLIGHT_VERSION} (units/preflight)`);
    process.exit(0);
  }
  if (cmd === '--help' || cmd === '-h' || cmd === 'help' || hasHelpFlag(args)) {
    showHelp();
    process.exit(0);
  }

  const subArgs = args.slice(1);
  const parsed = parseCliArgs(subArgs, {
    booleanFlags: cmd === 'update' ? ['--json', '--dry-run', '--apply'] : ['--json'],
    valueFlags: ['--dir'],
    allowUnknownFlags: cmd === 'run',
  });
  if (!parsed.ok) {
    console.error(`❌ ${parsed.message}`);
    process.exit(2);
  }

  const isJson = parsed.flags.has('--json');
  const repoDir = path.resolve(parsed.values['--dir'] || process.cwd());

  if (cmd === 'inspect') {
    const report = inspectRepo(repoDir);
    if (isJson) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    console.log(`\n🔍 Preflight 模板漂移检查 (source v${PREFLIGHT_VERSION}, repo: ${repoDir}):`);
    console.log(`   preflight.conf: ${report.has_preflight_conf ? '✅ 已配置' : '未配置（建议将定制变量迁入 preflight.conf）'}\n`);
    for (const t of report.templates) {
      const icon = t.status === 'synced' ? '✅' : t.status === 'customized' ? '🛡️ ' : t.status === 'drifted' ? '⚠️ ' : '❌';
      const detail = t.status === 'synced'
        ? `一致 (${t.source_sha256})`
        : t.status === 'missing'
          ? `未安装 (source: ${t.source_sha256})`
          : t.status === 'customized'
            ? `含项目定制 [${t.customization_reasons.join(', ')}] (target:${t.target_sha256} vs source:${t.source_sha256})`
            : `漂移 Δ~${t.changed_lines} 行 (target:${t.target_sha256} vs source:${t.source_sha256})`;
      console.log(`  ${icon} ${t.target.padEnd(36)} [${t.status}] ${detail}`);
    }
    console.log(`\n汇总: synced=${report.summary.synced}, customized=${report.summary.customized}, drifted=${report.summary.drifted}, missing=${report.summary.missing}\n`);
    return;
  }

  if (cmd === 'update') {
    const apply = args.includes('--apply') && !args.includes('--dry-run');
    const report = inspectRepo(repoDir);
    const plan = report.templates.map(t => {
      if (t.status === 'synced') return { ...t, action: 'noop', applied: false };
      if (t.status === 'customized') return { ...t, action: 'preserve-custom', applied: false };
      const action = t.status === 'missing' ? 'create' : 'update';
      let applied = false;
      if (apply) {
        const srcPath = path.join(TEMPLATES_DIR, t.template);
        const dstPath = path.join(repoDir, t.target);
        fs.mkdirSync(path.dirname(dstPath), { recursive: true });
        fs.copyFileSync(srcPath, dstPath);
        if (t.executable && process.platform !== 'win32') {
          fs.chmodSync(dstPath, 0o755);
        }
        applied = true;
      }
      return { ...t, action, applied };
    });

    const payload = {
      version: PREFLIGHT_VERSION,
      engine: 'preflight-updater',
      dry_run: !apply,
      repo_dir: repoDir,
      plan,
    };

    if (isJson) {
      console.log(JSON.stringify(payload, null, 2));
      return;
    }

    console.log(`\n${apply ? '🔄 Preflight 模板同步结果' : '🔎 [Dry-Run] Preflight 模板更新预览'} (source v${PREFLIGHT_VERSION}):`);
    for (const p of plan) {
      const label = p.action === 'preserve-custom'
        ? '🛡️  preserve-custom（保留项目定制，不覆盖；建议迁入 preflight.conf 后再同步）'
        : p.action === 'noop'
          ? '✅ noop（已最新）'
          : `${apply ? '✅' : '📝'} ${p.action}（${p.applied ? '已写入' : `预计同步 Δ~${p.changed_lines} 行`}）`;
      console.log(`  - ${p.target.padEnd(36)} ${label}`);
    }
    if (!apply) {
      console.log(`\n💡 当前为 --dry-run 只读预览；确认同步未定制项请加 --apply。\n`);
    } else {
      console.log();
    }
    return;
  }

  if (cmd === 'run') {
    const repoScript = path.join(repoDir, 'scripts', 'preflight.sh');
    const hasRepoScript = fs.existsSync(repoScript);
    const targetScript = hasRepoScript ? repoScript : path.join(TEMPLATES_DIR, 'preflight.sh');
    const bashBin = findBashBin();
    if (!bashBin) {
      console.error('❌ 未找到 Bash 运行时（Windows 请安装 Git for Windows 并确保 Git Bash 在 PATH 中）。');
      process.exit(1);
    }
    if (hasRepoScript) {
      const report = inspectRepo(repoDir);
      const pfItem = report.templates.find(t => t.target === 'scripts/preflight.sh');
      if (pfItem && pfItem.status === 'drifted') {
        console.error(`💡 提示: scripts/preflight.sh 落后于 ReasonWeave v${PREFLIGHT_VERSION} 源模板，可运行 lab preflight update --dry-run 查看升级预览。`);
      }
    }
    const forwardArgs = [];
    for (let i = 1; i < args.length; i++) {
      if (args[i] === '--dir') {
        i++; // skip value
        continue;
      }
      forwardArgs.push(args[i]);
    }
    const res = spawnSync(bashBin, [targetScript, ...forwardArgs], {
      cwd: repoDir,
      stdio: 'inherit',
    });
    process.exit(res.status !== null && res.status !== undefined ? res.status : 1);
  }

  console.error(`❌ 未知子命令: ${cmd}`);
  showHelp();
  process.exit(1);
}

const isDirectExecution = (() => {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
  }
})();

if (isDirectExecution) {
  main();
}
