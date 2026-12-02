import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync, spawnSync } from 'node:child_process';

const HANDOFF_BIN = path.resolve('units/handoffs/handoff.mjs');

function createTestRepo() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-dual-session-'));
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

/** 引号感知的参数拆分（保留 -n "多行正文" 为一个参数） */
function parseArgs(str) {
  const out = [];
  const re = /"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|(\S+)/g;
  let m;
  while ((m = re.exec(str)) !== null) {
    out.push((m[1] ?? m[2] ?? m[3]).replace(/\\n/g, '\n').replace(/\\"/g, '"'));
  }
  return out;
}

function runBaton(tmpDir, args, extraEnv = {}) {
  const cleanEnv = { ...process.env };
  for (const k of ['BATON_SESSION_ID', 'CODEBUDDY_SESSION_ID', 'CODEBUDDY_CONVERSATION_ID', 'WORKBUDDY_SESSION_ID', 'CLAUDE_SESSION_ID', 'BAGGAGE', 'BATON_ID_FORMAT']) {
    delete cleanEnv[k];
  }
  const env = { ...cleanEnv, CI: 'true', BATON_NO_NOTIFY: '1', HANDOFF_STATUS_GATE: 'off', HANDOFF_LANE: '', BATON_ID_FORMAT: 'session', ...extraEnv };
  try {
    // stdio 显式 pipe：execSync 默认不透传成功命令的 stderr，而拒绑提示走 stderr
    // spawnSync 经 shell 执行以保留参数中的引号，并分别捕获 stdout/stderr
    const child = spawnSync('node', [HANDOFF_BIN, ...parseArgs(args)], { cwd: tmpDir, encoding: 'utf8', env });
    if (child.error) return { status: 1, stdout: '', stderr: child.error.message };
    return { status: child.status ?? 1, stdout: child.stdout || '', stderr: child.stderr || '' };
  } catch (err) {
    return { status: err.status ?? 1, stdout: err.stdout ? err.stdout.toString() : '', stderr: err.stderr ? err.stderr.toString() : '' };
  }
}

function ticketIdFrom(stdout) {
  const m = stdout.match(/(?:Created Intra-Repo Baton|已创建仓内交接)\s+([A-Za-z0-9_.-]+)/);
  assert.ok(m, `应提取到工单 ID: ${stdout}`);
  return m[1];
}

function ticketContent(tmpDir, id) {
  return fs.readFileSync(path.join(tmpDir, '.handoffs', 'handoffs', `${id}.md`), 'utf8');
}

function sessionData(tmpDir, sessionId) {
  const f = path.join(tmpDir, '.handoffs', '.sessions', `${sessionId}.json`);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
}

describe('Dual-session model (P1 · origin_session / assignee_session)', () => {
  let tmpDir;
  beforeEach(() => { tmpDir = createTestRepo(); });
  afterEach(() => { if (tmpDir && fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true }); });

  it('1. 建单即固化 origin_session=发起方会话、assignee_session 为空', () => {
    const initiator = 'dual-init-0001';
    const created = runBaton(tmpDir, 'new audit task "双会话字段测试" --from impl', { BATON_SESSION_ID: initiator });
    const id = ticketIdFrom(created.stdout);
    const content = ticketContent(tmpDir, id);
    assert.match(content, new RegExp(`origin_session:\\s*${initiator}(?:\\r?\\n|$)`), '必须固化 origin_session');
    assert.match(content, /assignee_session:\s*(?:''|"")?(?:\r?\n|$)/, 'assignee_session 初始为空');
  });

  it('2. 发起方会话误用 conversation_id show audit 工单时，拒绝把工单绑到 impl 会话', () => {
    const initiator = 'dual-init-0002';
    const sEnv = { BATON_SESSION_ID: initiator };
    const created = runBaton(tmpDir, 'new audit task "拒绑测试" --from impl', sEnv);
    const id = ticketIdFrom(created.stdout);
    runBaton(tmpDir, 'lane impl', sEnv);
    runBaton(tmpDir, `forward ${id} --no-wait`, sEnv);

    const shown = runBaton(tmpDir, `show ${id}`, sEnv);
    assert.equal(shown.status, 0, 'show 必须只读放行');
    const text = shown.stderr + shown.stdout;
    assert.doesNotMatch(text, /SESSION_TICKET_LANE_MISMATCH/, '发起方只读 show 不得报红色 SESSION_TICKET_LANE_MISMATCH');
    assert.match(text, /RECEIVER_LANE_MISMATCH/);
    // 核心：工单没有被绑进发起方会话的粘性锁
    assert.equal(sessionData(tmpDir, initiator).bound_ticket || '', '', '发起方会话不得绑定交给 audit 的工单');
  });

  it('3. 干净 audit 会话 show 后再 receipt，认领 assignee_session 且 origin_session 不变', () => {
    const initiator = 'dual-init-0003';
    const sEnv = { BATON_SESSION_ID: initiator };
    const created = runBaton(tmpDir, 'new audit task "认领测试" --from impl', sEnv);
    const id = ticketIdFrom(created.stdout);
    runBaton(tmpDir, `forward ${id} --no-wait`, sEnv);

    const auditor = 'dual-audit-0003';
    const aEnv = { BATON_SESSION_ID: auditor };
    assert.equal(runBaton(tmpDir, 'lane audit', aEnv).status, 0);
    const shown = runBaton(tmpDir, `show ${id}`, aEnv);
    assert.equal(shown.status, 0);
    const nonceMatch = (shown.stdout + shown.stderr).match(/audit_nonce:\s*(AUDIT-[^\s]+)/);
    assert.ok(nonceMatch, `应读到 audit_nonce: ${shown.stdout}`);

    const receipt = runBaton(
      tmpDir,
      `receipt ${id} -n "## 状态 / 结论\\n- **结论**：PASS\\n\\n## 修复状态\\n- 无\\n\\n## 验收证据\\n- 独立实测通过\\n\\n## 转递提示词\\n审计完成：请 impl 收回执" --evidence-note "独立验证通过" --audit-nonce "${nonceMatch[1]}" --as audit`,
      aEnv
    );
    assert.equal(receipt.status, 0, `receipt 应成功: ${receipt.stderr}`);
    const content = ticketContent(tmpDir, id);
    assert.match(content, new RegExp(`assignee_session:\\s*${auditor}(?:\\r?\\n|$)`), '接单方会话必须被认领');
    assert.match(content, new RegExp(`origin_session:\\s*${initiator}(?:\\r?\\n|$)`), 'origin_session 必须保持不变');
  });

  it('4. 存量工单（无 origin_session）跨会话门禁继续按 conversation_id 工作', () => {
    const initiator = 'dual-init-0004';
    const sEnv = { BATON_SESSION_ID: initiator };
    const created = runBaton(tmpDir, 'new audit task "存量兼容测试" --from impl', sEnv);
    const id = ticketIdFrom(created.stdout);
    // 先验证存量工单跨会话门禁（此时 conversation_id 仍在，origin_session 字段也仍在）
    runBaton(tmpDir, 'lane impl', sEnv);
    runBaton(tmpDir, `forward ${id} --no-wait`, sEnv);
    const other = runBaton(tmpDir, `forward ${id} --no-wait`, { BATON_SESSION_ID: 'other-session-0004' });
    assert.match(other.stderr + other.stdout, /CROSS_SESSION_MUTATION_BLOCKED/);

    // 模拟真正的存量工单：同时剥除 origin_session 与 conversation_id 之外的会话字段不现实，
    // 这里剥除 origin_session 后 check --fix 必须从 conversation_id 回填（fallback 路径）
    const p = path.join(tmpDir, '.handoffs', 'handoffs', `${id}.md`);
    fs.writeFileSync(p, ticketContent(tmpDir, id).replace(/origin_session:.*\r?\n/, ''));
    assert.doesNotMatch(ticketContent(tmpDir, id), /origin_session:/);

    const fixed = runBaton(tmpDir, `check ${id} --fix`, sEnv);
    const text = fixed.stderr + fixed.stdout;
    assert.ok(/origin_session/.test(text), `check --fix 输出应含补齐提示: ${text}`);
    assert.match(ticketContent(tmpDir, id), new RegExp(`origin_session:\\s*${initiator}`));
  });
});
