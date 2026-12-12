import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(HERE, '..', 'clean-runner.mjs');

test('clean-runner extracts acceptance commands from CRLF ticket files', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'clean-runner-crlf-'));
  try {
    execFileSync('git', ['init'], { cwd: repo, stdio: 'ignore' });
    const ticketDir = path.join(repo, '.handoffs', 'handoffs');
    fs.mkdirSync(ticketDir, { recursive: true });
    const ticket = [
      '---',
      'handoff_id: windows-crlf-R1',
      'type: task',
      '---',
      '',
      '## Acceptance Criteria',
      '```bash',
      'node -e "process.stdout.write(\'CRLF_COMMAND_OK\')"',
      '```',
      '',
    ].join('\r\n');
    fs.writeFileSync(path.join(ticketDir, 'windows-crlf-R1.md'), ticket);

    const result = spawnSync(process.execPath, [CLI, 'run', 'windows-crlf-R1', '--json'], {
      cwd: repo,
      encoding: 'utf8',
      timeout: 15000,
    });

    assert.equal(result.status, 0, result.stderr || result.stdout);
    const report = JSON.parse(result.stdout);
    assert.equal(report.allPassed, true);
    assert.match(report.results[0].stdout, /CRLF_COMMAND_OK/);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});
