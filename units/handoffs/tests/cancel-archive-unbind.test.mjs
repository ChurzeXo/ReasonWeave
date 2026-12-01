import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLI_PATH = path.resolve(__dirname, '..', 'handoff.mjs');

function createTestRepo() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-cancel-archive-test-'));
  execSync('git init -b main', { cwd: tmpDir, stdio: 'ignore' });
  execSync('git config user.name "Test Runner"', { cwd: tmpDir, stdio: 'ignore' });
  execSync('git config user.email "test@example.com"', { cwd: tmpDir, stdio: 'ignore' });
  fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Test Repo\n');
  execSync('git add README.md && git commit -m "initial commit"', { cwd: tmpDir, stdio: 'ignore' });

  const hubConfig = {
    mode: 'intra-repo',
    project: 'test-project',
    targets: ['core'],
    lanes: ['coordinator', 'impl', 'audit'],
    types: ['task', 'bug', 'feature'],
    workspace_default: 'same',
    close_policy: 'sender',
  };
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'handoffs'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'receipts'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'logs'), { recursive: true });
  fs.writeFileSync(path.join(tmpDir, '.handoffs', '.handoff-hub.json'), JSON.stringify(hubConfig, null, 2));
  return tmpDir;
}

function cleanupEnv(extraEnv = {}) {
  const cleanEnv = { ...process.env };
  for (const k of [
    'BATON_SESSION_ID',
    'ANTIGRAVITY_CONVERSATION_ID',
    'CURSOR_CONVERSATION_ID',
    'CLAUDE_CONVERSATION_ID',
    'CLAUDE_SESSION_ID',
    'CODEX_SESSION_ID',
    'HANDOFF_LANE',
    'BATON_FORCE_SESSION',
    'BATON_FORCE_TICKET',
    'BAGGAGE',
  ]) {
    delete cleanEnv[k];
  }
  return {
    ...cleanEnv,
    CI: 'true',
    BATON_NO_NOTIFY: '1',
    HANDOFF_STATUS_GATE: 'off',
    ...extraEnv,
  };
}

function runBaton(tmpDir, cmdArgs, extraEnv = {}) {
  try {
    const out = execSync(`node "${CLI_PATH}" ${cmdArgs}`, {
      cwd: tmpDir,
      encoding: 'utf8',
      env: cleanupEnv(extraEnv),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { status: 0, stdout: out, stderr: '' };
  } catch (err) {
    return {
      status: err.status ?? 1,
      stdout: err.stdout ? err.stdout.toString('utf8') : '',
      stderr: err.stderr ? err.stderr.toString('utf8') : '',
    };
  }
}

function extractTicketId(str) {
  if (!str) return null;
  const m0 = str.match(/(?:Created Intra-Repo Baton|已创建仓内交接)\s+([A-Za-z0-9_-]+)/i);
  if (m0) return m0[1];
  const m1 = str.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:-\d{2})?(?:-R\d+)?)/i);
  if (m1) return m1[1];
  return null;
}

