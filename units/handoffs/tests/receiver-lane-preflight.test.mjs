import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync } from 'node:child_process';

const HANDOFF_BIN = path.resolve('units/handoffs/handoff.mjs');

function createTestRepo() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-preflight-test-'));
  execSync('git init -b main', { cwd: tmpDir, stdio: 'ignore' });
  execSync('git config user.name "Test Runner"', { cwd: tmpDir, stdio: 'ignore' });
  execSync('git config user.email "test@example.com"', { cwd: tmpDir, stdio: 'ignore' });
  fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Test Repo\n');
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'handoffs'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'receipts'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'logs'), { recursive: true });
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
  try {
    const out = execSync(`node ${HANDOFF_BIN} ${args}`, { cwd: tmpDir, encoding: 'utf8', env });
    return { status: 0, stdout: out, stderr: '' };
  } catch (err) {
    return { status: err.status ?? 1, stdout: err.stdout ? err.stdout.toString() : '', stderr: err.stderr ? err.stderr.toString() : '' };
  }
}

function ticketIdFrom(stdout) {
  const m = stdout.match(/(?:Created Intra-Repo Baton|已创建仓内交接)\s+([A-Za-z0-9_.-]+)/);
  assert.ok(m, `应提取到工单 ID: ${stdout}`);
  return m[1];
}

describe('Receiver lane preflight & guidance (P0 · audit 接单身份引导)', () => {
  let tmpDir;
  beforeEach(() => { tmpDir = createTestRepo(); });
  afterEach(() => { if (tmpDir && fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true }); });

  it('1. 发起方会话 show 自己派出的 audit 工单时给出 RECEIVER_LANE_MISMATCH 预检', () => {
    const initiatorSession = 'initiator-sess-0001';
    const sEnv = { BATON_SESSION_ID: initiatorSession };
    const created = runBaton(tmpDir, 'new audit task "预检测试单" --from impl', sEnv);
    const id = ticketIdFrom(created.stdout);
    runBaton(tmpDir, 'lane impl', sEnv);
    runBaton(tmpDir, `forward ${id} --no-wait`, sEnv);

    const shown = runBaton(tmpDir, `show ${id}`, sEnv);
    assert.equal(shown.status, 0, 'show 必须只读放行');
    assert.match(shown.stdout + shown.stderr, /RECEIVER_LANE_MISMATCH/);
    assert.match(shown.stdout + shown.stderr, /conversation_id/);
    assert.match(shown.stdout + shown.stderr, /baton lane audit/);
  });

  it('2. 独立 audit 会话先 baton lane audit 再 show 时无预检告警', () => {
    const initiatorSession = 'initiator-sess-0002';
    const created = runBaton(tmpDir, 'new audit task "干净会话测试" --from impl', { BATON_SESSION_ID: initiatorSession });
    const id = ticketIdFrom(created.stdout);
    runBaton(tmpDir, `forward ${id} --no-wait`, { BATON_SESSION_ID: initiatorSession });

    const auditSession = 'audit-sess-0002';
    const aEnv = { BATON_SESSION_ID: auditSession };
    const laneRes = runBaton(tmpDir, 'lane audit', aEnv);
    assert.equal(laneRes.status, 0);
    const shown = runBaton(tmpDir, `show ${id}`, aEnv);
    assert.equal(shown.status, 0);
    assert.doesNotMatch(shown.stdout, /RECEIVER_LANE_MISMATCH/);
  });

  it('3. 误用工单 conversation_id 作 session_id 交 receipt 时，门禁文案给出接单引导', () => {
    const initiatorSession = 'initiator-sess-0003';
    const sEnv = { BATON_SESSION_ID: initiatorSession };
    const created = runBaton(tmpDir, 'new audit task "门禁引导测试" --from impl', sEnv);
    const id = ticketIdFrom(created.stdout);
    runBaton(tmpDir, 'lane impl', sEnv);
    runBaton(tmpDir, `forward ${id} --no-wait`, sEnv);

    const denied = runBaton(
      tmpDir,
      `receipt ${id} -n "## 状态 / 结论\\n- **结论**：PASS" --deliver --as audit --evidence-note "说明"`,
      sEnv
    );
    assert.notEqual(denied.status, 0, '发起方会话伪装 audit 交付必须硬拦截');
    const text = denied.stderr + denied.stdout;
    assert.match(text, /CROSS_LANE_IMPERSONATION_BLOCKED/);
    assert.match(text, /禁止发起方 \(impl\) 伪装为目标方 \(audit\) 交付/);
    assert.match(text, /conversation_id 作为会话身份/);
    assert.match(text, /baton_lane\(lane="audit"\)/);
    assert.match(text, /切勿使用 --force-session/);
  });
});
