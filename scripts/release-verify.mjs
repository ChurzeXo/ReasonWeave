#!/usr/bin/env node
// ReasonWeave 发布后核验门禁：PR 合流 / tag 指向 / npm 精确版本与 dist-tag / GitHub Release / 本地工作区对齐。
// 任一项缺失即 exit 1，杜绝「命令没抛异常」被误读为「发布完成」。
// 执行器可注入（deps.exec），便于沙箱单测不触碰真实仓库与网络。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REGISTRY = 'https://registry.npmjs.org/';
const PKG_NAME = 'reasonweave';
const REPO = 'ChurzeXo/ReasonWeave';

function defaultExec(command, args, opts = {}) {
  try {
    const out = execFileSync(command, args, {
      cwd: opts.cwd || PKG_ROOT,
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
  const raw = String(result.err || result.out || '').trim();
  const diagnostic = String(detail || '未取得有效证据');
  return {
    name,
    ok: false,
    detail: raw && !diagnostic.includes(raw) ? `${diagnostic}（${raw.slice(0, 160)}）` : diagnostic,
  };
}

/**
 * 同步 sleep（不引第三方依赖）。npm 发布为异步处理：CLI 返回 `+ pkg@ver` 后，
 * registry 仍可能数分钟不可见（实测 v2.11.1 约 155s）。故 --wait 模式下需阻塞重试。
 */
function syncSleep(ms) {
  if (!ms || ms <= 0) return;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * npm registry 查询专用重试：仅在 attempts > 1（--wait）时生效。
 * 只对 npm 两项重试——git / gh 是立刻一致的，对它们重试只会掩盖真实缺陷。
 */
function execWithRetry(exec, command, args, attempts, delayMs, sleep) {
  let result = exec(command, args);
  for (let i = 1; i < attempts && !result.ok; i += 1) {
    sleep(delayMs);
    result = exec(command, args);
  }
  return result;
}

export function verifyRelease(version, deps = {}) {
  const exec = deps.exec || defaultExec;
  const attempts = Math.max(1, Number(deps.attempts) || 1);
  const delayMs = Number.isFinite(deps.delayMs) ? deps.delayMs : 15000;
  const sleep = deps.sleep || syncSleep;
  const tag = `v${version}`;
  const checks = [];

  // 1. main 合流证据：tag 锚定的发布提交必须已进入 origin/main 历史。
  // PR 审查由 main branch protection 保证；不能用 HEAD subject 判断合流，
  // 因为 squash / rebase 合并不会留下 `Merge pull request` 提交。
  const head = exec('git', ['rev-parse', 'origin/main']);
  const headSha = head.ok ? head.out.trim().slice(0, 7) : '';

  // 2. tag 指向：远端 tag 解引用后必须锚定已合入 origin/main 的发布提交。
  const tagRefs = exec('git', ['ls-remote', 'origin', `refs/tags/${tag}`, `refs/tags/${tag}^{}`]);
  const lines = tagRefs.ok ? tagRefs.out.split('\n').filter(Boolean) : [];
  const deref = lines.find((l) => l.includes(`refs/tags/${tag}^{}`));
  const tagSha = deref ? deref.split('\t')[0].slice(0, 7) : '';
  const expectedSha = head.ok ? head.out.trim() : '';
  const fullDeref = deref ? deref.split('\t')[0] : '';
  // 判据是「tag 锚定的提交已合入 main」，而非「等于当前 main HEAD」：发版后 main 可能继续前进。
  const ancestor = fullDeref
    ? exec('git', ['merge-base', '--is-ancestor', fullDeref, 'origin/main'])
    : { ok: false, err: 'tag 未推送' };
  checks.push(makeCheck('main 合流证据', ancestor, ancestor.ok,
    ancestor.ok ? `${tag} 锚定提交已合入 origin/main（HEAD ${headSha}）` : `${tag} 锚定提交未合入 origin/main`));
  const tagOk = tagRefs.ok && !!fullDeref && ancestor.ok;
  checks.push(makeCheck('Git tag 指向', tagOk ? tagRefs : ancestor, tagOk,
    tagOk ? `${tag} → ${tagSha} 已合入 origin/main（HEAD ${headSha}）` : `${tag} 未推送或其锚定提交未合入 origin/main`));

  // 3. npm 精确版本：npm 包不可覆盖，精确版本存在才是真实发布。
  //    发布后 registry 异步生效，故按 attempts 重试（默认 1 次即不重试，CI 传 --wait）。
  const npmExact = execWithRetry(exec,
    'npm', ['view', `${PKG_NAME}@${version}`, 'version', '--registry=' + REGISTRY],
    attempts, delayMs, sleep);
  const npmOk = npmExact.ok && npmExact.out.trim() === version;
  checks.push(makeCheck('npm 精确版本', npmExact, npmOk,
    npmOk ? `${PKG_NAME}@${version}` : `${PKG_NAME}@${version} 在 registry 不可见（发布后可能仍在处理，可用 --wait 重试）`));

  // 4. dist-tag：精确版本存在不代表是默认安装版本。
  //    注意：版本尚未生效时该命令依然成功并返回旧的 latest，因此重试条件是「latest 不等」而非「命令失败」。
  const distArgs = ['view', PKG_NAME, 'dist-tags', '--json', '--registry=' + REGISTRY];
  let distTags = exec('npm', distArgs);
  let latest = '';
  for (let i = 1; i <= attempts; i += 1) {
    try {
      const parsed = JSON.parse(distTags.out);
      const normalized = Array.isArray(parsed) ? parsed[0] : parsed;
      latest = normalized?.latest || '';
    } catch { latest = ''; }
    if (latest === version || i >= attempts) break;
    sleep(delayMs);
    distTags = exec('npm', distArgs);
  }
  const distOk = distTags.ok && latest === version;
  checks.push(makeCheck('npm latest 标签', distTags, distOk,
    distOk ? `latest = ${version}` : `latest = ${latest || '未知'}，期望 ${version}`));

  // 5. GitHub Release：tag 不会自动生成 Release，必须显式存在。
  const release = exec('gh', ['release', 'view', tag, '--repo', REPO, '--json', 'tagName,isDraft,isPrerelease,url']);
  let releaseInfo = {};
  try { releaseInfo = JSON.parse(release.out); } catch { /* 输出非 JSON 时按缺失处理 */ }
  const releaseOk = release.ok && releaseInfo.tagName === tag && !releaseInfo.isDraft && !releaseInfo.isPrerelease;
  checks.push(makeCheck('GitHub Release', release, releaseOk,
    releaseOk ? `${tag} ${releaseInfo.url || ''}`.trim() : `${tag} 的正式 Release 不存在或仍为草稿/预发布`));

  // 6. 本地工作区对齐：发布收尾时本地 HEAD 必须已包含 tag 锚定提交，
  //    否则本地工作区落后于刚发布的版本（常见：main 被其他 worktree 占用、
  //    发布在旁路 worktree 完成、主工作区停留在旧版）。复用本强制门禁使对齐不可跳过。
  const localHead = exec('git', ['rev-parse', 'HEAD']);
  const localHeadSha = localHead.ok ? localHead.out.trim() : '';
  let workspaceOk = true;
  let workspaceDetail = '';
  if (!fullDeref) {
    workspaceDetail = '跳过（tag 未推送，见「Git tag 指向」）';
  } else if (!localHead.ok) {
    workspaceOk = false;
    workspaceDetail = '无法读取本地 HEAD，无法判定工作区对齐';
  } else {
    const aligned = exec('git', ['merge-base', '--is-ancestor', fullDeref, localHeadSha]);
    workspaceOk = aligned.ok;
    workspaceDetail = aligned.ok
      ? `本地 HEAD ${localHeadSha.slice(0, 7)} 已包含 ${tag}（工作区已对齐）`
      : `本地 HEAD ${localHeadSha.slice(0, 7)} 落后于 ${tag} → git checkout main && git pull --ff-only`;
  }
  checks.push(makeCheck('本地工作区对齐', { ok: workspaceOk, err: '' }, workspaceOk, workspaceDetail));

  return { version, tag, ok: checks.every((c) => c.ok), checks };
}

function printReport(report, asJson) {
  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  console.log(`🔍 ${PKG_NAME} v${report.version} 发布核验`);
  for (const c of report.checks) {
    console.log(`  ${c.ok ? '✅' : '❌'} ${c.name}: ${c.detail}`);
  }
  const passed = report.checks.filter((c) => c.ok).length;
  console.log(report.ok
    ? `🎉 判定结果: ${passed}/${report.checks.length} 全部通过`
    : `⛔ 判定结果: ${passed}/${report.checks.length} 通过，发布未完成`);
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(`用法: lab release verify [版本号] [--json] [--wait [次数]]
  version    形如 2.11.1（可带 v 前缀）；省略时读取 package.json 版本
  --json     输出结构化 JSON，便于 CI 消费
  --wait     发布后立即核验时使用：对 npm 两项按 15s 间隔重试（默认 20 次 ≈ 5 分钟），
             以吸收 registry 异步生效延迟（实测可达 ~155s）。默认不重试。
退出码: 全部通过 0；任一项缺失 1`);
    process.exit(0);
  }
  if (argv.includes('--version') || argv.includes('-v')) {
    console.log(`reasonweave release-verify v${JSON.parse(fs.readFileSync(path.join(PKG_ROOT, 'package.json'), 'utf8')).version}`);
    process.exit(0);
  }

  const asJson = argv.includes('--json');
  // --wait [次数]：次数可省略，省略时用默认值。
  const waitIdx = argv.indexOf('--wait');
  let attempts = 1;
  if (waitIdx >= 0) {
    const next = argv[waitIdx + 1];
    attempts = next && /^\d+$/.test(next) ? Math.max(1, Number(next)) : 20;
  }
  // 经 `lab release verify <ver>` 转发时 argv 首项是子命令名 verify；直接 `node release-verify.mjs <ver>` 时没有。
  const raw = argv.find((a) => !a.startsWith('-') && a !== 'verify' && !/^\d+$/.test(a));
  const pkgVersion = JSON.parse(fs.readFileSync(path.join(PKG_ROOT, 'package.json'), 'utf8')).version;
  const version = (raw || pkgVersion).replace(/^v/, '');

  const report = verifyRelease(version, { attempts });
  printReport(report, asJson);
  process.exit(report.ok ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