describe('Baton: cancel / archive 生命周期与接收方终态自动解绑测试套件', () => {
  test('Case 1: 上一单已闭环 (closed) 后，同一接收方会话承接新单自动解除陈旧粘性锁', () => {
    const tmpDir = createTestRepo();
    const initSession = '76766732-acc6-436d-887c-8ae3fbebd7da';
    const execSession = 'e43267b4-0f56-4180-b5f9-a61e33a5444e';

    try {
      const resA = runBaton(tmpDir, 'new impl task "工单04" --from coordinator', { BATON_SESSION_ID: initSession });
      const idA = extractTicketId(resA.stdout);
      const resB = runBaton(tmpDir, 'new impl task "工单05" --from coordinator', { BATON_SESSION_ID: initSession });
      const idB = extractTicketId(resB.stdout);
      assert.ok(idA && idB && idA !== idB);

      // 1. 接收方交付 A（锁定 bound_ticket = idA）
      const delivA = runBaton(
        tmpDir,
        `receipt ${idA} -n "## 状态 / 结论\n- **结论**：PASS\n\n完成工单04" --evidence-note "test ok" --deliver --as impl`,
        { BATON_SESSION_ID: execSession }
      );
      assert.equal(delivA.status, 0);

      // 2. 发起方闭环 A（仅发起方会话执行 accept，不会主动写接收方 session 文件）
      const acceptA = runBaton(
        tmpDir,
        `accept ${idA} -n "验收通过" --as coordinator`,
        { BATON_SESSION_ID: initSession }
      );
      assert.equal(acceptA.status, 0);

      // 3. 同一接收方会话继续交付 B（不传 --force-ticket）：应自动检测 A 已闭环并释放旧锁
      const delivB = runBaton(
        tmpDir,
        `receipt ${idB} -n "## 状态 / 结论\n- **结论**：PASS\n\n完成工单05" --evidence-note "test ok" --deliver --as impl`,
        { BATON_SESSION_ID: execSession }
      );
      assert.equal(delivB.status, 0, `A 已闭环后同一接收方会话不应再触发串单阻塞: ${delivB.stderr}`);
      assert.match(delivB.stdout, /粘性锁自动释放|Affinity Lock Auto-Released/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('Case 2: 上一单仍活跃未终态时，同一接收方会话串单写操作仍被严格拦截', () => {
    const tmpDir = createTestRepo();
    const initSession = 'init-active-0001';
    const execSession = 'exec-active-0002';

    try {
      const idA = extractTicketId(runBaton(tmpDir, 'new impl task "活跃单A" --from coordinator', { BATON_SESSION_ID: initSession }).stdout);
      const idB = extractTicketId(runBaton(tmpDir, 'new impl task "活跃单B" --from coordinator', { BATON_SESSION_ID: initSession }).stdout);

      const recA = runBaton(
        tmpDir,
        `receipt ${idA} -n "## 状态 / 结论\n- **结论**：BLOCKED\n\n暂停" --evidence-note "waiting" --draft --as impl`,
        { BATON_SESSION_ID: execSession }
      );
      assert.equal(recA.status, 0);

      const recB = runBaton(
        tmpDir,
        `receipt ${idB} -n "## 状态 / 结论\n- **结论**：PASS\n\n抢单B" --evidence-note "ok" --deliver --as impl`,
        { BATON_SESSION_ID: execSession }
      );
      assert.notEqual(recB.status, 0);
      assert.match(recB.stderr + recB.stdout, /CROSS_TICKET_CONTAMINATION_BLOCKED/);
      assert.match(recB.stderr + recB.stdout, /baton cancel/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('Case 3: baton cancel 权限拦截、终态流转、自动解绑与 reopen 恢复', () => {
    const tmpDir = createTestRepo();
    const initSession = 'init-cancel-0001';
    const execSession = 'exec-cancel-0002';

    try {
      const idA = extractTicketId(runBaton(tmpDir, 'new impl task "待废弃工单A" --from coordinator', { BATON_SESSION_ID: initSession }).stdout);
      const idB = extractTicketId(runBaton(tmpDir, 'new impl task "替代工单B" --from coordinator', { BATON_SESSION_ID: initSession }).stdout);

      // 接收方锁定在 A 上
      const recA = runBaton(
        tmpDir,
        `receipt ${idA} -n "## 状态 / 结论\n- **结论**：BLOCKED\n\n阻塞" --evidence-note "blocked" --draft --as impl`,
        { BATON_SESSION_ID: execSession }
      );
      assert.equal(recA.status, 0);

      // 执行方越权作废 A -> 必须拦截
      const execCancel = runBaton(tmpDir, `cancel ${idA} -n "擅自取消" --as impl --force-session`, {
        BATON_SESSION_ID: execSession,
      });
      assert.notEqual(execCancel.status, 0);
      assert.match(execCancel.stderr + execCancel.stdout, /ROLE_ACTION_BLOCKED|ROLE_ACTION_VIOLATION/);

      // 发起方合法作废 A
      const initCancel = runBaton(tmpDir, `cancel ${idA} -n "方案已变更，由 ${idB} 替代" --as coordinator`, {
        BATON_SESSION_ID: initSession,
      });
      assert.equal(initCancel.status, 0, initCancel.stderr);
      assert.match(initCancel.stdout, /cancelled/);

      // A 作废后：状态看板待办为 0（仅剩 B），check 通过，禁止再 receipt/forward
      const checkRes = runBaton(tmpDir, `check ${idA}`, { BATON_SESSION_ID: initSession });
      assert.equal(checkRes.status, 0, checkRes.stderr);

      const postRecA = runBaton(
        tmpDir,
        `receipt ${idA} -n "## 状态 / 结论\n- **结论**：PASS\n\n迟来回执" --evidence-note "late" --deliver --as impl`,
        { BATON_SESSION_ID: execSession }
      );
      assert.notEqual(postRecA.status, 0);

      // 同一接收方会话无需 --force-ticket 即可接单 B
      const recB = runBaton(
        tmpDir,
        `receipt ${idB} -n "## 状态 / 结论\n- **结论**：PASS\n\n按新单交付" --evidence-note "ok" --deliver --as impl`,
        { BATON_SESSION_ID: execSession }
      );
      assert.equal(recB.status, 0, recB.stderr);

      // 误作废可通过 reopen 恢复为 forwarded
      const reopenA = runBaton(tmpDir, `reopen ${idA} -n "决定继续推进" --as coordinator`, {
        BATON_SESSION_ID: initSession,
      });
      assert.equal(reopenA.status, 0, reopenA.stderr);
      assert.match(reopenA.stdout, /cancelled → forwarded/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('Case 4: baton archive 门禁、--dry-run、单单/批量归档及 baton show 归档回查', () => {
    const tmpDir = createTestRepo();
    const initSession = 'init-arch-0001';
    const execSession = 'exec-arch-0002';

    try {
      const idActive = extractTicketId(runBaton(tmpDir, 'new impl task "活跃单" --from coordinator', { BATON_SESSION_ID: initSession }).stdout);
      const idCancel = extractTicketId(runBaton(tmpDir, 'new impl task "废弃单" --from coordinator', { BATON_SESSION_ID: initSession }).stdout);
      const idClosed = extractTicketId(runBaton(tmpDir, 'new impl task "完结单" --from coordinator', { BATON_SESSION_ID: initSession }).stdout);

      // 活跃单拒绝归档
      const archActive = runBaton(tmpDir, `archive ${idActive} --as coordinator`, { BATON_SESSION_ID: initSession });
      assert.notEqual(archActive.status, 0);

      // 作废 idCancel，闭环 idClosed
      assert.equal(runBaton(tmpDir, `cancel ${idCancel} -n "废弃" --as coordinator`, { BATON_SESSION_ID: initSession }).status, 0);
      assert.equal(
        runBaton(tmpDir, `receipt ${idClosed} -n "## 状态 / 结论\n- **结论**：PASS\n\n完成" --evidence-note "ok" --deliver --as impl`, { BATON_SESSION_ID: execSession }).status,
        0
      );
      assert.equal(runBaton(tmpDir, `accept ${idClosed} -n "闭环" --as coordinator`, { BATON_SESSION_ID: initSession }).status, 0);

      // dry-run 不迁移文件
      const dryRes = runBaton(tmpDir, `archive ${idCancel} --dry-run --as coordinator`, { BATON_SESSION_ID: initSession });
      assert.equal(dryRes.status, 0);
      assert.match(dryRes.stdout, /dry-run/);
      assert.ok(fs.existsSync(path.join(tmpDir, '.handoffs', 'handoffs', `${idCancel}.md`)));

      // 实际归档 idClosed（连同回执迁移到 archive/YYYY-MM/）
      const archOne = runBaton(tmpDir, `archive ${idClosed} -n "月度收纳" --as coordinator`, { BATON_SESSION_ID: initSession });
      assert.equal(archOne.status, 0, archOne.stderr);
      assert.equal(fs.existsSync(path.join(tmpDir, '.handoffs', 'handoffs', `${idClosed}.md`)), false);
      assert.equal(fs.existsSync(path.join(tmpDir, '.handoffs', 'receipts', `${idClosed}-resp.md`)), false);

      // baton show 仍可读到已归档工单
      const showArch = runBaton(tmpDir, `show ${idClosed}`, { BATON_SESSION_ID: initSession });
      assert.equal(showArch.status, 0, showArch.stderr);
      assert.match(showArch.stdout, /status: archived/);

      // --older-than 0d 批量归档剩余终态 (idCancel)，不触碰 idActive
      const batchArch = runBaton(tmpDir, 'archive --older-than 0d --as coordinator', { BATON_SESSION_ID: initSession });
      assert.equal(batchArch.status, 0, batchArch.stderr);
      assert.equal(fs.existsSync(path.join(tmpDir, '.handoffs', 'handoffs', `${idCancel}.md`)), false);
      assert.equal(fs.existsSync(path.join(tmpDir, '.handoffs', 'handoffs', `${idActive}.md`)), true);

      // 活跃看板应只剩 idActive（open = 1, total = 1）
      const statusJson = runBaton(tmpDir, 'status --json', { BATON_SESSION_ID: initSession });
      assert.equal(statusJson.status, 0);
      const parsed = JSON.parse(statusJson.stdout);
      assert.equal(parsed.open, 1);
      assert.equal(parsed.total, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('Case 5: baton wait 监听中的工单被 cancel 后应即时唤醒并 Exit 0', async () => {
    const tmpDir = createTestRepo();
    const initSession = 'init-wait-cancel-0001';

    try {
      const id = extractTicketId(runBaton(tmpDir, 'new impl task "监听中作废" --from coordinator', { BATON_SESSION_ID: initSession }).stdout);
      assert.equal(runBaton(tmpDir, `forward ${id} --no-wait --as coordinator`, { BATON_SESSION_ID: initSession }).status, 0);

      const waitChild = spawn(process.execPath, [CLI_PATH, 'wait', id, '--timeout', '15s', '--settle', '50ms'], {
        cwd: tmpDir,
        env: cleanupEnv({ BATON_SESSION_ID: initSession }),
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';
      waitChild.stdout.on('data', d => { stdout += d.toString('utf8'); });
      waitChild.stderr.on('data', d => { stderr += d.toString('utf8'); });

      await new Promise(r => setTimeout(r, 400));
      const cancelRes = runBaton(tmpDir, `cancel ${id} -n "取消不再等待" --as coordinator`, { BATON_SESSION_ID: initSession });
      assert.equal(cancelRes.status, 0, cancelRes.stderr);

      const exitCode = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waitChild.kill('SIGKILL');
          reject(new Error(`baton wait 未在 cancel 后按预期退出 (stdout=${stdout}, stderr=${stderr})`));
        }, 6000);
        waitChild.on('exit', code => {
          clearTimeout(timer);
          resolve(code);
        });
      });

      assert.equal(exitCode, 0, `wait 应在 cancel 后 Exit 0 唤醒 (stderr=${stderr})`);
      assert.match(stdout, /已终止|cancelled/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
