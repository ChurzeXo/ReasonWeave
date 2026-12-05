import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'handoff.mjs');

function createTestRepo(status = 'received') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-progress-'));
  execFileSync('git', ['init', dir], { stdio: 'ignore' });
  const hub = path.join(dir, '.handoffs');
  const handoffs = path.join(hub, 'handoffs');
  fs.mkdirSync(handoffs, { recursive: true });
  fs.writeFileSync(path.join(hub, '.handoff-hub.json'), JSON.stringify({
    mode: 'intra-repo', project: 'fixture', lanes: ['impl', 'audit'], workspace_default: 'same', close_policy: 'sender',
  }));
  fs.writeFileSync(path.join(dir, 'evidence.log'), 'fresh test evidence\n');
  const ticket = path.join(handoffs, 'fixture-goal-R1.md');
  fs.writeFileSync(ticket, [
    '---',
    'handoff_id: fixture-goal-R1',
    'type: task',
    `status: ${status}`,
    'to_lane: impl',
    'from_lane: arch',
    'origin_session: goal-owner-session',
    'round: 1',
    '---',
    '',
    '# Goal fixture',
    '',
    '## 目标',
    '- Demonstrate a measurable result.',
    '',
    '## 验收判据',
    '- [ ] evidence.log exists',
    '',
  ].join('\n'));
  return { dir, hub, ticket, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

function runProgress(sandbox, options = {}) {
  return spawnSync(process.execPath, [
    CLI, 'progress', 'fixture-goal-R1', '--as', 'impl', '--state', options.state || 'in_progress',
    '--summary', options.summary || 'Verified one measurable slice', '--next', 'Run the independent check',
    '--evidence-paths', options.evidence_paths || 'evidence.log', '--rejected', 'Skipped synthetic-only evidence', '--json',
    '--root', sandbox.hub,
  ], {
    cwd: sandbox.dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      BATON_SESSION_ID: 'progress-test-session',
      HANDOFF_STATUS_GATE: 'off',
      HANDOFF_LANG: 'en',
    },
  });
}

describe('units/handoffs: append-only project progress record (ADR-0023)', () => {
  it('appends structured progress without changing Baton status and rejects missing evidence', () => {
    const sandbox = createTestRepo();
    try {
      const first = runProgress(sandbox);
      assert.equal(first.status, 0, first.stderr);
      const parsed = JSON.parse(first.stdout);
      assert.equal(parsed.state, 'in_progress');
      const afterFirst = fs.readFileSync(sandbox.ticket, 'utf8');
      assert.match(afterFirst, /## Progress Log \(append-only\)/);
      assert.match(afterFirst, /- Evidence: evidence\.log/);
      assert.match(afterFirst, /- Rejected option: Skipped synthetic-only evidence/);
      assert.match(afterFirst, /^status: received$/m, 'progress must not change the lifecycle FSM');

      const blocked = runProgress(sandbox, { state: 'blocked', summary: 'Independent test host unavailable' });
      assert.equal(blocked.status, 0, blocked.stderr);
      const afterBlocked = fs.readFileSync(sandbox.ticket, 'utf8');
      assert.equal((afterBlocked.match(/^- State:/gm) || []).length, 2, 'each update must append a new immutable entry');
      assert.match(afterBlocked, /- State: BLOCKED/);

      const second = runProgress(sandbox, { summary: 'Second iteration', evidence_paths: 'missing.log' });
      assert.equal(second.status, 1);
      assert.match(second.stderr, /已存在的路径/);
      assert.equal(fs.readFileSync(sandbox.ticket, 'utf8'), afterBlocked, 'rejected evidence must not mutate the ticket');
    } finally {
      sandbox.cleanup();
    }
  });

  it('rejects progress from the wrong lane or after ticket completion', () => {
    const wrongLane = createTestRepo();
    const completed = createTestRepo('closed');
    try {
      const wrong = spawnSync(process.execPath, [CLI, 'progress', 'fixture-goal-R1', '--as', 'audit', '--state', 'blocked', '--summary', 'wrong lane', '--root', wrongLane.hub], {
        cwd: wrongLane.dir, encoding: 'utf8', env: { ...process.env, BATON_SESSION_ID: 'progress-wrong-lane', HANDOFF_STATUS_GATE: 'off' },
      });
      assert.equal(wrong.status, 1);
      assert.match(wrong.stderr, /接收 lane/);

      const terminal = runProgress(completed);
      assert.equal(terminal.status, 1);
      assert.match(terminal.stderr, /closed/);
      assert.doesNotMatch(fs.readFileSync(completed.ticket, 'utf8'), /Progress Log/);
    } finally {
      wrongLane.cleanup();
      completed.cleanup();
    }
  });

  it('rejects an in-repository evidence symlink that resolves outside the project', (t) => {
    const sandbox = createTestRepo();
    const external = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-progress-outside-'));
    const link = path.join(sandbox.dir, 'external-evidence');
    try {
      fs.writeFileSync(path.join(external, 'evidence.log'), 'outside evidence\n');
      try {
        fs.symlinkSync(external, link, process.platform === 'win32' ? 'junction' : 'dir');
      } catch (error) {
        t.skip(`directory symlink unavailable: ${error.code || error.message}`);
        return;
      }

      const result = runProgress(sandbox, { evidence_paths: 'external-evidence/evidence.log' });
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /仓根/);
      assert.doesNotMatch(fs.readFileSync(sandbox.ticket, 'utf8'), /Progress Log/);
    } finally {
      sandbox.cleanup();
      fs.rmSync(external, { recursive: true, force: true });
    }
  });
});
