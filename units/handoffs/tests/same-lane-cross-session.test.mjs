import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync, spawnSync } from 'node:child_process';

const HANDOFF_BIN = path.resolve('units/handoffs/handoff.mjs');

function createTestRepo(lanes = ['arch', 'impl', 'audit', 'coordinator']) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-same-lane-'));
  execSync('git init -b main', { cwd: tmpDir, stdio: 'ignore' });
  execSync('git config user.name "Test Runner"', { cwd: tmpDir, stdio: 'ignore' });
  execSync('git config user.email "test@example.com"', { cwd: tmpDir, stdio: 'ignore' });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'handoffs'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'receipts'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'logs'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', '.sessions'), { recursive: true });
  fs.writeFileSync(
    path.join(tmpDir, '.handoffs', '.handoff-hub.json'),
    JSON.stringify({ mode: 'intra-repo', project: 'test', lanes, types: ['task', 'audit', 'continuation'], workspace_default: 'same', close_policy: 'sender' })
  );
  return tmpDir;
}

function runBaton(tmpDir, args, extraEnv = {}) {
  const cleanEnv = { ...process.env };
  for (const k of Object.keys(cleanEnv)) {
    if (k.includes('SESSION') || k.includes('CONVERSATION') || k.includes('THREAD') || k === 'HANDOFF_LANE' || k === 'BAGGAGE') {
      delete cleanEnv[k];
    }
  }
  const env = {
    ...cleanEnv,
    CI: 'true',
    BATON_NO_NOTIFY: '1',
    HANDOFF_STATUS_GATE: 'off',
    BATON_ID_FORMAT: 'session',
    ...extraEnv,
  };
  const child = spawnSync(process.execPath, [HANDOFF_BIN, ...args], { cwd: tmpDir, encoding: 'utf8', env });
  return {
    status: child.status ?? 1,
    stdout: child.stdout || '',
    stderr: child.stderr || '',
  };
}

function ticketIdFrom(stdout) {
  const m = stdout.match(/(?:Created Intra-Repo Baton|已创建仓内交接)\s+([A-Za-z0-9_.-]+)/);
  assert.ok(m, `应提取到工单 ID: ${stdout}`);
  return m[1];
}

function readTicket(tmpDir, id) {
  return fs.readFileSync(path.join(tmpDir, '.handoffs', 'handoffs', `${id}.md`), 'utf8');
}

