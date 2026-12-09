#!/usr/bin/env node
// ReasonWeave 发布后核验门禁：PR 合流 / tag 指向 / npm 精确版本与 dist-tag / GitHub Release。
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

export function verifyRelease(version, deps = {}) {
  const exec = deps.exec || defaultExec;
  const tag = `v${version}`;
  const checks = [];

  // 1. main 合流证据：origin/main 的 HEAD 必须是 Merge pull request 提交。
  const head = exec('git', ['rev-parse', 'origin/main']);
  const subject = exec('git', ['log', '-1', '--format=%s', 'origin/main']);
  const headSha = head.ok ? head.out.trim().slice(0, 7) : '';
  const isMerge = subject.ok && /^Merge pull request #\d+/.test(subject.out.trim());
  checks.push(makeCheck('main 合流证据', isMerge ? subject : subject.ok ? { ok: false, err: `origin/main HEAD 不是 merge commit: ${subject.out.trim()}` } : subject,
    isMerge, `${headSha} ${subject.out.trim()}`));

  // 2. tag 指向：远端 tag 解引用后必须等于 origin/main（tag 已推送且锚定发布提交）。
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
  const tagOk = tagRefs.ok && !!fullDeref && ancestor.ok;
  checks.push(makeCheck('Git tag 指向', tagOk ? tagRefs : ancestor, tagOk,
    tagOk ? `${tag} → ${tagSha} 已合入 origin/main（HEAD ${headSha}）` : `${tag} 未推送或其锚定提交未合入 origin/main`));

  // 3. npm 精确版本：npm 包不可覆盖，精确版本存在才是真实发布。
  const npmExact = exec('npm', ['view', `${PKG_NAME}@${version}`, 'version', '--registry=' + REGISTRY]);
  const npmOk = npmExact.ok && npmExact.out.trim() === version;
  checks.push(makeCheck('npm 精确版本', npmExact, npmOk,
    npmOk ? `${PKG_NAME}@${version}` : `${PKG_NAME}@${version} 在 registry 不可见`));

  // 4. dist-tag：精确版本存在不代表是默认安装版本。
  const distTags = exec('npm', ['view', PKG_NAME, 'dist-tags', '--json', '--registry=' + REGISTRY]);
  let latest = '';
  try { latest = JSON.parse(distTags.out).latest || ''; } catch { /* 输出非 JSON 时按缺失处理 */ }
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
    console.log(`用法: lab release verify [版本号] [--json]
  version    形如 2.11.0（可带 v 前缀）；省略时读取 package.json 版本
  --json     输出结构化 JSON，便于 CI 消费
退出码: 全部通过 0；任一项缺失 1`);
    process.exit(0);
  }
  if (argv.includes('--version') || argv.includes('-v')) {
    console.log(`reasonweave release-verify v${JSON.parse(fs.readFileSync(path.join(PKG_ROOT, 'package.json'), 'utf8')).version}`);
    process.exit(0);
  }

  const asJson = argv.includes('--json');
  // 经 `lab release verify <ver>` 转发时 argv 首项是子命令名 verify；直接 `node release-verify.mjs <ver>` 时没有。
  const raw = argv.find((a) => !a.startsWith('-') && a !== 'verify');
  const pkgVersion = JSON.parse(fs.readFileSync(path.join(PKG_ROOT, 'package.json'), 'utf8')).version;
  const version = (raw || pkgVersion).replace(/^v/, '');

  const report = verifyRelease(version);
  printReport(report, asJson);
  process.exit(report.ok ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
