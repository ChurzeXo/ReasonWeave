import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const BACKLOG_CLI = path.resolve('units/backlog/backlog-cli.mjs');
const PKG_VERSION = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')).version;

describe('units/backlog: backlog-cli.mjs cross-platform CLI', () => {
  it('supports --version, -v, --help, -h', () => {
    for (const flag of ['--version', '-v']) {
      const out = execFileSync(process.execPath, [BACKLOG_CLI, flag], {
        cwd: os.tmpdir(),
        encoding: 'utf8',
      }).trim();
      assert.ok(out.includes(PKG_VERSION), `Expected ${PKG_VERSION} in ${out}`);
    }
    const help = execFileSync(process.execPath, [BACKLOG_CLI, '--help'], {
      cwd: os.tmpdir(),
      encoding: 'utf8',
    });
    assert.match(help, /lab backlog add/);
  });

  it('adds, lists, shows, and summarizes backlog entries including CRLF files', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'backlog-cli-test-'));
    try {
      // 1. Add first item
      const add1 = JSON.parse(execFileSync(
        process.execPath,
        [BACKLOG_CLI, 'add', 'Support Windows paths', '--type', 'decide', '--priority', 'high', '--body', 'Line 1|Line 2', '--dir', tmpDir, '--json'],
        { encoding: 'utf8' }
      ));
      assert.equal(add1.created, true);
      assert.equal(add1.id, 1);
      assert.ok(fs.existsSync(path.join(tmpDir, add1.path)));

      // 2. Write a second item manually with Windows CRLF line endings
      fs.writeFileSync(
        path.join(tmpDir, 'docs', 'backlogs', '2-crlf-item.md'),
        [
          '---',
          'id: 2',
          'title: CRLF 边界测试',
          'type: future',
          'priority: low',
          'status: open',
          'owner: 待拍板',
          'dep_on: none',
          "handoff_ref: ''",
          'created: 2026-12-02',
          'updated: 2026-12-02',
          '---',
          '',
          '- CRLF content',
        ].join('\r\n')
      );

      // 3. Add third item -> must increment to id: 3
      const add3 = JSON.parse(execFileSync(
        process.execPath,
        [BACKLOG_CLI, 'add', '纯中文标题测试', '--dir', tmpDir, '--json'],
        { encoding: 'utf8' }
      ));
      assert.equal(add3.id, 3);
      assert.equal(add3.file, '3-item.md');

      // 4. list --json
      const listRes = JSON.parse(execFileSync(
        process.execPath,
        [BACKLOG_CLI, 'list', '--dir', tmpDir, '--json'],
        { encoding: 'utf8' }
      ));
      assert.equal(listRes.count, 3);
      assert.equal(listRes.entries[1].title, 'CRLF 边界测试');

      // 5. status --json & plain status
      const statusRes = JSON.parse(execFileSync(
        process.execPath,
        [BACKLOG_CLI, 'status', '--dir', tmpDir, '--json'],
        { encoding: 'utf8' }
      ));
      assert.equal(statusRes.open_count, 3);
      assert.equal(statusRes.by_type.decide, 1);
      assert.equal(statusRes.by_type.future, 2);

      const statusText = execFileSync(
        process.execPath,
        [BACKLOG_CLI, 'status', '--dir', tmpDir],
        { encoding: 'utf8' }
      ).trim();
      assert.match(statusText, /^backlog \+3/);

      // 6. show 2
      const showText = execFileSync(
        process.execPath,
        [BACKLOG_CLI, 'show', '2', '--dir', tmpDir],
        { encoding: 'utf8' }
      );
      assert.match(showText, /CRLF 边界测试/);

      // 7. ready & close with dep_on dependency graph
      fs.writeFileSync(
        path.join(tmpDir, 'docs', 'backlogs', '4-blocked.md'),
        [
          '---',
          'id: 4',
          'title: Blocked by 1 and 2',
          'type: future',
          'priority: high',
          'status: open',
          'owner: 待拍板',
          'dep_on: 1, 2',
          'created: 2026-12-03',
          'updated: 2026-12-03',
          '---',
          '',
          '- Waiting on 1 and 2',
        ].join('\n')
      );

      const ready1 = JSON.parse(execFileSync(
        process.execPath,
        [BACKLOG_CLI, 'ready', '--dir', tmpDir, '--json'],
        { encoding: 'utf8' }
      ));
      assert.equal(ready1.ready_count, 3);
      assert.equal(ready1.blocked_count, 1);
      assert.equal(ready1.blocked[0].id, 4);

      // Close 1 -> 4 is still blocked by 2
      execFileSync(process.execPath, [BACKLOG_CLI, 'close', '1', '--dir', tmpDir, '--json'], { encoding: 'utf8' });
      const ready2 = JSON.parse(execFileSync(
        process.execPath,
        [BACKLOG_CLI, 'ready', '--dir', tmpDir, '--json'],
        { encoding: 'utf8' }
      ));
      assert.equal(ready2.ready_count, 2); // 2 and 3
      assert.equal(ready2.blocked_count, 1); // 4 still blocked by 2

      // Close 2 -> 4 becomes ready!
      execFileSync(process.execPath, [BACKLOG_CLI, 'close', '2', '--dir', tmpDir, '--json'], { encoding: 'utf8' });
      const ready3 = JSON.parse(execFileSync(
        process.execPath,
        [BACKLOG_CLI, 'ready', '--dir', tmpDir, '--json'],
        { encoding: 'utf8' }
      ));
      assert.equal(ready3.ready_count, 2); // 3 and 4
      assert.equal(ready3.blocked_count, 0);
      assert.ok(ready3.ready.some(e => e.id === 4));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('keeps closed entries on disk and separates active/closed in list and status', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'backlog-contract-test-'));
    try {
      execFileSync(process.execPath, [BACKLOG_CLI, 'add', 'Active one', '--dir', tmpDir, '--json'], { encoding: 'utf8' });
      execFileSync(process.execPath, [BACKLOG_CLI, 'add', 'Will close', '--dir', tmpDir, '--json'], { encoding: 'utf8' });
      fs.writeFileSync(
        path.join(tmpDir, 'docs', 'backlogs', '3-cancelled.md'),
        [
          '---', 'id: 3', 'title: Cancelled item', 'type: keep', 'priority: low',
          'status: cancelled', 'owner: 待拍板', 'dep_on: none', 'created: 2026-12-05',
          'updated: 2026-12-05', '---', '', '- Cancelled before start',
        ].join('\n')
      );
      execFileSync(process.execPath, [BACKLOG_CLI, 'close', '2', '--dir', tmpDir, '--json'], { encoding: 'utf8' });

      const list = JSON.parse(execFileSync(
        process.execPath, [BACKLOG_CLI, 'list', '--dir', tmpDir, '--json'], { encoding: 'utf8' }
      ));
      assert.equal(list.count, 1);
      assert.equal(list.active_count, 1);
      assert.equal(list.closed_count, 2);
      assert.equal(list.entries[0].id, 1);

      const all = JSON.parse(execFileSync(
        process.execPath, [BACKLOG_CLI, 'list', '--all', '--dir', tmpDir, '--json'], { encoding: 'utf8' }
      ));
      assert.equal(all.count, 3);
      assert.equal(all.closed_count, 2);
      assert.ok(all.entries.some(e => e.status === 'cancelled'));

      const status = JSON.parse(execFileSync(
        process.execPath, [BACKLOG_CLI, 'status', '--dir', tmpDir, '--json'], { encoding: 'utf8' }
      ));
      assert.equal(status.open_count, 1);
      assert.equal(status.closed_count, 2);
      assert.equal(status.total_count, 3);
      assert.ok(fs.existsSync(path.join(tmpDir, 'docs', 'backlogs', '2-will-close.md')));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('Fail-Closed 守卫：subcommand --help 零副作用退出 0，缺值或未知参数退出 2', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'backlog-guard-test-'));
    try {
      for (const args of [['add', '--help'], ['close', '-h'], ['show', '-h']]) {
        const out = execFileSync(process.execPath, [BACKLOG_CLI, ...args], {
          cwd: tmpDir,
          encoding: 'utf8',
        });
        assert.match(out, /lab backlog add/);
      }
      assert.equal(fs.existsSync(path.join(tmpDir, 'docs')), false);

      const missingDirVal = spawnSync(process.execPath, [BACKLOG_CLI, 'add', 'Should Fail', '--dir', '--json'], {
        cwd: tmpDir,
        encoding: 'utf8',
      });
      assert.equal(missingDirVal.status, 2);
      assert.equal(fs.existsSync(path.join(tmpDir, '--json')), false);

      const unknownFlag = spawnSync(process.execPath, [BACKLOG_CLI, 'add', 'Should Fail', '--dry-run', '--dir', tmpDir], {
        cwd: tmpDir,
        encoding: 'utf8',
      });
      assert.equal(unknownFlag.status, 2);
      assert.equal(fs.existsSync(path.join(tmpDir, 'docs')), false);

      // Flag before positional works cleanly (--body starting with '- ' allowed)
      const okFlagFirst = JSON.parse(execFileSync(
        process.execPath,
        [BACKLOG_CLI, 'add', '--dir', tmpDir, '--body', '- bullet item', 'Flag First Title', '--json'],
        { encoding: 'utf8' }
      ));
      assert.equal(okFlagFirst.created, true);
      assert.equal(okFlagFirst.id, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
