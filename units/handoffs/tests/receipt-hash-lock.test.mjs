import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HANDOFF_BIN = path.resolve(__dirname, '../handoff.mjs');

function createTestRepo() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-hash-lock-'));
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
      lanes: ['arch', 'impl'],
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
    'WORKBUDDY_SESSION_ID', 'WORKBUDDY_CONVERSATION_ID', 'CLAUDE_SESSION_ID',
    'ANTIGRAVITY_CONVERSATION_ID', 'CODEX_SESSION_ID', 'CODEX_THREAD_ID',
    'BAGGAGE', 'BATON_AGENT_HOST', 'BATON_HOST_CAPABILITY', 'HANDOFF_LANE',
  ]) {
    delete env[k];
  }
  return {
    ...env,
    CI: 'true',
    BATON_NO_NOTIFY: '1',
    HANDOFF_STATUS_GATE: 'off',
    BATON_ID_FORMAT: 'session',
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

function parseFm(raw) {
  const m = String(raw || '').match(/^---\n([\s\S]*?)\n---/);
  const fm = {};
  if (!m) return fm;
  for (const line of m[1].split('\n')) {
    const p = line.match(/^([A-Za-z0-9_.-]+):\s*(.*)$/);
    if (p) fm[p[1]] = p[2].replace(/^['"]|['"]$/g, '').trim();
  }
  return fm;
}

const ARCH = { BATON_SESSION_ID: 'sess-hash-arch', HANDOFF_LANE: 'arch' };
const IMPL = { BATON_SESSION_ID: 'sess-hash-impl', HANDOFF_LANE: 'impl' };
const BODY = '## 结论 (Verdict)\n- **结论**：PASS — 指纹锁定基线';

function setupDelivered(tmpDir) {
  const id = ticketIdFrom(runBaton(tmpDir, ['new', 'impl', 'task', '指纹锁定', '--from', 'arch'], ARCH).stdout);
  assert.equal(runBaton(tmpDir, ['forward', id, '--no-wait', '--as', 'arch'], ARCH).status, 0);
  const rec = runBaton(
    tmpDir,
    ['receipt', id, '-n', BODY, '--deliver', '--evidence-note', 'baseline', '--as', 'impl'],
    IMPL
  );
  assert.equal(rec.status, 0, `交付应成功: ${rec.stderr}`);
  return id;
}

function files(tmpDir, id) {
  return {
    hFile: path.join(tmpDir, '.handoffs', 'handoffs', `${id}.md`),
    rFile: path.join(tmpDir, '.handoffs', 'receipts', `${id}-resp.md`),
  };
}

describe('receipt hash lock: 交付指纹锁定与防抢跑回归', () => {
  let tmpDir;
  beforeEach(() => { tmpDir = createTestRepo(); });
  afterEach(() => { if (tmpDir && fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true }); });

  it('1. deliver 落印 receipt_hash（16 位 hex）到工单 frontmatter', () => {
    const id = setupDelivered(tmpDir);
    const fm = parseFm(fs.readFileSync(files(tmpDir, id).hFile, 'utf8'));
    assert.equal(fm.status, 'delivered');
    assert.match(fm.receipt_hash || '', /^[0-9a-f]{16}$/, '交付须落 16 位正文指纹');
  });

  it('2. 交付后改回执正文 → accept 硬拒绝（回执指纹漂移）', () => {
    const id = setupDelivered(tmpDir);
    const { rFile } = files(tmpDir, id);
    fs.appendFileSync(rFile, '\n## 后置补充\n- 会话未结束时的追加说明\n');
    const acc = runBaton(tmpDir, ['accept', id, '-n', '独立验收', '--as', 'arch'], ARCH);
    assert.notEqual(acc.status, 0, '正文漂移必须拒绝闭环');
    assert.match(acc.stderr + acc.stdout, /回执指纹漂移/);
    const fm = parseFm(fs.readFileSync(files(tmpDir, id).hFile, 'utf8'));
    assert.equal(fm.status, 'delivered', '拒绝闭环不应篡改工单状态');
  });

  it('3. 漂移后重新 deliver 定稿 → accept 通过，哈希随之更新', () => {
    const id = setupDelivered(tmpDir);
    const { rFile, hFile } = files(tmpDir, id);
    const locked = parseFm(fs.readFileSync(hFile, 'utf8')).receipt_hash;
    fs.appendFileSync(rFile, '\n## 后置补充\n- 追加说明\n');
    const BODY2 = `${BODY}\n\n## 后置补充\n- 已纳入定稿\n`;
    const red = runBaton(
      tmpDir,
      ['receipt', id, '-n', BODY2, '--deliver', '--evidence-note', 'finalized', '--as', 'impl'],
      IMPL
    );
    assert.equal(red.status, 0, `重新交付应成功: ${red.stderr}`);
    const newHash = parseFm(fs.readFileSync(hFile, 'utf8')).receipt_hash;
    assert.notEqual(newHash, locked, '定稿变化后指纹须更新');
    const acc = runBaton(tmpDir, ['accept', id, '-n', '独立验收', '--as', 'arch'], ARCH);
    assert.equal(acc.status, 0, `定稿后验收应通过: ${acc.stderr}`);
  });

  it('4. 只改 frontmatter 元数据不误判漂移', () => {
    const id = setupDelivered(tmpDir);
    const { rFile } = files(tmpDir, id);
    const raw = fs.readFileSync(rFile, 'utf8');
    fs.writeFileSync(rFile, raw.replace(/^---\n/, '---\ntest_marker: x\n'));
    const acc = runBaton(tmpDir, ['accept', id, '-n', '独立验收', '--as', 'arch'], ARCH);
    assert.equal(acc.status, 0, `frontmatter 变动不应触发漂移: ${acc.stderr}`);
  });

  it('5. CRLF 换行归一化不误判漂移（跨平台）', () => {
    const id = setupDelivered(tmpDir);
    const { rFile } = files(tmpDir, id);
    const raw = fs.readFileSync(rFile, 'utf8');
    fs.writeFileSync(rFile, raw.replace(/\r?\n/g, '\r\n'));
    const acc = runBaton(tmpDir, ['accept', id, '-n', '独立验收', '--as', 'arch'], ARCH);
    assert.equal(acc.status, 0, `CRLF 归一化后验收应通过: ${acc.stderr}`);
  });

  it('6. 历史工单无 receipt_hash 时兼容放行', () => {
    const id = setupDelivered(tmpDir);
    const { hFile } = files(tmpDir, id);
    const raw = fs.readFileSync(hFile, 'utf8');
    fs.writeFileSync(hFile, raw.replace(/^receipt_hash:.*\n/m, ''));
    const acc = runBaton(tmpDir, ['accept', id, '-n', '独立验收', '--as', 'arch'], ARCH);
    assert.equal(acc.status, 0, `存量工单应兼容: ${acc.stderr}`);
  });

  it('7. wait 平息期检测正文漂移 → 撤销就绪、不唤醒（超时退出）', async () => {
    const id = ticketIdFrom(runBaton(tmpDir, ['new', 'impl', 'task', '探针漂移', '--from', 'arch'], ARCH).stdout);
    assert.equal(runBaton(tmpDir, ['forward', id, '--no-wait', '--as', 'arch'], ARCH).status, 0);
    const { rFile } = files(tmpDir, id);
    const w = spawnBaton(tmpDir, ['wait', id, '--timeout', '3s', '--interval', '100ms', '--settle', '800ms', '--json', '--as', 'arch'], ARCH);
    await new Promise(r => setTimeout(r, 350));
    assert.equal(
      runBaton(
        tmpDir,
        ['receipt', id, '-n', BODY, '--deliver', '--evidence-note', 'probe', '--as', 'impl'],
        IMPL
      ).status,
      0
    );
    await new Promise(r => setTimeout(r, 200));
    fs.appendFileSync(rFile, '\n## 会话未结束的追加\n- 后置文本，正文已变\n');
    const res = await w.done;
    assert.equal(res.status, 124, `漂移后探针不得 Exit 0 唤醒发起方\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`);
    const fm = parseFm(fs.readFileSync(files(tmpDir, id).hFile, 'utf8'));
    assert.equal(fm.status, 'received', '漂移后工单须撤销回 received');
    assert.match(fm.receipt_drifted_at || '', /^\d{4}-/, '漂移撤销须落盘留痕');
  });
});
