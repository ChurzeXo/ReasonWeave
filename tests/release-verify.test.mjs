import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyRelease } from '../scripts/release-verify.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHA = '1fd99721b4c62237aa1833a02d551a615a56c6f5';

function stubExec(overrides = {}) {
  return (command, args) => {
    const key = [command, ...args.slice(0, 3)].join(' ');
    // override 可以是结果对象，也可以是返回结果的函数（用于模拟多次调用状态变化）。
    if (overrides[key]) {
      return typeof overrides[key] === 'function' ? overrides[key](command, args) : overrides[key];
    }
    if (command === 'git' && args[0] === 'rev-parse') return { ok: true, out: SHA + '\n' };
    if (command === 'git' && args[0] === 'log') return { ok: true, out: 'Merge pull request #10 from ChurzeXo/arch/handoffs\n' };
    if (command === 'git' && args[0] === 'ls-remote') {
      return { ok: true, out: `${SHA}\trefs/tags/v2.11.0\n${SHA}\trefs/tags/v2.11.0^{}\n` };
    }
    if (command === 'git' && args[0] === 'merge-base') return { ok: true, out: '' };
    if (command === 'npm' && String(args[1] || '').includes('@')) return { ok: true, out: '2.11.0\n' };
    if (command === 'npm') return { ok: true, out: '{"latest":"2.11.0"}\n' };
    if (command === 'gh') return { ok: true, out: '{"tagName":"v2.11.0","isDraft":false,"isPrerelease":false,"url":"https://github.com/ChurzeXo/ReasonWeave/releases/tag/v2.11.0"}\n' };
    return { ok: false, out: '', err: 'unexpected command' };
  };
}

test('release verify: 六项齐备判定通过', () => {
  const report = verifyRelease('2.11.0', { exec: stubExec() });
  assert.equal(report.ok, true);
  assert.equal(report.checks.length, 6);
  assert.deepEqual(report.checks.map((c) => c.name), [
    'main 合流证据', 'Git tag 指向', 'npm 精确版本', 'npm latest 标签', 'GitHub Release', '本地工作区对齐',
  ]);
  assert.match(report.checks[1].detail, /v2\.11\.0 → 1fd9972 已合入 origin\/main/);
  assert.match(report.checks[4].detail, /releases\/tag\/v2\.11\.0/);
  assert.match(report.checks[5].detail, /工作区已对齐/);
});

test('release verify: 本地工作区落后于 tag 即失败（tag 未合入本地 HEAD）', () => {
  const exec = stubExec({
    [`git merge-base --is-ancestor ${SHA}`]: (command, args) => {
      // 第 1 项（args[3]==='origin/main'）查 tag 是否合入 origin/main，应通过；
      // 第 6 项（args[3]===本地 HEAD）查 tag 是否合入本地 HEAD，模拟本地落后。
      if (args[3] === 'origin/main') return { ok: true, out: '' };
      return { ok: false, out: '', err: 'not an ancestor' };
    },
  });
  const report = verifyRelease('2.11.0', { exec });
  assert.equal(report.checks[0].ok, true);
  assert.equal(report.checks[5].ok, false);
  assert.equal(report.ok, false);
  assert.match(report.checks[5].detail, /落后于 v2\.11\.0/);
});

test('release verify: npm 精确版本缺失即失败，不因 dist-tag 通过而假绿', () => {
  const report = verifyRelease('2.11.0', {
    exec: stubExec({ 'npm view reasonweave@2.11.0 version': { ok: false, out: '', err: 'E404 Not Found' } }),
  });
  assert.equal(report.ok, false);
  assert.equal(report.checks[2].ok, false);
  assert.equal(report.checks[3].ok, true);
  assert.match(report.checks[2].detail, /E404/);
});

test('release verify: latest 指向旧版即失败（精确版本存在也不够）', () => {
  const report = verifyRelease('2.11.0', {
    exec: stubExec({ 'npm view reasonweave dist-tags': { ok: true, out: '{"latest":"2.10.0"}\n' } }),
  });
  assert.equal(report.ok, false);
  assert.equal(report.checks[2].ok, true);
  assert.equal(report.checks[3].ok, false);
  assert.match(report.checks[3].detail, /latest = 2\.10\.0/);
});

test('release verify: Release 为草稿时不算发布完成', () => {
  const report = verifyRelease('2.11.0', {
    exec: stubExec({ 'gh release view v2.11.0': { ok: true, out: '{"tagName":"v2.11.0","isDraft":true,"isPrerelease":false,"url":""}\n' } }),
  });
  assert.equal(report.ok, false);
  assert.equal(report.checks[4].ok, false);
});

