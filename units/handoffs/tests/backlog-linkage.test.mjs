import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync, spawnSync } from 'node:child_process';

const HANDOFF_BIN = path.resolve('units/handoffs/handoff.mjs');

function createTestRepo() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-backlog-link-'));
  execSync('git init -b main', { cwd: tmpDir, stdio: 'ignore' });
  execSync('git config user.name "Test Runner"', { cwd: tmpDir, stdio: 'ignore' });
  execSync('git config user.email "test@example.com"', { cwd: tmpDir, stdio: 'ignore' });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'handoffs'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'receipts'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'logs'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', '.sessions'), { recursive: true });
  fs.writeFileSync(
    path.join(tmpDir, '.handoffs', '.handoff-hub.json'),
    JSON.stringify({ mode: 'intra-repo', project: 'test', lanes: ['impl', 'audit'], types: ['task'], workspace_default: 'same', close_policy: 'sender' })
  );
  return tmpDir;
}

function runBaton(tmpDir, args, extraEnv = {}) {
  const cleanEnv = { ...process.env };
  for (const k of ['BATON_SESSION_ID', 'CODEBUDDY_SESSION_ID', 'CODEBUDDY_CONVERSATION_ID', 'WORKBUDDY_SESSION_ID', 'CLAUDE_SESSION_ID', 'BAGGAGE', 'BATON_ID_FORMAT']) {
    delete cleanEnv[k];
  }
  const env = { ...cleanEnv, CI: 'true', BATON_NO_NOTIFY: '1', HANDOFF_STATUS_GATE: 'off', HANDOFF_LANE: '', BATON_ID_FORMAT: 'session', ...extraEnv };
  const child = spawnSync(process.execPath, [HANDOFF_BIN, ...args], { cwd: tmpDir, encoding: 'utf8', env });
  return { status: child.status ?? 1, stdout: child.stdout || '', stderr: child.stderr || '' };
}

describe('baton accept: backlog_id linkage hint', () => {
  it('prints one-click lab backlog close command when ticket has backlog_id', () => {
    const tmpDir = createTestRepo();
    try {
      const initEnv = { BATON_SESSION_ID: 'init-sess-001' };
      const recvEnv = { BATON_SESSION_ID: 'recv-sess-002' };

      const created = runBaton(tmpDir, ['new', 'impl', 'task', 'Backlog联动测试', '--from', 'coordinator'], initEnv);
      assert.equal(created.status, 0, created.stderr);
      const id = created.stdout.match(/(?:Created Intra-Repo Baton|已创建仓内交接)\s+([A-Za-z0-9_.-]+)/)[1];

      // Inject backlog_id into ticket frontmatter
      const ticketPath = path.join(tmpDir, '.handoffs', 'handoffs', `${id}.md`);
      const raw = fs.readFileSync(ticketPath, 'utf8');
      fs.writeFileSync(ticketPath, raw.replace(/^status:/m, 'backlog_id: 42\nstatus:'));

      runBaton(tmpDir, ['lane', 'coordinator'], initEnv);
      const fwd = runBaton(tmpDir, ['forward', id, '--no-wait'], initEnv);
      assert.equal(fwd.status, 0, fwd.stderr);

      runBaton(tmpDir, ['lane', 'impl'], recvEnv);
      const receiptNote = [
        '## 结论',
        'VERIFIED: 已完成并实测通过',
        '',
        '## 变更说明',
        '- 完成实现',
      ].join('\n');
      const rec = runBaton(tmpDir, ['receipt', id, '-n', receiptNote, '--deliver', '--as', 'impl', '--evidence-note', '实测通过'], recvEnv);
      assert.equal(rec.status, 0, rec.stderr);

      const acc = runBaton(tmpDir, ['accept', id, '-n', 'VERIFIED: 验收通过', '--as', 'coordinator'], initEnv);
      assert.equal(acc.status, 0, acc.stderr + acc.stdout);
      assert.match(acc.stdout, /已审计闭环/);
      assert.match(acc.stdout, /backlog_id=42/);
      assert.match(acc.stdout, /lab backlog close 42/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
