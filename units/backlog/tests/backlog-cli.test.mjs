import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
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
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
