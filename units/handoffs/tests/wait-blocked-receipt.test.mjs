import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync, spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const HANDOFF_BIN = path.resolve(__dirname, '../handoff.mjs');

function createTestRepo() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-wait-blocked-'));
  execSync('git init -b main', { cwd: tmpDir, stdio: 'ignore' });
  execSync('git config user.name "Test Runner"', { cwd: tmpDir, stdio: 'ignore' });
  execSync('git config user.email "test@example.com"', { cwd: tmpDir, stdio: 'ignore' });
  fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Test Repo\n');
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'handoffs'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'receipts'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'logs'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', '.sessions'), { recursive: true });
  fs.writeFileSync(
    path.join(tmpDir, '.handoffs', '.handoff-hub.json'),
    JSON.stringify({
      mode: 'intra-repo',
      project: 'test',
      lanes: ['arch', 'impl', 'audit'],
      types: ['task'],
      workspace_default: 'same',
      close_policy: 'sender',
    })
  );
  return tmpDir;
}

function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const k of [
    'BATON_SESSION_ID', 'CODEBUDDY_SESSION_ID', 'CODEBUDDY_CONVERSATION_ID',
    'WORKBUDDY_SESSION_ID', 'CLAUDE_SESSION_ID', 'ANTIGRAVITY_CONVERSATION_ID',
    'BAGGAGE', 'BATON_ID_FORMAT', 'HANDOFF_LANE',
  ]) {
    delete env[k];
  }
  return {
    ...env,
    CI: 'true',
    BATON_NO_NOTIFY: '1',
    HANDOFF_STATUS_GATE: 'off',
    BATON_ID_FORMAT: 'session',
    BATON_SETTLE_DELAY: '100ms',
    ...extra,
  };
}

function runBaton(tmpDir, args, extraEnv = {}) {
  const res = spawnSync(process.execPath, [HANDOFF_BIN, ...args], {
    cwd: tmpDir,
    encoding: 'utf8',
    env: cleanEnv(extraEnv),
  });
  return { status: res.status ?? 1, stdout: res.stdout || '', stderr: res.stderr || '' };
}

