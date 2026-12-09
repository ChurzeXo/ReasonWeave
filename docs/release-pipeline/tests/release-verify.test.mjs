import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyRelease, isSemver } from '../scripts/verify-release.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const script = path.resolve(HERE, '..', 'scripts', 'verify-release.mjs');
const SHA = '1fd99721b4c62237aa1833a02d551a615a56c6f5';
const PKG = 'my-pkg';
const REPO = 'acme/repo';
const VERSION = '2.11.0';

function stubExec(overrides = {}) {
  return (command, args) => {
    const key = [command, ...args.slice(0, 3)].join(' ');
    if (overrides[key]) {
      return typeof overrides[key] === 'function' ? overrides[key](command, args) : overrides[key];
    }
    if (command === 'git' && args[0] === 'ls-remote') {
      return { ok: true, out: `${SHA}\trefs/tags/v2.11.0\n${SHA}\trefs/tags/v2.11.0^{}\n` };
    }
    if (command === 'git' && args[0] === 'merge-base') return { ok: true, out: '' };
    if (command === 'git' && args[0] === 'rev-parse') return { ok: true, out: SHA + '\n' };
    if (command === 'npm' && String(args[1] || '').includes('@')) return { ok: true, out: `${VERSION}\n` };
    if (command === 'npm') return { ok: true, out: `{"latest":"${VERSION}"}\n` };
    if (command === 'gh') {
      return { ok: true, out: `{"tagName":"v${VERSION}","isDraft":false,"isPrerelease":false,"url":"https://github.com/${REPO}/releases/tag/v${VERSION}"}\n` };
    }
    return { ok: false, out: '', err: 'unexpected command' };
  };
}

const base = { exec: stubExec(), pkgName: PKG, repo: REPO };

test('五项齐备判定通过，检查名与顺序稳定', () => {
  const report = verifyRelease(VERSION, base);
  assert.equal(report.ok, true);
  assert.equal(report.checks.length, 5);
  assert.deepEqual(report.checks.map((c) => c.name), [
    'tag 已推送', '发布提交已合入 main', 'npm 精确版本', 'npm latest 标签', 'GitHub Release',
  ]);
  assert.match(report.checks[1].detail, /已在 origin\/main/);
  assert.match(report.checks[4].detail, /releases\/tag\/v2\.11\.0/);
});

test('发布提交合入 main 用祖先判据，不依赖 main HEAD 的提交消息格式', () => {
  // 即使 origin/main 的 HEAD 是普通提交（squash/rebase 合流），也不影响判定——
  // 门禁只看 tag 锚定提交是否为 main 的祖先，不读 commit message 正则。
  const exec = stubExec({
    'git rev-parse origin/main': { ok: true, out: 'cb58f2f000000000000000000000000000000000\n' },
  });
  const report = verifyRelease(VERSION, { ...base, exec });
  assert.equal(report.ok, true, '祖先判据应让普通提交的 main HEAD 也通过');
});

test('npm 精确版本缺失即失败，不因 latest 通过而假绿', () => {
  const report = verifyRelease(VERSION, {
    ...base,
    exec: stubExec({ [`npm view ${PKG}@${VERSION} version`]: { ok: false, out: '', err: 'E404 Not Found' } }),
  });
  assert.equal(report.ok, false);
  assert.equal(report.checks[2].ok, false);
  assert.equal(report.checks[3].ok, true, 'latest 通过不代表精确版本存在');
  assert.match(report.checks[2].detail, /E404/);
});

test('latest 指向旧版即失败（精确版本存在也不够）', () => {
  const report = verifyRelease(VERSION, {
    ...base,
    exec: stubExec({ [`npm view ${PKG} dist-tags`]: { ok: true, out: '{"latest":"2.10.0"}\n' } }),
  });
  assert.equal(report.ok, false);
  assert.equal(report.checks[2].ok, true);
  assert.equal(report.checks[3].ok, false);
  assert.match(report.checks[3].detail, /latest = 2\.10\.0/);
});

test('Release 为草稿时不算发布完成', () => {
  const report = verifyRelease(VERSION, {
    ...base,
    exec: stubExec({
      [`gh release view v${VERSION}`]: { ok: true, out: `{"tagName":"v${VERSION}","isDraft":true,"isPrerelease":false,"url":""}\n` },
    }),
  });
  assert.equal(report.ok, false);
  assert.equal(report.checks[4].ok, false);
});

test('tag 未推送即失败', () => {
  const report = verifyRelease(VERSION, {
    ...base,
    exec: stubExec({ 'git ls-remote origin refs/tags/v2.11.0': { ok: true, out: '' } }),
  });
  assert.equal(report.ok, false);
  assert.equal(report.checks[0].ok, false);
  assert.equal(report.checks[1].ok, false, 'tag 未推送时合流判定也应失败');
});

