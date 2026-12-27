import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execSync, execFileSync, spawn } from 'node:child_process';

const HANDOFF_BIN = path.resolve('units/handoffs/handoff.mjs');
const CURRENT_BATON_VERSION = fs.readFileSync(path.resolve('units/handoffs/VERSION.md'), 'utf8').trim().split('\n')[0].match(/v?(\d+\.\d+\.\d+)/)[1];

function createTestRepo(seed=true) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-audit-test-'));
  // init git repo
  execSync('git init -b main', { cwd: tmpDir, stdio: 'ignore' });
  execSync('git config user.name "Test Runner"', { cwd: tmpDir, stdio: 'ignore' });
  execSync('git config user.email "test@example.com"', { cwd: tmpDir, stdio: 'ignore' });
  fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Test Repo\n');
  if(seed) execSync('git add README.md && git commit -m "initial commit"', { cwd: tmpDir, stdio: 'ignore' });

  // init intra-repo baton hub
  const hubConfig = {
    mode: 'intra-repo',
    project: 'test-project',
    targets: ['core'],
    lanes: ['impl', 'audit'],
    types: ['task', 'bug', 'feature'],
    workspace_default: 'same',
    close_policy: 'sender'
  };
  fs.mkdirSync(path.join(tmpDir, '.handoffs'), { recursive: true });
  fs.writeFileSync(path.join(tmpDir, '.handoffs', '.handoff-hub.json'), JSON.stringify(hubConfig, null, 2));
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'handoffs'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'receipts'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'logs'), { recursive: true });

  return tmpDir;
}


function extractTicketId(str) {
  if (!str) return null;
  const m0 = str.match(/(?:Created Intra-Repo Baton|已创建仓内交接)\s+([A-Za-z0-9_-]+)/);
  if (m0) return m0[1];
  const m1 = str.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/);
  if (m1) return m1[1];
  const m2 = str.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:-\d{2})?(?:-R\d+)?)/i);
  if (m2) return m2[1];
  const m3 = str.match(/(session-[A-Za-z0-9_-]+?(?:-R\d+)?)(?=[\s\]'")\r\n]|$)/i);
  if (m3) return m3[1];
  return null;
}
// 不经 /bin/sh 直接传参：shell 是否 exec 优化决定子进程 ppid，CI runner 与本地不同会让
// ppid-<pid> 会话 ID 在 new 与 prompt 之间漂移，触发误拦截。引号参数在此显式拆解。
function splitCliArgs(str) {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(str)) !== null) {
    out.push(m[1] !== undefined ? m[1] : (m[2] !== undefined ? m[2] : m[3]));
  }
  return out;
}

function runBaton(tmpDir, args, extraEnv = {}) {
  const asMatch = args.match(/--as\s+([a-zA-Z0-9_-]+)/);
  const defaultLane = asMatch ? asMatch[1] : 'audit';
  const cleanEnv = { ...process.env };
  delete cleanEnv.BATON_SESSION_ID;
  delete cleanEnv.ANTIGRAVITY_CONVERSATION_ID;
  delete cleanEnv.CURSOR_CONVERSATION_ID;
  delete cleanEnv.CLAUDE_CONVERSATION_ID;
  delete cleanEnv.CLAUDE_SESSION_ID;
  delete cleanEnv.WORKBUDDY_CONVERSATION_ID;
  delete cleanEnv.WORKBUDDY_SESSION_ID;
  delete cleanEnv.CODEBUDDY_CONVERSATION_ID;
  delete cleanEnv.CODEBUDDY_SESSION_ID;
  delete cleanEnv.CODEBUDDY_SANDBOX_BROKER_SESSION_ID;
  delete cleanEnv.WORKBUDDY_SANDBOX_BROKER_SESSION_ID;
  delete cleanEnv.WINDSURF_CONVERSATION_ID;
  delete cleanEnv.TERM_SESSION_ID;
  delete cleanEnv.SESSION_ID;
  delete cleanEnv.BAGGAGE;
  delete cleanEnv.BATON_ID_FORMAT;
  const hasTestSession = Boolean(
    extraEnv.BATON_SESSION_ID ||
    extraEnv.CODEBUDDY_SESSION_ID ||
    extraEnv.CODEBUDDY_CONVERSATION_ID ||
    extraEnv.CODEBUDDY_SANDBOX_BROKER_SESSION_ID ||
    extraEnv.WORKBUDDY_SANDBOX_BROKER_SESSION_ID ||
    extraEnv.CLAUDE_SESSION_ID ||
    extraEnv.WORKBUDDY_SESSION_ID ||
    extraEnv.BAGGAGE
  );
  const envObj = { ...cleanEnv, CI: 'true', BATON_NO_NOTIFY: '1', HANDOFF_STATUS_GATE: 'off', HANDOFF_LANE: defaultLane, ...extraEnv };
  if (!('BATON_ID_FORMAT' in extraEnv)) {
    envObj.BATON_ID_FORMAT = hasTestSession ? 'session' : 'timestamp';
  } else if (extraEnv.BATON_ID_FORMAT === undefined) {
    delete envObj.BATON_ID_FORMAT;
  }
  try {
    const out = execFileSync('node', [HANDOFF_BIN, ...splitCliArgs(args)], {
      cwd: tmpDir,
      encoding: 'utf-8',
      env: envObj
    });
    return { status: 0, stdout: out, stderr: '' };
  } catch (err) {
    return {
      status: err.status ?? 1,
      stdout: err.stdout ? err.stdout.toString() : '',
      stderr: err.stderr ? err.stderr.toString() : ''
    };
  }
}