describe('Same-lane cross-session handoff deadlock fix', () => {
  let tmpDir;

  beforeEach(() => {
    tmpDir = createTestRepo();
  });

  afterEach(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('1. 解锁会话无 --from 创建 to_lane=impl 时优先推导 coordinator，避免误造 impl->impl；audit 仍默认 impl', () => {
    const sInit = '11111111-1111-4111-8111-111111111101';
    const rImpl = runBaton(tmpDir, ['new', 'impl', 'task', '派发给 impl 的任务'], { BATON_SESSION_ID: sInit });
    assert.equal(rImpl.status, 0, rImpl.stderr);
    const idImpl = ticketIdFrom(rImpl.stdout);
    const contentImpl = readTicket(tmpDir, idImpl);
    assert.match(contentImpl, /from_lane:\s*coordinator(?:\r?\n|$)/);
    assert.match(contentImpl, /to_lane:\s*impl(?:\r?\n|$)/);

    const sInit2 = '11111111-1111-4111-8111-111111111102';
    const rAudit = runBaton(tmpDir, ['new', 'audit', 'task', '派发给 audit 的任务'], { BATON_SESSION_ID: sInit2 });
    assert.equal(rAudit.status, 0, rAudit.stderr);
    const idAudit = ticketIdFrom(rAudit.stdout);
    const contentAudit = readTicket(tmpDir, idAudit);
    assert.match(contentAudit, /from_lane:\s*impl(?:\r?\n|$)/);
    assert.match(contentAudit, /to_lane:\s*audit(?:\r?\n|$)/);
  });

  it('continuation 同 lane 发起会话可追加 progress，普通 task / audit 仍禁止发起方伪装接收方', () => {
    const origin = '01a24a1a-649c-7ce2-a2ed-7c6b82796a10';
    const createContinuation = runBaton(
      tmpDir,
      ['new', 'impl', 'continuation', '跨窗口续办', '--as', 'impl'],
      { BATON_SESSION_ID: origin },
    );
    assert.equal(createContinuation.status, 0, createContinuation.stderr);
    const continuationId = ticketIdFrom(createContinuation.stdout);
    const continuationProgress = runBaton(
      tmpDir,
      ['progress', continuationId, '--as', 'impl', '--state', 'in_progress', '--summary', '续办状态已记录'],
      { BATON_SESSION_ID: origin },
    );
    assert.equal(continuationProgress.status, 0, continuationProgress.stderr);
    assert.match(readTicket(tmpDir, continuationId), /Summary: 续办状态已记录/);

    const createTask = runBaton(
      tmpDir,
      ['new', 'impl', 'task', '普通同 lane 任务', '--as', 'impl'],
      { BATON_SESSION_ID: origin },
    );
    assert.equal(createTask.status, 0, createTask.stderr);
    const taskId = ticketIdFrom(createTask.stdout);
    const taskProgress = runBaton(
      tmpDir,
      ['progress', taskId, '--as', 'impl', '--state', 'in_progress', '--summary', '不得写入'],
      { BATON_SESSION_ID: origin },
    );
    assert.equal(taskProgress.status, 1);
    assert.match(taskProgress.stderr, /CROSS_LANE_IMPERSONATION_BLOCKED/);

    const createAudit = runBaton(
      tmpDir,
      ['new', 'audit', 'audit', '独立审计', '--from', 'impl'],
      { BATON_SESSION_ID: origin },
    );
    assert.equal(createAudit.status, 0, createAudit.stderr);
    const auditId = ticketIdFrom(createAudit.stdout);
    const auditProgress = runBaton(
      tmpDir,
      ['progress', auditId, '--as', 'audit', '--state', 'in_progress', '--summary', '不得写入'],
      { BATON_SESSION_ID: origin },
    );
    assert.equal(auditProgress.status, 1);
    assert.match(auditProgress.stderr, /CROSS_LANE_IMPERSONATION_BLOCKED/);
  });

  it('2. 显式 impl->impl 工单：不同会话接单方锁定 impl 可完整走通 show -> receipt --deliver -> check -> accept 闭环', () => {
    const sInit = '01a24a1a-649c-7ce2-a2ed-7c6b82796a0d';
    const sRecv = '4c2ee9f7-1111-4222-8333-444444444444';

    const rNew = runBaton(tmpDir, ['new', 'impl', 'task', '同 lane 跨会话协同', '--from', 'impl'], { BATON_SESSION_ID: sInit });
    assert.equal(rNew.status, 0, rNew.stderr);
    const id = ticketIdFrom(rNew.stdout);
    assert.equal(runBaton(tmpDir, ['forward', id, '--no-wait'], { BATON_SESSION_ID: sInit }).status, 0);

    // 发起方对同 lane 工单执行 prompt --as impl 不得误报 REVERSE_PROMPT_BLOCKED
    const rPrompt = runBaton(tmpDir, ['prompt', id, '--as', 'impl'], { BATON_SESSION_ID: sInit });
    assert.equal(rPrompt.status, 0, `发起方 prompt 应放行: ${rPrompt.stderr}`);

    // 接收方锁定 impl 并 show：权能横幅必须是 Executor，而非 Initiator
    assert.equal(runBaton(tmpDir, ['lane', 'impl'], { BATON_SESSION_ID: sRecv }).status, 0);
    const rShow = runBaton(tmpDir, ['show', id], { BATON_SESSION_ID: sRecv, BATON_LANG: 'en' });
    assert.equal(rShow.status, 0, rShow.stderr);
    assert.match(rShow.stdout, /Allowed: baton receipt \(--deliver\)/);
    assert.doesNotMatch(rShow.stdout, /Allowed: baton new \/ forward/);

    // 接收方提交回执并交付：必须放行，不再报 ANTI_SELF_RECEIPT_BLOCKED
    const rRec = runBaton(
      tmpDir,
      ['receipt', id, '-n', '## 状态 / 结论\n- **结论**：PASS\n\n已完成实现并实测通过', '--deliver', '--evidence-note', 'verified'],
      { BATON_SESSION_ID: sRecv }
    );
    assert.equal(rRec.status, 0, `同 lane 跨会话交付应成功:\nstdout: ${rRec.stdout}\nstderr: ${rRec.stderr}`);
    const tAfterDeliver = readTicket(tmpDir, id);
    assert.match(tAfterDeliver, /status:\s*delivered/);
    assert.match(tAfterDeliver, new RegExp(`assignee_session:\\s*${sRecv}`));

    // 接收方视角 status 不得诱导 close，发起方视角 status 应提示实测验收后 close
    const rRecvStatus = runBaton(tmpDir, ['status', '--for', 'impl'], { BATON_SESSION_ID: sRecv, BATON_LANG: 'en' });
    assert.equal(rRecvStatus.status, 0, rRecvStatus.stderr);
    assert.doesNotMatch(rRecvStatus.stdout, /then baton close/);
    assert.match(rRecvStatus.stdout, /awaiting verification to close|Delivered to lane=impl/);

    const rInitStatus = runBaton(tmpDir, ['status', '--for', 'impl'], { BATON_SESSION_ID: sInit, BATON_LANG: 'en' });
    assert.equal(rInitStatus.status, 0, rInitStatus.stderr);
    assert.match(rInitStatus.stdout, /then baton close/);

    // 接收方仍严禁越权 close / accept / reject / prompt / forward
    const rRecvClose = runBaton(tmpDir, ['close', id, '-n', '越权自闭环'], { BATON_SESSION_ID: sRecv });
    assert.equal(rRecvClose.status, 1);
    assert.match(rRecvClose.stderr, /ROLE_ACTION_BLOCKED|ANTI_SELF_CLOSE_BLOCKED|SESSION_SELF_CLOSE_BLOCKED/);

    const rRecvReject = runBaton(tmpDir, ['reject', id, '-n', '越权驳回'], { BATON_SESSION_ID: sRecv });
    assert.equal(rRecvReject.status, 1);
    assert.match(rRecvReject.stderr, /ROLE_ACTION_BLOCKED|越界驳回/);

    const rRecvPrompt = runBaton(tmpDir, ['prompt', id], { BATON_SESSION_ID: sRecv });
    assert.equal(rRecvPrompt.status, 1);
    assert.match(rRecvPrompt.stderr, /REVERSE_PROMPT_BLOCKED/);

    // 发起方锁定 impl 执行 check 与 accept 闭环：必须全绿放行
    assert.equal(runBaton(tmpDir, ['lane', 'impl'], { BATON_SESSION_ID: sInit }).status, 0);
    const rCheck = runBaton(tmpDir, ['check', id], { BATON_SESSION_ID: sInit });
    assert.equal(rCheck.status, 0, `check 应通过:\nstdout: ${rCheck.stdout}\nstderr: ${rCheck.stderr}`);

    const rAccept = runBaton(tmpDir, ['accept', id, '-n', '独立实测通过，验收闭环'], { BATON_SESSION_ID: sInit });
    assert.equal(rAccept.status, 0, `发起方 accept 应成功:\nstdout: ${rAccept.stdout}\nstderr: ${rAccept.stderr}`);
    assert.match(readTicket(tmpDir, id), /status:\s*closed/);
  });

  it('3. 安全防御不退化：发起方会话或无独立会话隔离时，impl->impl 依然禁止自填回执与自闭环', () => {
    const sInit = '22222222-2222-4222-8222-222222222201';
    const rNew = runBaton(tmpDir, ['new', 'impl', 'task', '发起方自回执拦截', '--from', 'impl'], { BATON_SESSION_ID: sInit });
    const id = ticketIdFrom(rNew.stdout);
    runBaton(tmpDir, ['forward', id, '--no-wait'], { BATON_SESSION_ID: sInit });
    runBaton(tmpDir, ['lane', 'impl'], { BATON_SESSION_ID: sInit });

    // 发起方本人尝试 receipt/deliver 必须被硬拦截
    const rSelfRec = runBaton(
      tmpDir,
      ['receipt', id, '-n', '## 状态 / 结论\n- **结论**：PASS', '--deliver', '--evidence-note', 'fake'],
      { BATON_SESSION_ID: sInit }
    );
    assert.equal(rSelfRec.status, 1, '发起方本人不得自填回执');
    assert.match(rSelfRec.stderr, /ANTI_SELF_RECEIPT_BLOCKED|CROSS_LANE_IMPERSONATION_BLOCKED|ROLE_ACTION_BLOCKED/);

    // 无真实会话 ID（ppid 回退模式）下，同 lane 同样 fail-closed 拒绝自填回执
    const rNoSess = runBaton(
      tmpDir,
      ['receipt', id, '-n', '## 状态 / 结论\n- **结论**：PASS', '--as', 'impl', '--evidence-note', 'no-sess'],
      {}
    );
    assert.equal(rNoSess.status, 1, '无独立真实会话隔离时禁止同 lane 自填回执');
  });

  it('4. 多轮驳回演进：impl->impl 经发起方 reject (-R1 -> -R2) 后，接收方可续接 -R2 重新交付并闭环', () => {
    const sInit = '33333333-3333-4333-8333-333333333301';
    const sRecv = '44444444-4444-4444-8444-444444444402';

    const rNew = runBaton(tmpDir, ['new', 'impl', 'task', '同 lane 多轮驳回', '--from', 'impl'], { BATON_SESSION_ID: sInit });
    const idR1 = ticketIdFrom(rNew.stdout);
    runBaton(tmpDir, ['forward', idR1, '--no-wait'], { BATON_SESSION_ID: sInit });

    // R1 交付
    runBaton(tmpDir, ['lane', 'impl'], { BATON_SESSION_ID: sRecv });
    const d1 = runBaton(tmpDir, ['receipt', idR1, '-n', '## 状态 / 结论\n- **结论**：PASS\nR1', '--deliver', '--evidence-note', 'r1'], { BATON_SESSION_ID: sRecv });
    assert.equal(d1.status, 0, d1.stderr);

    // 发起方驳回 -> 演进到 R2
    runBaton(tmpDir, ['lane', 'impl'], { BATON_SESSION_ID: sInit });
    const rej = runBaton(tmpDir, ['reject', idR1, '-n', '补充边界单测'], { BATON_SESSION_ID: sInit });
    assert.equal(rej.status, 0, rej.stderr);
    const idR2 = idR1.replace(/-R\d+$/, '-R2');
    assert.ok(fs.existsSync(path.join(tmpDir, '.handoffs', 'handoffs', `${idR2}.md`)), '应演进为 -R2');

    // 发起方重新转递 R2
    assert.equal(runBaton(tmpDir, ['forward', idR2, '--no-wait'], { BATON_SESSION_ID: sInit }).status, 0);

    // 接收方重新交付 R2
    const d2 = runBaton(tmpDir, ['receipt', idR2, '-n', '## 状态 / 结论\n- **结论**：PASS\nR2 fixed', '--deliver', '--evidence-note', 'r2'], { BATON_SESSION_ID: sRecv });
    assert.equal(d2.status, 0, `R2 交付应成功:\n${d2.stderr}`);

    // 发起方验收 R2
    const acc2 = runBaton(tmpDir, ['accept', idR2, '-n', 'R2 验证通过'], { BATON_SESSION_ID: sInit });
    assert.equal(acc2.status, 0, acc2.stderr);
    assert.match(readTicket(tmpDir, idR2), /status:\s*closed/);
  });
});
