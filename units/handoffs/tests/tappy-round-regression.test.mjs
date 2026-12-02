import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync, spawn, spawnSync } from 'node:child_process';

const HANDOFF_BIN = path.resolve('units/handoffs/handoff.mjs');
const STATUS_BIN = path.resolve('units/handoffs/handoff-status.mjs');

function createTestRepo() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-tappy-reg-'));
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
    JSON.stringify({ mode: 'intra-repo', project: 'test', lanes: ['impl', 'audit'], types: ['task'], workspace_default: 'same', close_policy: 'sender' })
  );
  return tmpDir;
}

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
  const child = spawnSync(process.execPath, [HANDOFF_BIN, ...parseArgs(args)], { cwd: tmpDir, encoding: 'utf8', env });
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

describe('Tappy Consumer Review Regression Suite (P0-1 ~ P1-6)', () => {
  let tmpDir;
  beforeEach(() => { tmpDir = createTestRepo(); });
  afterEach(() => { if (tmpDir && fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true }); });

  it('P0-1: 显式传入旧轮次 -R1 执行写操作必须 Fail-Closed (STALE_ROUND_MISMATCH)，show 输出 STALE_ROUND_REDIRECT', () => {
    const initEnv = { BATON_SESSION_ID: 'sess-p01-init' };
    const auditEnv = { BATON_SESSION_ID: 'sess-p01-audit' };

    const idR1 = ticketIdFrom(runBaton(tmpDir, 'new audit task "P0-1 串单测试" --from impl', initEnv).stdout);
    const idR2 = idR1.replace(/-R1$/, '-R2');
    assert.equal(runBaton(tmpDir, `forward ${idR1} --no-wait`, initEnv).status, 0);
    assert.equal(runBaton(tmpDir, `reject ${idR1} -n "R1 驳回" --as audit`, auditEnv).status, 0);
    assert.equal(runBaton(tmpDir, `forward ${idR2} --no-wait`, initEnv).status, 0);

    // 1. 写操作显式传入旧轮次 -R1 必须硬拒绝
    const staleRej = runBaton(tmpDir, `reject ${idR1} -n "旧轮次误驳回" --as audit`, auditEnv);
    assert.notEqual(staleRej.status, 0, '旧轮次 reject 必须失败');
    assert.match(staleRej.stderr + staleRej.stdout, /STALE_ROUND_MISMATCH/);

    const staleRec = runBaton(
      tmpDir,
      `receipt ${idR1} -n "## 结论 (Verdict)\\n- **结论**：PASS" --deliver --auto-nonce --as audit --evidence-note "ok"`,
      auditEnv
    );
    assert.notEqual(staleRec.status, 0, '旧轮次 receipt 必须失败');
    assert.match(staleRec.stderr + staleRec.stdout, /STALE_ROUND_MISMATCH/);

    const staleFwd = runBaton(tmpDir, `forward ${idR1} --no-wait`, initEnv);
    assert.notEqual(staleFwd.status, 0, '旧轮次 forward 必须失败');
    assert.match(staleFwd.stderr + staleFwd.stdout, /STALE_ROUND_MISMATCH/);

    // 确认工单仍停留在 -R2，未被误演进为 -R3
    assert.ok(fs.existsSync(path.join(tmpDir, '.handoffs', 'handoffs', `${idR2}.md`)));
    assert.equal(fs.existsSync(path.join(tmpDir, '.handoffs', 'handoffs', `${idR1.replace(/-R1$/, '-R3')}.md`)), false);

    // 2. show 自动重定向时必须打印 STALE_ROUND_REDIRECT 警告，带 --strict-round 时拦截
    const showWarn = runBaton(tmpDir, `show ${idR1}`, auditEnv);
    assert.equal(showWarn.status, 0);
    assert.match(showWarn.stdout + showWarn.stderr, /STALE_ROUND_REDIRECT/);

    const showStrict = runBaton(tmpDir, `show ${idR1} --strict-round`, auditEnv);
    assert.notEqual(showStrict.status, 0);
    assert.match(showStrict.stderr + showStrict.stdout, /STALE_ROUND_MISMATCH/);
  });

  it('P0-2: 审计方对已驳回未重新 forward 的工单重复 reject 必须 Fail-Closed (ALREADY_REJECTED_AWAITING_REWORK)', () => {
    const initEnv = { BATON_SESSION_ID: 'sess-p02-init' };
    const auditEnv = { BATON_SESSION_ID: 'sess-p02-audit' };

    const idR1 = ticketIdFrom(runBaton(tmpDir, 'new audit task "P0-2 防重驳回测试" --from impl', initEnv).stdout);
    const idR2 = idR1.replace(/-R1$/, '-R2');
    assert.equal(runBaton(tmpDir, `forward ${idR1} --no-wait`, initEnv).status, 0);
    assert.equal(runBaton(tmpDir, `reject ${idR1} -n "R1 驳回" --as audit`, auditEnv).status, 0);

    // impl 尚未 forward 重派前，audit 再次对 -R2 reject 必须被硬拦截
    const doubleRej = runBaton(tmpDir, `reject ${idR2} -n "重复空刷" --as audit`, auditEnv);
    assert.notEqual(doubleRej.status, 0, '未重新 forward 前重复 reject 必须被拦截');
    assert.match(doubleRej.stderr + doubleRej.stdout, /ALREADY_REJECTED_AWAITING_REWORK/);
    assert.ok(fs.existsSync(path.join(tmpDir, '.handoffs', 'handoffs', `${idR2}.md`)));
    assert.equal(fs.existsSync(path.join(tmpDir, '.handoffs', 'handoffs', `${idR1.replace(/-R1$/, '-R3')}.md`)), false);
  });

  it('P0-3: 覆盖写回执产生 .bak.md 后再演进轮次，baton status 不得报假孤儿告警', () => {
    const initEnv = { BATON_SESSION_ID: 'sess-p03-init' };
    const auditEnv = { BATON_SESSION_ID: 'sess-p03-audit' };

    const idR1 = ticketIdFrom(runBaton(tmpDir, 'new audit task "P0-3 bak 孤儿告警测试" --from impl', initEnv).stdout);
    const idR2 = idR1.replace(/-R1$/, '-R2');
    assert.equal(runBaton(tmpDir, `forward ${idR1} --no-wait`, initEnv).status, 0);

    // 连续两次写 R1 回执以产生 -R1-resp.bak.md
    assert.equal(
      runBaton(tmpDir, `receipt ${idR1} -n "## 结论 (Verdict)\\n- **结论**：NO-GO 首次\\n## 证据\\n- 1" --as audit --evidence-note "a"`, auditEnv).status,
      0
    );
    assert.equal(
      runBaton(tmpDir, `receipt ${idR1} -n "## 结论 (Verdict)\\n- **结论**：NO-GO 覆盖\\n## 证据\\n- 2" --as audit --evidence-note "b"`, auditEnv).status,
      0
    );
    assert.ok(fs.existsSync(path.join(tmpDir, '.handoffs', 'receipts', `${idR1}-resp.bak.md`)));

    // 驳回演进为 -R2
    assert.equal(runBaton(tmpDir, `reject ${idR1} -n "R1 驳回" --as audit`, auditEnv).status, 0);

    // baton status 与 baton status --json 均不得包含 .bak.md 假孤儿告警
    const stText = runBaton(tmpDir, 'status', initEnv);
    assert.equal(stText.status, 0);
    assert.doesNotMatch(stText.stdout + stText.stderr, /回执找不到对应交接/);
    assert.doesNotMatch(stText.stdout + stText.stderr, /\.bak\.md/);

    const stJson = JSON.parse(runBaton(tmpDir, 'status --json', initEnv).stdout);
    assert.equal((stJson.warnings || []).filter(w => w.includes('.bak.md') || w.includes('回执找不到对应交接')).length, 0);
    assert.ok(fs.existsSync(path.join(tmpDir, '.handoffs', 'handoffs', `${idR2}.md`)));
  });

  it('P1-4: baton wait 捕获负向回执唤醒时严禁打印 结论: GO 或 baton close', async () => {
    const initEnv = { BATON_SESSION_ID: 'sess-p14-init' };
    const auditEnv = { BATON_SESSION_ID: 'sess-p14-audit' };

    const idR1 = ticketIdFrom(runBaton(tmpDir, 'new audit task "P1-4 负向唤醒文案测试" --from impl', initEnv).stdout);
    assert.equal(runBaton(tmpDir, `forward ${idR1} --no-wait`, initEnv).status, 0);

    // 启动后台 wait（短轮询 + 1s settle）
    const waitChild = new Promise((resolve) => {
      const cleanEnv = { ...process.env };
      delete cleanEnv.HANDOFF_LANE;
      const child = spawn(
        process.execPath,
        [HANDOFF_BIN, 'wait', idR1, '--interval', '1', '--settle', '1', '--timeout', '15'],
        {
          cwd: tmpDir,
          env: { ...cleanEnv, CI: 'true', BATON_NO_NOTIFY: '1', HANDOFF_STATUS_GATE: 'off', BATON_SESSION_ID: 'sess-p14-init' },
        }
      );
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', d => { stdout += d.toString(); });
      child.stderr.on('data', d => { stderr += d.toString(); });
      child.on('close', status => resolve({ status: status ?? 1, stdout, stderr }));
    });

    // 等待 1.2s 后提交负向回执（NO-GO）
    await new Promise(r => setTimeout(r, 1200));
    const recRes = runBaton(
      tmpDir,
      `receipt ${idR1} -n "## 结论 (Verdict)\\n- **结论**：NO-GO — 存在阻塞缺陷\\n## 证据\\n- test fail" --as audit --evidence-note "fail"`,
      auditEnv
    );
    assert.equal(recRes.status, 0, recRes.stderr);

    const waitRes = await waitChild;
    assert.equal(waitRes.status, 0, `wait should exit 0: ${waitRes.stderr}`);
    assert.doesNotMatch(waitRes.stdout, /结论:\s*GO/);
    assert.doesNotMatch(waitRes.stdout, /baton close/);
    assert.doesNotMatch(waitRes.stdout, /🎯 \[交付已就绪\]/);
    assert.match(waitRes.stdout, /baton forward/);
  });

  it('P1-5: cmdForward 重置 needs_change=false 且 baton status 展示最新一轮驳回理由', () => {
    const initEnv = { BATON_SESSION_ID: 'sess-p15-init' };
    const auditEnv = { BATON_SESSION_ID: 'sess-p15-audit' };

    const idR1 = ticketIdFrom(runBaton(tmpDir, 'new audit task "P1-5 多轮驳回摘要与重置" --from impl', initEnv).stdout);
    const idR2 = idR1.replace(/-R1$/, '-R2');
    const idR3 = idR1.replace(/-R1$/, '-R3');

    assert.equal(runBaton(tmpDir, `forward ${idR1} --no-wait`, initEnv).status, 0);
    assert.equal(runBaton(tmpDir, `reject ${idR1} -n "第一轮老理由_R1" --as audit`, auditEnv).status, 0);

    // 重新 forward R2 必须重置 needs_change: false
    assert.equal(runBaton(tmpDir, `forward ${idR2} --no-wait`, initEnv).status, 0);
    const r2Content = fs.readFileSync(path.join(tmpDir, '.handoffs', 'handoffs', `${idR2}.md`), 'utf8');
    assert.match(r2Content, /needs_change:\s*false/);
    assert.match(r2Content, /reject_count:\s*1/);

    // 审计方第 2 轮驳回（演进至 -R3）
    assert.equal(runBaton(tmpDir, `reject ${idR2} -n "第二轮最新理由_R2" --as audit`, auditEnv).status, 0);

    // baton status 必须显示最新一轮驳回理由，而非第一轮老理由
    const stRes = runBaton(tmpDir, 'status', initEnv);
    assert.equal(stRes.status, 0);
    assert.match(stRes.stdout, /第二轮最新理由_R2/);
    assert.doesNotMatch(stRes.stdout, /第一轮老理由_R1/);
    assert.ok(fs.existsSync(path.join(tmpDir, '.handoffs', 'handoffs', `${idR3}.md`)));
  });

  it('P1-6: 发起方会话 (origin_session + from_lane) 执行 baton show 不得输出红色 SESSION_TICKET_LANE_MISMATCH', () => {
    const initEnv = { BATON_SESSION_ID: 'sess-p16-init' };
    const idR1 = ticketIdFrom(runBaton(tmpDir, 'new audit task "P1-6 发起方只读巡检" --from impl', initEnv).stdout);
    assert.equal(runBaton(tmpDir, 'lane impl', initEnv).status, 0);
    assert.equal(runBaton(tmpDir, `forward ${idR1} --no-wait`, initEnv).status, 0);

    const shown = runBaton(tmpDir, `show ${idR1}`, initEnv);
    assert.equal(shown.status, 0);
    assert.doesNotMatch(shown.stdout + shown.stderr, /SESSION_TICKET_LANE_MISMATCH/);
    // 仍保留只读预检信息提示（兼容 receiver-lane-preflight.test.mjs）
    assert.match(shown.stdout, /RECEIVER_LANE_MISMATCH/);
  });
});
