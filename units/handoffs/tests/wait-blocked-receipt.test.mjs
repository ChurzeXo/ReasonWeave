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
    'CODEBUDDY_SANDBOX_BROKER_SESSION_ID', 'WORKBUDDY_SESSION_ID',
    'WORKBUDDY_SANDBOX_BROKER_SESSION_ID', 'WORKBUDDY_AGENT', 'WORKBUDDY_CONVERSATION_ID',
    'CLAUDE_SESSION_ID', 'CLAUDE_CODE', 'CURSOR_AGENT', 'WINDSURF_AGENT',
    'ANTIGRAVITY_CONVERSATION_ID', 'ANTIGRAVITY_AGENT', 'AI_AGENT', 'CONTINUE_GLOBAL_DIR',
    'CODEX_SESSION_ID', 'CODEX_THREAD_ID', 'CODEX_SANDBOX', 'CODEX_SANDBOX_NETWORK_DISABLED',
    'CODEX_CI', 'CODEX_MANAGED_BY_NPM', 'CODEX_MANAGED_BY_BUN',
    'CODEX_INTERNAL_ORIGINATOR_OVERRIDE', 'BATON_AGENT_HOST',
    'BATON_HOST_CAPABILITY', 'BATON_REACTIVE_HOST',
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

  it('6. full Section 1 status matrix (INCOMPLETE/BLOCKED/NO-GO/delivered/closed) + --any/--all + --json', () => {
    const archEnv = { BATON_SESSION_ID: 'sess-arch-mat', HANDOFF_LANE: 'arch', CODEX_THREAD_ID: 'codex-mat-1' };
    const i1 = { BATON_SESSION_ID: 'sess-impl-m1', HANDOFF_LANE: 'impl' };
    const i2 = { BATON_SESSION_ID: 'sess-impl-m2', HANDOFF_LANE: 'impl' };
    const i3 = { BATON_SESSION_ID: 'sess-impl-m3', HANDOFF_LANE: 'impl' };
    const i4 = { BATON_SESSION_ID: 'sess-impl-m4', HANDOFF_LANE: 'impl' };
    const i5 = { BATON_SESSION_ID: 'sess-impl-m5', HANDOFF_LANE: 'impl' };

    const mk = (tag, title) => {
      const id = ticketIdFrom(runBaton(tmpDir, ['new', 'impl', 'task', title, '--from', 'arch', '--tag', tag], archEnv).stdout);
      assert.equal(runBaton(tmpDir, ['forward', id, '--no-wait', '--as', 'arch'], archEnv).status, 0);
      return id;
    };
    const idBlk = mk('blk', 'Blocked Verdict');
    const idInc = mk('inc', 'Incomplete Verdict');
    const idNogo = mk('nogo', 'NO-GO Verdict');
    const idDel = mk('del', 'Delivered Ticket');
    const idCls = mk('cls', 'Closed Ticket');

    assert.equal(runBaton(tmpDir, ['receipt', idBlk, '-n', '## 结论 (Verdict)\n- **结论**：BLOCKED — env missing', '--evidence-note', 'env missing', '--as', 'impl'], i1).status, 0);
    assert.equal(runBaton(tmpDir, ['receipt', idInc, '-n', '## 结论 (Verdict)\n- **结论**：INCOMPLETE — pending dep', '--evidence-note', 'pending dep', '--as', 'impl'], i2).status, 0);
    assert.equal(runBaton(tmpDir, ['receipt', idNogo, '-n', '## 结论 (Verdict)\n- **结论**：NO-GO — failed check', '--evidence-note', 'failed check', '--as', 'impl'], i3).status, 0);
    assert.equal(runBaton(tmpDir, ['receipt', idDel, '-n', '## 结论 (Verdict)\n- **结论**：PASS — ready', '--deliver', '--evidence-note', 'ready', '--as', 'impl'], i4).status, 0);
    assert.equal(runBaton(tmpDir, ['receipt', idCls, '-n', '## 结论 (Verdict)\n- **结论**：PASS — done', '--deliver', '--evidence-note', 'done', '--as', 'impl'], i5).status, 0);
    assert.equal(runBaton(tmpDir, ['accept', idCls, '-n', 'Verified closed', '--as', 'arch'], archEnv).status, 0);

    // Human output checks under Codex
    const wBlk = runBaton(tmpDir, ['wait', idBlk, '--as', 'arch'], archEnv);
    assert.equal(wBlk.status, 0);
    assert.match(wBlk.stdout, /受阻回执已到达，工单未正式交付/);
    assert.match(wBlk.stdout, /立即退出说明/);
    assert.match(wBlk.stdout, /Codex 会话可能需人工唤起/);
    assert.doesNotMatch(wBlk.stdout, /交付终态|已正式交付|交付已就绪|唤醒宿主发起方/);

    const wNogo = runBaton(tmpDir, ['wait', idNogo, '--as', 'arch'], archEnv);
    assert.equal(wNogo.status, 0);
    assert.match(wNogo.stdout, /回执未通过/);
    assert.match(wNogo.stdout, /工单未正式交付/);
    assert.doesNotMatch(wNogo.stdout, /交付终态|已正式交付|交付已就绪/);

    const wAnyBlk = runBaton(tmpDir, ['wait', idBlk, idInc, '--any', '--as', 'arch'], archEnv);
    assert.equal(wAnyBlk.status, 0);
    assert.match(wAnyBlk.stdout, /受阻回执已到达，工单未正式交付/);

    // JSON output checks across outcomes
    const jBlk = JSON.parse(runBaton(tmpDir, ['wait', idBlk, '--json', '--as', 'arch'], archEnv).stdout);
    assert.equal(jBlk.ok, true);
    assert.equal(jBlk.outcome, 'blocked');
    assert.equal(jBlk.all_delivered, false);
    assert.equal(jBlk.has_blocked, true);
    assert.equal(jBlk.tickets[0].formally_delivered, false);
    assert.equal(jBlk.tickets[0].status, 'received');
    assert.equal(jBlk.host_capability.name, 'Codex');
    assert.equal(jBlk.host_capability.reactive_wakeup, false);

    const jNogo = JSON.parse(runBaton(tmpDir, ['wait', idNogo, '--json', '--as', 'arch'], archEnv).stdout);
    assert.equal(jNogo.outcome, 'needs_change');
    assert.equal(jNogo.all_delivered, false);
    assert.equal(jNogo.has_needs_change, true);

    const jDel = JSON.parse(runBaton(tmpDir, ['wait', idDel, '--json', '--as', 'arch'], archEnv).stdout);
    assert.equal(jDel.outcome, 'delivered');
    assert.equal(jDel.all_delivered, true);
    assert.equal(jDel.tickets[0].formally_delivered, true);

    const jCls = JSON.parse(runBaton(tmpDir, ['wait', idCls, '--json', '--as', 'arch'], archEnv).stdout);
    assert.equal(jCls.outcome, 'closed');
    assert.equal(jCls.all_delivered, true);

    const jMix = JSON.parse(runBaton(tmpDir, ['wait', idDel, idInc, '--all', '--json', '--as', 'arch'], archEnv).stdout);
    assert.equal(jMix.outcome, 'mixed');
    assert.equal(jMix.all_delivered, false);
    assert.equal(jMix.has_blocked, true);

    const wErr = runBaton(tmpDir, ['wait', 'NONEXISTENT-9999-R1', '--json', '--as', 'arch'], archEnv);
    assert.equal(wErr.status, 1);
    const jErr = JSON.parse(wErr.stdout);
    assert.equal(jErr.ok, false);
    assert.equal(jErr.outcome, 'error');
  });

  it('7. round evolution provenance, adversarial stale/rewritten/equal-timestamp isolation & genuine R2 lifecycle', async () => {
    const archEnv = { BATON_SESSION_ID: 'sess-arch-adv', HANDOFF_LANE: 'arch' };
    const implEnv = { BATON_SESSION_ID: 'sess-impl-adv', HANDOFF_LANE: 'impl' };

    // 1. Create R1 -> forward -> submit OLD_R1 INCOMPLETE
    const idR1 = ticketIdFrom(runBaton(tmpDir, ['new', 'impl', 'task', 'Adv Round Iso', '--from', 'arch'], archEnv).stdout);
    assert.equal(runBaton(tmpDir, ['forward', idR1, '--no-wait', '--as', 'arch'], archEnv).status, 0);
    assert.equal(
      runBaton(tmpDir, ['receipt', idR1, '-n', '## 结论 (Verdict)\n- **结论**：INCOMPLETE — OLD_R1', '--evidence-note', 'OLD_R1', '--as', 'impl'], implEnv).status,
      0
    );

    // 2. Reject -> evolve to R2; verify archive + migrated_history provenance
    assert.equal(runBaton(tmpDir, ['reject', idR1, '-n', 'Reject OLD_R1', '--as', 'arch'], archEnv).status, 0);
    const idR2 = idR1.replace(/-R1$/, '-R2');
    const archiveR1 = path.join(tmpDir, '.handoffs', 'archive', 'rounds', `${idR1}-resp.md`);
    const r2File = path.join(tmpDir, '.handoffs', 'receipts', `${idR2}-resp.md`);
    const h2File = path.join(tmpDir, '.handoffs', 'handoffs', `${idR2}.md`);
    assert.ok(fs.existsSync(archiveR1), 'R1 receipt must be archived');
    assert.ok(fs.existsSync(r2File), 'R2 receipt placeholder must be migrated');
    const migratedRaw = fs.readFileSync(r2File, 'utf8');
    assert.match(migratedRaw, /receipt_origin:\s*migrated_history/);
    assert.match(migratedRaw, /receipt_round:\s*1/);
    assert.match(migratedRaw, new RegExp(`migrated_from_id:\\s*${idR1}`));
    assert.match(migratedRaw, /OLD_R1/);

    // 3. Forward R2; verify last_rejected_at preserved, no false status warning, baton check passes, baton show labels historical
    assert.equal(runBaton(tmpDir, ['forward', idR2, '--no-wait', '--as', 'arch'], archEnv).status, 0);
    const h2Raw = fs.readFileSync(h2File, 'utf8');
    const rejAtMatch = h2Raw.match(/last_rejected_at:\s*'?([^\n']+)'?/);
    assert.ok(rejAtMatch && rejAtMatch[1], 'last_rejected_at must be preserved after forward');
    const lastRejAt = rejAtMatch[1].trim();

    const stRes = runBaton(tmpDir, ['status'], archEnv);
    assert.equal(stRes.status, 0);
    assert.doesNotMatch(stRes.stdout, /已收到回执但未翻状态|Receipt received but status not updated/);

    const chkRes = runBaton(tmpDir, ['check', idR2], archEnv);
    assert.equal(chkRes.status, 0, `baton check should pass for migrated historical receipt: ${chkRes.stdout} ${chkRes.stderr}`);

    const showRes = runBaton(tmpDir, ['show', idR2], archEnv);
    assert.equal(showRes.status, 0);
    assert.match(showRes.stdout, /历史回执/);

    // Wait before new R2 receipt (single & --any & --all with --json) must timeout (124)
    const wBefore = runBaton(tmpDir, ['wait', idR2, '--timeout', '1s', '--json', '--as', 'arch'], archEnv);
    assert.equal(wBefore.status, 124);
    assert.equal(JSON.parse(wBefore.stdout).outcome, 'timeout');

    // 4a. Adversarial: stale R1 handoff_id WITH old delivered_at (initial check + mid-wait) -> MUST NOT wake!
    fs.writeFileSync(
      r2File,
      `---\nhandoff_id: ${idR1}\nmode: intra-repo\nfrom_lane: impl\nto_lane: arch\ndelivered_at: 2020-01-01T00:00:00.000Z\n---\n\n## 结论 (Verdict)\n- **结论**：PASS — STALE_R1_ID\n`
    );
    assert.equal(runBaton(tmpDir, ['wait', idR2, '--timeout', '1s', '--as', 'arch'], archEnv).status, 124);

    // 4b. Adversarial: OLD_R1 body with handoff_id rewritten to R2 AND delivered_at === last_rejected_at (equal timestamp & rejected_receipt_hash) -> MUST NOT wake!
    fs.writeFileSync(
      r2File,
      `---\nhandoff_id: ${idR2}\nmode: intra-repo\nfrom_lane: impl\nto_lane: arch\ndelivered_at: '${lastRejAt}'\n---\n\n## 结论 (Verdict)\n- **结论**：INCOMPLETE — OLD_R1\n\n## 驳回记录\n- 日期：2026-12-02\n- 理由：Reject OLD_R1\n`
    );
    assert.equal(runBaton(tmpDir, ['wait', idR2, '--timeout', '1s', '--as', 'arch'], archEnv).status, 124);

    // Restore migrated receipt before genuine R2 submission
    fs.writeFileSync(r2File, migratedRaw);

    // 5. Genuine new R2 INCOMPLETE receipt arrives mid-wait -> wakes with blocked, status remains received (never delivered)
    const wGenuineBlk = spawnBaton(tmpDir, ['wait', idR2, '--timeout', '5s', '--json', '--as', 'arch'], archEnv);
    await new Promise(r => setTimeout(r, 300));
    assert.equal(
      runBaton(tmpDir, ['receipt', idR2, '-n', '## 结论 (Verdict)\n- **结论**：INCOMPLETE — NEW_R2_BLOCKED', '--evidence-note', 'NEW_R2_BLOCKED', '--as', 'impl'], implEnv).status,
      0
    );
    const resGenuineBlk = await wGenuineBlk.done;
    assert.equal(resGenuineBlk.status, 0);
    const jGenuineBlk = JSON.parse(resGenuineBlk.stdout);
    assert.equal(jGenuineBlk.outcome, 'blocked');
    assert.equal(jGenuineBlk.tickets[0].status, 'received');
    assert.equal(jGenuineBlk.tickets[0].formally_delivered, false);
    assert.equal(jGenuineBlk.tickets[0].receipt_origin, 'current_round');
    assert.equal(jGenuineBlk.tickets[0].receipt_round, 2);

    // 6. --after-current on pre-existing R2 INCOMPLETE receipt: preserves old receipt, ignores mtime touch, wakes on legitimate R2 delivered!
    const existingR2Body = fs.readFileSync(r2File, 'utf8');
    const wAfterTimeout = spawnBaton(tmpDir, ['wait', idR2, '--after-current', '--timeout', '1500ms', '--json', '--as', 'arch'], archEnv);
    await new Promise(r => setTimeout(r, 300));
    const touchTime = new Date();
    fs.utimesSync(r2File, touchTime, touchTime);
    const resAfterTimeout = await wAfterTimeout.done;
    assert.equal(resAfterTimeout.status, 124, '--after-current must ignore mtime-only touch on unchanged blocked receipt');
    assert.equal(fs.readFileSync(r2File, 'utf8'), existingR2Body, '--after-current must not delete or overwrite existing receipt');

    const wAfterDeliv = spawnBaton(tmpDir, ['wait', idR2, '--after-current', '--timeout', '5s', '--json', '--as', 'arch'], archEnv);
    await new Promise(r => setTimeout(r, 300));
    assert.equal(
      runBaton(tmpDir, ['receipt', idR2, '-n', '## 结论 (Verdict)\n- **结论**：PASS — R2_FIXED_AND_DELIVERED', '--deliver', '--evidence-note', 'R2 fixed', '--as', 'impl'], implEnv).status,
      0
    );
    const resAfterDeliv = await wAfterDeliv.done;
    assert.equal(resAfterDeliv.status, 0);
    const jAfterDeliv = JSON.parse(resAfterDeliv.stdout);
    assert.equal(jAfterDeliv.outcome, 'delivered');
    assert.equal(jAfterDeliv.all_delivered, true);
    assert.equal(jAfterDeliv.tickets[0].formally_delivered, true);
    assert.equal(jAfterDeliv.tickets[0].status, 'delivered');
  });

  it('8. Windows CRLF line-ending & JSON forward-slash path compatibility', async () => {
    const archEnv = { BATON_SESSION_ID: 'sess-arch-crlf', HANDOFF_LANE: 'arch' };
    const implEnv = { BATON_SESSION_ID: 'sess-impl-crlf', HANDOFF_LANE: 'impl' };

    const idR1 = ticketIdFrom(runBaton(tmpDir, ['new', 'impl', 'task', 'CRLF Compatibility', '--from', 'arch'], archEnv).stdout);
    assert.equal(runBaton(tmpDir, ['forward', idR1, '--no-wait', '--as', 'arch'], archEnv).status, 0);
    assert.equal(
      runBaton(tmpDir, ['receipt', idR1, '-n', '## 结论 (Verdict)\n- **结论**：INCOMPLETE — OLD_R1_CRLF', '--evidence-note', 'OLD_R1_CRLF', '--as', 'impl'], implEnv).status,
      0
    );
    assert.equal(runBaton(tmpDir, ['reject', idR1, '-n', 'Reject CRLF', '--as', 'arch'], archEnv).status, 0);
    const idR2 = idR1.replace(/-R1$/, '-R2');
    assert.equal(runBaton(tmpDir, ['forward', idR2, '--no-wait', '--as', 'arch'], archEnv).status, 0);

    const r2File = path.join(tmpDir, '.handoffs', 'receipts', `${idR2}-resp.md`);
    const migratedRaw = fs.readFileSync(r2File, 'utf8');

    // 8a. Rewrite OLD_R1 body with CRLF (\r\n) + R2 handoff_id -> rejected_receipt_hash must still block it
    const crlfStale = [
      '---',
      `handoff_id: ${idR2}`,
      'mode: intra-repo',
      'from_lane: impl',
      'to_lane: arch',
      'needs_change: true',
      '---',
      '## 结论 (Verdict)',
      '- **结论**：INCOMPLETE — OLD_R1_CRLF',
      '',
      '## 驳回记录',
      '- 日期：2026-12-02',
      '- 理由：Reject CRLF',
      '',
    ].join('\r\n');
    fs.writeFileSync(r2File, crlfStale, 'utf8');
    const wStaleCrlf = runBaton(tmpDir, ['wait', idR2, '--timeout', '1s', '--as', 'arch'], archEnv);
    assert.equal(wStaleCrlf.status, 124, 'CRLF-rewritten OLD_R1 body must still match rejected_receipt_hash and be blocked');

    // Restore migrated receipt and submit genuine R2 INCOMPLETE receipt
    fs.writeFileSync(r2File, migratedRaw, 'utf8');
    assert.equal(
      runBaton(tmpDir, ['receipt', idR2, '-n', '## 结论 (Verdict)\n- **结论**：INCOMPLETE — R2_CRLF_BASE', '--evidence-note', 'R2_CRLF_BASE', '--as', 'impl'], implEnv).status,
      0
    );

    // 8b. Re-save genuine R2 receipt with CRLF (\r\n) during --after-current -> must NOT cause false wakeup
    const lfContent = fs.readFileSync(r2File, 'utf8');
    const crlfContent = lfContent.replace(/\r?\n/g, '\r\n');
    const wAfterCrlf = spawnBaton(tmpDir, ['wait', idR2, '--after-current', '--timeout', '1500ms', '--json', '--as', 'arch'], archEnv);
    await new Promise(r => setTimeout(r, 300));
    fs.writeFileSync(r2File, crlfContent, 'utf8');
    const resAfterCrlf = await wAfterCrlf.done;
    assert.equal(resAfterCrlf.status, 124, 'CRLF vs LF re-save of unchanged receipt must not wake --after-current');

    // 8c. --json output paths must use forward slashes only
    const wJson = runBaton(tmpDir, ['wait', idR2, '--json', '--as', 'arch'], archEnv);
    assert.equal(wJson.status, 0);
    const jOut = JSON.parse(wJson.stdout);
    assert.equal(jOut.tickets[0].handoff_file.includes('\\'), false);
    assert.equal(jOut.tickets[0].receipt_file.includes('\\'), false);
    assert.match(jOut.tickets[0].handoff_file, /^handoffs\//);
    assert.match(jOut.tickets[0].receipt_file, /^receipts\//);
  });
});
