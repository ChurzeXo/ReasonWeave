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
    if (overrides[key]) return overrides[key];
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

test('release verify: 五项齐备判定通过', () => {
  const report = verifyRelease('2.11.0', { exec: stubExec() });
  assert.equal(report.ok, true);
  assert.equal(report.checks.length, 5);
  assert.deepEqual(report.checks.map((c) => c.name), [
    'main 合流证据', 'Git tag 指向', 'npm 精确版本', 'npm latest 标签', 'GitHub Release',
  ]);
  assert.match(report.checks[1].detail, /v2\.11\.0 → 1fd9972 已合入 origin\/main/);
  assert.match(report.checks[4].detail, /releases\/tag\/v2\.11\.0/);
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

test('release verify: origin/main 非 merge commit 时合流证据不成立', () => {
  const report = verifyRelease('2.11.0', {
    exec: stubExec({ 'git log -1 --format=%s': { ok: true, out: 'chore: direct commit\n' } }),
  });
  assert.equal(report.ok, false);
  assert.equal(report.checks[0].ok, false);
  assert.match(report.checks[0].detail, /不是 merge commit/);
});

test('release verify: 报告为纯数据，--json 消费无需二次执行', () => {
  const report = verifyRelease('2.11.0', { exec: stubExec() });
  assert.doesNotThrow(() => JSON.stringify(report));
  assert.equal(typeof report.ok, 'boolean');
  assert.equal(report.tag, 'v2.11.0');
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
