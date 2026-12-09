#!/usr/bin/env node
/**
 * 发布核验门禁（跨项目参考实现）
 * ============================================================================
 * 把「发布完成」从「命令没抛异常」改写成「五个客观对象逐项独立存在」。
 * 任一项缺失即 exit 1，杜绝把 npm 成功误读为 Release 已建、把 latest 未更新误读为已发布。
 *
 * 五项独立检查（每项只读，不改远端）：
 *   1. tag 已推送         —— git ls-remote 远端 refs/tags/vX^{} 可解引用
 *   2. 发布提交已合入 main —— git merge-base --is-ancestor <tag-sha> origin/main
 *   3. npm 精确版本        —— npm view <pkg>@X.Y.Z version == X.Y.Z
 *   4. npm latest dist-tag —— npm view <pkg> dist-tags 的 latest == X.Y.Z
 *   5. GitHub Release 正式 —— gh release view vX.Y.Z 非 draft / 非 prerelease
 *
 * 设计要点（踩坑记录，不要删）：
 *   - 第 2 项判据是「祖先关系」而非「等于 main HEAD」：发版后 main 继续前进属正常，
 *     要求严格相等会误报。祖先判据同时天然不受合并策略影响（merge / squash / rebase 皆可），
 *     因此本实现不再依赖「main HEAD 是 Merge pull request 提交」这类脆弱的提交消息正则。
 *   - npm 发布是异步的：CLI 返回 `+ pkg@ver` 只代表提交成功，registry 可见要 1–3 分钟。
 *     且版本未生效时 `dist-tags` 依然成功返回旧 latest，所以重试条件是「latest != 目标版本」
 *     而非「命令失败」。--wait 只对 npm 两项（第 3、4）重试；git / gh 立刻一致，永不重试。
 *   - 执行器可注入（deps.exec）、sleep 可注入（deps.sleep），沙箱单测不触网络、不真实等待。
 */

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const TOOL_VERSION = '1.0.0';

// ---- 配置解析：CLI 标志 > 环境变量 > 默认值 -------------------------------
const REGISTRY_DEFAULT = 'https://registry.npmjs.org/';

/** 严格 semver（含 prerelease / build metadata），不接受前导 v。 */
export function isSemver(v) {
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(v);
}

function normalizeVersion(raw) {
  const v = String(raw ?? '').trim().replace(/^v/, '');
  if (!isSemver(v)) {
    throw new TypeError(`非法版本号 "${raw}"：应为 semver（形如 2.11.1，可带 v 前缀）`);
  }
  return v;
}

