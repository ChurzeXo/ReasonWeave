import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync, spawnSync } from 'node:child_process';

const HANDOFF_BIN = path.resolve('units/handoffs/handoff.mjs');

function createWorktreeTestRepo() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-wt-cleanup-'));
  execSync('git init -b main', { cwd: tmpDir, stdio: 'ignore' });
  execSync('git config user.name "Test Runner"', { cwd: tmpDir, stdio: 'ignore' });
  execSync('git config user.email "test@example.com"', { cwd: tmpDir, stdio: 'ignore' });
  fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Test Repo\n');
  execSync('git add README.md && git commit -m "init"', { cwd: tmpDir, stdio: 'ignore' });

  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'handoffs'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'receipts'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'logs'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', '.sessions'), { recursive: true });
  fs.writeFileSync(
    path.join(tmpDir, '.handoffs', '.handoff-hub.json'),
    JSON.stringify({
      mode: 'intra-repo',
      project: 'wt-cleanup',
      lanes: ['arch', 'impl', 'audit', 'coordinator'],
      types: ['task', 'bug', 'feature', 'continuation'],
      workspace_default: 'same',
      close_policy: 'sender',
    })
  );
  execSync('git add .handoffs/.handoff-hub.json && git commit -m "add hub config"', { cwd: tmpDir, stdio: 'ignore' });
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

