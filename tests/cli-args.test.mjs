import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { parseCliArgs, hasHelpFlag, hasVersionFlag } from '../bin/cli-args.mjs';

const LAB_BIN = path.resolve('bin/lab.mjs');
const SYNC_SCRIPT = path.resolve('scripts/sync-all-consumers.mjs');

describe('bin/cli-args.mjs & bin/lab.mjs Fail-Closed 参数守卫', () => {
  it('parseCliArgs 正确解析布尔/值参数、等号赋值与负向值白名单，并拦截缺值与未知选项', () => {
    assert.equal(hasHelpFlag(['reserve', '--help']), true);
    assert.equal(hasHelpFlag(['reserve', '-h']), true);
    assert.equal(hasVersionFlag(['--version']), true);

    const ok = parseCliArgs(['--dir=/tmp/repo', 'My Title', '--json'], {
      booleanFlags: ['--json'],
      valueFlags: ['--dir'],
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.values['--dir'], '/tmp/repo');
    assert.equal(ok.flags.has('--json'), true);
    assert.deepEqual(ok.positionals, ['My Title']);

    const allowNeg = parseCliArgs(['--body', '- item 1'], {
      valueFlags: ['--body'],
      allowNegativeValueFlags: ['--body'],
    });
    assert.equal(allowNeg.ok, true);
    assert.equal(allowNeg.values['--body'], '- item 1');

    const swallowed = parseCliArgs(['--dir', '--json'], {
      booleanFlags: ['--json'],
      valueFlags: ['--dir'],
    });
    assert.equal(swallowed.ok, false);
    assert.equal(swallowed.error, 'MISSING_FLAG_VALUE');

    const unknown = parseCliArgs(['--dry-run'], { booleanFlags: ['--json'] });
    assert.equal(unknown.ok, false);
    assert.equal(unknown.error, 'UNKNOWN_FLAG');
  });

  it('lab init --help / zspec --help / migrate --help / sync-consumers --help 均零副作用退出 0', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-help-guard-'));
    try {
      for (const args of [
        ['init', '--help'],
        ['zspec', 'init', '--help'],
        ['zspec', 'add-unit', '-h'],
        ['migrate', '--help'],
        ['list', '--help'],
        ['doctor', '--help'],
      ]) {
        const out = execFileSync(process.execPath, [LAB_BIN, ...args], {
          cwd: tmpDir,
          encoding: 'utf8',
        });
        assert.ok(out.includes('用法:'), `Expected help output for ${args.join(' ')}`);
      }
      assert.deepEqual(fs.readdirSync(tmpDir), [], '--help 不应在当前目录产生任何文件');

      const syncHelp = execFileSync(process.execPath, [SYNC_SCRIPT, '--help'], {
        cwd: tmpDir,
        encoding: 'utf8',
      });
      assert.match(syncHelp, /lab sync-consumers/);

      const badList = spawnSync(process.execPath, [LAB_BIN, 'list', '--dir', '--json'], {
        cwd: tmpDir,
        encoding: 'utf8',
      });
      assert.equal(badList.status, 2);

      // Subcommand --help guards across orphan / spec-guard / review-gate / handoffs
      for (const relBin of [
        ['units/orphan/bin/lab-orphan.mjs', 'scan', '--help'],
        ['units/spec-guard/bin/spec-guard.mjs', 'init', '--help'],
        ['units/review-gate/clean-runner.mjs', 'run', '--help'],
        ['units/handoffs/handoff.mjs', 'init', '--help'],
        ['units/handoffs/handoff.mjs', 'install', '--help'],
        ['units/handoffs/handoff.mjs', 'lane', '--help'],
      ]) {
        const res = spawnSync(process.execPath, [path.resolve(relBin[0]), ...relBin.slice(1)], {
          cwd: tmpDir,
          encoding: 'utf8',
        });
        assert.equal(res.status, 0, `${relBin.join(' ')} failed: ${res.stderr}`);
      }
      assert.deepEqual(fs.readdirSync(tmpDir), [], '各模块子命令 --help 绝不应在当前目录写盘');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