function defaultExec(command, args, opts = {}) {
  try {
    const out = execFileSync(command, args, {
      cwd: opts.cwd || process.cwd(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: opts.timeout || 20000,
      env: { ...process.env, ...(opts.env || {}) },
    });
    return { ok: true, out: String(out || ''), err: '' };
  } catch (err) {
    return {
      ok: false,
      out: String(err.stdout || ''),
      err: String(err.stderr || err.message || '').split('\n')[0],
    };
  }
}

function makeCheck(name, result, pass, detail) {
  if (pass) return { name, ok: true, detail };
  const raw = String((result && (result.err || result.out)) || '').trim();
  const diagnostic = String(detail || '未取得有效证据');
  return {
    name,
    ok: false,
    detail: raw && !diagnostic.includes(raw) ? `${diagnostic}（${raw.slice(0, 160)}）` : diagnostic,
  };
}

/** 同步 sleep（零第三方依赖）。仅在 --wait 阻塞重试时使用。 */
function syncSleep(ms) {
  if (!ms || ms <= 0) return;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * 重试执行：仅当 attempts > 1（即 --wait）时生效，且只对「命令失败」重试。
 * 注意：dist-tag 的「latest 未更新」表现为命令成功但值不对，不能用本函数重试，
 * 需在调用方按「latest != 目标版本」自行循环（见第 4 项）。
 */
function execWithRetry(exec, command, args, attempts, delayMs, sleep) {
  let result = exec(command, args);
  for (let i = 1; i < attempts && !result.ok; i += 1) {
    sleep(delayMs);
    result = exec(command, args);
  }
  return result;
}

/**
 * 核心门禁。deps 可注入以便单测：
 *   { exec, attempts, delayMs, sleep, pkgName, repo, registry }
 * 返回 { version, tag, ok, checks }，checks 为 5 项独立结果，ok 为全通过。
 */
export function verifyRelease(version, deps = {}) {
  const ver = normalizeVersion(version);
  const exec = deps.exec || defaultExec;
  const attempts = Math.max(1, Number(deps.attempts) || 1);
  const delayMs = Number.isFinite(deps.delayMs) ? deps.delayMs : 15000;
  const sleep = deps.sleep || syncSleep;
  const pkgName = deps.pkgName || process.env.PKG_NAME;
  const repo = deps.repo || process.env.REPO;
  const registry = deps.registry || process.env.REGISTRY || REGISTRY_DEFAULT;
  const tag = `v${ver}`;

  if (!pkgName || !repo) {
    throw new Error(
      '缺少必要配置：npm 包名（--pkg 或 PKG_NAME）与 GitHub 仓库（--repo 或 REPO）必须提供',
    );
  }

  const checks = [];

  // 1. tag 已推送：远端 refs/tags/vX^{} 可解引用（^{} 取注解 tag 指向的提交）。
  const tagRefs = exec('git', ['ls-remote', 'origin', `refs/tags/${tag}`, `refs/tags/${tag}^{}`]);
  const lines = tagRefs.ok ? tagRefs.out.split('\n').filter(Boolean) : [];
  const deref = lines.find((l) => l.includes(`refs/tags/${tag}^{}`));
  const fullDeref = deref ? deref.split('\t')[0] : '';
  checks.push(makeCheck('tag 已推送', tagRefs, tagRefs.ok && !!fullDeref,
    fullDeref ? `${tag} → ${fullDeref.slice(0, 7)}` : `${tag} 未在远端推送或不可解引用`));

  // 2. 发布提交已合入 main：祖先判据，合并策略无关。
  const ancestor = fullDeref
    ? exec('git', ['merge-base', '--is-ancestor', fullDeref, 'origin/main'])
    : { ok: false, err: 'tag 未推送，无法判定合流' };
  const mainHead = exec('git', ['rev-parse', 'origin/main']);
  const headSha = mainHead.ok ? mainHead.out.trim().slice(0, 7) : '';
  checks.push(makeCheck('发布提交已合入 main', ancestor, ancestor.ok,
    ancestor.ok
      ? `提交 ${fullDeref.slice(0, 7)} 已在 origin/main（HEAD ${headSha}）历史中`
      : `提交 ${fullDeref.slice(0, 7)} 未合入 origin/main`));

  // 3. npm 精确版本：npm 包不可覆盖，精确版本存在才是真实发布（--wait 重试吸收异步传播）。
  const npmExact = execWithRetry(exec,
    'npm', ['view', `${pkgName}@${ver}`, 'version', '--registry=' + registry],
    attempts, delayMs, sleep);
  const npmOk = npmExact.ok && npmExact.out.trim() === ver;
  checks.push(makeCheck('npm 精确版本', npmExact, npmOk,
    npmOk ? `${pkgName}@${ver}` : `${pkgName}@${ver} 在 registry 不可见（发布后可能仍在处理，可用 --wait 重试）`));

  // 4. npm latest：精确版本存在 ≠ 是默认安装版本。按「latest != 目标」重试，而非「命令失败」。
  const distArgs = ['view', pkgName, 'dist-tags', '--json', '--registry=' + registry];
  let distTags = exec('npm', distArgs);
  let latest = '';
  for (let i = 1; i <= attempts; i += 1) {
    try { latest = JSON.parse(distTags.out).latest || ''; } catch { latest = ''; }
    if (latest === ver || i >= attempts) break;
    sleep(delayMs);
    distTags = exec('npm', distArgs);
  }
  const distOk = distTags.ok && latest === ver;
  checks.push(makeCheck('npm latest 标签', distTags, distOk,
    distOk ? `latest = ${ver}` : `latest = ${latest || '未知'}，期望 ${ver}`));

  // 5. GitHub Release：tag 不会自动生成 Release，必须显式正式存在。
  const release = exec('gh', ['release', 'view', tag, '--repo', repo, '--json', 'tagName,isDraft,isPrerelease,url']);
  let releaseInfo = {};
  try { releaseInfo = JSON.parse(release.out); } catch { /* 输出非 JSON 时按缺失处理 */ }
  const releaseOk = release.ok && releaseInfo.tagName === tag && !releaseInfo.isDraft && !releaseInfo.isPrerelease;
  checks.push(makeCheck('GitHub Release', release, releaseOk,
    releaseOk ? `${tag} ${releaseInfo.url || ''}`.trim() : `${tag} 的正式 Release 不存在或仍为草稿/预发布`));

  return { version: ver, tag, ok: checks.every((c) => c.ok), checks };
}

function printReport(report, asJson) {
  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  const pkg = report.pkgName || '';
  console.log(`🔍 ${pkg} v${report.version} 发布核验`);
  for (const c of report.checks) {
    console.log(`  ${c.ok ? '✅' : '❌'} ${c.name}: ${c.detail}`);
  }
  const passed = report.checks.filter((c) => c.ok).length;
  console.log(report.ok
    ? `🎉 判定结果: ${passed}/${report.checks.length} 全部通过`
    : `⛔ 判定结果: ${passed}/${report.checks.length} 通过，发布未完成`);
}

function usage() {
  return `用法: verify-release.mjs <版本号> [选项]

  <版本号>         形如 2.11.1（可带 v 前缀）；必填。
  --pkg <名>        npm 包名（等价 PKG_NAME 环境变量，必填）
  --repo <owner/repo>  GitHub 仓库（等价 REPO 环境变量，必填）
  --registry <url>  npm registry（默认 https://registry.npmjs.org/）
  --json           输出结构化 JSON，供 CI 消费
  --wait [次数]    发布后立即核验时使用：对 npm 两项按 15s 间隔重试（默认 20 次 ≈ 5 分钟），
                   吸收 registry 异步生效延迟（实测可达 ~155s）。默认不重试。
  --version        打印工具版本
  --help           打印本帮助

退出码: 0 全部通过；1 任一项缺失；2 参数/配置错误`;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(usage());
    process.exit(0);
  }
  if (argv.includes('--version') || argv.includes('-V')) {
    console.log(`verify-release v${TOOL_VERSION}`);
    process.exit(0);
  }

  const asJson = argv.includes('--json');

  function readOpt(name) {
    const i = argv.indexOf(name);
    return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('-') ? argv[i + 1] : undefined;
  }
  const pkgName = readOpt('--pkg');
  const repo = readOpt('--repo');
  const registry = readOpt('--registry');

  // --wait [次数]：次数可省略，省略时用默认 20。
  const waitIdx = argv.indexOf('--wait');
  let attempts = 1;
  if (waitIdx >= 0) {
    const next = argv[waitIdx + 1];
    attempts = next && /^\d+$/.test(next) ? Math.max(1, Number(next)) : 20;
  }

  // 第一个非标志、非选项值的参数即版本号。
  const raw = argv.find((a) => !a.startsWith('-') && a !== 'verify' && !/^\d+$/.test(a));
  if (!raw) {
    console.error('错误：缺少版本号参数。\n\n' + usage());
    process.exit(2);
  }

  try {
    const report = verifyRelease(raw, { attempts, pkgName, repo, registry });
    printReport({ ...report, pkgName: pkgName || process.env.PKG_NAME }, asJson);
    process.exit(report.ok ? 0 : 1);
  } catch (err) {
    console.error(`错误：${err.message}`);
    process.exit(2);
  }
}

// 直接以脚本运行时进入 CLI；被 import 时仅导出函数（供单测）。
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
