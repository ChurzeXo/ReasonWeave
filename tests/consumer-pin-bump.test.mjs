/**
 * consumer-pin-bump 沙箱单测（ADR-0013：os.tmpdir 隔离 + finally 清场）
 * 覆盖：版本参数校验、dry-run 发现、无 pin 跳过、非 git 目录跳过、已对齐跳过。
 * 实跑路径（钉装/分支/PR）涉及网络与 gh，属发版时 E1 实跑范畴，不在单测内模拟。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SCRIPT = path.resolve(import.meta.dirname, '../scripts/consumer-pin-bump.mjs');

function run(argv, opts = {}) {
  try {
    const stdout = execFileSync(process.execPath, [SCRIPT, ...argv], {
      encoding: 'utf8', stdio: 'pipe', ...opts,
    });
    return { status: 0, stdout };
  } catch (e) {
    return { status: e.status ?? 1, stdout: e.stdout ?? '', stderr: e.stderr ?? '' };
  }
}

function makeConsumerRepo(root, pin) {
  fs.mkdirSync(path.join(root, '.reasonweave'), { recursive: true });
  fs.writeFileSync(path.join(root, '.reasonweave', 'consumer.json'),
    JSON.stringify({ version: pin, deliveryRequired: true }, null, 2) + '\n');
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['-C', root, 'add', '.']);
  execFileSync('git', ['-C', root, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init']);
}

test('缺版本参数 → exit 2', () => {
  const r = run(['--json']);
  assert.equal(r.status, 2);
  assert.match(r.stdout, /需要精确版本参数/);
});

test('非法版本格式 → exit 2', () => {
  const r = run(['2.24', '--json']);
  assert.equal(r.status, 2);
});

test('dry-run：发现带 pin 仓、跳过无 pin/非 git/已对齐', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pin-bump-'));
  try {
    const pinned = path.join(tmp, 'pinned-repo');
    const noPin = path.join(tmp, 'nopin-repo');
    const aligned = path.join(tmp, 'aligned-repo');
    const notGit = path.join(tmp, 'not-git');
    makeConsumerRepo(pinned, '2.22.0');
    makeConsumerRepo(aligned, '2.24.0');
    fs.mkdirSync(noPin, { recursive: true });
    execFileSync('git', ['init', '-q', noPin]);
    fs.mkdirSync(notGit, { recursive: true });

    const r = run(['2.24.0', '--dry-run', '--json', '--repos', [pinned, noPin, aligned, notGit].join(',')]);
    assert.equal(r.status, 0, r.stdout);
    const j = JSON.parse(r.stdout);
    assert.equal(j.ok, true);
    const byName = Object.fromEntries(j.results.map((x) => [x.name, x]));
    assert.equal(byName['pinned-repo'].action, 'DRY_RUN');
    assert.match(byName['pinned-repo'].reason, /2\.22\.0 -> 2\.24\.0/);
    assert.equal(byName['nopin-repo'].action, 'SKIPPED');
    assert.equal(byName['nopin-repo'].reason, 'no-pin (follows latest)');
    assert.equal(byName['aligned-repo'].action, 'SKIPPED');
    assert.equal(byName['not-git'].action, 'SKIPPED');
    assert.equal(byName['not-git'].reason, 'not-a-git-repo');
    // dry-run 不改任何文件
    const pinAfter = JSON.parse(fs.readFileSync(path.join(pinned, '.reasonweave', 'consumer.json'), 'utf8'));
    assert.equal(pinAfter.version, '2.22.0');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('dry-run 结果 JSON 含 ok/version/dryRun 字段（多引擎同构）', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pin-bump-'));
  try {
    const r = run(['2.24.0', '--dry-run', '--json', '--repos', tmp]);
    assert.equal(r.status, 0);
    const j = JSON.parse(r.stdout);
    assert.equal(j.version, '2.24.0');
    assert.equal(j.dryRun, true);
    assert.ok(Array.isArray(j.results));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