test('tag 指向未合入 main 的提交即失败', () => {
  const wrongSha = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const report = verifyRelease(VERSION, {
    ...base,
    exec: stubExec({
      'git ls-remote origin refs/tags/v2.11.0': {
        ok: true,
        out: `${wrongSha}\trefs/tags/v2.11.0\n${wrongSha}\trefs/tags/v2.11.0^{}\n`,
      },
      [`git merge-base --is-ancestor ${wrongSha}`]: { ok: false, out: '', err: 'not an ancestor' },
    }),
  });
  assert.equal(report.checks[1].ok, false);
});

// --- registry 异步传播重试（实战：v2.11.1 发布后约 155s 才可见）---

test('默认不重试——首查缺失即判定失败（避免掩盖真实缺陷）', () => {
  let calls = 0;
  const exec = stubExec({
    [`npm view ${PKG}@${VERSION} version`]: () => { calls += 1; return { ok: false, out: '', err: 'E404 Not Found' }; },
  });
  const report = verifyRelease(VERSION, { ...base, exec, sleep: () => { calls += 1000; } });
  assert.equal(report.ok, false);
  assert.equal(calls, 1, '默认 attempts=1，只应查询一次');
});

test('--wait 模式下重试可吸收 registry 传播延迟', () => {
  let exactCalls = 0;
  let latestCalls = 0;
  let slept = 0;
  const exec = (command, args) => {
    const key = [command, ...args.slice(0, 3)].join(' ');
    if (key === `npm view ${PKG}@${VERSION} version`) {
      exactCalls += 1;
      return exactCalls < 3 ? { ok: false, out: '', err: 'E404' } : { ok: true, out: `${VERSION}\n` };
    }
    if (key === `npm view ${PKG} dist-tags`) {
      latestCalls += 1;
      return { ok: true, out: latestCalls < 3 ? '{"latest":"2.10.0"}\n' : `{"latest":"${VERSION}"}\n` };
    }
    return stubExec()(command, args);
  };
  const report = verifyRelease(VERSION, { ...base, exec, attempts: 5, sleep: () => { slept += 1; } });
  assert.equal(report.ok, true, '重试后应判定通过');
  assert.equal(exactCalls, 3);
  assert.equal(latestCalls, 3);
  assert.ok(slept >= 4, `应实际等待过（npm 两项各等 2 次），实际 ${slept}`);
});

test('--wait 耗尽重试仍缺失则失败', () => {
  const report = verifyRelease(VERSION, {
    ...base,
    exec: stubExec({ [`npm view ${PKG}@${VERSION} version`]: { ok: false, out: '', err: 'E404 Not Found' } }),
    attempts: 3,
    sleep: () => {},
  });
  assert.equal(report.ok, false);
  assert.equal(report.checks[2].ok, false);
  assert.match(report.checks[2].detail, /--wait/);
});

test('dist-tag 命令成功但 latest 未更新，--wait 也会重试（不能只看命令失败）', () => {
  let calls = 0;
  const exec = stubExec({
    [`npm view ${PKG} dist-tags`]: () => { calls += 1; return { ok: true, out: '{"latest":"2.10.0"}\n' }; },
  });
  const report = verifyRelease(VERSION, { ...base, exec, attempts: 4, sleep: () => {} });
  assert.equal(calls, 4, '应按 attempts 重试到上限');
  assert.equal(report.checks[3].ok, false);
});

// --- 输入校验 ---

test('非法 semver 直接抛错，不触网络', () => {
  assert.throws(() => verifyRelease('not-a-version', base), /非法版本号/);
  assert.throws(() => verifyRelease('2.11', base), /非法版本号/);
  assert.equal(isSemver('2.11.0'), true);
  assert.equal(isSemver('2.11.0-beta.1+build5'), true);
  assert.equal(isSemver('v2.11.0'), false, '不接受前导 v');
});

test('缺 pkgName / repo 抛错', () => {
  assert.throws(() => verifyRelease(VERSION, { exec: stubExec() }), /必须提供/);
});

test('报告为纯数据，--json 消费无需二次执行', () => {
  const report = verifyRelease(VERSION, base);
  assert.doesNotThrow(() => JSON.stringify(report));
  assert.equal(typeof report.ok, 'boolean');
  assert.equal(report.tag, `v${VERSION}`);
});

// --- CLI 行为 ---

test('CLI --help 暴露 --wait 与重试说明', () => {
  const out = execFileSync('node', [script, '--help'], { encoding: 'utf8' });
  assert.match(out, /--wait/);
  assert.match(out, /15s|重试/);
  assert.match(out, /--pkg/);
});

test('CLI 缺版本号参数退出码 2', () => {
  let r;
  try {
    execFileSync('node', [script], { encoding: 'utf8' });
    assert.fail('应非零退出');
  } catch (err) {
    r = String(err.stdout || '') + String(err.stderr || '');
  }
  assert.match(r, /缺少版本号参数/);
});

test('CLI --version 退出 0', () => {
  const out = execFileSync('node', [script, '--version'], { encoding: 'utf8' });
  assert.match(out, /verify-release v/);
});