describe('Agent Baton: Audit Receipt & Nonce Lifecycle Test Suite', () => {
  let tmpDir;

  beforeEach(t => {
    tmpDir = createTestRepo(!t.name.startsWith("17."));
  });

  afterEach(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('1. 派发 audit 工单自动生成 Audit Nonce，show 与 status --for audit 可见', () => {
    const res = runBaton(tmpDir, 'new audit task "审计 Redmi 12C 驱动" --from impl');
    assert.equal(res.status, 0, `new should succeed: ${res.stderr}\n${res.stdout}`);
    const match = res.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/);
    assert.ok(match, '应匹配到工单 ID');
    const id = match[1];

    // check show
    const showRes = runBaton(tmpDir, `show ${id}`);
    assert.equal(showRes.status, 0);
    assert.match(showRes.stdout, /audit_nonce:/);

    // check show --nonce
    const nonceRes = runBaton(tmpDir, `show ${id} --nonce`);
    assert.equal(nonceRes.status, 0);
    const nonce = nonceRes.stdout.trim();
    assert.ok(nonce.length >= 16, `nonce 应具备有效长度: ${nonce}`);

    // check status --for audit contains Nonce
    const statusForAudit = runBaton(tmpDir, 'status --for audit');
    assert.equal(statusForAudit.status, 0);
    assert.ok(statusForAudit.stdout.includes(nonce), 'status --for audit 应展示 nonce');
  });

  it('2. to_lane=audit 提交回执强制核验 Nonce：缺 Nonce、伪造 Nonce 或跨工单 Nonce 均硬拒', () => {
    const res1 = runBaton(tmpDir, 'new audit task "任务 1" --from impl');
    const id1 = res1.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    const res2 = runBaton(tmpDir, 'new audit task "任务 2" --from impl');
    const id2 = res2.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];

    const nonce1 = runBaton(tmpDir, `show ${id1} --nonce`).stdout.trim();
    const nonce2 = runBaton(tmpDir, `show ${id2} --nonce`).stdout.trim();

    // 缺少 nonce 提交回执
    const noNonce = runBaton(tmpDir, `receipt ${id1} -n "## 状态 / 结论\\n- **结论**：PASS" --evidence-paths "README.md"`);
    assert.notEqual(noNonce.status, 0, '缺 nonce 应被拒绝');
    assert.match(noNonce.stderr + noNonce.stdout, /Audit Nonce/);

    // 伪造 nonce 提交回执
    const fakeNonce = runBaton(tmpDir, `receipt ${id1} -n "## 状态 / 结论\\n- **结论**：PASS" --audit-nonce "fake-nonce-12345" --evidence-paths "README.md"`);
    assert.notEqual(fakeNonce.status, 0, '伪造 nonce 应被拒绝');
    assert.match(fakeNonce.stderr + fakeNonce.stdout, /Audit Nonce/);

    // 跨工单 nonce 提交回执（用 task 2 的 nonce 填给 task 1）
    const crossNonce = runBaton(tmpDir, `receipt ${id1} -n "## 状态 / 结论\\n- **结论**：PASS" --audit-nonce "${nonce2}" --evidence-paths "README.md"`);
    assert.notEqual(crossNonce.status, 0, '跨工单 nonce 应被拒绝');
    assert.match(crossNonce.stderr + crossNonce.stdout, /Audit Nonce/);

    // 正确 nonce 提交回执
    const valid = runBaton(tmpDir, `receipt ${id1} -n "## 状态 / 结论\\n- **结论**：PASS" --audit-nonce "${nonce1}" --evidence-paths "README.md"`);
    assert.equal(valid.status, 0, `正确 nonce 提交应成功: ${valid.stderr}`);
  });

  it('3. INCOMPLETE / NO-GO 审计回执状态一致性与防抢跑交付拦截', () => {
    const res = runBaton(tmpDir, 'new audit task "真机验收" --from impl');
    const id = res.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    const nonce = runBaton(tmpDir, `show ${id} --nonce`).stdout.trim();

    // 提交受阻回执（INCOMPLETE / NO-GO，缺失真机条件）
    const receiptContent = `## 状态 / 结论\\n- **结论**：INCOMPLETE / NO-GO\\n- **说明**：缺失 Redmi 12C 真机环境，挂起等待。`;
    const rRes = runBaton(tmpDir, `receipt ${id} -n "${receiptContent}" --audit-nonce "${nonce}" --evidence-note "真机缺席挂起"`);
    assert.equal(rRes.status, 0, `受阻回执登记应成功: ${rRes.stderr}`);

    // 验证工单、回执和 journal 状态一致性：needs_change 必须为 true
    const showRes = runBaton(tmpDir, `show ${id}`);
    assert.match(showRes.stdout, /needs_change:\s*true/);

    const ticketPath = path.join(tmpDir, '.handoffs', 'handoffs', `${id}.md`);
    const receiptPath = path.join(tmpDir, '.handoffs', 'receipts', `${id}-resp.md`);
    const ticketContent = fs.readFileSync(ticketPath, 'utf-8');
    const receiptActual = fs.readFileSync(receiptPath, 'utf-8');

    assert.match(ticketContent, /needs_change:\s*true/);
    assert.match(receiptActual, /needs_change:\s*true/);

    // 验证 state-journal.jsonl 记录
    const journalPath = path.join(tmpDir, '.handoffs', 'logs', 'state-journal.jsonl');
    const journalLines = fs.readFileSync(journalPath, 'utf-8').trim().split('\n').map(JSON.parse);
    const receiptEvent = journalLines.find(e => e.op === 'receipt' && e.id === id);
    assert.ok(receiptEvent, 'journal 应包含 receipt 事件');
    assert.equal(receiptEvent.needs_change, true, 'journal 中 needs_change 必须为 true');

    // 验证 status 展现：必须分流至 recvBlocked（审计未通过/受阻待处理），不得分流至 recvReady（待终态交付）
    const statusForAudit = runBaton(tmpDir, 'status --for audit');
    assert.equal(statusForAudit.status, 0);
    assert.match(statusForAudit.stdout, /(?:审计未通过\/受阻待处理|Incomplete \/ Blocked \/ Revision Needed)/);
    assert.doesNotMatch(statusForAudit.stdout, /(?:已写回执待终态交付|Draft receipts awaiting final delivery)/);
    assert.match(statusForAudit.stdout, /(?:严禁执行 deliver|do not deliver)/);

    // 验证全局 status 不报超时告警
    const globalStatus = runBaton(tmpDir, 'status');
    assert.doesNotMatch(globalStatus.stdout, /(?:received 超时|received >10m without deliver)/);

    // 验证 deliver 强拦截：严禁将 INCOMPLETE / NO-GO 或 needs_change:true 标记 deliver
    const deliverRes = runBaton(tmpDir, `deliver ${id}`);
    assert.notEqual(deliverRes.status, 0, 'deliver 必须被硬性拒绝');
    assert.match(deliverRes.stderr + deliverRes.stdout, /(?:拒绝交付|禁止交付|未通过|严禁执行 deliver)/);
  });

  it('4. 审计方（to_lane=audit）可直接对 forwarded 工单执行 reject 打回整改并轮转 Nonce', () => {
    const res = runBaton(tmpDir, 'new audit task "待整改任务" --from impl');
    const id = res.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    const initialNonce = runBaton(tmpDir, `show ${id} --nonce`).stdout.trim();

    // 先转递工单，使其确定处于 forwarded 状态
    const forwardRes = runBaton(tmpDir, `forward ${id} --no-wait`);
    assert.equal(forwardRes.status, 0);

    const showForwarded = runBaton(tmpDir, `show ${id}`);
    assert.match(showForwarded.stdout, /status:\s*forwarded/);

    // 审计方直接打回整改（必须成功驳回，严禁静默报已是 forwarded 跳过）
    const rejectRes = runBaton(tmpDir, `reject ${id} -n "缺少真机环境与自动化测试用例" --by audit`);
    assert.equal(rejectRes.status, 0, `reject 应成功: ${rejectRes.stderr}\n${rejectRes.stdout}`);
    assert.match(rejectRes.stdout, /已驳回退回/);
    assert.doesNotMatch(rejectRes.stdout, /跳过/);

    const showAfterReject = runBaton(tmpDir, `show ${id}`);
    assert.match(showAfterReject.stdout, /rejected_at:/);
    assert.match(showAfterReject.stdout, /rejected_by:\s*audit/);
    assert.match(showAfterReject.stdout, /reject_count:\s*1/);
    assert.match(showAfterReject.stdout, /needs_change:\s*true/);

    // 驳回后生成的回执文件合规且 check <id> 必须通过
    const checkAfterReject = runBaton(tmpDir, `check ${id}`);
    assert.equal(checkAfterReject.status, 0, `check 应通过: ${checkAfterReject.stderr}\n${checkAfterReject.stdout}`);

    // status --for audit 应显示在「我方已驳回退回」，且不得出现在「待 audit 处理」
    const statusForAudit = runBaton(tmpDir, 'status --for audit');
    assert.match(statusForAudit.stdout, /(?:我方已驳回退回|My rejections awaiting revision)/i);
    assert.doesNotMatch(statusForAudit.stdout, /(?:待 audit 处理|Pending for audit)/i);

    // 此时 status --for impl 应将工单视作收到驳回待整改
    const statusForImpl = runBaton(tmpDir, 'status --for impl');
    assert.match(statusForImpl.stdout, /(?:收到驳回待整改|Rejections received awaiting revision)/i);

    // 驳回已自动轮转 Audit Nonce
    const newNonce = runBaton(tmpDir, `show ${id} --nonce`).stdout.trim();
    assert.notEqual(newNonce, initialNonce, 'reject 必须轮转并生成新的 audit_nonce');

    // impl 执行 forward（如挂起监听），在尚未完成交付前，绝不可误入待 audit 处理
    const idR2 = id.replace(/-R\d+$/, '-R2');
    const reforwardRes = runBaton(tmpDir, `forward ${idR2} --no-wait`, { HANDOFF_LANE: 'impl' });
    assert.equal(reforwardRes.status, 0);

    const statusAfterReforward = runBaton(tmpDir, 'status --for audit');
    assert.match(statusAfterReforward.stdout, /(?:我方已驳回退回|My rejections awaiting revision)/i);
    assert.doesNotMatch(statusAfterReforward.stdout, /(?:待 audit 处理|Pending for audit)/i);
  });

  it('5. baton check <id> 单工单定向校验与 --fix 历史漂移自愈', () => {
    const res = runBaton(tmpDir, 'new audit task "定向校验与修复" --from impl');
    const id = res.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    const nonce = runBaton(tmpDir, `show ${id} --nonce`).stdout.trim();

    // 先写一份正常回执
    const rRes = runBaton(tmpDir, `receipt ${id} -n "## 状态 / 结论\\n- **结论**：PASS" --audit-nonce "${nonce}" --evidence-paths "README.md"`);
    assert.equal(rRes.status, 0);

    // 单工单定向 check 应顺利通过
    const checkSingle = runBaton(tmpDir, `check ${id}`);
    assert.equal(checkSingle.status, 0, `check ${id} 应通过: ${checkSingle.stderr}\n${checkSingle.stdout}`);

    // 人为模拟历史数据漂移：回执文件被人为改成 needs_change: true，但工单文件仍为 false
    const receiptPath = path.join(tmpDir, '.handoffs', 'receipts', `${id}-resp.md`);
    let rContent = fs.readFileSync(receiptPath, 'utf-8');
    rContent = rContent.replace('needs_change: false', 'needs_change: true');
    fs.writeFileSync(receiptPath, rContent, 'utf-8');

    // 此时 check 应该能检测出漂移
    const checkDrift = runBaton(tmpDir, `check ${id}`);
    assert.notEqual(checkDrift.status, 0, '检测到 needs_change 漂移时 check 应当报错');
    assert.match(checkDrift.stderr + checkDrift.stdout, /needs_change 不一致/);

    // 运行 baton check <id> --fix 进行自愈
    const fixRes = runBaton(tmpDir, `check ${id} --fix`);
    assert.equal(fixRes.status, 0, `check --fix 应执行成功: ${fixRes.stderr}\n${fixRes.stdout}`);
    assert.match(fixRes.stdout, /已安全修复 needs_change 一致性/);

    // 验证工单文件已同步修复为 true
    const ticketPath = path.join(tmpDir, '.handoffs', 'handoffs', `${id}.md`);
    const fixedTicket = fs.readFileSync(ticketPath, 'utf-8');
    assert.match(fixedTicket, /needs_change:\s*true/);

    // 再次定向 check 应完全通过
    const checkAfterFix = runBaton(tmpDir, `check ${id}`);
    assert.equal(checkAfterFix.status, 0, '修复后定向 check 应恢复 exit 0');
  });

  it('6. Double-Blind (物理双盲) Fail-Closed 门禁与思维链脱敏验证', () => {
    const res = runBaton(tmpDir, 'new audit task "双盲脱敏测试" --from impl');
    const id = res.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    const ticketPath = path.join(tmpDir, '.handoffs', 'handoffs', `${id}.md`);

    // 1. 无验收判据时运行 forward --blind，必须 Fail-Closed 报错退出
    let content = fs.readFileSync(ticketPath, 'utf-8');
    content = content.replace(/## 验收判据[\s\S]*?(?=\n## |$)/, '');
    fs.writeFileSync(ticketPath, content, 'utf-8');

    const failForward = runBaton(tmpDir, `forward ${id} --blind --no-wait`);
    assert.notEqual(failForward.status, 0, '缺少验收判据时 forward --blind 必须 Fail-Closed');
    assert.match(failForward.stderr, /(?:双盲脱敏门禁|Double-Blind Gate)/);

    // 2. 注入思维链与自辩内容及有效验收判据
    const rawWithExcuses = `---
handoff_id: ${id}
mode: intra-repo
from_lane: impl
to_lane: audit
status: draft
---

# 双盲脱敏测试

<thinking>
这是我不该给审计方看到的思维链过程...
</thinking>

## 目标
测试双盲脱敏。

## 自辩
这部分是开发过程中的诉苦和辩解，不应给第三方看。

## 验收判据
- [ ] 判据 1：测试通过
`;
    fs.writeFileSync(ticketPath, rawWithExcuses, 'utf-8');

    // 3. 执行 forward --blind
    const okForward = runBaton(tmpDir, `forward ${id} --blind --no-wait`);
    assert.equal(okForward.status, 0, `forward --blind 应当成功: ${okForward.stderr}\n${okForward.stdout}`);
    assert.match(okForward.stdout, /(?:物理双盲已生效|Double-Blind Active)/);

    // 4. 验证思维链与自辩小节被物理净化，且 frontmatter 烙印 blind: true
    const sanitized = fs.readFileSync(ticketPath, 'utf-8');
    assert.match(sanitized, /blind:\s*true/);
    assert.doesNotMatch(sanitized, /<thinking>/);
    assert.doesNotMatch(sanitized, /## 自辩/);
    assert.match(sanitized, /## 验收判据/);

    // 5. 验证 status 视图与 show 视图呈现 [Blind: true]
    const showRes = runBaton(tmpDir, `show ${id}`);
    assert.match(showRes.stdout, /- blind:\s*true/);

    const statusRes = runBaton(tmpDir, 'status');
    assert.match(statusRes.stdout, /\[Blind:\s*true\]/);

    // 6. 验证 prompt 包含物理双盲提示
    const promptRes = runBaton(tmpDir, `prompt ${id}`);
    assert.match(promptRes.stdout, /(?:物理双盲审计模式已开启|Double-Blind Audit Active)/,
      `prompt RC=${promptRes.status}; stdout=${JSON.stringify(promptRes.stdout.slice(0, 600))}; stderr=${JSON.stringify(promptRes.stderr.slice(0, 600))}`);
  });

  it('7. 普通实现执行方（impl 等）越权 reject 必须被严格拦截', () => {
    const res = runBaton(tmpDir, 'new impl task "实现功能模块" --from audit');
    const id = res.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];

    // 普通执行方（impl）尝试对发给自己的工单执行 reject
    const illegalReject = runBaton(tmpDir, `reject ${id} -n "我不做，打回" --by impl`, { HANDOFF_LANE: '' });
    assert.notEqual(illegalReject.status, 0, '执行方不得越权 reject');
    assert.match(illegalReject.stderr + illegalReject.stdout, /(?:越界驳回|仅允许由发起方或审计方|CROSS_LANE_IMPERSONATION_BLOCKED)/);
  });

  it('8. Audit Nonce 缺失诊断与受控重签 (baton nonce <id> 与 baton show <id> --nonce)', () => {
    const res = runBaton(tmpDir, 'new audit task "测试 Nonce 完整生命周期" --from impl');
    const id = res.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    const ticketPath = path.join(tmpDir, '.handoffs', 'handoffs', `${id}.md`);

    // 人为模拟工单缺少 audit_nonce
    let content = fs.readFileSync(ticketPath, 'utf-8');
    content = content.replace(/audit_nonce:[^\n]+\n/, '');
    fs.writeFileSync(ticketPath, content, 'utf-8');

    // show --nonce 缺 nonce 时必须 exit 1 报错，严禁 exit 0 输出空行
    const failShow = runBaton(tmpDir, `show ${id} --nonce`);
    assert.notEqual(failShow.status, 0, '缺 nonce 时 show --nonce 必须返回非 0');
    assert.match(failShow.stderr, /(?:缺少 Audit Nonce|reissue)/);

    // status --for audit 应显示 Nonce 缺失告警
    const statusForAudit = runBaton(tmpDir, 'status --for audit');
    assert.match(statusForAudit.stdout, /(?:Nonce 缺失|reissue)/);

    // 执行 baton nonce <id> --reissue 受控补发
    const reissueRes = runBaton(tmpDir, `nonce ${id} --reissue`);
    assert.equal(reissueRes.status, 0, 'nonce --reissue 必须成功');
    const newNonce = reissueRes.stdout.trim();
    assert.ok(newNonce.startsWith('AUDIT-'), '应签发有效格式的 Audit Nonce');

    // 重新运行 show --nonce 必须顺利返回新签发的 nonce
    const okShow = runBaton(tmpDir, `show ${id} --nonce`);
    assert.equal(okShow.status, 0);
    assert.equal(okShow.stdout.trim(), newNonce);

    // 针对非 audit 工单调用 baton nonce 必须拦截
    const implRes = runBaton(tmpDir, 'new impl task "普通任务" --from audit');
    const implId = implRes.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    const illegalNonce = runBaton(tmpDir, `nonce ${implId}`);
    assert.notEqual(illegalNonce.status, 0);
    assert.match(illegalNonce.stderr, /非审计工单/);
  });

  it('9. baton check --fix 自动补发缺失的 Audit Nonce', () => {
    const res = runBaton(tmpDir, 'new audit task "测试 check --fix 补发 Nonce" --from impl');
    const id = res.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    const ticketPath = path.join(tmpDir, '.handoffs', 'handoffs', `${id}.md`);

    // 人为抹除 audit_nonce
    let content = fs.readFileSync(ticketPath, 'utf-8');
    content = content.replace(/audit_nonce:[^\n]+\n/, '');
    fs.writeFileSync(ticketPath, content, 'utf-8');

    // 运行 check --fix 自动自愈
    const fixRes = runBaton(tmpDir, `check ${id} --fix`);
    assert.equal(fixRes.status, 0);
    assert.match(fixRes.stdout, /补发缺失的 Audit Nonce/);

    // 验证工单已被注入有效 Nonce
    const nonceAfterFix = runBaton(tmpDir, `show ${id} --nonce`).stdout.trim();
    assert.ok(nonceAfterFix.startsWith('AUDIT-'));
  });

  it('10. [Phase 1] 审计防伪门禁解耦：受阻/NO-GO草稿回执豁免 Nonce 登记，但交付闸门严格拦截', () => {
    const res = runBaton(tmpDir, 'new audit task "测试受阻草稿回执豁免 Nonce" --from impl');
    const id = res.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];

    // 登记未通过/受阻回执（不带 --audit-nonce 且未带 --deliver）
    const draftRes = runBaton(tmpDir, `receipt ${id} -n "## 状态 / 结论\\n- **结论**：INCOMPLETE / NO-GO\\n- **说明**：硬件环境缺失暂不交付" --evidence-note "环境缺失"`);
    assert.equal(draftRes.status, 0, `负向草稿回执应允许免 Nonce 登记: ${draftRes.stderr}\n${draftRes.stdout}`);
    assert.match(draftRes.stdout, /已登记仓内回执/);

    // 回执状态已成为 received，needs_change: true
    const showRes = runBaton(tmpDir, `show ${id}`);
    assert.match(showRes.stdout, /status:\s*received/);
    assert.match(showRes.stdout, /needs_change:\s*true/);

    // 尝试直接调用 deliver 进行终态交付，必须被交付闸门拦截
    const deliverRes = runBaton(tmpDir, `deliver ${id}`);
    assert.notEqual(deliverRes.status, 0, '受阻或缺 Nonce 的交付必须被拦截');
    assert.match(deliverRes.stderr + deliverRes.stdout, /(?:拒绝交付|Audit Nonce)/);
  });

  it('11. [Phase 1] 无条件安全下车通道：reject 与 reopen 永远豁免状态快照门禁', () => {
    const res = runBaton(tmpDir, 'new audit task "测试下车通道豁免" --from impl');
    const id = res.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];

    // 显式开启 HANDOFF_STATUS_GATE=on，模拟未看 status 视图的全新冷启动环境
    const rejectRes = runBaton(tmpDir, `reject ${id} -n "发现重大缺陷立即打回" --by audit`, {
      HANDOFF_STATUS_GATE: 'on'
    });
    assert.equal(rejectRes.status, 0, `reject 应当拥有无条件安全下车通道: ${rejectRes.stderr}\n${rejectRes.stdout}`);
    assert.match(rejectRes.stdout, /已驳回退回/);
  });

  it('12. [Phase 1] 发起方（from_lane）可主动驳回/撤回已派发工单，严禁静默跳过', () => {
    const res = runBaton(tmpDir, 'new impl task "实现某模块" --from audit');
    const id = res.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];

    // 发起方（audit）主动打回已转递给 impl 的工单
    const fromReject = runBaton(tmpDir, `reject ${id} -n "需求变更有重大调整，撤回重新规划" --by audit`);
    assert.equal(fromReject.status, 0, `发起方驳回应成功: ${fromReject.stderr}\n${fromReject.stdout}`);
    assert.match(fromReject.stdout, /已驳回退回/);

    const showRes = runBaton(tmpDir, `show ${id}`);
    assert.match(showRes.stdout, /rejected_by:\s*audit/);
    assert.match(showRes.stdout, /needs_change:\s*true/);
  });

  it('13. [Phase 2] --as <lane> 显式身份：脱离 HANDOFF_LANE 环境变量完成回执、交付与闭环', () => {
    // 创建一个 from=audit, to=impl 的工单
    const res = runBaton(tmpDir, 'new impl task "实现数据解析器" --from audit');
    const id = res.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];

    // 在完全清空 HANDOFF_LANE 环境变量的环境下，通过 --as impl 登记回执并交付
    const receiptRes = runBaton(tmpDir, `receipt ${id} -n "## 状态 / 结论\\n- **结论**：PASS\\n## 交付物\\n- 完成解析器实现" --as impl --deliver --evidence-paths "README.md"`, {
      HANDOFF_LANE: ''
    });
    assert.equal(receiptRes.status, 0, `使用 --as impl 回执与交付应成功: ${receiptRes.stderr}\n${receiptRes.stdout}`);
    assert.match(receiptRes.stdout, /交付成功/);

    // 验证回执中的 author_lane 与 delivered_by_lane 记录为 impl
    const receiptContent = fs.readFileSync(path.join(tmpDir, '.handoffs', 'receipts', `${id}-resp.md`), 'utf-8');
    assert.match(receiptContent, /author_lane:\s*impl/);
    assert.match(receiptContent, /delivered_by_lane:\s*impl/);

    // 在同一清空环境变量的环境下，通过 --as audit 进行发起方验收闭环
    const acceptRes = runBaton(tmpDir, `accept ${id} -n "解析器功能完整且测试通过" --as audit`, {
      HANDOFF_LANE: '',
      BATON_SESSION_ID: 'audit-acceptor-session'
    });
    assert.equal(acceptRes.status, 0, `使用 --as audit 验收闭环应成功: ${acceptRes.stderr}\n${acceptRes.stdout}`);
    assert.match(acceptRes.stdout, /已审计闭环/);

    const showClosed = runBaton(tmpDir, `show ${id}`);
    assert.match(showClosed.stdout, /status:\s*closed/);
  });

  it('14. [Phase 2] 同会话多工单并发流转：同一对话内无缝处理不同角色的多个工单', () => {
    // 同一环境下创建两个不同方向的工单
    const resA = runBaton(tmpDir, 'new impl task "工单 A: 待 impl 处理" --from audit');
    const idA = resA.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];

    const resB = runBaton(tmpDir, 'new audit task "工单 B: 待 audit 审计" --from impl');
    const idB = resB.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    const nonceB = runBaton(tmpDir, `show ${idB} --nonce`).stdout.trim();

    // 在同一个没有任何环境变量切换的环境中：
    // 1. Agent 以 impl 身份交付工单 A
    const delivA = runBaton(tmpDir, `receipt ${idA} -n "## 状态 / 结论\\n- **结论**：PASS" --as impl --deliver --evidence-paths "README.md"`, { HANDOFF_LANE: '' });
    assert.equal(delivA.status, 0);

    // 2. Agent 紧接着以 audit 身份对工单 B 执行驳回打回整改
    const rejectB = runBaton(tmpDir, `reject ${idB} -n "缺少边界用例，打回" --as audit`, { HANDOFF_LANE: '' });
    assert.equal(rejectB.status, 0);
    assert.match(rejectB.stdout, /已驳回退回/);

    // 3. 审计方会话对刚才交付的工单 A 执行最终验收闭环（利益冲突隔离：严禁实现方会话自审自闭环）
    const acceptA = runBaton(tmpDir, `accept ${idA} -n "审计通过" --as audit`, { HANDOFF_LANE: '', BATON_SESSION_ID: 'audit-session' });
    assert.equal(acceptA.status, 0);
    assert.match(acceptA.stdout, /已审计闭环/);

    // 4. status --as audit 能够准确查出工单 B 处于「我方已驳回退回」，工单 A 已经闭环
    const statusAudit = runBaton(tmpDir, 'status --as audit', { HANDOFF_LANE: '' });
    assert.equal(statusAudit.status, 0);
    assert.match(statusAudit.stdout, /(?:我方已驳回退回|My rejections awaiting revision)/i);
  });

  it('15. [Phase 2] --as 越权防护依然生效：冒充或非指定角色操作严密拦截', () => {
    const res = runBaton(tmpDir, 'new impl task "测试越权拦截" --from audit');
    const id = res.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];

    // 1. 尝试使用 --as audit（发起方）自填回执，必须被拦截
    const illegalReceipt = runBaton(tmpDir, `receipt ${id} -n "## 状态 / 结论\\n- **结论**：PASS" --as audit --evidence-paths "README.md"`, { HANDOFF_LANE: '' });
    assert.notEqual(illegalReceipt.status, 0, '发起方自填回执必须被拦截');
    assert.match(illegalReceipt.stderr + illegalReceipt.stdout, /(?:禁止自填回执|不是该交接指定接收方)/);

    // 2. 正常以 --as impl 写回执并交付
    const okDeliver = runBaton(tmpDir, `receipt ${id} -n "## 状态 / 结论\\n- **结论**：PASS" --as impl --deliver --evidence-paths "README.md"`, {
      HANDOFF_LANE: '',
      BATON_SESSION_ID: 'impl-executor-session'
    });
    assert.equal(okDeliver.status, 0);

    // 3. 尝试使用 --as impl（执行方）自我闭环，必须被拦截
    const illegalAccept = runBaton(tmpDir, `accept ${id} -n "我自己验收通过" --as impl`, { HANDOFF_LANE: '' });
    assert.notEqual(illegalAccept.status, 0, '执行方禁止自我闭环');
    assert.match(illegalAccept.stderr + illegalAccept.stdout, /(?:执行方禁止自审自闭环|不是发起方)/);
  });

  it('16. [Phase 3] 同跨仓数据模型归一化：统一使用 needs_change 并无缝兼容历史 needs_iggle_change', () => {
    const res = runBaton(tmpDir, 'new impl task "测试数据模型归一化" --from audit');
    const id = res.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];

    // 登记一份正常交付回执
    const okDeliver = runBaton(tmpDir, `receipt ${id} -n "## 状态 / 结论\\n- **结论**：PASS" --as impl --deliver --evidence-paths "README.md"`, { HANDOFF_LANE: '' });
    assert.equal(okDeliver.status, 0);

    // 人为模拟历史遗留文件：仅含 needs_iggle_change: true，缺失 needs_change
    const ticketPath = path.join(tmpDir, '.handoffs', 'handoffs', `${id}.md`);
    let content = fs.readFileSync(ticketPath, 'utf-8');
    content = content.replace(/needs_change:[^\n]+\n/, 'needs_iggle_change: true\n');
    fs.writeFileSync(ticketPath, content, 'utf-8');

    // baton show <id> 应能正确读取归一化后的 needs_change: true 并兼容展示
    const showRes = runBaton(tmpDir, `show ${id}`);
    assert.equal(showRes.status, 0);
    assert.match(showRes.stdout, /needs_change:\s*true/);

    // 运行 baton check <id>，由于回执为 false，工单通过历史字段解析出 true，应精准检出不一致
    const checkDrift = runBaton(tmpDir, `check ${id}`);
    assert.notEqual(checkDrift.status, 0, '应检出 needs_change 与历史 needs_iggle_change 对账漂移');
    assert.match(checkDrift.stderr + checkDrift.stdout, /needs_change 不一致/);

    // 运行 check --fix，自动自愈对齐为规范的 needs_change
    const fixRes = runBaton(tmpDir, `check ${id} --fix`);
    assert.equal(fixRes.status, 0);

    const checkFixed = runBaton(tmpDir, `check ${id}`);
    assert.equal(checkFixed.status, 0, '自愈后 check 必须顺利通过 exit 0');
  });

  it('17. [Phase 4] 运行时确定性自愈与轻量韧性接入桩（v2.29.0）', () => {
    // 1. 验证错误自愈引导：报错中必须包含明确可复制的一键自愈命令
    const res = runBaton(tmpDir, 'new impl task "测试自愈命令与轻量桩" --from audit');
    const id = res.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];

    // 1.1 内容门禁未过时的自愈引导
    const badContentReceipt = runBaton(tmpDir, `receipt ${id} -n "缺少锚节与证据" --as impl`, { HANDOFF_LANE: '' });
    assert.notEqual(badContentReceipt.status, 0);
    assert.match(badContentReceipt.stderr + badContentReceipt.stdout, /👉 可运行:\s*baton receipt/, '内容门禁未过时必须提供自愈建议');

    // 1.2 状态快照未读/过期时的自愈引导
    // 清除 os.tmpdir() 中的 status stamp 模拟未查验状态
    fs.readdirSync(os.tmpdir()).filter(f => f.startsWith('handoff-last-status-')).forEach(f => {
      try { fs.unlinkSync(path.join(os.tmpdir(), f)); } catch {}
    });
    const unreadAccept = runBaton(tmpDir, `accept ${id} -n "验收通过" --as audit`, {
      HANDOFF_STATUS_GATE: 'on',
      HANDOFF_LANE: '',
    });
    assert.notEqual(unreadAccept.status, 0);
    assert.match(unreadAccept.stderr + unreadAccept.stdout, /👉 可运行:\s*baton status/, '状态门禁未过时必须提供自愈建议');

    // 2. 验证轻量韧性接入桩安装与 doctor 检测
    const installRes = runBaton(tmpDir, 'install --project');
    assert.equal(installRes.status, 0);

    const doctorRes = runBaton(tmpDir, 'doctor');
    assert.equal(doctorRes.status, 0);
    assert.match(doctorRes.stdout, /stub:sha256:[0-9a-f]{8}/);
    assert.match(doctorRes.stdout, new RegExp(`桩版本 == 引擎版本 \\(v${CURRENT_BATON_VERSION}`));

    // 3. 验证接入桩内容体积、指纹解耦与漂移拦截
    const agentsPath = path.join(tmpDir, 'AGENTS.md');
    const agentsContent = fs.readFileSync(agentsPath, 'utf-8');
    assert.match(agentsContent, /handoff-stub:v2\.1/);
    assert.match(agentsContent, /<!-- stub:sha256:[0-9a-f]{8} -->/, '接入桩必须嵌入 stub:sha256 内容指纹');
    assert.match(agentsContent, /--as <lane>/);
    // 接入桩正文应保持轻量韧性（小于 6500 字符，远小于旧版 8000+ 字符，去恐吓化）
    const stubMatch = agentsContent.match(/<!-- handoff-stub:v2\.1 begin -->([\s\S]*?)<!-- handoff-stub:v2\.1 end -->/);
    assert.ok(stubMatch, '必须找到接入桩标记');
    assert.ok(stubMatch[1].length < 6500, `接入桩应保持轻量，当前长度: ${stubMatch[1].length}`);

    // 验证篡改指纹或旧指纹时 link --check 必须拦截报错
    fs.writeFileSync(agentsPath, agentsContent.replace(/<!-- stub:sha256:[0-9a-f]{8} -->/, '<!-- stub:sha256:00000000 -->'));
    const driftedRes = runBaton(tmpDir, 'link --check');
    assert.notEqual(driftedRes.status, 0, '旧指纹或被篡改的接入桩必须被 link --check 拦截');
    assert.match(driftedRes.stderr + driftedRes.stdout, /桩内容漂移/);
  });

  it('18. 连续多轮驳回历史无损继承与防冲刷（防模板空标题冲刷、精准小节定位追加）', () => {
    const tmpDir = createTestRepo();
    const res = runBaton(tmpDir, 'new impl task "测试多轮驳回历史保护" --from audit');
    const id = res.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];

    const baseId = id.replace(/-R\d+$/, '');
    // 1. 第 1 轮驳回（从 -R1 原地演进为 -R2）
    const rej1 = runBaton(tmpDir, `reject ${id} -n "第1轮驳回：缺少真机用例" --as audit`);
    assert.equal(rej1.status, 0);

    const rPath2 = path.join(tmpDir, '.handoffs', 'receipts', `${baseId}-R2-resp.md`);
    assert.ok(fs.existsSync(rPath2), '第1轮驳回应自动创建 -R2 回执');
    let rContent = fs.readFileSync(rPath2, 'utf-8');
    assert.match(rContent, /第1轮驳回：缺少真机用例/);

    // 2. 执行方收到驳回后进行整改，提交回执（模拟 Agent 模板自带空 ## 驳回记录 和后续章节）并交付
    fs.writeFileSync(path.join(tmpDir, 'index.ts'), 'export const a = 1;');
    const receiptBody1 = [
      '## 状态 / 结论',
      '- **结论**：PASS',
      '',
      '## 驳回记录',
      '',
      '## 验收证据',
      '- Modified Paths: index.ts',
      '- Result Output: 100% pass',
      '',
      '## 遗留与建议',
      '- 无',
    ].join('\n');

    const idR2 = `${baseId}-R2`;
    const receipt1 = runBaton(tmpDir, `receipt ${idR2} -n "${receiptBody1}" --evidence-paths "index.ts" --deliver --as impl`, { HANDOFF_LANE: '' });
    assert.equal(receipt1.status, 0, `第1次整改交付应当成功: ${receipt1.stderr}\n${receipt1.stdout}`);

    rContent = fs.readFileSync(rPath2, 'utf-8');
    assert.match(rContent, /第1轮驳回：缺少真机用例/, '模板带有空标题时历史第1轮记录不能被抹除');

    // 3. 审计方进行第 2 轮驳回（从 -R2 演进为 -R3）：验证第2轮记录精准追加在 ## 驳回记录 小节内，且在 ## 验收证据 之前
    const rej2 = runBaton(tmpDir, `reject ${idR2} -n "第2轮驳回：单元测试未覆盖边界" --as audit`);
    assert.equal(rej2.status, 0);

    const rPath3 = path.join(tmpDir, '.handoffs', 'receipts', `${baseId}-R3-resp.md`);
    assert.ok(fs.existsSync(rPath3), '第2轮驳回应演进为 -R3 回执');
    rContent = fs.readFileSync(rPath3, 'utf-8');
    assert.match(rContent, /第1轮驳回：缺少真机用例/, '第1轮驳回记录必须保留');
    assert.match(rContent, /第2轮驳回：单元测试未覆盖边界/, '第2轮驳回记录必须追加');

    // 检查小节顺序：第2轮驳回必须在 ## 验收证据 之前！
    const rejSectionIdx2 = rContent.indexOf('## 驳回记录');
    const rej2Idx = rContent.indexOf('第2轮驳回：单元测试未覆盖边界');
    const evidenceIdx2 = rContent.indexOf('## 验收证据');

    assert.ok(rejSectionIdx2 < rej2Idx, '第2轮驳回必须在 ## 驳回记录 小节之后');
    assert.ok(rej2Idx < evidenceIdx2, '第2轮驳回必须在 ## 验收证据 之前，严禁盲目追加至文末！');

    // 4. 执行方进行第 2 次整改并交付（这次不带 ## 驳回记录 节，测试缺省自动继承）
    fs.writeFileSync(path.join(tmpDir, 'index.ts'), 'export const a = 2;\nexport const b = 3;');
    const receiptBody2 = [
      '## 状态 / 结论',
      '- **结论**：PASS (Second Try)',
      '',
      '## 验收证据',
      '- Modified Paths: index.ts',
      '- Result Output: 100% pass',
    ].join('\n');

    const idR3 = `${baseId}-R3`;
    const receipt2 = runBaton(tmpDir, `receipt ${idR3} -n "${receiptBody2}" --evidence-paths "index.ts" --deliver --as impl`, { HANDOFF_LANE: '' });
    assert.equal(receipt2.status, 0);

    rContent = fs.readFileSync(rPath3, 'utf-8');
    assert.match(rContent, /第1轮驳回：缺少真机用例/, '第2次整改必须继承第1轮驳回');
    assert.match(rContent, /第2轮驳回：单元测试未覆盖边界/, '第2次整改必须继承第2轮驳回');

    // 5. 审计方进行第 3 轮驳回（从 -R3 演进为 -R4）
    const rej3 = runBaton(tmpDir, `reject ${idR3} -n "第3轮驳回：发现性能退化" --as audit`);
    assert.equal(rej3.status, 0);

    const rPath4 = path.join(tmpDir, '.handoffs', 'receipts', `${baseId}-R4-resp.md`);
    assert.ok(fs.existsSync(rPath4), '第3轮驳回应演进为 -R4 回执');
    rContent = fs.readFileSync(rPath4, 'utf-8');
    assert.match(rContent, /第1轮驳回：缺少真机用例/);
    assert.match(rContent, /第2轮驳回：单元测试未覆盖边界/);
    assert.match(rContent, /第3轮驳回：发现性能退化/);
  });

  it('19. Windows CRLF 换行符全生命周期无感兼容（frontmatter/正文剥离/交付状态）', () => {
    // 1. 创建工单
    const res = runBaton(tmpDir, 'new impl task "测试 Windows 平台换行符" --from lead', { HANDOFF_LANE: 'lead' });
    assert.equal(res.status, 0);
    const m = res.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/);
    assert.ok(m, '应匹配到工单 ID');
    const id = m[1];
    const ticketPath = path.join(tmpDir, '.handoffs', 'handoffs', `${id}.md`);

    // 强行将工单换行符转换为 CRLF (\r\n) 模拟 Windows Git checkout
    let content = fs.readFileSync(ticketPath, 'utf8');
    content = content.replace(/\r?\n/g, '\r\n');
    fs.writeFileSync(ticketPath, content, 'utf8');
    assert.ok(content.includes('\r\n'), '工单文件必须包含 CRLF');

    // 2. 状态查看验证
    const statusRes = runBaton(tmpDir, 'status', { HANDOFF_LANE: 'impl' });
    assert.equal(statusRes.status, 0);
    assert.ok(statusRes.stdout.includes(id), 'status 应正常解析 CRLF 工单 ID');

    // 3. show 验证
    const showRes = runBaton(tmpDir, `show ${id}`, { HANDOFF_LANE: 'impl' });
    assert.equal(showRes.status, 0);
    assert.ok(showRes.stdout.includes('- status: draft'), 'show 应在 CRLF 下正确提取状态');
    assert.ok(showRes.stdout.includes('- to_lane: impl'), 'show 应在 CRLF 下正确提取接收方');

    // 4. 提交带有 CRLF 的回执
    const receiptBody = [
      '## 状态 / 结论',
      '- **结论**：PASS',
      '- **修复状态**：完成',
      '',
      '## 验收证据',
      '- paths: README.md'
    ].join('\r\n');

    const receiptRes = runBaton(tmpDir, `receipt ${id} -n "${receiptBody}" --evidence-paths "README.md" --deliver --as impl`, { HANDOFF_LANE: '' });
    assert.equal(receiptRes.status, 0, `receipt deliver 应该成功: ${receiptRes.stderr}\n${receiptRes.stdout}`);

    // 将回执文件也转换为纯 CRLF
    const rPath = path.join(tmpDir, '.handoffs', 'receipts', `${id}-resp.md`);
    let rContent = fs.readFileSync(rPath, 'utf8');
    rContent = rContent.replace(/\r?\n/g, '\r\n');
    fs.writeFileSync(rPath, rContent, 'utf8');

    // 5. 验收方 status 检查交付状态
    const statusDelivered = runBaton(tmpDir, 'status', { HANDOFF_LANE: 'lead' });
    assert.equal(statusDelivered.status, 0);
    assert.ok(/delivered|待我方验收/i.test(statusDelivered.stdout), 'CRLF 回执应正常被判定为 delivered 态');
  });

  it('20. CLI 版本一致性与多语言帮助（--version / -v / BATON_LANG=en 均统一且与 VERSION.md 严格一致，无旧版本漂移）', () => {
    const tmpDir = createTestRepo();

    // 1. --version 与 -v
    const verRes = runBaton(tmpDir, '--version');
    assert.equal(verRes.status, 0);
    assert.ok(verRes.stdout.includes(`v${CURRENT_BATON_VERSION}`), `应当输出 v${CURRENT_BATON_VERSION}`);
    if (CURRENT_BATON_VERSION !== '2.26.0') {
      assert.ok(!verRes.stdout.includes('v2.26.0'), '严禁输出旧硬编码 v2.26.0');
    }
    if (CURRENT_BATON_VERSION !== '2.40.0') {
      assert.ok(!verRes.stdout.includes('v2.40.0'), '严禁残留旧版本 v2.40.0');
    }

    const vRes = runBaton(tmpDir, '-v');
    assert.equal(vRes.status, 0);
    assert.ok(vRes.stdout.includes(`v${CURRENT_BATON_VERSION}`), `-v 应当输出 v${CURRENT_BATON_VERSION}`);

    const versionRes = runBaton(tmpDir, 'version');
    assert.equal(versionRes.status, 0);
    assert.ok(versionRes.stdout.includes(`v${CURRENT_BATON_VERSION}`), `version 应当输出 v${CURRENT_BATON_VERSION}`);

    // 2. 英文环境下的 help 与默认输出
    const enHelpRes = runBaton(tmpDir, '--help', { BATON_LANG: 'en' });
    assert.equal(enHelpRes.status, 0);
    assert.ok(enHelpRes.stdout.includes(`CLI · v${CURRENT_BATON_VERSION}`), `英文帮助中必须展示 v${CURRENT_BATON_VERSION}`);
    if (CURRENT_BATON_VERSION !== '2.26.0') {
      assert.ok(!enHelpRes.stdout.includes('v2.26.0'), '英文帮助严禁硬编码残留旧版本 v2.26.0');
    }
    assert.ok(enHelpRes.stdout.includes('baton reopen'), '英文帮助应包含 reopen 命令');
    assert.ok(enHelpRes.stdout.includes('baton throttle'), '英文帮助应包含 throttle 命令');
    assert.ok(enHelpRes.stdout.includes('baton lane'), '英文帮助应包含 lane 命令');
  });

  it('20b. SSOT 单一事实源对账：BATON_VERSION 必须严格等于 units/handoffs/VERSION.md 首行版本号，且 link --check 包含事实源对账', () => {
    const vPath = path.resolve('units/handoffs/VERSION.md');
    assert.ok(fs.existsSync(vPath), 'VERSION.md 必须存在');
    const firstLine = fs.readFileSync(vPath, 'utf8').trim().split('\n')[0];
    const match = firstLine.match(/v?(\d+\.\d+\.\d+)/);
    assert.ok(match, 'VERSION.md 必须包含语义化版本号');
    const expectedVer = match[1];

    const tmpDir = createTestRepo();
    const verRes = runBaton(tmpDir, '--version');
    assert.equal(verRes.status, 0);
    assert.ok(verRes.stdout.includes(`v${expectedVer}`), `CLI --version 必须包含 VERSION.md 版本 v${expectedVer}`);

    // v2.11.0：createTestRepo() 无接入桩，严格 link --check 会 exit 1；
    // 本用例只验证事实源对账输出，故用 --engine-only 显式声明无需桩。
    const checkRes = runBaton(tmpDir, 'link --check --engine-only');
    assert.equal(checkRes.status, 0);
    assert.ok(checkRes.stdout.includes(`VERSION.md (v${expectedVer}) == 引擎版本 (v${expectedVer})`), 'link --check 必须输出事实源对账通过信息');
  });

  it('21. CLI 可达性门禁韧性（baton 主命令正常但 handoff 别名指向外部目录时降级为 warning，不阻断 check 收尾）', () => {
    const tmpDir = createTestRepo();

    // 创建模拟外部软件目录（如 WorkBuddy node 目录）
    const fakeExternalDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-workbuddy-bin-'));
    const fakeHandoff = path.join(fakeExternalDir, 'handoff');
    fs.writeFileSync(fakeHandoff, '#!/bin/sh\necho "legacy handoff"\n', { mode: 0o755 });

    // 创建模拟正确指向中央引擎的 baton shim 目录
    const fakeBatonDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-central-bin-'));
    const fakeBaton = path.join(fakeBatonDir, 'baton');
    try {
      fs.symlinkSync(HANDOFF_BIN, fakeBaton);
    } catch {
      fs.writeFileSync(fakeBaton, `#!/bin/sh\nnode "${HANDOFF_BIN}" "$@"\n`, { mode: 0o755 });
    }

    // 设置 PATH: 包含 fakeBatonDir（baton 正常）与 fakeExternalDir（handoff 别名漂移）
    const customPath = `${fakeBatonDir}${path.delimiter}${fakeExternalDir}${path.delimiter}${process.env.PATH}`;

    const checkRes = runBaton(tmpDir, 'check', { PATH: customPath, HOME: tmpDir });
    assert.equal(checkRes.status, 0, `check 应当成功通过（不被外部 handoff 别名阻断）: ${checkRes.stderr}\n${checkRes.stdout}`);
    assert.ok(/⚠️.*\[CLI\] handoff 别名/i.test(checkRes.stdout), '应当以 warning 提示 handoff 别名异常，而非作为阻塞性 problem');
  });

  it('22. 后台监听守护防堆叠与平息熔断（Mac / Windows 防卡顿发烫安全防护）', () => {
    const tmpDir = createTestRepo();
    const res = runBaton(tmpDir, 'new impl task "测试后台节能与防堆叠" --from audit');
    const id = res.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];

    // 1. 模拟旧的 watcher 僵死残留于 .watch/<id>.json
    const watchDir = path.join(tmpDir, '.handoffs', '.watch');
    fs.mkdirSync(watchDir, { recursive: true });
    const watchFile = path.join(watchDir, `${id}.json`);
    const fakePid = 999999; // 不存在的假 PID
    fs.writeFileSync(watchFile, JSON.stringify({ id, pid: fakePid, started_at: new Date().toISOString() }), 'utf8');

    // 2. 派发回执交付并运行 wait，应自愈接管/清除陈旧注册表并秒级交付就绪 Exit 0
    runBaton(tmpDir, `receipt ${id} -n "## 状态 / 结论\\n- **结论**：PASS" --evidence-note "测试通过" --deliver --as impl`);
    const waitRes = runBaton(tmpDir, `wait ${id} --settle 100ms`);
    assert.equal(waitRes.status, 0, `wait 应成功退出: ${waitRes.stderr}\n${waitRes.stdout}`);
    assert.ok(/交付已就绪|处于终态/i.test(waitRes.stdout), '回执到达后应秒级唤醒');
  });

  it('23. [v2.30.0] 多模型多窗口协同实战加固（forward --async并发解耦、批量派发、智能推导--as闭环、--auto-nonce自动绑定、Round自增与status --active聚焦）', () => {
    const tmpDir = createTestRepo();

    // 1. 测试并发创建与批量转递 / --async 选项
    const resA = runBaton(tmpDir, 'new audit task "审计工单A" --from arch');
    const idA = resA.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    const resB = runBaton(tmpDir, 'new audit task "审计工单B" --from arch');
    const idB = resB.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];

    // 工单初始 round 应当为 1
    const showInitA = runBaton(tmpDir, `show ${idA}`);
    assert.ok(showInitA.stdout.includes('- round: 1'), '初始工单 round 应为 1');

    // 2. 单工单使用 --async 逃逸监听在 Agent 环境下必须被 Fail-Closed 拦截并提示原子步骤
    const fwdAsyncRes = runBaton(tmpDir, `forward ${idA} --async`, { CI: 'false', BATON_AGENT_HOST: 'antigravity' });
    assert.notEqual(fwdAsyncRes.status, 0, '单工单严禁使用 --async 逃逸监听');
    assert.match(fwdAsyncRes.stderr + fwdAsyncRes.stdout, /(?:单工单严禁使用 --async 逃逸监听|prohibited for single ticket)/);
    // 前置门禁防御断言：被拦截时工单状态不得被脏写为 forwarded，依然保持 draft 态
    const showAfterBlock = runBaton(tmpDir, `show ${idA}`);
    assert.match(showAfterBlock.stdout, /status:\s*draft/);

    // 3. 批量转递：baton forward <idA> <idB> --async 一次性转递多张工单（多工单合法放行并发）
    const fwdBatchRes = runBaton(tmpDir, `forward ${idA} ${idB} --async`, { BATON_AGENT_HOST: '' });
    assert.equal(fwdBatchRes.status, 0);
    assert.ok(fwdBatchRes.stdout.includes(`已标记转递: ${idA}`));
    assert.ok(fwdBatchRes.stdout.includes(`已标记转递: ${idB}`));
    assert.ok(fwdBatchRes.stdout.includes('异步并发派发模式') || fwdBatchRes.stdout.includes('Async Dispatch Mode'), '应进入异步并发派发模式');
    assert.ok(fwdBatchRes.stdout.includes(`baton wait`), '应建议后续运行 baton wait 进行聚合监听平账');

    // 4. 测试 --auto-nonce：审计方无需手动复制 Nonce，直接 --auto-nonce 自动绑定最新令牌并成功交付
    const receiptRes = runBaton(tmpDir, `receipt ${idA} -n "## 状态 / 结论\\n- **结论**：PASS" --evidence-note "红队用例全通" --auto-nonce --deliver --as audit`, { HANDOFF_LANE: '', BATON_SESSION_ID: 'audit-actor-session' });
    assert.equal(receiptRes.status, 0, `receipt --auto-nonce 应该成功: ${receiptRes.stderr}\n${receiptRes.stdout}`);
    assert.ok(receiptRes.stdout.includes('--auto-nonce'), '应当触发 --auto-nonce 自动绑定');

    // 5. 测试智能身份推导闭环（修复回声报错）：发起方未传 --as 且环境变量为空时，智能推导为 from_lane 成功闭环
    const closeRes = runBaton(tmpDir, `close ${idA} -n "实测核验证讫"`, { HANDOFF_LANE: '', BATON_SESSION_ID: 'sender-actor-session' });
    assert.equal(closeRes.status, 0, `close 未传 --as 应智能推导发起方身份成功闭环: ${closeRes.stderr}\n${closeRes.stdout}`);
    assert.ok(closeRes.stdout.includes('智能推导执行身份') || closeRes.stdout.includes('Auto Identity'), '应当输出智能推导提示');

    // 6. 测试驳回后 round 自动自增标定与轮转（-R1 原地演进为 -R2）
    const resReject = runBaton(tmpDir, `reject ${idB} -n "用例 TC-02 未阻断" --as audit`);
    assert.equal(resReject.status, 0);
    const idB_R2 = idB.replace(/-R\d+$/, '-R2');
    const showRejectedB = runBaton(tmpDir, `show ${idB}`);
    assert.ok(showRejectedB.stdout.includes('- round: 2'), '驳回后工单 round 应当自动自增为 2');

    // 7. 测试 status --active 聚焦模式
    const statusActiveRes = runBaton(tmpDir, 'status --active');
    assert.equal(statusActiveRes.status, 0);
    assert.ok(statusActiveRes.stdout.includes(idB_R2), '活跃工单应当以最新轮次 ID 展示在 status --active 中');
  });

  it('24. [v2.31.0] WorkBuddy 红队双盲实战建议加固（结论硬锚点校验、128-bit 强随机 Nonce、多发起方身份歧义防御、status --active 抬头口径）', () => {
    const tmpDir = createTestRepo();

    // 1. 验证 128-bit 强随机 Nonce (32 字符 hex)
    const resA = runBaton(tmpDir, 'new audit task "测试128位Nonce" --from arch');
    const idA = resA.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    const showNonceRes = runBaton(tmpDir, `show ${idA} --nonce`);
    assert.equal(showNonceRes.status, 0);
    const nonce = showNonceRes.stdout.trim();
    assert.ok(nonce.startsWith('AUDIT-'), '应当为标准 Audit Nonce 格式');
    const hexPart = nonce.split('-').pop();
    assert.equal(hexPart.length, 32, 'Nonce 随机熵应为 32 字符 hex (128-bit)');

    // 2. 验证结论硬锚点校验：仅有 ## 修复状态 却缺少 ## 结论 / Verdict 时，拒绝落盘与交付
    const noConclRes = runBaton(tmpDir, `receipt ${idA} -n "## 修复状态\\n- 已完成修复" --as audit --evidence-note "说明"`);
    assert.notEqual(noConclRes.status, 0, '缺少结论锚节及结论行应当硬拦截落盘');
    assert.match(noConclRes.stderr + noConclRes.stdout, /缺明确结论行/);

    // 3. 正确写入结论后允许落盘并交付
    const okReceiptRes = runBaton(tmpDir, `receipt ${idA} -n "## 结论 (Verdict)\\n- **结论**：PASS\\n## 修复状态\\n- 修复完成" --as audit --auto-nonce --deliver --evidence-note "说明"`);
    assert.equal(okReceiptRes.status, 0, `带明确结论的回执应当成功交付: ${okReceiptRes.stderr}\n${okReceiptRes.stdout}`);

    // 4. 验证多发起方身份歧义防御：声明了多个发起方（如 from_lane: "arch, sec"）时，禁止静默推导，强制使用 --as <lane>
    const hFilePath = path.join(tmpDir, '.handoffs', 'handoffs', `${idA}.md`);
    let hContent = fs.readFileSync(hFilePath, 'utf8');
    hContent = hContent.replace(/from_lane:\s*arch/, 'from_lane: arch, sec');
    fs.writeFileSync(hFilePath, hContent, 'utf8');

    const ambiguousClose = runBaton(tmpDir, `close ${idA} -n "闭环"`, { HANDOFF_LANE: '' });
    assert.notEqual(ambiguousClose.status, 0, '多发起方存在歧义时应拦截推导');
    assert.match(ambiguousClose.stderr + ambiguousClose.stdout, /身份歧义/);

    const explicitClose = runBaton(tmpDir, `close ${idA} -n "闭环" --as arch`, { HANDOFF_LANE: '' });
    assert.equal(explicitClose.status, 0, `显式声明 --as arch 应当成功闭环: ${explicitClose.stderr}\n${explicitClose.stdout}`);

    // 5. 验证 status --active 聚焦抬头口径
    const statusRes = runBaton(tmpDir, 'status --active');
    assert.equal(statusRes.status, 0);
    assert.ok(statusRes.stdout.includes('项活跃') || statusRes.stdout.includes('active'), '应当使用活跃聚焦口径');
  });

  it('25. [v2.31.1] 工单轮次 round 计步单一事实源与 baton forward 幂等性自愈（消除双重计步与 Nonce 覆盖错位）', () => {
    const tmpDir = createTestRepo();

    // 1. 创建 audit 工单，初始状态 round = 1
    const resA = runBaton(tmpDir, 'new audit task "测试工单轮次单一事实源与幂等性" --from impl');
    const idA = resA.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    const initialNonce = runBaton(tmpDir, `show ${idA} --nonce`).stdout.trim();

    const showInit = runBaton(tmpDir, `show ${idA}`);
    assert.ok(showInit.stdout.includes('- round: 1'), '初始 round 应为 1');

    // 2. 审计方驳回第 1 次 (reject #1)：开启 Round 2 并轮转 Nonce
    const rej1 = runBaton(tmpDir, `reject ${idA} -n "第1轮驳回：用例未覆盖边界" --as audit`);
    assert.equal(rej1.status, 0);

    const showAfterRej1 = runBaton(tmpDir, `show ${idA}`);
    assert.ok(showAfterRej1.stdout.includes('- round: 2'), '驳回后工单应自增为 Round 2');
    assert.ok(showAfterRej1.stdout.includes('- rejected_by: audit'), '工单应记录 rejected_by: audit');
    const nonceAfterRej1 = runBaton(tmpDir, `show ${idA} --nonce`).stdout.trim();
    assert.notEqual(nonceAfterRej1, initialNonce, '驳回必须签发全新 Audit Nonce');

    // 3. 执行方修复后调用 baton forward：
    // 核心断言：round 必须严格保持为 2（严禁双重计步二次 +1 变成 3）
    // 核心断言：audit_nonce 必须严格保持为驳回时签发的 nonceAfterRej1（严禁再次轮转覆盖导致与提示词错位）
    // 核心断言：rejected_by 和 rejected_at 必须被闭环清空
    const idA_R2 = idA.replace(/-R\d+$/, '-R2');
    const fwd1 = runBaton(tmpDir, `forward ${idA_R2} --no-wait`, { HANDOFF_LANE: 'impl' });
    assert.equal(fwd1.status, 0);

    const hFilePath2 = path.join(tmpDir, '.handoffs', 'handoffs', `${idA_R2}.md`);
    const hContent1 = fs.readFileSync(hFilePath2, 'utf8');
    assert.match(hContent1, /round:\s*2/, 'forward 后 round 必须保持为 2，严禁虚增为 3');
    assert.match(hContent1, new RegExp(`audit_nonce:\\s*${nonceAfterRej1}`), 'forward 后 Nonce 必须保持驳回时签发的令牌，严禁覆盖');
    assert.match(hContent1, /rejected_by:\s*['"]?['"]?\n/, 'forward 必须清空 rejected_by');
    assert.match(hContent1, /rejected_at:\s*['"]?['"]?\n/, 'forward 必须清空 rejected_at');

    // 4. 执行方由于参数修正连续多次调用 baton forward（幂等性验证）：
    const fwdRetry = runBaton(tmpDir, `forward ${idA_R2} --no-wait`, { HANDOFF_LANE: 'impl' });
    assert.equal(fwdRetry.status, 0);

    const hContentRetry = fs.readFileSync(hFilePath2, 'utf8');
    assert.match(hContentRetry, /round:\s*2/, '连续多次 forward 后 round 依然严格保持为 2（幂等性）');
    assert.match(hContentRetry, new RegExp(`audit_nonce:\\s*${nonceAfterRej1}`), '连续多次 forward 后 Nonce 依然保持不变（幂等性）');

    // 5. 验证此时使用 reject 签发的 Nonce (nonceAfterRej1) 交付能够完全通过
    fs.writeFileSync(path.join(tmpDir, 'fix.ts'), 'export const fixed = true;');
    const receiptRes = runBaton(tmpDir, `receipt ${idA_R2} -n "## 结论 (Verdict)\\n- **结论**：PASS\\n## 修复说明\\n- 修复完成" --audit-nonce "${nonceAfterRej1}" --evidence-paths "fix.ts" --deliver --as audit`, { HANDOFF_LANE: 'audit' });
    assert.equal(receiptRes.status, 0, `使用 reject 签发的 Nonce 交付必须成功: ${receiptRes.stderr}\n${receiptRes.stdout}`);

    // 6. 模拟第 2 次驳回 (reject #2) -> 原地演进为 -R3
    const rej2 = runBaton(tmpDir, `reject ${idA_R2} -n "第2轮驳回：发现性能回退" --as audit`, { HANDOFF_LANE: 'audit' });
    assert.equal(rej2.status, 0);

    const showAfterRej2 = runBaton(tmpDir, `show ${idA}`);
    assert.ok(showAfterRej2.stdout.includes('- round: 3'), '第2次驳回后工单应自增为 Round 3');
    const nonceAfterRej2 = runBaton(tmpDir, `show ${idA} --nonce`).stdout.trim();
    assert.notEqual(nonceAfterRej2, nonceAfterRej1, '第2次驳回必须签发全新 Round 3 Nonce');

    // 7. 再次 forward：依然保持 Round 3 与当前 Nonce
    const idA_R3 = idA.replace(/-R\d+$/, '-R3');
    const fwd2 = runBaton(tmpDir, `forward ${idA_R3} --no-wait`, { HANDOFF_LANE: 'impl' });
    assert.equal(fwd2.status, 0);

    const hFilePath3 = path.join(tmpDir, '.handoffs', 'handoffs', `${idA_R3}.md`);
    const hContent2 = fs.readFileSync(hFilePath3, 'utf8');
    assert.match(hContent2, /round:\s*3/, '第2次驳回后 forward 依然严格保持为 Round 3，严禁虚增');
    assert.match(hContent2, new RegExp(`audit_nonce:\\s*${nonceAfterRej2}`), '第2次驳回后 forward Nonce 保持 Round 3 令牌');
  });

  it('26. [v2.31.1] cmdForward 写入流水追溯与 handoff status 驳回归属确定性回退（消除被驳回工单因 forward 误入待审计待办）', () => {
    const tmpDir = createTestRepo();

    // 1. 创建 audit 工单，from_lane: impl, to_lane: audit
    const resA = runBaton(tmpDir, 'new audit task "测试驳回后重新转递归属与流水" --from impl');
    const idA = resA.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];

    // 2. 审计方驳回工单（从 -R1 原地演进为 -R2）
    const rejRes = runBaton(tmpDir, `reject ${idA} -n "专项双盲用例未覆盖" --as audit`);
    assert.equal(rejRes.status, 0);
    const idA_R2 = idA.replace(/-R\d+$/, '-R2');

    // 3. 验证 status --for audit：工单出现在我方已驳回中，不在待 audit 处理中
    const stAudit1 = runBaton(tmpDir, 'status --for audit');
    assert.equal(stAudit1.status, 0);
    assert.ok(stAudit1.stdout.includes(idA_R2), '工单应以最新轮次 ID 列出在 status --for audit 中');
    assert.ok(stAudit1.stdout.includes('我方已驳回退回') || stAudit1.stdout.includes('My rejections awaiting revision'), '应当归入我方已驳回退回');
    assert.ok(!stAudit1.stdout.includes(`待 audit 处理（1）`) && !stAudit1.stdout.includes(`Pending for audit (1)`), '绝对不可错分至待 audit 处理待办');

    // 4. 执行方（或发起方）执行 baton forward（模拟整改后重转或挂起后台监听）
    const fwdRes = runBaton(tmpDir, `forward ${idA_R2} --no-wait`, { HANDOFF_LANE: 'impl' });
    assert.equal(fwdRes.status, 0);

    // 4.1 核心断言：state-journal.jsonl 必须新增一条 op: 'forward' 记录，且具备可追溯性
    const journalPath = path.join(tmpDir, '.handoffs', 'logs', 'state-journal.jsonl');
    assert.ok(fs.existsSync(journalPath), 'state-journal.jsonl 必须存在');
    const journalLines = fs.readFileSync(journalPath, 'utf8').trim().split('\n').map(JSON.parse);
    const forwardEvents = journalLines.filter(ev => ev.id === idA_R2 && ev.op === 'forward');
    assert.ok(forwardEvents.length >= 1, 'state-journal 必须记录 forward 事件流水');
    assert.equal(forwardEvents[forwardEvents.length - 1].to_status, 'forwarded');

    // 4.2 核心断言：即使工单被 forward 清除了 rejected_by，status --for audit 依然能通过流水回溯归属！
    // 严禁错分到「待 audit 处理」，必须坚守在「我方已驳回退回」中！
    const stAudit2 = runBaton(tmpDir, 'status --for audit');
    assert.equal(stAudit2.status, 0);
    assert.ok(stAudit2.stdout.includes('我方已驳回退回') || stAudit2.stdout.includes('My rejections awaiting revision'), 'forward 后依然必须判定为我方已驳回退回（等待对方整改交付）');
    assert.ok(!stAudit2.stdout.includes(`待 audit 处理（1）`) && !stAudit2.stdout.includes(`Pending for audit (1)`), 'forward 后严禁误入待 audit 处理待办！');

    // 4.3 核心断言：status --for impl 必须正确归入「收到驳回待整改」
    const stImpl = runBaton(tmpDir, 'status --for impl');
    assert.equal(stImpl.status, 0);
    assert.ok(stImpl.stdout.includes('收到驳回待整改') || stImpl.stdout.includes('Rejections received awaiting revision'), '发起方视角必须归入收到驳回待整改');
    const ticketRows = stImpl.stdout.split(/\r?\n/).filter(line => /^\s+- /.test(line) && line.includes(idA_R2));
    assert.equal(ticketRows.length, 1, '驳回返工单仍计入待办，但同一个工单 ID 只能展示一次');
  });

  it('27. [v2.32.0] 环境变量强绑定门禁（Fail-Closed：HANDOFF_LANE=arch 时严禁使用 --as audit 随意漂移）', () => {
    const tmpDir = createTestRepo();
    const resA = runBaton(tmpDir, 'new audit task "测试环境变量强绑定" --from arch', { HANDOFF_LANE: 'arch' });
    const idA = resA.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];

    // 当环境绑定了 HANDOFF_LANE=arch 时，尝试伪装为 audit 必须被拦截
    const fakeRes = runBaton(tmpDir, `receipt ${idA} -n "## 结论 (Verdict)\\n- **结论**：PASS" --as audit --evidence-note "说明"`, { HANDOFF_LANE: 'arch' });
    assert.notEqual(fakeRes.status, 0, '跨角色伪装必须被非0拦截');
    assert.match(fakeRes.stderr + fakeRes.stdout, /CROSS_LANE_IMPERSONATION_BLOCKED/);
    assert.match(fakeRes.stderr + fakeRes.stdout, /HANDOFF_LANE=arch/);

    // 当环境绑定一致（--as arch）时放行通过该层门禁
    const sameRes = runBaton(tmpDir, `show ${idA}`, { HANDOFF_LANE: 'arch' });
    assert.equal(sameRes.status, 0);
  });

  it('28. [v2.32.0] 会话身份锁与利益冲突拦截（Anti-Self-Closing Guarantee：会话绑定发起方时严禁伪装目标方交付）', () => {
    const tmpDir = createTestRepo();
    const sessionId = 'test-session-' + Date.now();
    const sessionEnv = { BATON_SESSION_ID: sessionId, HANDOFF_LANE: '' };

    // 1. 在当前会话下显式锁定身份为 arch (发起方)
    const laneBind = runBaton(tmpDir, 'lane arch', sessionEnv);
    assert.equal(laneBind.status, 0);
    assert.ok(laneBind.stdout.includes('arch'));

    // 2. 创建 to_lane: audit 工单
    const resA = runBaton(tmpDir, 'new audit task "测试会话利益冲突" --from arch', sessionEnv);
    const idA = extractTicketId(resA.stdout);

    // 3. 当前会话 (arch) 尝试使用 --as audit 提交交付回执
    const fakeDeliver = runBaton(tmpDir, `receipt ${idA} -n "## 结论 (Verdict)\\n- **结论**：PASS" --deliver --as audit --evidence-note "说明"`, sessionEnv);
    assert.notEqual(fakeDeliver.status, 0, '发起方会话伪装目标方交付必须硬拦截');
    assert.match(fakeDeliver.stderr + fakeDeliver.stdout, /CROSS_LANE_IMPERSONATION_BLOCKED/);
    assert.match(fakeDeliver.stderr + fakeDeliver.stdout, /禁止发起方 \(arch\) 伪装为目标方 \(audit\) 交付/);

    // 4. 反向测试：若当前会话绑定为 audit，尝试 --as arch 闭环验收工单
    const auditSessionId = 'audit-session-' + Date.now();
    const auditSessionEnv = { BATON_SESSION_ID: auditSessionId, HANDOFF_LANE: '' };
    runBaton(tmpDir, 'lane audit', auditSessionEnv);

    const fakeClose = runBaton(tmpDir, `close ${idA} -n "自审自闭环" --as arch --force-session`, auditSessionEnv);
    assert.notEqual(fakeClose.status, 0, '目标方会话伪装发起方闭环必须硬拦截');
    assert.match(fakeClose.stderr + fakeClose.stdout, /CROSS_LANE_IMPERSONATION_BLOCKED/);
    assert.match(fakeClose.stderr + fakeClose.stdout, /禁止目标方 \(audit\) 伪装为发起方 \(arch\) 验收闭环/);
  });

  it('29. [v2.32.0] 密码学 Audit Token 与签章防伪（防共享磁盘明文 Nonce 窃取交付）', () => {
    const tmpDir = createTestRepo();

    // 1. 创建 audit 工单，获取明文 Nonce
    const resA = runBaton(tmpDir, 'new audit task "测试私钥签章防伪" --from arch', { HANDOFF_LANE: 'arch' });
    const idA = resA.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    const plainNonce = runBaton(tmpDir, `show ${idA} --nonce`, { HANDOFF_LANE: 'arch' }).stdout.trim();

    // 2. 非 audit 角色尝试调用 --auto-nonce 或提交回执：硬拦截
    const illicitAutoNonce = runBaton(tmpDir, `receipt ${idA} -n "## 结论 (Verdict)\\n- **结论**：PASS" --auto-nonce --deliver --as impl`, { HANDOFF_LANE: 'impl' });
    assert.notEqual(illicitAutoNonce.status, 0);
    assert.match(illicitAutoNonce.stderr + illicitAutoNonce.stdout, /防提前闭环|越权拦截：--auto-nonce/);

    // 3. 正常 audit 角色执行交付：自动生成 audit.token 与 audit_sig 签章
    const okDeliver = runBaton(tmpDir, `receipt ${idA} -n "## 结论 (Verdict)\\n- **结论**：PASS" --evidence-note "红队用例全通" --auto-nonce --deliver --as audit`, { HANDOFF_LANE: 'audit' });
    assert.equal(okDeliver.status, 0, `audit 交付应成功: ${okDeliver.stderr}\n${okDeliver.stdout}`);

    // 验证 .secrets/audit.token 已生成且受限
    const tokenFile = path.join(tmpDir, '.handoffs', '.secrets', 'audit.token');
    assert.ok(fs.existsSync(tokenFile), '必须生成 audit.token 私钥凭据');

    // 验证回执 frontmatter 写入了 audit_sig
    const rFile = path.join(tmpDir, '.handoffs', 'receipts', `${idA}-resp.md`);
    const rContent = fs.readFileSync(rFile, 'utf8');
    assert.match(rContent, /audit_sig:\s*[0-9a-f]{64}/, '回执必须写入 64 字符 HMAC-SHA256 签章');

    // 4. 伪造签章测试：若有人恶意修改 audit_sig，deliver 必须失败
    const tampered = rContent.replace(/audit_sig:\s*[0-9a-f]{64}/, 'audit_sig: 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');
    fs.writeFileSync(rFile, tampered, 'utf8');
    // 把工单状态回退为 received 重新尝试 deliver
    const hFile = path.join(tmpDir, '.handoffs', 'handoffs', `${idA}.md`);
    fs.writeFileSync(hFile, fs.readFileSync(hFile, 'utf8').replace(/status:\s*delivered/, 'status: received'), 'utf8');

    const fakeSigDeliver = runBaton(tmpDir, `deliver ${idA} --as impl`, { HANDOFF_LANE: 'impl' });
    assert.notEqual(fakeSigDeliver.status, 0);
    assert.match(fakeSigDeliver.stderr + fakeSigDeliver.stdout, /越界交付|AUDIT_CREDENTIAL_DENIED|缺少或伪造审计私钥签章/);
  });

  it('30. [v2.33.0] 结构化卡片提示词排版、Round 单行有标题与 baton lane CLI 自助管理', () => {
    const tmpDir = createTestRepo();
    const resA = runBaton(tmpDir, 'new audit task "测试提示词卡片化" --from arch', { HANDOFF_LANE: 'arch' });
    const idA = resA.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];

    // 1. 验证 baton prompt 输出为通俗结构化卡片，去除口号式警示
    const promptRes = runBaton(tmpDir, `prompt ${idA}`, { HANDOFF_LANE: 'arch' });
    assert.equal(promptRes.status, 0);
    const promptIdA = idA;
    assert.ok(promptRes.stdout.includes('@audit Please take handoff (arch -> audit):'), '提示词首行必须是流向接单头 @audit Please take handoff (arch -> audit):');
    assert.ok(promptRes.stdout.includes('Topic: 测试提示词卡片化'), '提示词必须包含纯净 Topic 行');
    assert.ok(promptRes.stdout.includes(`Ticket: ${promptIdA}`), '提示词必须包含带 -R1 轮次后缀的 Ticket 行');
    assert.ok(promptRes.stdout.includes('File: '), '提示词必须包含 File 路径行');
    assert.ok(promptRes.stdout.includes(`Action: baton lane audit && baton show ${promptIdA}`), '提示词必须包含可直接执行的 Action 行');
    assert.ok(!promptRes.stdout.includes('  Topic:'), '提示词不得包含前导缩进');
    assert.ok(!promptRes.stdout.includes('【身份警示：你是接收方'), '提示词中已剥离身份警示口号');
    assert.ok(promptRes.stdout.includes('Guard: Audit sandbox (run tests independently; do not dispatch)'), 'to_lane=audit 时必须包含精简 Guard 防呆行');

    // 1.0b 验证非 audit 工单（如 impl）不注入 Guard 审计沙箱行
    const resNonAudit = runBaton(tmpDir, 'new impl task "测试非审计工单无锚定" --from arch', { HANDOFF_LANE: 'arch' });
    const idNonAudit = resNonAudit.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    const promptNonAudit = runBaton(tmpDir, `prompt ${idNonAudit}`, { HANDOFF_LANE: 'arch' });
    assert.ok(!promptNonAudit.stdout.includes('Guard:'), '非 audit 工单严禁注入 Guard 审计锚定');

    // 1.1 验证当 Round > 1 时，轮次拼接在 Ticket 行末尾（...-R2），不再单独输出 [Task Round] 行
    const hFile = path.join(tmpDir, '.handoffs', 'handoffs', `${idA}.md`);
    const hContent = fs.readFileSync(hFile, 'utf8').replace(/round:\s*1/, 'round: 2');
    fs.writeFileSync(hFile, hContent, 'utf8');
    const promptRound2 = runBaton(tmpDir, `prompt ${idA}`, { HANDOFF_LANE: 'arch' });
    const promptIdA_R2 = idA.replace(/-R\d+$/, '-R2');
    assert.ok(promptRound2.stdout.includes(`Ticket: ${promptIdA_R2}`), 'Round 2 必须直接拼接在 Ticket 行末尾');
    assert.ok(!promptRound2.stdout.includes('[Task Round]') && !promptRound2.stdout.includes('[任务轮次]'), '不再输出独立的 [Task Round] 行');

    // 2. 验证 baton lane 指令
    const sId = 'sess-test-' + Date.now();
    const sEnv = { BATON_SESSION_ID: sId, HANDOFF_LANE: '' };

    // 2.1 绑定 lane
    const setRes = runBaton(tmpDir, 'lane test-runner', sEnv);
    assert.equal(setRes.status, 0);
    assert.ok(setRes.stdout.includes('test-runner'));

    // 2.2 查看 lane (--json)
    const viewJson = runBaton(tmpDir, 'lane --json', sEnv);
    assert.equal(viewJson.status, 0);
    const parsed = JSON.parse(viewJson.stdout);
    assert.equal(parsed.session_lane, 'test-runner');
    assert.equal(parsed.effective_lane, 'test-runner');

    // 2.3 清除 lane (--clear)
    const clearRes = runBaton(tmpDir, 'lane --clear', sEnv);
    assert.equal(clearRes.status, 0);
    const viewAfterClear = runBaton(tmpDir, 'lane --json', sEnv);
    const parsedAfter = JSON.parse(viewAfterClear.stdout);
    assert.equal(parsedAfter.session_lane, null);
    assert.equal(parsedAfter.effective_lane, 'unbound');
  });

  it('31. [v2.34.0] 单工单严禁 --async 逃逸监听硬门禁、转递前置门禁防御与未监听借据系统（Unwatched Debt Guard）', () => {
    const tmpDir = createTestRepo();

    // 1. 创建单份工单
    const resA = runBaton(tmpDir, 'new audit task "审计单单A" --from impl');
    const idA = resA.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];

    // 2. 在 Agent 托管环境下裸调用 forward（未指定 --wait、--async、--no-wait），必须物理门禁拦截退出 1，且工单不得被脏写
    const bareFwd = runBaton(tmpDir, `forward ${idA}`, { BATON_AGENT_HOST: 'antigravity' });
    assert.notEqual(bareFwd.status, 0, 'Agent 环境下裸 forward 必须拦截');
    assert.match(bareFwd.stderr + bareFwd.stdout, /必须挂起监听探针|Background Listener Required/);
    const showBare = runBaton(tmpDir, `show ${idA}`);
    assert.match(showBare.stdout, /status:\s*draft/, '前置门禁拦截时严禁脏写工单状态为 forwarded');

    // 3. 在 Agent 托管环境下对单工单使用 --async 逃逸，必须物理拦截退出 1
    const singleAsync = runBaton(tmpDir, `forward ${idA} --async`, { BATON_AGENT_HOST: 'antigravity' });
    assert.notEqual(singleAsync.status, 0, '单工单严禁使用 --async');
    assert.match(singleAsync.stderr + singleAsync.stdout, /单工单严禁使用 --async 逃逸监听|prohibited for single ticket/);
    const showAsync = runBaton(tmpDir, `show ${idA}`);
    assert.match(showAsync.stdout, /status:\s*draft/, '前置门禁拦截时严禁脏写工单状态为 forwarded');

    // 4. 创建第二份工单，测试批量并发派发（ids.length > 1）：合法放行并记入借据
    const resB = runBaton(tmpDir, 'new audit task "审计单单B" --from impl');
    const idB = resB.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];

    const batchRes = runBaton(tmpDir, `forward ${idA} ${idB} --async`, { BATON_AGENT_HOST: 'antigravity' });
    assert.equal(batchRes.status, 0, '多工单允许使用 --async 并发派发');
    assert.match(batchRes.stdout, /异步并发派发模式|Async Dispatch Mode/);

    // 验证借据文件 unwatched_debt.json 已落盘
    const debtFile = path.join(tmpDir, '.handoffs', '.watch', 'unwatched_debt.json');
    assert.ok(fs.existsSync(debtFile), '未监听借据文件必须存在');
    const debtData = JSON.parse(fs.readFileSync(debtFile, 'utf8'));
    assert.ok(debtData.some(d => d.id === idA), '借据中必须包含 idA');
    assert.ok(debtData.some(d => d.id === idB), '借据中必须包含 idB');

    // 5. 在借据未平账时，若试图再次 forward 新工单，必须实施未清偿借据门禁拦截
    const resC = runBaton(tmpDir, 'new audit task "审计单单C" --from impl');
    const idC = resC.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    const blockedByDebt = runBaton(tmpDir, `forward ${idC} --wait`, { BATON_AGENT_HOST: 'antigravity' });
    assert.notEqual(blockedByDebt.status, 0, '存在未清偿借据时必须拦截后续派发');
    assert.match(blockedByDebt.stderr + blockedByDebt.stdout, /未清偿监听借据拦截|Unwatched Debt Gate Blocked/);

    // 6. 验证 reportUnwatchedPending / baton check 输出一键平账命令
    const checkRes = runBaton(tmpDir, 'check', { HOME: tmpDir });
    assert.match(checkRes.stdout, /一键启动后台监听平账|Start background listener/);

    // 7. 模拟通过 mock watcher 启动监听接管并核销平账
    const watchDir = path.join(tmpDir, '.handoffs', '.watch');
    fs.writeFileSync(path.join(watchDir, `${idA}.json`), JSON.stringify({ id: idA, pid: process.pid, started_at: new Date().toISOString() }), 'utf8');
    fs.writeFileSync(path.join(watchDir, `${idB}.json`), JSON.stringify({ id: idB, pid: process.pid, started_at: new Date().toISOString() }), 'utf8');

    // 再次派发 idC 带 --no-wait：此时 activeDebts 已被活跃 watcher 自动平账，顺利放行
    const passAfterDebtCleared = runBaton(tmpDir, `forward ${idC} --no-wait`, { BATON_AGENT_HOST: 'antigravity' });
    assert.equal(passAfterDebtCleared.status, 0, '借据平账后派发顺利放行');
  });

  it('32. [v2.35.0/v2.47.0] 新版工单 ID 引擎 (<PROJECT>-YYYYMMDD-HHMM-R1)、同源家族原地演进 (-R1 -> -R2)，与任务主题母题恒定 (sanitizeTaskTopic 强力剥离轮次噪音)', () => {
    const tmpDir = createTestRepo();

    // 1. 验证默认生成的工单 ID 格式为 <PROJECT>-YYYYMMDD-HHMM-R1
    const res = runBaton(tmpDir, 'new audit task "ADR-073专项C-多轨EventInbox幂等去重与防风暴双盲审计" --from impl');
    assert.equal(res.status, 0);
    const m = res.stdout.match(/Created Intra-Repo Baton (TEST-PROJECT-\d{8}-\d{4}(?:-\d{2})?-R1)/);
    assert.ok(m, '新建工单应默认生成形如 TEST-PROJECT-YYYYMMDD-HHMM-R1 的格式');
    const id = m[1];
    const baseId = id.replace(/-R\d+$/, '');

    // 2. 模拟工单标题被意外追加轮次噪音 (如 · Round 2、[Round 2])
    const ticketFile = path.join(tmpDir, '.handoffs', 'handoffs', `${id}.md`);
    let content = fs.readFileSync(ticketFile, 'utf8');
    content = content.replace(/# .*/, '# ADR-073专项C-多轨EventInbox幂等去重与防风暴双盲审计 · Round 2 (修复xx问题)');
    fs.writeFileSync(ticketFile, content, 'utf8');

    // 3. 验证 prompt 产出的提示词中 Topic 必须纯净剔除轮次噪音
    const promptRes = runBaton(tmpDir, `prompt ${id}`, { BATON_LANG: 'zh' });
    assert.equal(promptRes.status, 0);
    assert.match(promptRes.stdout, /^Topic: ADR-073专项C-多轨EventInbox幂等去重与防风暴双盲审计$/m);
    assert.ok(!promptRes.stdout.includes('· Round 2'), '任务主题严禁包含 · Round 2 噪音');
    assert.ok(!promptRes.stdout.includes('修复xx问题'), '任务主题严禁包含修复噪音');

    // 4. 转递工单 (Round 1)
    const fwdRes = runBaton(tmpDir, `forward ${id} --no-wait`, { BATON_AGENT_HOST: 'antigravity' });
    assert.equal(fwdRes.status, 0);

    // 5. 审计方驳回打回整改 (原地从 -R1 演进进入 -R2)
    const rejectRes = runBaton(tmpDir, `reject ${id} -n "验收未通过，需修复幂等锁逻辑" --as audit`, { BATON_LANG: 'zh' });
    assert.equal(rejectRes.status, 0);
    const idR2 = `${baseId}-R2`;

    // 6. 验证驳回裁决提示词（简洁单行：审计完成，裁决 NO-GO；严禁接收方输出多行出站交接卡片）
    assert.match(rejectRes.stdout, /审计完成，裁决 NO-GO（工单已退回实现方进入 Round 2）/);
    assert.doesNotMatch(rejectRes.stdout, /^Topic:/m);
    assert.doesNotMatch(rejectRes.stdout, /^Ticket:/m);
    assert.doesNotMatch(rejectRes.stdout, /\[Task Topic\]/);
    assert.doesNotMatch(rejectRes.stdout, /\[工单编号\]/);
    assert.doesNotMatch(rejectRes.stdout, /\[Ticket ID\]/);
    assert.doesNotMatch(rejectRes.stdout, /\[驳回角色\]/);
    assert.doesNotMatch(rejectRes.stdout, /\[驳回理由\]/);

    // 验证发起方 A 重新出站转递时呈现 Ticket: ...-R2 且无独立 [Task Round] 行
    const fwdRound2 = runBaton(tmpDir, `forward ${idR2} --no-wait`, { BATON_AGENT_HOST: 'antigravity', BATON_LANG: 'zh' });
    assert.equal(fwdRound2.status, 0);
    const promptRound2 = runBaton(tmpDir, `prompt ${id}`, { BATON_LANG: 'zh' });
    assert.ok(promptRound2.stdout.includes(`Ticket: ${idR2}`), 'Round 2 必须在 Ticket 末尾携带 -R2 后缀');
    assert.ok(!promptRound2.stdout.includes('[Task Round]'), '不再输出独立 [Task Round] 行');
    assert.match(promptRound2.stdout, /^Topic: ADR-073专项C-多轨EventInbox幂等去重与防风暴双盲审计$/m);

    // 验证驳回理由精准写入演进后的 -R2 工单（且原 -R1 文件已被原子替换）
    const ticketFileR2 = path.join(tmpDir, '.handoffs', 'handoffs', `${idR2}.md`);
    assert.ok(!fs.existsSync(ticketFile), '原地演进后旧的 -R1 物理文件不得残留重复');
    assert.ok(fs.existsSync(ticketFileR2), '演进后的 -R2 物理文件必须存在');
    const ticketBody = fs.readFileSync(ticketFileR2, 'utf8');
    assert.match(ticketBody, /## 驳回记录/);
    assert.match(ticketBody, /验收未通过，需修复幂等锁逻辑/);

    // 7. 同源家族演进验证：通过旧 ID (-R1) 或基底 ID 均可反向查找最新 Round 2 工单
    const showRound2 = runBaton(tmpDir, `show ${id}`);
    assert.equal(showRound2.status, 0);
    assert.match(showRound2.stdout, /round:\s*2/);
    assert.match(showRound2.stdout, new RegExp(`^#\\s*${idR2}`, 'm'));

    // 8. 验证 --legacy-id / BATON_LEGACY_ID=1 回退支持
    const legacyRes = runBaton(tmpDir, 'new audit task "老格式兼容测试" --from impl --legacy-id');
    assert.equal(legacyRes.status, 0);
    assert.match(legacyRes.stdout, /Created Intra-Repo Baton audit-\d{8}-\d{2}-task-R1/, '应成功生成老格式 -R1 ID');
  });

  it('33. [v2.35.0] 会话亲和性机制 (Session Affinity · conversation_id 固化、出站提示词锚定、状态看板打标与 --current 亲和性过滤)', () => {
    const tmpDir = createTestRepo();
    const sessionA = 'session-alpha-11112222';
    const sessionB = 'session-beta-33334444';

    // 1. 会话 A 发起工单 A：Frontmatter 自动固化 conversation_id
    const resA = runBaton(tmpDir, 'new audit task "会话A的主线任务" --from impl', { BATON_SESSION_ID: sessionA });
    assert.equal(resA.status, 0);
    const idA = extractTicketId(resA.stdout);
    assert.ok(idA, '工单 A 必须成功创建');

    const fileA = path.join(tmpDir, '.handoffs', 'handoffs', `${idA}.md`);
    const contentA = fs.readFileSync(fileA, 'utf8');
    assert.match(contentA, new RegExp(`conversation_id:\\s*${sessionA}`), '工单 A frontmatter 必须固化 conversation_id');

    // 2. 验证 show 包含 conversation_id
    const showA = runBaton(tmpDir, `show ${idA}`, { BATON_SESSION_ID: sessionA });
    assert.match(showA.stdout, new RegExp(`conversation_id:\\s*${sessionA}`));

    // 3. 验证 prompt 提示词中 Ticket 锚定 conversation_id-R1
    const promptZh = runBaton(tmpDir, `prompt ${idA}`, { BATON_SESSION_ID: sessionA, BATON_LANG: 'zh' });
    assert.match(promptZh.stdout, new RegExp(`^Ticket: ${sessionA}-R1$`, 'm'), '提示词中 Ticket 必须使用 conversation_id-R1');

    const promptEn = runBaton(tmpDir, `prompt ${idA}`, { BATON_SESSION_ID: sessionA, BATON_LANG: 'en' });
    assert.match(promptEn.stdout, new RegExp(`^Ticket: ${sessionA}-R1$`, 'm'), '英文提示词中 Ticket 必须使用 conversation_id-R1');

    // 4. 会话 B 发起工单 B
    const resB = runBaton(tmpDir, 'new audit task "会话B的独立任务" --from impl', { BATON_SESSION_ID: sessionB });
    assert.equal(resB.status, 0);
    const idB = extractTicketId(resB.stdout);
    assert.ok(idB, '工单 B 必须成功创建');

    // 5. 在会话 A 环境下执行 baton status：
    //    工单 A 标记为 [本对话]，工单 B 明确标记为 [外部对话: sessio...]
    const statusInA = runBaton(tmpDir, 'status', { BATON_SESSION_ID: sessionA, BATON_LANG: 'zh' });
    assert.equal(statusInA.status, 0);
    assert.match(statusInA.stdout, new RegExp(`${idA}[\\s\\S]*?\\[本对话\\]`), '会话A中的工单A应标记为 [本对话]');
    assert.match(statusInA.stdout, new RegExp(`${idB}[\\s\\S]*?\\[外部对话:\\s*${sessionB.slice(0, 8)}\\]`), '异源工单B应标记为 [外部对话: 前8位]');

    // 6. 验证 --current / --mine 亲和性过滤：只拉取本会话工单，彻底阻断串扰
    const currentInA = runBaton(tmpDir, 'status --current', { BATON_SESSION_ID: sessionA, BATON_LANG: 'zh' });
    assert.equal(currentInA.status, 0);
    assert.ok(currentInA.stdout.includes(idA), 'status --current 必须包含本会话工单 A');
    assert.ok(!currentInA.stdout.includes(idB), 'status --current 严禁包含外部会话工单 B');
    assert.match(currentInA.stdout, /本会话过滤/);

    const mineInA = runBaton(tmpDir, 'status --mine', { BATON_SESSION_ID: sessionA, BATON_LANG: 'zh' });
    assert.equal(mineInA.status, 0);
    assert.ok(mineInA.stdout.includes(idA), 'status --mine 必须包含本会话工单 A');
    assert.ok(!mineInA.stdout.includes(idB), 'status --mine 严禁包含外部会话工单 B');

    // 7. 多轮流转只读锁定：在另一会话转递工单 A（通过 --force-session 放行跨会话），conversation_id 依然锁定为 sessionA
    const fwdRes = runBaton(tmpDir, `forward ${idA} --no-wait --force-session`, { BATON_SESSION_ID: 'session-gamma-77778888', BATON_AGENT_HOST: 'antigravity' });
    assert.equal(fwdRes.status, 0);
    const contentAAfterFwd = fs.readFileSync(fileA, 'utf8');
    assert.match(contentAAfterFwd, new RegExp(`conversation_id:\\s*${sessionA}`), '多轮流转中 conversation_id 必须只读锁定');

    // 8. 存量工单自愈支持：若工单无 conversation_id，baton check --fix 自动补齐
    const legacyFile = path.join(tmpDir, '.handoffs', 'handoffs', `${idA}.md`);
    let legacyContent = fs.readFileSync(legacyFile, 'utf8');
    legacyContent = legacyContent.replace(/conversation_id:.*\n/, '');
    fs.writeFileSync(legacyFile, legacyContent, 'utf8');
    assert.ok(!fs.readFileSync(legacyFile, 'utf8').includes('conversation_id:'), '已剥除 conversation_id 模拟存量工单');

    const fixRes = runBaton(tmpDir, `check ${idA} --fix`, { BATON_SESSION_ID: sessionA });
    assert.equal(fixRes.status, 0);
    assert.match(fixRes.stdout, /已安全补齐缺失的 conversation_id/);
    assert.match(fs.readFileSync(legacyFile, 'utf8'), new RegExp(`conversation_id:\\s*${sessionA}`));

    // 9. 智能工单 ID 解析器双向反查：以 conversation_id 作为入参，各 CLI 子命令无感透明解析
    const showByConv = runBaton(tmpDir, `show ${sessionA}`);
    assert.equal(showByConv.status, 0);
    assert.match(showByConv.stdout, new RegExp(`#\\s*${idA}`));

    const promptByConv = runBaton(tmpDir, `prompt ${sessionA}`, { BATON_SESSION_ID: sessionA, BATON_LANG: 'zh' });
    assert.equal(promptByConv.status, 0);
    assert.match(promptByConv.stdout, /会话A的主线任务/);
  });

  it('34. [v2.35.1] 跨会话监听多实例安全共存与孤儿精准抑制（Session Affinity & Multi-Window Concurrent Listening）', async () => {
    const tmpDir = createTestRepo();
    const res = runBaton(tmpDir, 'new impl task "测试多窗口并发监听协同" --from audit');
    const id = res.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];

    // 1. 模拟窗口 A (会话 session-A) 正在运行监听
    const sessionA = 'session-window-A-11112222';
    const sessionB = 'session-window-B-33334444';
    const watchDir = path.join(tmpDir, '.handoffs', '.watch');
    fs.mkdirSync(watchDir, { recursive: true });
    const watchFile = path.join(watchDir, `${id}.json`);

    // 启动一个常驻后台存活的真实进程代表窗口 A
    const childA = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      detached: true,
      stdio: 'ignore'
    });
    childA.unref();

    try {
      // 写入窗口 A 的监听记录
      fs.writeFileSync(watchFile, JSON.stringify({
        id,
        pid: childA.pid,
        session_id: sessionA,
        conversation_id: sessionA,
        started_at: new Date().toISOString(),
        watchers: [{
          pid: childA.pid,
          session_id: sessionA,
          conversation_id: sessionA,
          started_at: new Date().toISOString()
        }]
      }, null, 2), 'utf8');

      // 2. 窗口 B (会话 session-B) 启动工单监听（工单处于 forwarded 态，timeout 200ms）
      const waitResB = runBaton(tmpDir, `wait ${id} --timeout 200ms`, {
        BATON_SESSION_ID: sessionB,
        BATON_LANG: 'zh',
        HOME: tmpDir
      });

      assert.ok(waitResB.stdout.includes('多端协同监听') || waitResB.stderr.includes('多端协同监听') || waitResB.stdout.includes('Handoff Wait'), '应触发多端监听逻辑');

      // 核心断言：窗口 A 的进程绝对没有被 SIGTERM 杀死（依然存活！）
      let childAAlive = false;
      try {
        process.kill(childA.pid, 0);
        childAAlive = true;
      } catch {}
      assert.ok(childAAlive, '跨会话并发监听时，窗口 B 绝对严禁杀死窗口 A 的监听进程！');

      // 3. 验证同会话孤儿抑制（同会话内重复开启监听，应杀死旧孤儿）
      // 模拟窗口 A 在 sessionA 下再次启动监听，此时 childA 应被安全接管并杀死
      runBaton(tmpDir, `wait ${id} --timeout 200ms`, {
        BATON_SESSION_ID: sessionA,
        BATON_LANG: 'zh',
        HOME: tmpDir
      });

      // 等待 SIGTERM 信号传递与内核/libuv 回收子进程（避免高负载下固定 100ms 偶发竞态）
      let childAExited = false;
      childA.once('exit', () => { childAExited = true; });
      const deadline = Date.now() + 1500;
      let childAAfterSameSession = true;
      while (Date.now() < deadline) {
        await new Promise(r => setTimeout(r, 50));
        if (childAExited || childA.exitCode !== null || childA.signalCode !== null) {
          childAAfterSameSession = false;
          break;
        }
        try {
          process.kill(childA.pid, 0);
        } catch {
          childAAfterSameSession = false;
          break;
        }
      }
      assert.ok(!childAAfterSameSession, '同会话内重复开启监听，应当精准终止本会话旧孤儿进程！');
    } finally {
      try { process.kill(childA.pid, 'SIGKILL'); } catch {}
    }
  });

  it('35. [v2.39.0] 避免交接角色漂移与入站纯净单行裁决提示词（Anti-Role-Drift & Pure Inbound Single-Line Verdict Prompt）', () => {
    const tmpDir = createTestRepo();

    // 1. 发起方 A 创建工单并转递
    const newRes = runBaton(tmpDir, 'new audit task "测试回执提示词极简化与角色防漂移" --from impl');
    const id = newRes.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    runBaton(tmpDir, `forward ${id} --no-wait`, { BATON_AGENT_HOST: 'antigravity' });

    // 2. 接收方 B (audit) 裁决驳回 (NO-GO)
    const rejectRes = runBaton(tmpDir, `reject ${id} -n "判据不满足，打回重构" --as audit`, { BATON_LANG: 'zh' });
    assert.equal(rejectRes.status, 0);
    // 核心断言：输出简洁单行裁决提示词，严禁输出多行出站交接卡片，且彻底移除“可复制”冗余标题与代码块包裹
    assert.match(rejectRes.stdout, /审计完成，裁决 NO-GO（工单已退回实现方进入 Round 2）/);
    assert.doesNotMatch(rejectRes.stdout, /请 \[实现方\] 接单：/);
    assert.doesNotMatch(rejectRes.stdout, /\[任务主题\]/);
    assert.doesNotMatch(rejectRes.stdout, /可复制裁决提示词/);
    assert.doesNotMatch(rejectRes.stdout, /```/);

    // 3. 发起方 A 重新出站转递，计算并输出 Round 2 完整交接卡片（轮次拼接于 Ticket 末尾 -R2）
    const idR2 = id.replace(/-R\d+$/, '-R2');
    const fwdRes = runBaton(tmpDir, `forward ${idR2} --no-wait`, { BATON_AGENT_HOST: 'antigravity', BATON_LANG: 'zh' });
    assert.equal(fwdRes.status, 0);
    const promptRes = runBaton(tmpDir, `prompt ${idR2}`, { BATON_LANG: 'zh' });
    assert.ok(promptRes.stdout.includes(`Ticket: ${idR2}`), 'Round 2 交接卡片必须将 -R2 拼接至 Ticket');
    assert.ok(!promptRes.stdout.includes('[Task Round]'), '不应再输出单独的 [Task Round] 行');
    assert.match(promptRes.stdout, /@audit Please take handoff \(impl -> audit\):/);

    // 4. 接收方 B (audit) 重新复审通过并交付 (GO)
    const nonce = runBaton(tmpDir, `show ${idR2} --nonce`).stdout.trim();
    const deliverRes = runBaton(tmpDir, `receipt ${idR2} -n "## 状态 / 结论\\n- **结论**：PASS\\n## 说明\\n已全量通过" --deliver --as audit --audit-nonce "${nonce}" --evidence-note "复审全通"`, { BATON_LANG: 'zh' });
    assert.equal(deliverRes.status, 0);
    // 核心断言：audit 交付输出方案 A 标准裁决行（包含请发起方查收审计回执与审计完成信息），严禁输出多行交接卡片，彻底移除“可复制”冗余标题与代码块包裹
    assert.match(deliverRes.stdout, /请 \[impl\] 查收审计回执并闭环工单/);
    assert.match(deliverRes.stdout, /Round 2 · GO/);
    assert.doesNotMatch(deliverRes.stdout, /可复制交付提示词/);
    assert.doesNotMatch(deliverRes.stdout, /```/);

    // 5. 跨角色防漂移验证：若工单发起方为 arch（架构设计方），驳回时必须动态退回“架构设计方”，严禁写死“实现方”
    const newArchRes = runBaton(tmpDir, 'new audit task "测试非impl角色防漂移" --from arch');
    const archId = newArchRes.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    runBaton(tmpDir, `forward ${archId} --no-wait`, { BATON_AGENT_HOST: 'antigravity' });
    const rejectArchRes = runBaton(tmpDir, `reject ${archId} -n "架构规格不符，驳回重构" --as audit`, { BATON_LANG: 'zh' });
    assert.equal(rejectArchRes.status, 0);
    assert.match(rejectArchRes.stdout, /审计完成，裁决 NO-GO（工单已退回架构设计方进入 Round 2）/);
    assert.doesNotMatch(rejectArchRes.stdout, /退回实现方/);
  });

  it('36. [v2.36.0] 会话 ID 与工单 ID 全局统一为会话 ID，且严禁跨会话处理工单 (Anti-Cross-Session Hard Gate)', () => {
    const tmpDir = createTestRepo();
    const testSession = '4e34646a-74c7-4f1e-b56f-81f49698e9d0';
    const externalSession = 'session-gamma-external-9999';

    // 1. 在 AI 会话环境中新建工单：工单物理 ID 为 <conversation_id>-R1，conversation_id 保持纯粹会话 ID
    const expectedR1 = `${testSession}-R1`;
    const newRes = runBaton(tmpDir, 'new audit task "统一会话ID与工单ID" --from impl', { BATON_SESSION_ID: testSession });
    assert.equal(newRes.status, 0, `新建工单失败: ${newRes.stderr}\n${newRes.stdout}`);
    const id = extractTicketId(newRes.stdout);
    assert.equal(id, expectedR1, '工单物理 ID 必须为 <会话 ID>-R1');

    // 物理文件与 Frontmatter 验证
    const ticketFile = path.join(tmpDir, '.handoffs', 'handoffs', `${expectedR1}.md`);
    assert.ok(fs.existsSync(ticketFile), `物理工单文件必须为 ${expectedR1}.md`);
    const content = fs.readFileSync(ticketFile, 'utf8');
    assert.match(content, new RegExp(`handoff_id:\\s*${expectedR1}`), 'handoff_id 必须为 <会话 ID>-R1');
    assert.match(content, new RegExp(`conversation_id:\\s*${testSession}(?:\\r?\\n|$)`), 'conversation_id 必须为纯粹会话 ID');

    // 出站提示词验证：Ticket 与 File 严格指向 <会话 ID>-R1
    const promptRes = runBaton(tmpDir, `prompt ${id}`, { BATON_SESSION_ID: testSession, BATON_LANG: 'zh' });
    assert.match(promptRes.stdout, new RegExp(`^Ticket: ${expectedR1}$`, 'm'));
    assert.match(promptRes.stdout, new RegExp(`^File: .*?\\.handoffs/handoffs/${expectedR1}\\.md$`, 'm'));

    // 2. 跨会话硬门禁 (Anti-Cross-Session Hard Gate)：
    // 异源外部会话 (externalSession) 尝试推进 (forward) 工单，必须被物理阻断
    const fakeForward = runBaton(tmpDir, `forward ${id} --no-wait`, { BATON_SESSION_ID: externalSession, BATON_AGENT_HOST: 'antigravity' });
    assert.notEqual(fakeForward.status, 0, '跨会话 forward 必须被拦截');
    assert.match(fakeForward.stderr + fakeForward.stdout, /CROSS_SESSION_MUTATION_BLOCKED/);

    // 原发起会话 (testSession) 推进 (forward)，放行
    const validForward = runBaton(tmpDir, `forward ${id} --no-wait`, { BATON_SESSION_ID: testSession, BATON_AGENT_HOST: 'antigravity' });
    assert.equal(validForward.status, 0, `同会话 forward 应该成功: ${validForward.stderr}`);

    // 3. 接收方 (audit) 正常写入回执并交付
    const deliverRes = runBaton(tmpDir, `receipt ${id} -n "## 状态 / 结论\\n- **结论**：PASS" --deliver --auto-nonce --as audit --evidence-note "用例全绿"`, {
      BATON_SESSION_ID: 'audit-actor-session',
      HANDOFF_LANE: ''
    });
    assert.equal(deliverRes.status, 0, `接收方交付应该成功: ${deliverRes.stderr}`);
    const receiptFile = path.join(tmpDir, '.handoffs', 'receipts', `${expectedR1}-resp.md`);
    assert.ok(fs.existsSync(receiptFile), `物理回执文件必须为 ${expectedR1}-resp.md`);

    // 4. 异源外部会话 (externalSession) 尝试验收闭环 (accept)，必须被物理阻断
    const fakeAccept = runBaton(tmpDir, `accept ${id} --as impl -n "外部闭环"`, { BATON_SESSION_ID: externalSession });
    assert.notEqual(fakeAccept.status, 0, '跨会话 accept 必须被拦截');
    assert.match(fakeAccept.stderr + fakeAccept.stdout, /CROSS_SESSION_MUTATION_BLOCKED/);

    // 原发起会话 (testSession) 验收闭环 (accept)，放行
    const validAccept = runBaton(tmpDir, `accept ${id} --as impl -n "确认完成"`, { BATON_SESSION_ID: testSession });
    assert.equal(validAccept.status, 0, `同会话 accept 应该成功: ${validAccept.stderr}`);

    // 5. 异源外部会话 (externalSession) 尝试重开 (reopen)，必须被物理阻断
    const fakeReopen = runBaton(tmpDir, `reopen ${id} -n "外部重开"`, { BATON_SESSION_ID: externalSession });
    assert.notEqual(fakeReopen.status, 0, '跨会话 reopen 必须被拦截');
    assert.match(fakeReopen.stderr + fakeReopen.stdout, /CROSS_SESSION_MUTATION_BLOCKED/);

    // 原发起会话 (testSession) 重开 (reopen)，放行
    const validReopen = runBaton(tmpDir, `reopen ${id} --as impl -n "发起方重开"`, { BATON_SESSION_ID: testSession });
    assert.equal(validReopen.status, 0, `同会话 reopen 应该成功: ${validReopen.stderr}`);
  });

  it('37. [v2.36.1] WorkBuddy/CodeBuddy 会话 ID 接入 (CODEBUDDY_SESSION_ID / CLAUDE_SESSION_ID / BAGGAGE) 与未识别会话 ID fail-closed 门禁', () => {
    const tmpDir = createTestRepo();
    const cbSession = '0cab7cf6-1111-2222-3333-444455556666';
    const otherCbSession = '99998888-7777-6666-5555-444433332222';

    // 1. 注入 CODEBUDDY_SESSION_ID（不显式传 BATON_ID_FORMAT），验证自动识别为 session 模式且 handoff_id == 文件名 == <会话 ID>-R1
    const expectedCbR1 = `${cbSession}-R1`;
    const newRes = runBaton(tmpDir, 'new audit task "WorkBuddy 会话合一验证" --from impl', {
      CODEBUDDY_SESSION_ID: cbSession,
      CLAUDE_SESSION_ID: cbSession,
      WORKBUDDY_AGENT: '1',
      BATON_ID_FORMAT: undefined
    });
    assert.equal(newRes.status, 0, `CODEBUDDY_SESSION_ID 建单失败: ${newRes.stderr}\n${newRes.stdout}`);
    const id = extractTicketId(newRes.stdout);
    assert.equal(id, expectedCbR1, '工单物理 ID 必须为 <CODEBUDDY_SESSION_ID>-R1');
    const ticketFile = path.join(tmpDir, '.handoffs', 'handoffs', `${expectedCbR1}.md`);
    assert.ok(fs.existsSync(ticketFile), `物理工单文件必须为 ${expectedCbR1}.md`);
    const content = fs.readFileSync(ticketFile, 'utf8');
    assert.match(content, new RegExp(`handoff_id:\\s*${expectedCbR1}`));
    assert.match(content, new RegExp(`conversation_id:\\s*${cbSession}(?:\\r?\\n|$)`));

    // 2. 跨会话 forward 必须被 CROSS_SESSION_MUTATION_BLOCKED 拦截
    const crossForward = runBaton(tmpDir, `forward ${id} --no-wait`, {
      CODEBUDDY_SESSION_ID: otherCbSession,
      WORKBUDDY_AGENT: '1'
    });
    assert.notEqual(crossForward.status, 0, '跨会话 forward 必须被拦截');
    assert.match(crossForward.stderr + crossForward.stdout, /CROSS_SESSION_MUTATION_BLOCKED/);

    // 原会话 forward 放行，接收方交付后，跨会话 accept 也必须被拦截
    const sameForward = runBaton(tmpDir, `forward ${id} --no-wait`, {
      CODEBUDDY_SESSION_ID: cbSession,
      WORKBUDDY_AGENT: '1'
    });
    assert.equal(sameForward.status, 0, `同会话 forward 应成功: ${sameForward.stderr}`);

    const deliverRes = runBaton(tmpDir, `receipt ${id} -n "## 状态 / 结论\\n- **结论**：PASS" --deliver --auto-nonce --as audit --evidence-note "实测通过"`, {
      CODEBUDDY_SESSION_ID: 'audit-cb-session',
      HANDOFF_LANE: ''
    });
    assert.equal(deliverRes.status, 0, `接收方交付应成功: ${deliverRes.stderr}`);

    const crossAccept = runBaton(tmpDir, `accept ${id} --as impl -n "外部越权闭环"`, {
      CODEBUDDY_SESSION_ID: otherCbSession,
      WORKBUDDY_AGENT: '1'
    });
    assert.notEqual(crossAccept.status, 0, '跨会话 accept 必须被拦截');
    assert.match(crossAccept.stderr + crossAccept.stdout, /CROSS_SESSION_MUTATION_BLOCKED/);

    // 3. BAGGAGE 中 codebuddy.session_id 兜底验证
    const baggageSession = 'baggage-cb-77889900';
    const baggageNew = runBaton(tmpDir, 'new impl task "BAGGAGE 兜底验证" --from audit', {
      BAGGAGE: `foo=bar,codebuddy.session_id=${baggageSession};prop=1`,
      BATON_ID_FORMAT: undefined
    });
    assert.equal(baggageNew.status, 0, `BAGGAGE 兜底建单失败: ${baggageNew.stderr}`);
    assert.equal(extractTicketId(baggageNew.stdout), `${baggageSession}-R1`);

    // 3.1 WorkBuddy 沙箱专属变量 CODEBUDDY_SANDBOX_BROKER_SESSION_ID 必须被收录并合法识别
    const sandboxSession = 'sandbox-cb-55667788';
    const sandboxNew = runBaton(tmpDir, 'new impl task "沙箱 Broker 变量识别验证" --from audit', {
      CODEBUDDY_SANDBOX_BROKER_SESSION_ID: sandboxSession,
      BATON_ID_FORMAT: undefined
    });
    assert.equal(sandboxNew.status, 0, `CODEBUDDY_SANDBOX_BROKER_SESSION_ID 建单失败: ${sandboxNew.stderr}`);
    assert.equal(extractTicketId(sandboxNew.stdout), `${sandboxSession}-R1`, '工单 ID 必须识别沙箱 broker 会话 ID 并追加 -R1');

    // 4. Fail-closed 检测：存在未识别的 *_SESSION_ID 时，禁止静默退化为 timestamp / ppid 绕过 T6
    const unknownNew = runBaton(tmpDir, 'new audit task "未识别会话阻断" --from impl', {
      FUTURE_AGENT_SESSION_ID: 'unrecognized-9999',
      BATON_ID_FORMAT: undefined
    });
    assert.notEqual(unknownNew.status, 0, '未识别宿主会话 ID 新建工单必须 fail-closed 阻断');
    assert.match(unknownNew.stderr + unknownNew.stdout, /UNRECOGNIZED_SESSION_ID/);

    const unknownForward = runBaton(tmpDir, `forward ${id} --no-wait`, {
      FUTURE_AGENT_SESSION_ID: 'unrecognized-9999'
    });
    assert.notEqual(unknownForward.status, 0, '未识别宿主会话 ID 执行 forward 必须 fail-closed 阻断');
    assert.match(unknownForward.stderr + unknownForward.stdout, /UNRECOGNIZED_SESSION_ID/);
  });

  it('38. [v2.36.2] WorkBuddy/CodeBuddy 载体全量支持与出站提示词即时纪律提醒验证', () => {
    const tmpDir = createTestRepo(false);
    const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-home-wb-'));

    try {
      // 1. 项目级：存在 CODEBUDDY.md 时 baton install 自动纳入刷新
      const cbFile = path.join(tmpDir, 'CODEBUDDY.md');
      fs.writeFileSync(cbFile, '# Project Guidelines\nInitial content\n', 'utf8');

      const installProj = runBaton(tmpDir, 'install --project --lang zh', { HOME: fakeHome });
      assert.equal(installProj.status, 0, `install --project 必须成功: ${installProj.stderr}`);
      assert.match(installProj.stdout, /已写入桩: .*CODEBUDDY\.md/);
      assert.match(fs.readFileSync(cbFile, 'utf8'), /### Agent Baton \(Handoff\) 接入桩/);

      // 再次 install 必须幂等
      const installIdempotent = runBaton(tmpDir, 'install --project --lang zh', { HOME: fakeHome });
      assert.equal(installIdempotent.status, 0);
      assert.match(installIdempotent.stdout, /已是最新: .*CODEBUDDY\.md/);

      // 2. 全局级：baton install --global 自动覆盖 WorkBuddy 全局记忆与 CodeBuddy 用户指令
      const installGlobal = runBaton(tmpDir, 'install --global --lang zh', { HOME: fakeHome });
      assert.equal(installGlobal.status, 0, `install --global 必须成功: ${installGlobal.stderr}`);
      const wbMemory = path.join(fakeHome, '.workbuddy', 'MEMORY.md');
      const cbUserMd = path.join(fakeHome, '.CODEBUDDY.md');
      assert.ok(fs.existsSync(wbMemory), '必须生成 ~/.workbuddy/MEMORY.md');
      assert.ok(fs.existsSync(cbUserMd), '必须生成 ~/.CODEBUDDY.md');
      assert.match(fs.readFileSync(wbMemory, 'utf8'), /<!-- handoff-stub:v2\.1 begin -->/);
      assert.match(fs.readFileSync(cbUserMd, 'utf8'), /<!-- handoff-stub:v2\.1 begin -->/);

      // 3. checkStubCarrier 校验：当 CODEBUDDY.md 及全局载体存在时，baton check 正常通过
      const checkRes = runBaton(tmpDir, 'check', { HOME: fakeHome });
      assert.equal(checkRes.status, 0, `包含 CODEBUDDY.md 载体时 check 必须通过: ${checkRes.stderr}`);

      // 若 CODEBUDDY.md 内桩发生漂移，check 必须被精准拦截
      fs.writeFileSync(cbFile, fs.readFileSync(cbFile, 'utf8').replace('Agent Baton', 'Agent Tampered'), 'utf8');
      const checkTampered = runBaton(tmpDir, 'check', { HOME: fakeHome });
      assert.notEqual(checkTampered.status, 0, 'CODEBUDDY.md 桩篡改时 check 必须拦截');
      assert.match(checkTampered.stderr, /载体漂移\/被手工改/);

      // 4. 出站交接提示词即时纪律提醒验证：baton prompt 必须输出醒目的 Agent 收尾约束
      const newRes = runBaton(tmpDir, 'new impl task "提示词纪律提醒测试" --from audit');
      const id = extractTicketId(newRes.stdout);
      const promptZh = runBaton(tmpDir, `prompt ${id}`, { BATON_LANG: 'zh' });
      assert.equal(promptZh.status, 0);
      assert.match(promptZh.stdout, /💡 \[Agent 出站纪律\]/);
      assert.match(promptZh.stdout, /当前 Agent 请将上述 ```text \.\.\. ``` 代码块完整置于本次回复的最末尾/);

      const promptEn = runBaton(tmpDir, `prompt ${id}`, { BATON_LANG: 'en' });
      assert.equal(promptEn.status, 0);
      assert.match(promptEn.stdout, /💡 \[Agent Outbound Rule\]/);
      assert.match(promptEn.stdout, /Current Agent MUST place the exact ```text \.\.\. ``` block above/);
    } finally {
      fs.rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it('39. [v2.37.0] 跨平台鲁棒性加固（Windows字面量转义归一、默认自动交付、wait自愈平息交付、提示词镜像与Cursor/Copilot载体）', async () => {
    const tmpDir = createTestRepo(false);

    // 1. Windows 换行与字面量转义归一化 + 正向回执默认自动交付
    const newRes1 = runBaton(tmpDir, 'new impl task "Windows 换行与自动交付测试" --from audit');
    const id1 = extractTicketId(newRes1.stdout);
    assert.ok(id1, '应当成功创建工单');

    // 模拟 Windows CMD/PowerShell 传入包含字面量 \\n 的参数，且不加 --deliver
    const winNote = '## 状态 / 结论\\n- **结论**：PASS\\n## 交付物\\n- 完成 Windows 转义兼容性修复';
    const winReceipt = runBaton(tmpDir, `receipt ${id1} -n "${winNote}" --as impl --evidence-paths "README.md"`);
    assert.equal(winReceipt.status, 0, `Windows 转义回执必须成功落盘，严禁误杀: ${winReceipt.stderr}\n${winReceipt.stdout}`);
    assert.match(winReceipt.stdout, /交付成功|终态交付已生效/);

    const show1 = runBaton(tmpDir, `show ${id1}`);
    assert.match(show1.stdout, /status:\s*delivered/, '正向回执应当默认自动交付至 delivered 态');

    // 2. 显式 --draft 选项：允许在结论为 PASS 时仍保留在 received 草稿态
    const newRes2 = runBaton(tmpDir, 'new impl task "草稿暂存测试" --from audit');
    const id2 = extractTicketId(newRes2.stdout);
    const draftReceipt = runBaton(tmpDir, `receipt ${id2} -n "## 状态 / 结论\\n- **结论**：PASS\\n## 说明\\n暂存" --draft --as impl --evidence-paths "README.md"`);
    assert.equal(draftReceipt.status, 0);
    const show2 = runBaton(tmpDir, `show ${id2}`);
    assert.match(show2.stdout, /status:\s*received/, '--draft 选项必须保持 status 为 received');

    // 3. cmdWait 平息自愈交付（Auto-Deliver Settle）：工单处于 received 态，wait 平息后自动自愈推进至 delivered 并唤醒
    const waitRes = runBaton(tmpDir, `wait ${id2} --settle 100ms`);
    assert.equal(waitRes.status, 0, `wait 自愈交付必须成功退出: ${waitRes.stderr}\n${waitRes.stdout}`);
    assert.ok(waitRes.stdout.includes('自愈交付') || waitRes.stdout.includes('交付已就绪') || waitRes.stdout.includes('处于终态'), '应触发自愈交付并平息唤醒');
    const show2AfterWait = runBaton(tmpDir, `show ${id2}`);
    assert.match(show2AfterWait.stdout, /status:\s*delivered/, 'wait 平息后工单状态必须推进至 delivered');

    // 4. 出站提示词镜像固化至 .handoffs/.latest-prompt.txt
    const promptRes = runBaton(tmpDir, `prompt ${id1}`, { BATON_LANG: 'zh' });
    assert.equal(promptRes.status, 0);
    assert.match(promptRes.stdout, /\.handoffs\/\.latest-prompt\.txt/);
    const latestPromptFile = path.join(tmpDir, '.handoffs', '.latest-prompt.txt');
    assert.ok(fs.existsSync(latestPromptFile), '.latest-prompt.txt 文件必须物理存在');
    const promptContent = fs.readFileSync(latestPromptFile, 'utf8');
    assert.ok(promptContent.includes(id1), '物理镜像必须包含当前工单编号');
    assert.ok(promptContent.includes(`@impl Please take handoff`), '物理镜像必须包含 Option A 流向提示词内容');

    // 5. Cursor (.cursorrules) 与 GitHub Copilot (.github/copilot-instructions.md) 载体扩展
    const cursorFile = path.join(tmpDir, '.cursorrules');
    fs.writeFileSync(cursorFile, '# Cursor Rules\n', 'utf8');
    const copilotDir = path.join(tmpDir, '.github');
    fs.mkdirSync(copilotDir, { recursive: true });
    const copilotFile = path.join(copilotDir, 'copilot-instructions.md');
    fs.writeFileSync(copilotFile, '# Copilot Instructions\n', 'utf8');

    const installRes = runBaton(tmpDir, 'install --project --lang zh');
    assert.equal(installRes.status, 0);
    assert.match(installRes.stdout, /\.cursorrules/);
    assert.match(installRes.stdout, /copilot-instructions\.md/);
    assert.match(fs.readFileSync(cursorFile, 'utf8'), /<!-- handoff-stub:v2\.1 begin -->/);
    assert.match(fs.readFileSync(copilotFile, 'utf8'), /<!-- handoff-stub:v2\.1 begin -->/);

    const checkRes = runBaton(tmpDir, 'check', { HOME: tmpDir });
    assert.equal(checkRes.status, 0, `包含 Cursor/Copilot 载体时 check 必须通过: ${checkRes.stderr}`);
  });

  it('41. [v2.40.0] 自主双盲审计分诊协议与 --blind 物理脱敏门禁（思维链与自辩小节物理清洗、验收判据硬守卫与 blind: true 烙印）', () => {
    const tmpDir = createTestRepo();

    // 1. 创建审计工单并填充带有思维链与自辩内容的正文
    const res = runBaton(tmpDir, 'new audit task "多维双盲审计分诊验证" --from impl');
    assert.equal(res.status, 0);
    const id = res.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation|review))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    const ticketFile = path.join(tmpDir, '.handoffs', 'handoffs', `${id}.md`);

    const rawTicket = [
      '---',
      `handoff_id: ${id}`,
      'mode: intra-repo',
      'from_lane: impl',
      'to_lane: audit',
      'type: task',
      'status: draft',
      '---',
      '',
      '# 多维双盲审计分诊验证 (to_lane: audit)',
      '',
      '<thinking>',
      '这里是大模型的内部隐式思维过程，包含作者的主观假设与自辩推演，属于认知污染源。',
      '</thinking>',
      '',
      '## 目标',
      '验证自主双盲审计分诊协议。',
      '',
      '## 自辩',
      '这里是开发者的实现心路历程与借口，双盲审计应当将其彻底剥离。',
      '',
      '## 验收判据',
      '- [ ] [D1 规格契约] 接口符合 Spec 契约。',
      '- [ ] [D2 原生门禁] 仓内原生测试全绿通过。',
      '',
      '## 给执行方',
      '独立执行验收判据。',
    ].join('\n');
    fs.writeFileSync(ticketFile, rawTicket, 'utf8');

    // 2. 以双盲模式转递 (--blind)
    const forwardRes = runBaton(tmpDir, `forward ${id} --blind --no-wait`, { BATON_LANG: 'zh' });
    assert.equal(forwardRes.status, 0);
    assert.match(forwardRes.stdout, /物理双盲已生效/);

    // 3. 校验工单落盘内容已被彻底脱敏
    const sanitizedContent = fs.readFileSync(ticketFile, 'utf8');
    assert.ok(!sanitizedContent.includes('<thinking>'), '大模型思维链标签必须被物理剥离');
    assert.ok(!sanitizedContent.includes('认知污染源'), '思维链内部文字必须被物理清洗');
    assert.ok(!sanitizedContent.includes('## 自辩'), '自辩小节标题必须被物理剥离');
    assert.ok(!sanitizedContent.includes('心路历程与借口'), '自辩正文必须被物理清洗');
    assert.match(sanitizedContent, /blind:\s*true/, 'frontmatter 必须烙印 blind: true');
    assert.match(sanitizedContent, /\[D1 规格契约\]/, '客观测验判据必须完整保留');
    assert.match(sanitizedContent, /\[D2 原生门禁\]/, '客观测验判据必须完整保留');

    // 4. baton show 展示双盲标志
    const showRes = runBaton(tmpDir, `show ${id}`, { BATON_LANG: 'en' });
    assert.equal(showRes.status, 0);
    assert.match(showRes.stdout, /Double-Blind Audit Active/);

    // 5. 校验无判据工单无法开启双盲 (Fail-Closed)
    const res2 = runBaton(tmpDir, 'new audit task "缺少判据工单" --from impl');
    const id2 = res2.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation|review))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    const ticketFile2 = path.join(tmpDir, '.handoffs', 'handoffs', `${id2}.md`);
    fs.writeFileSync(ticketFile2, [
      '---',
      `handoff_id: ${id2}`,
      'mode: intra-repo',
      'from_lane: impl',
      'to_lane: audit',
      'type: task',
      'status: draft',
      '---',
      '# 无判据工单',
      '## 目标',
      '只有目标没有判据',
    ].join('\n'), 'utf8');

    const failBlindRes = runBaton(tmpDir, `forward ${id2} --blind --no-wait`, { BATON_LANG: 'zh' });
    assert.notEqual(failBlindRes.status, 0, '缺少验收判据的工单禁止以双盲模式转递');
    assert.match(failBlindRes.stderr + failBlindRes.stdout, /缺少验收判据/);
  });

  it('42. [v2.41.0] 跨客户端角色锚定与状态机归属确定性 (ADR-0016)', () => {
    const tmpDir = createTestRepo();

    // 1. 发起方权威推导：建单不传 --from、无环境变量、无会话锁，自动自愈推导 from_lane 为 impl
    const res1 = runBaton(tmpDir, 'new audit task "验证角色自推导与锚定"', { HANDOFF_LANE: '' });
    assert.equal(res1.status, 0);
    const id1 = res1.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation|review))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    const ticketFile1 = path.join(tmpDir, '.handoffs', 'handoffs', `${id1}.md`);
    const content1 = fs.readFileSync(ticketFile1, 'utf8');
    assert.match(content1, /from_lane:\s*impl/, '建单时未传 --from 必须自动推导为 impl，严禁为空字符串');
    assert.match(content1, /to_lane:\s*audit/);

    // 2. 出站提示词显式双向角色锚定与无缩进流向：@audit Please take handoff (impl -> audit) 与 Action: baton lane audit
    const promptRes = runBaton(tmpDir, `prompt ${id1}`, { BATON_LANG: 'zh' });
    assert.equal(promptRes.status, 0);
    assert.match(promptRes.stdout, /^@audit Please take handoff \(impl -> audit\):/m, '必须明确双方流向 (impl -> audit)');
    assert.match(promptRes.stdout, new RegExp(`^Action: baton lane audit && baton show ${id1}$`, 'm'), '出站提示词必须包含 Action 冷启动指令');

    // 3. 接收方执行 deliver 时，输出指引必须纯净，严禁包含 baton close 诱导词
    const rawTicket1 = [
      '---',
      `handoff_id: ${id1}`,
      'mode: intra-repo',
      'from_lane: impl',
      'to_lane: audit',
      'type: task',
      'status: draft',
      '---',
      '# 验证角色自推导与锚定 (to_lane: audit)',
      '## 目标',
      '测试交付',
      '## 验收判据',
      '- [ ] 实测通过',
    ].join('\n');
    fs.writeFileSync(ticketFile1, rawTicket1, 'utf8');

    // forward 派发工单
    const fwdRes = runBaton(tmpDir, `forward ${id1} --no-wait`);
    assert.equal(fwdRes.status, 0);

    // 接收方登记回执并交付
    const receiptRes = runBaton(tmpDir, `receipt ${id1} -n "## 状态 / 结论\\n- **结论**：PASS\\n## 验证" --auto-nonce --deliver --as audit --evidence-paths "README.md"`);
    assert.equal(receiptRes.status, 0, `交付应成功: ${receiptRes.stderr}`);
    assert.ok(!receiptRes.stdout.includes('baton close'), '接收方 deliver 输出严禁诱导其运行 baton close');
    assert.match(receiptRes.stdout, /(?:请勿切换为发起方角色|reserved for the initiator)/);

    // 4. 非 audit 角色（如 arch 驳回 impl）执行 baton reject 时，元数据必须正确对齐，严禁角色倒错或写死 audit
    const res2 = runBaton(tmpDir, 'new impl task "架构治理任务" --as arch');
    assert.equal(res2.status, 0);
    const id2 = res2.stdout.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation|review))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/)[1];
    const ticketFile2 = path.join(tmpDir, '.handoffs', 'handoffs', `${id2}.md`);
    assert.match(fs.readFileSync(ticketFile2, 'utf8'), /from_lane:\s*arch/, '显式 --as arch 建单必须记录 from_lane: arch');

    // 转递工单
    runBaton(tmpDir, `forward ${id2} --no-wait --as arch`);

    // arch 发现不合规主动驳回退回（从 -R1 原地演进为 -R2）
    const rejectRes = runBaton(tmpDir, `reject ${id2} -n "设计规格不满足需求" --as arch`);
    assert.equal(rejectRes.status, 0, `arch 驳回应成功: ${rejectRes.stderr}`);
    const id2R2 = id2.replace(/-R\d+$/, '-R2');
    const receiptFile2 = path.join(tmpDir, '.handoffs', 'receipts', `${id2R2}-resp.md`);
    assert.ok(fs.existsSync(receiptFile2), '驳回必须生成演进后的 -R2 回执留痕');
    const receiptContent2 = fs.readFileSync(receiptFile2, 'utf8');
    assert.match(receiptContent2, /from_lane:\s*arch/, '驳回回执中的 from_lane 必须为真实驳回者 arch');
    assert.match(receiptContent2, /to_lane:\s*impl/, '驳回回执中的 to_lane 必须为被退回的目标方 impl');

    // 5. 看板状态回显：退回工单回显 lane=impl，杜绝 lane= 空白
    const statusRes = runBaton(tmpDir, `status`);
    assert.equal(statusRes.status, 0);
    assert.match(statusRes.stdout, /lane=impl/, '看板回显退回目标时必须为真实 lane，严禁为空白');
    assert.ok(!statusRes.stdout.includes('lane= '), '看板严禁出现 lane= 空白');
  });

  it('43. [v2.47.0] 工单轮次后缀全生命周期演化 (-R1 -> -R2 -> -R3)、反向查寻、会话粘性锁延续与 forward --wait 无断链跟踪', async () => {
    const tmpDir = createTestRepo();
    const convUuid = 'd33d8c72-b6da-4bdc-9416-430213b59c60';
    const r1Id = `${convUuid}-R1`;
    const r2Id = `${convUuid}-R2`;
    const r3Id = `${convUuid}-R3`;

    // 1. 新建工单自动携带 -R1 后缀，而 frontmatter conversation_id 维持纯 UUID
    const newRes = runBaton(tmpDir, 'new audit task "验证v2.47.0轮次后缀全生命周期演进" --from impl', {
      BATON_SESSION_ID: convUuid,
      BATON_ID_FORMAT: undefined,
    });
    assert.equal(newRes.status, 0, `建单失败: ${newRes.stderr}`);
    assert.equal(extractTicketId(newRes.stdout), r1Id, '初始工单 ID 必须为 <UUID>-R1');

    const hDir = path.join(tmpDir, '.handoffs', 'handoffs');
    const rDir = path.join(tmpDir, '.handoffs', 'receipts');
    assert.ok(fs.existsSync(path.join(hDir, `${r1Id}.md`)), '必须生成 -R1 物理工单文件');

    // 2. 启动后台 forward --wait (模拟发起方监听 R1)，同时执行 reject 使其原地演进为 R2
    // 验证 cmdWait 不会因 R1.md 被重命名为 R2.md 而报 ENOENT 断链，并准确识别 reject 事件唤醒
    const spawnEnv = { ...process.env, BATON_SESSION_ID: convUuid, BATON_AGENT_HOST: 'antigravity', BATON_LANG: 'zh' };
    delete spawnEnv.ANTIGRAVITY_CONVERSATION_ID;
    delete spawnEnv.CODEBUDDY_SESSION_ID;
    delete spawnEnv.HANDOFF_LANE;
    const forwardChild = spawn('node', [HANDOFF_BIN, 'forward', r1Id, '--wait', '--timeout', '15', '--settle', '150ms'], {
      cwd: tmpDir,
      env: spawnEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let waitStdout = '';
    let waitStderr = '';
    forwardChild.stdout.on('data', d => { waitStdout += d.toString(); });
    forwardChild.stderr.on('data', d => { waitStderr += d.toString(); });

    await new Promise(r => setTimeout(r, 800));
    const rejRes1 = runBaton(tmpDir, `reject ${convUuid} -n "第1轮缺陷：需要补齐边界校验" --as audit`, {
      BATON_SESSION_ID: 'audit-reviewer-session-1',
    });
    assert.equal(rejRes1.status, 0, `用无后缀 UUID 反向定位并驳回应当成功: ${rejRes1.stderr}`);

    const waitExitCode = await new Promise((resolve, reject) => {
      const t = setTimeout(() => { forwardChild.kill('SIGKILL'); reject(new Error('cmdWait timeout on -R1 -> -R2 evolution')); }, 12000);
      forwardChild.on('close', code => { clearTimeout(t); resolve(code); });
    });
    assert.equal(waitExitCode, 0, `forward --wait 在工单演进为 R2 后应以 0 唤醒: ${waitStderr}\n${waitStdout}`);
    assert.ok(!waitStdout.includes('物理文件已消失') && !waitStderr.includes('ENOENT'), '严禁在 -R1 -> -R2 原子重命名时触发断链错误');

    // 3. 物理演进验证：R1 文件已迁至 R2，且历史粘性锁仍绑定同一同源工单家族
    assert.ok(!fs.existsSync(path.join(hDir, `${r1Id}.md`)), '旧 -R1 工单文件应已被原子迁移');
    assert.ok(fs.existsSync(path.join(hDir, `${r2Id}.md`)), '新 -R2 工单文件必须就位');
    assert.ok(fs.existsSync(path.join(rDir, `${r2Id}-resp.md`)), '新 -R2 回执文件必须就位');

    // 4. 用过时后缀 r1Id 反向查找与操作：receipt (同会话执行方) & prompt (发起方)
    const promptR2 = runBaton(tmpDir, `prompt ${r1Id}`, { BATON_SESSION_ID: convUuid, BATON_LANG: 'en' });
    assert.equal(promptR2.status, 0, `用旧 ID prompt 应透明追踪至 R2: ${promptR2.stderr}`);
    assert.ok(promptR2.stdout.includes(`Ticket: ${r2Id}`), 'prompt 输出的 Ticket 必须同步为 -R2');
    assert.ok(!promptR2.stdout.includes('  Topic:') && !promptR2.stdout.includes('  Ticket:'), 'Option A 卡片严禁包含前导缩进');
    assert.ok(!promptR2.stdout.includes('[Task Round]'), 'prompt 输出不得再出现独立 [Task Round] 行');

    // 执行方在同一会话中连续操作第 2 次 reject (从 R2 -> R3)，验证 session-ticket affinity 跨越 -R2 -> -R3 不报错
    const deliverR2 = runBaton(tmpDir, `receipt ${r2Id} -n "## 状态 / 结论\\n- **结论**：PASS\\n## 修复说明\\n- 已补齐边界校验" --deliver --auto-nonce --as audit --evidence-note "复核通过"`, {
      BATON_SESSION_ID: 'audit-reviewer-session-1',
    });
    assert.equal(deliverR2.status, 0, `同源会话跨越 -R2 交付不应被粘性锁误拦: ${deliverR2.stderr}`);

    const rejRes2 = runBaton(tmpDir, `reject ${r2Id} -n "第2轮复核：补充性能回归证据" --as audit`, {
      BATON_SESSION_ID: 'audit-reviewer-session-1',
    });
    assert.equal(rejRes2.status, 0, `同源会话跨越 -R2 -> -R3 驳回应当成功: ${rejRes2.stderr}`);
    assert.ok(fs.existsSync(path.join(hDir, `${r3Id}.md`)), '第2轮驳回后必须演进至 -R3.md');
    assert.ok(!fs.existsSync(path.join(hDir, `${r2Id}.md`)), '演进至 -R3 后旧 -R2.md 应已被迁移');

    // 反向查寻：传入裸 UUID 或 -R1 均可命中最高演进轮次 R3
    const showLatest = runBaton(tmpDir, `show ${convUuid}`, { BATON_SESSION_ID: convUuid });
    assert.equal(showLatest.status, 0);
    assert.match(showLatest.stdout, new RegExp(`^#\\s*${r3Id}`, 'm'));
    assert.match(showLatest.stdout, /round:\s*3/);
  });
});