function scopeShow(tmpDir, id) {
  const res = spawnSync(process.execPath, [path.resolve('units/worktree/worktree.mjs'), 'scope', 'show', id, '--json'], { cwd: tmpDir, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout).scope;
}

function branchExists(tmpDir, branch) {
  const res = spawnSync('git', ['rev-parse', '--verify', `refs/heads/${branch}`], { cwd: tmpDir, encoding: 'utf8' });
  return res.status === 0;
}

describe('Worktree & .handoffs cancel/archive residue prevention', () => {
  let tmpDir;

  beforeEach(() => {
    tmpDir = createWorktreeTestRepo();
  });

  afterEach(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('1. baton cancel 对干净的 worktree 工单默认自动安全回收工作区与分支，并同步清理接收方会话粘性锁', () => {
    const sInit = '01a23c03-1111-4111-8111-111111111101';
    const sRecv = '01a23c03-2222-4222-8222-222222222202';

    const rNew = runBaton(tmpDir, ['new', 'impl', 'task', '范围混杂待作废', '--from', 'coordinator', '--tag', 'laya/scene', '--workspace', 'worktree'], { BATON_SESSION_ID: sInit });
    assert.equal(rNew.status, 0, rNew.stderr);
    const id = ticketIdFrom(rNew.stdout);
    assert.match(id, /laya-scene-R1$/, '含斜杠的 --tag 必须被安全归一化');

    assert.equal(runBaton(tmpDir, ['forward', id, '--no-wait', '--as', 'coordinator'], { BATON_SESSION_ID: sInit }).status, 0);
    const wtDir = path.join(tmpDir, '.worktrees', id);
    assert.ok(fs.existsSync(wtDir), 'forward 应分配隔离 worktree');
    assert.ok(branchExists(tmpDir, `ticket/${id}`), 'forward 应创建临时分支');

    // 接收方登记草稿回执以绑定会话粘性锁
    runBaton(tmpDir, ['lane', 'impl'], { BATON_SESSION_ID: sRecv });
    const rDraft = runBaton(tmpDir, ['receipt', id, '-n', '## 状态 / 结论\n- **结论**：INCOMPLETE\n进行中', '--evidence-note', 'wip'], { BATON_SESSION_ID: sRecv });
    assert.equal(rDraft.status, 0, rDraft.stderr);
    const recvSessFile = path.join(tmpDir, '.handoffs', '.sessions', `${sRecv}.json`);
    assert.equal(JSON.parse(fs.readFileSync(recvSessFile, 'utf8')).bound_ticket, id);

    // 不传 --prune-worktree，干净 worktree 应在 cancel 时自动安全回收
    const rCancel = runBaton(tmpDir, ['cancel', id, '-n', '范围混杂作废重开', '--as', 'coordinator'], { BATON_SESSION_ID: sInit });
    assert.equal(rCancel.status, 0, rCancel.stderr);
    assert.equal(fs.existsSync(wtDir), false, '干净 worktree 应在 cancel 时自动清理');
    assert.equal(branchExists(tmpDir, `ticket/${id}`), false, '未产生未合并提交的临时分支应同步清理');
    assert.equal(JSON.parse(fs.readFileSync(recvSessFile, 'utf8')).bound_ticket || '', '', '作废后接收方会话粘性锁应同步解绑');
  });

  it('2. baton cancel 对存在未提交改动的 worktree 默认安全保留不丢稿；加 --prune-worktree 才强删', () => {
    const sInit = '01a23c03-3333-4333-8333-333333333301';
    const rNew = runBaton(tmpDir, ['new', 'impl', 'task', '脏工作区保护', '--from', 'coordinator', '--workspace', 'worktree'], { BATON_SESSION_ID: sInit });
    const id = ticketIdFrom(rNew.stdout);
    assert.equal(runBaton(tmpDir, ['forward', id, '--no-wait', '--as', 'coordinator'], { BATON_SESSION_ID: sInit }).status, 0);

    const wtDir = path.join(tmpDir, '.worktrees', id);
    fs.writeFileSync(path.join(wtDir, 'uncommitted.txt'), 'unsaved work');

    // 不带 --prune-worktree：必须安全保留脏 worktree
    const rCancelSafe = runBaton(tmpDir, ['cancel', id, '-n', '保留未提交改动核查', '--as', 'coordinator'], { BATON_SESSION_ID: sInit });
    assert.equal(rCancelSafe.status, 0, rCancelSafe.stderr);
    assert.ok(fs.existsSync(wtDir), '有未提交改动的 worktree 不得被默认静默强删');

    // 显式 --prune-worktree 或 archive --prune-worktree 才强删
    const rArchForce = runBaton(tmpDir, ['archive', id, '--prune-worktree', '--as', 'coordinator'], { BATON_SESSION_ID: sInit });
    assert.equal(rArchForce.status, 0, rArchForce.stderr);
    assert.equal(fs.existsSync(wtDir), false, '显式 --prune-worktree 应强制清理脏 worktree');
    assert.equal(branchExists(tmpDir, `ticket/${id}`), false);
  });

  it('3. baton cancel --archive 一步作废并迁入 archive/YYYY-MM/，不留活跃目录堆积；多轮 worktree 一并回收', () => {
    const sInit = '01a23c03-4444-4444-8444-444444444401';
    const sRecv = '01a23c03-5555-4555-8555-555555555502';

    const rNew = runBaton(tmpDir, ['new', 'impl', 'task', '作废并一步归档', '--from', 'coordinator', '--workspace', 'worktree'], { BATON_SESSION_ID: sInit });
    const idR1 = ticketIdFrom(rNew.stdout);
    assert.equal(runBaton(tmpDir, ['forward', idR1, '--no-wait', '--as', 'coordinator'], { BATON_SESSION_ID: sInit }).status, 0);

    // 模拟 R1 交付 -> 驳回演进到 R2 -> forward R2
    runBaton(tmpDir, ['lane', 'impl'], { BATON_SESSION_ID: sRecv });
    assert.equal(runBaton(tmpDir, ['receipt', idR1, '-n', '## 状态 / 结论\n- **结论**：PASS\nR1', '--deliver', '--evidence-note', 'r1'], { BATON_SESSION_ID: sRecv }).status, 0);
    assert.equal(runBaton(tmpDir, ['reject', idR1, '-n', '拆分重开', '--as', 'coordinator'], { BATON_SESSION_ID: sInit }).status, 0);
    const idR2 = idR1.replace(/-R1$/, '-R2');
    assert.equal(runBaton(tmpDir, ['forward', idR2, '--no-wait', '--as', 'coordinator'], { BATON_SESSION_ID: sInit }).status, 0);

    assert.ok(fs.existsSync(path.join(tmpDir, '.worktrees', idR1)), 'R1 worktree 存在');
    assert.ok(fs.existsSync(path.join(tmpDir, '.worktrees', idR2)), 'R2 worktree 存在');

    // cancel --archive 应作废、清理 R1 与 R2 干净 worktree，并将工单与回执迁入 archive
    const rCancelArch = runBaton(tmpDir, ['cancel', idR2, '-n', '范围混杂作废重开', '--archive', '--as', 'coordinator'], { BATON_SESSION_ID: sInit });
    assert.equal(rCancelArch.status, 0, `${rCancelArch.stderr}\n${rCancelArch.stdout}`);
    assert.equal(fs.existsSync(path.join(tmpDir, '.worktrees', idR1)), false, 'R1 worktree 应被清理');
    assert.equal(fs.existsSync(path.join(tmpDir, '.worktrees', idR2)), false, 'R2 worktree 应被清理');
    assert.equal(fs.existsSync(path.join(tmpDir, '.handoffs', 'handoffs', `${idR2}.md`)), false, '活跃 handoffs 目录不应残留');
    assert.equal(fs.existsSync(path.join(tmpDir, '.handoffs', 'receipts', `${idR2}-resp.md`)), false, '活跃 receipts 目录不应残留');

    const rShowArch = runBaton(tmpDir, ['show', idR2], { BATON_SESSION_ID: sInit });
    assert.equal(rShowArch.status, 0, rShowArch.stderr);
    assert.match(rShowArch.stdout, /status:\s*archived/);
  });

  it('4. impl->impl 同 lane 场景下 baton progress 同样严格隔离发起方与接收方', () => {
    const sInit = '01a23c03-6666-4666-8666-666666666601';
    const sRecv = '01a23c03-7777-4777-8777-777777777702';

    const rNew = runBaton(tmpDir, ['new', 'impl', 'task', '同 lane 进度隔离', '--from', 'impl'], { BATON_SESSION_ID: sInit });
    const id = ticketIdFrom(rNew.stdout);
    runBaton(tmpDir, ['forward', id, '--no-wait'], { BATON_SESSION_ID: sInit });

    // 发起方锁定 impl 后尝试追加 progress 必须被拒
    runBaton(tmpDir, ['lane', 'impl'], { BATON_SESSION_ID: sInit });
    const rInitProg = runBaton(tmpDir, ['progress', id, '--as', 'impl', '--state', 'in_progress', '--summary', '发起方越权写进度'], { BATON_SESSION_ID: sInit });
    assert.equal(rInitProg.status, 1, '发起方即使锁定 impl 也禁止越权追加接收方 progress');
    assert.match(rInitProg.stderr, /ROLE_ACTION_BLOCKED|CROSS_LANE_IMPERSONATION_BLOCKED/);

    // 接收方锁定 impl 追加 progress 必须放行
    runBaton(tmpDir, ['lane', 'impl'], { BATON_SESSION_ID: sRecv });
    const rRecvProg = runBaton(tmpDir, ['progress', id, '--as', 'impl', '--state', 'in_progress', '--summary', '接收方合法记录进度'], { BATON_SESSION_ID: sRecv });
    assert.equal(rRecvProg.status, 0, rRecvProg.stderr);
  });

  it('5. 认领 worktree 工单后自动移交写者锁：owner/session 切到接收方（ADR-0040）', () => {
    const sInit = '01a23c03-8888-4888-8888-888888888801';
    const sRecv = '01a23c03-9999-4999-8999-999999999902';

    const rNew = runBaton(tmpDir, ['new', 'impl', 'task', '写者锁移交', '--from', 'coordinator', '--workspace', 'worktree'], { BATON_SESSION_ID: sInit });
    assert.equal(rNew.status, 0, rNew.stderr);
    const id = ticketIdFrom(rNew.stdout);

    assert.equal(runBaton(tmpDir, ['forward', id, '--no-wait', '--as', 'coordinator'], { BATON_SESSION_ID: sInit }).status, 0);
    assert.ok(fs.existsSync(path.join(tmpDir, '.worktrees', id)), 'forward 应分配隔离 worktree');

    // forward 后：owner=接收方 lane，session 留空（接收方会话彼时未知）
    const beforeScope = scopeShow(tmpDir, id);
    assert.equal(beforeScope.owner, 'impl');
    assert.equal(beforeScope.writerSession || '', '');

    // 接收方回执 → 触发 claimAssigneeSession 自动移交写者锁
    runBaton(tmpDir, ['lane', 'impl'], { BATON_SESSION_ID: sRecv });
    const rReceipt = runBaton(tmpDir, ['receipt', id, '-n', '## 状态 / 结论\n- **结论**：INCOMPLETE\n进行中', '--evidence-note', 'wip'], { BATON_SESSION_ID: sRecv });
    assert.equal(rReceipt.status, 0, rReceipt.stderr);

    const afterScope = scopeShow(tmpDir, id);
    assert.equal(afterScope.owner, 'impl');
    assert.equal(afterScope.writerSession, sRecv, '认领后 writerSession 应切到接收方会话');
  });
});

it('policy forwarding requires scope before transition and reuses the registered checkout', () => {
  const root = createWorktreeTestRepo();
  try {
    const env = {BATON_SESSION_ID:'policy-creator'};
    const run = (...args) => runBaton(root,args,env);
    fs.mkdirSync(path.join(root,'.reasonweave'));
    fs.writeFileSync(path.join(root,'.reasonweave','delivery.json'),JSON.stringify({
      version:1,repository:'acme/app',base:'trunk',maxActive:1,gates:[],checks:['test'],
    }));
    fs.writeFileSync(path.join(root,'.gitignore'),'.worktrees/\n');
    execSync('git remote add origin https://github.com/acme/app.git && git update-ref refs/remotes/origin/trunk HEAD',{cwd:root});
    const id = ticketIdFrom(run('new','impl','task','policy','--from','coordinator','--workspace','worktree').stdout);
    const ticket = () => fs.readFileSync(path.join(root,'.handoffs','handoffs',id+'.md'),'utf8');
    const forward = (...flags) => run('forward',id,'--as','coordinator','--no-wait',...flags);
    const bad = forward();
    assert.equal(bad.status,1,bad.stdout);
    assert.match(bad.stderr,/WORKSPACE_BLOCKED/);
    assert.match(ticket(),/status: draft/);
    for (let i=0;i<2;i++) {
      const good = forward('--scope','src/**','--base','origin/trunk');
      assert.equal(good.status,0,good.stderr);
      assert.match(ticket(),/status: forwarded/);
      assert.deepEqual(fs.readdirSync(path.join(root,'.worktrees')),[id]);
    }
    const wrong = forward('--scope','other/**','--base','origin/trunk');
    assert.equal(wrong.status,1);
    assert.match(wrong.stderr,/OWNER_OR_SCOPE_MISMATCH/);
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
});