test('release verify: tag 未推或指向错误提交即失败', () => {
  const missing = verifyRelease('2.11.0', {
    exec: stubExec({ 'git ls-remote origin refs/tags/v2.11.0': { ok: true, out: '' } }),
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.checks[1].ok, false);

  const wrongSha = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const drifted = verifyRelease('2.11.0', {
    exec: stubExec({
      'git ls-remote origin refs/tags/v2.11.0': {
        ok: true,
        out: `${wrongSha}\trefs/tags/v2.11.0\n${wrongSha}\trefs/tags/v2.11.0^{}\n`,
      },
      [`git merge-base --is-ancestor ${wrongSha}`]: { ok: false, out: '', err: 'not an ancestor' },
    }),
  });
  assert.equal(drifted.checks[1].ok, false);
});

test('release verify: squash 合流后通过 tag 提交祖先关系判定', () => {
  const report = verifyRelease('2.11.0', {
    exec: stubExec({ 'git log -1 --format=%s': { ok: true, out: 'chore: direct commit\n' } }),
  });
  assert.equal(report.ok, true);
  assert.equal(report.checks[0].ok, true);
});

test('release verify: npm dist-tags JSON 数组格式可读取 latest', () => {
  const report = verifyRelease('2.11.0', {
    exec: stubExec({ 'npm view reasonweave dist-tags': { ok: true, out: '[{"latest":"2.11.0"}]\n' } }),
  });
  assert.equal(report.checks[3].ok, true);
  assert.equal(report.checks[3].detail, 'latest = 2.11.0');
});

test('release verify: 报告为纯数据，--json 消费无需二次执行', () => {
  const report = verifyRelease('2.11.0', { exec: stubExec() });
  assert.doesNotThrow(() => JSON.stringify(report));
  assert.equal(typeof report.ok, 'boolean');
  assert.equal(report.tag, 'v2.11.0');
});

// --- registry 异步传播重试（实战：v2.11.1 发布后约 155s 才可见，裸查询必 404）---

test('release verify: 默认不重试——首查缺失即判定失败（避免掩盖真实缺陷）', () => {
  let calls = 0;
  const exec = stubExec({
    'npm view reasonweave@2.11.0 version': () => {
      calls += 1;
      return { ok: false, out: '', err: 'E404 Not Found' };
    },
  });
  const report = verifyRelease('2.11.0', { exec, sleep: () => { calls += 1000; } });
  assert.equal(report.ok, false);
  assert.equal(report.checks[2].ok, false);
  assert.equal(calls, 1, '默认 attempts=1，只应查询一次');
});

test('release verify: --wait 模式下重试可吸收 registry 传播延迟', () => {
  let exactCalls = 0;
  let latestCalls = 0;
  let slept = 0;
  const exec = (command, args) => {
    const key = [command, ...args.slice(0, 3)].join(' ');
    if (key === 'npm view reasonweave@2.11.0 version') {
      exactCalls += 1;
      // 前两次模拟「仍在处理」，第三次才可见
      return exactCalls < 3 ? { ok: false, out: '', err: 'E404' } : { ok: true, out: '2.11.0\n' };
    }
    if (key === 'npm view reasonweave dist-tags') {
      latestCalls += 1;
      return { ok: true, out: latestCalls < 3 ? '{"latest":"2.10.0"}\n' : '{"latest":"2.11.0"}\n' };
    }
    return stubExec()(command, args);
  };
  const report = verifyRelease('2.11.0', { exec, attempts: 5, sleep: () => { slept += 1; } });
  assert.equal(report.ok, true, '重试后应判定通过');
  assert.equal(exactCalls, 3);
  assert.equal(latestCalls, 3);
  assert.ok(slept >= 4, `应实际等待过（git/gh 不重试，npm 两项各等 2 次），实际 ${slept}`);
});

test('release verify: --wait 耗尽重试仍缺失则失败', () => {
  const exec = stubExec({
    'npm view reasonweave@2.11.0 version': { ok: false, out: '', err: 'E404 Not Found' },
  });
  const report = verifyRelease('2.11.0', { exec, attempts: 3, sleep: () => {} });
  assert.equal(report.ok, false);
  assert.equal(report.checks[2].ok, false);
  assert.match(report.checks[2].detail, /--wait/);
});

test('release verify: dist-tag 即使命令成功但 latest 未更新，--wait 也会重试', () => {
  // 关键差异：版本未生效时 dist-tags 命令依然成功并返回旧 latest，
  // 若按「命令失败」决定是否重试就会漏掉这一项。
  let calls = 0;
  const exec = stubExec({
    'npm view reasonweave dist-tags': () => {
      calls += 1;
      return { ok: true, out: '{"latest":"2.10.0"}\n' };
    },
  });
  const report = verifyRelease('2.11.0', { exec, attempts: 4, sleep: () => {} });
  assert.equal(calls, 4, '应按 attempts 重试到上限');
  assert.equal(report.checks[3].ok, false);
});

test('release verify CLI: --help 暴露 --wait 与默认重试说明', () => {
  const out = execFileSync('node', [script, '--help'], { encoding: 'utf8' });
  assert.match(out, /--wait/);
  assert.match(out, /15s|重试/);
});

const script = path.join(REPO_ROOT, 'scripts', 'release-verify.mjs');

test('release verify CLI: --help / -h 退出 0 且暴露用法', () => {
  for (const flag of ['--help', '-h']) {
    const out = execFileSync('node', [script, flag], { encoding: 'utf8' });
    assert.match(out, /lab release verify/);
    assert.match(out, /--json/);
  }
});

test('release verify CLI: 经 lab 主入口转发即可用（非孤立脚本）', () => {
  const out = execFileSync('node', [path.join(REPO_ROOT, 'bin', 'lab.mjs'), 'release', 'verify', '--help'], { encoding: 'utf8' });
  assert.match(out, /lab release verify/);
  assert.match(out, /--json/);
});

test('release verify CLI: --version / -v 退出 0 且版本对齐 package.json', () => {
  const expected = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')).version;
  for (const flag of ['--version', '-v']) {
    const out = execFileSync('node', [script, flag], { encoding: 'utf8' });
    assert.match(out, new RegExp(`v${expected.replace(/\./g, '\\.')}`));
  }
});