function spawnBaton(tmpDir, args, extraEnv = {}) {
  const child = spawn(process.execPath, [HANDOFF_BIN, ...args], {
    cwd: tmpDir,
    env: cleanEnv(extraEnv),
    stdio: 'pipe',
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', d => { stdout += d.toString(); });
  child.stderr.on('data', d => { stderr += d.toString(); });
  const done = new Promise(resolve => {
    child.on('close', code => resolve({ status: code ?? 1, stdout, stderr }));
  });
  return { child, done };
}

function ticketIdFrom(stdout) {
  const m = stdout.match(/(?:Created Intra-Repo Baton|已创建仓内交接)\s+([A-Za-z0-9_.-]+)/);
  assert.ok(m, `应提取到工单 ID: ${stdout}`);
  return m[1];
}

describe('baton wait: blocked/INCOMPLETE receipt wakeup & round isolation regression', () => {
  let tmpDir;
  beforeEach(() => { tmpDir = createTestRepo(); });
  afterEach(() => { if (tmpDir && fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true }); });

  it('1. single-ticket & --all wait on received/INCOMPLETE/needs_change=true reports blocked (never delivered)', () => {
    const archEnv = { BATON_SESSION_ID: 'sess-arch-1', HANDOFF_LANE: 'arch' };
    const implEnv1 = { BATON_SESSION_ID: 'sess-impl-1', HANDOFF_LANE: 'impl' };
    const implEnv2 = { BATON_SESSION_ID: 'sess-impl-2', HANDOFF_LANE: 'impl' };

    const id1R1 = ticketIdFrom(runBaton(tmpDir, ['new', 'impl', 'task', 'Blocked 1', '--from', 'arch'], archEnv).stdout);
    const id2R1 = ticketIdFrom(runBaton(tmpDir, ['new', 'impl', 'task', 'Blocked 2', '--from', 'arch'], archEnv).stdout);
    assert.equal(runBaton(tmpDir, ['forward', id1R1, '--no-wait', '--as', 'arch'], archEnv).status, 0);
    assert.equal(runBaton(tmpDir, ['forward', id2R1, '--no-wait', '--as', 'arch'], archEnv).status, 0);

    // Evolve to R2 via reject -> forward
    assert.equal(runBaton(tmpDir, ['reject', id1R1, '-n', 'R1->R2', '--as', 'arch'], archEnv).status, 0);
    assert.equal(runBaton(tmpDir, ['reject', id2R1, '-n', 'R1->R2', '--as', 'arch'], archEnv).status, 0);
    const id1R2 = id1R1.replace(/-R1$/, '-R2');
    const id2R2 = id2R1.replace(/-R1$/, '-R2');
    assert.equal(runBaton(tmpDir, ['forward', id1R2, '--no-wait', '--as', 'arch'], archEnv).status, 0);
    assert.equal(runBaton(tmpDir, ['forward', id2R2, '--no-wait', '--as', 'arch'], archEnv).status, 0);

    // Register genuine R2 INCOMPLETE receipts
    assert.equal(
      runBaton(tmpDir, ['receipt', id1R2, '-n', '## 结论 (Verdict)\n- **结论**：INCOMPLETE — blocked 1', '--evidence-note', 'blocked 1', '--as', 'impl'], implEnv1).status,
      0
    );
    assert.equal(
      runBaton(tmpDir, ['receipt', id2R2, '-n', '## 结论 (Verdict)\n- **结论**：INCOMPLETE — blocked 2', '--evidence-note', 'blocked 2', '--as', 'impl'], implEnv2).status,
      0
    );

    // Single-ticket wait
    const wSingle = runBaton(tmpDir, ['wait', id1R2, '--timeout', '2s', '--as', 'arch'], archEnv);
    assert.equal(wSingle.status, 0);
    assert.match(wSingle.stdout, /受阻回执已登记/);
    assert.match(wSingle.stdout, /等待发起方处理/);
    assert.doesNotMatch(wSingle.stdout, /交付终态|已正式交付|交付已就绪/);

    // Multi-ticket --all wait
    const wAll = runBaton(tmpDir, ['wait', id1R2, id2R2, '--all', '--timeout', '2s', '--as', 'arch'], archEnv);
    assert.equal(wAll.status, 0);
    assert.match(wAll.stdout, /受阻回执已登记/);
    assert.match(wAll.stdout, /等待发起方处理/);
    assert.doesNotMatch(wAll.stdout, /全部处于交付终态|已处于交付终态|已正式交付|交付已就绪/);
  });

  it('2. polling --all wait waking up on INCOMPLETE receipts does not claim formal delivery', async () => {
    const archEnv = { BATON_SESSION_ID: 'sess-arch-poll', HANDOFF_LANE: 'arch' };
    const implEnv1 = { BATON_SESSION_ID: 'sess-impl-p1', HANDOFF_LANE: 'impl' };
    const implEnv2 = { BATON_SESSION_ID: 'sess-impl-p2', HANDOFF_LANE: 'impl' };

    const id1 = ticketIdFrom(runBaton(tmpDir, ['new', 'impl', 'task', 'Poll Blocked 1', '--from', 'arch'], archEnv).stdout);
    const id2 = ticketIdFrom(runBaton(tmpDir, ['new', 'impl', 'task', 'Poll Blocked 2', '--from', 'arch'], archEnv).stdout);
    assert.equal(runBaton(tmpDir, ['forward', id1, '--no-wait', '--as', 'arch'], archEnv).status, 0);
    assert.equal(runBaton(tmpDir, ['forward', id2, '--no-wait', '--as', 'arch'], archEnv).status, 0);

    const wProc = spawnBaton(tmpDir, ['wait', id1, id2, '--all', '--timeout', '5s', '--as', 'arch'], archEnv);
    await new Promise(r => setTimeout(r, 300));

    assert.equal(
      runBaton(tmpDir, ['receipt', id1, '-n', '## 结论 (Verdict)\n- **结论**：INCOMPLETE — poll 1', '--evidence-note', 'poll 1', '--as', 'impl'], implEnv1).status,
      0
    );
    assert.equal(
      runBaton(tmpDir, ['receipt', id2, '-n', '## 结论 (Verdict)\n- **结论**：INCOMPLETE — poll 2', '--evidence-note', 'poll 2', '--as', 'impl'], implEnv2).status,
      0
    );

    const res = await wProc.done;
    assert.equal(res.status, 0);
    assert.match(res.stdout, /受阻回执已登记/);
    assert.match(res.stdout, /等待发起方处理/);
    assert.doesNotMatch(res.stdout, /聚合就绪唤醒|交付终态|已正式交付|交付已就绪/);
  });

  it('3. mixed --all wait (one delivered, one INCOMPLETE) warns not all formally delivered', () => {
    const archEnv = { BATON_SESSION_ID: 'sess-arch-mix', HANDOFF_LANE: 'arch' };
    const implEnv1 = { BATON_SESSION_ID: 'sess-impl-m1', HANDOFF_LANE: 'impl' };
    const implEnv2 = { BATON_SESSION_ID: 'sess-impl-m2', HANDOFF_LANE: 'impl' };

    const id1 = ticketIdFrom(runBaton(tmpDir, ['new', 'impl', 'task', 'Mix Delivered', '--from', 'arch'], archEnv).stdout);
    const id2 = ticketIdFrom(runBaton(tmpDir, ['new', 'impl', 'task', 'Mix Blocked', '--from', 'arch'], archEnv).stdout);
    assert.equal(runBaton(tmpDir, ['forward', id1, '--no-wait', '--as', 'arch'], archEnv).status, 0);
    assert.equal(runBaton(tmpDir, ['forward', id2, '--no-wait', '--as', 'arch'], archEnv).status, 0);

    assert.equal(
      runBaton(tmpDir, ['receipt', id1, '-n', '## 结论 (Verdict)\n- **结论**：PASS — done', '--deliver', '--evidence-note', 'done', '--as', 'impl'], implEnv1).status,
      0
    );
    assert.equal(
      runBaton(tmpDir, ['receipt', id2, '-n', '## 结论 (Verdict)\n- **结论**：INCOMPLETE — blocked', '--evidence-note', 'blocked', '--as', 'impl'], implEnv2).status,
      0
    );

    const wMix = runBaton(tmpDir, ['wait', id1, id2, '--all', '--timeout', '2s', '--as', 'arch'], archEnv);
    assert.equal(wMix.status, 0);
    assert.match(wMix.stdout, /非全部正式交付/);
    assert.match(wMix.stdout, /受阻回执已登记/);
    assert.doesNotMatch(wMix.stdout, /均已处于交付终态/);
  });

  it('4. migrated OLD_R1 receipt after reject+forward to R2 does not trigger R2 wait ready by itself', () => {
    const archEnv = { BATON_SESSION_ID: 'sess-arch-iso', HANDOFF_LANE: 'arch' };
    const implEnv = { BATON_SESSION_ID: 'sess-impl-iso', HANDOFF_LANE: 'impl' };

    const idR1 = ticketIdFrom(runBaton(tmpDir, ['new', 'impl', 'task', 'Iso R1->R2', '--from', 'arch'], archEnv).stdout);
    assert.equal(runBaton(tmpDir, ['forward', idR1, '--no-wait', '--as', 'arch'], archEnv).status, 0);
    assert.equal(
      runBaton(tmpDir, ['receipt', idR1, '-n', '## 结论 (Verdict)\n- **结论**：INCOMPLETE — OLD_R1', '--evidence-note', 'OLD_R1', '--as', 'impl'], implEnv).status,
      0
    );
    assert.equal(runBaton(tmpDir, ['reject', idR1, '-n', 'Reject R1', '--as', 'arch'], archEnv).status, 0);
    const idR2 = idR1.replace(/-R1$/, '-R2');
    assert.equal(runBaton(tmpDir, ['forward', idR2, '--no-wait', '--as', 'arch'], archEnv).status, 0);

    const wTimeout = runBaton(tmpDir, ['wait', idR2, '--timeout', '1s', '--as', 'arch'], archEnv);
    assert.equal(wTimeout.status, 124, 'migrated OLD_R1 must not trigger R2 ready without new R2 receipt');
  });

  it('5. touching migrated OLD_R1 mtime while forwarded OR writing stale R1 handoff_id mid-wait must not wake R2 wait', async () => {
    const archEnv = { BATON_SESSION_ID: 'sess-arch-iso-strict', HANDOFF_LANE: 'arch' };
    const implEnv = { BATON_SESSION_ID: 'sess-impl-iso-strict', HANDOFF_LANE: 'impl' };

    const idR1 = ticketIdFrom(runBaton(tmpDir, ['new', 'impl', 'task', 'Strict Round Iso', '--from', 'arch'], archEnv).stdout);
    assert.equal(runBaton(tmpDir, ['forward', idR1, '--no-wait', '--as', 'arch'], archEnv).status, 0);
    assert.equal(
      runBaton(tmpDir, ['receipt', idR1, '-n', '## 结论 (Verdict)\n- **结论**：INCOMPLETE — OLD_R1', '--evidence-note', 'OLD_R1', '--as', 'impl'], implEnv).status,
      0
    );
    assert.equal(runBaton(tmpDir, ['reject', idR1, '-n', 'Reject R1', '--as', 'arch'], archEnv).status, 0);
    const idR2 = idR1.replace(/-R1$/, '-R2');
    assert.equal(runBaton(tmpDir, ['forward', idR2, '--no-wait', '--as', 'arch'], archEnv).status, 0);

    const r2File = path.join(tmpDir, '.handoffs', 'receipts', `${idR2}-resp.md`);

    // 5a. Touch migrated OLD_R1 mtime mid-wait while ticket status is still forwarded
    const wProcA = spawnBaton(tmpDir, ['wait', idR2, '--timeout', '1500ms', '--as', 'arch'], archEnv);
    await new Promise(r => setTimeout(r, 300));
    const now = new Date();
    fs.utimesSync(r2File, now, now);
    const resA = await wProcA.done;
    assert.equal(resA.status, 124, 'touching migrated OLD_R1 mtime while forwarded must not wake R2 wait');

    // 5b. Write a receipt with stale R1 handoff_id mid-wait (even if ticket status were received)
    const wProcB = spawnBaton(tmpDir, ['wait', idR2, '--timeout', '1500ms', '--as', 'arch'], archEnv);
    await new Promise(r => setTimeout(r, 300));
    fs.writeFileSync(
      r2File,
      `---\nhandoff_id: ${idR1}\nmode: intra-repo\nfrom_lane: impl\nto_lane: arch\nneeds_change: true\n---\n\n## 结论 (Verdict)\n- **结论**：INCOMPLETE — STALE_R1_ID\n`
    );
    const resB = await wProcB.done;
    assert.equal(resB.status, 124, 'stale R1 handoff_id in receipt must not match R2 wait');
  });
});
