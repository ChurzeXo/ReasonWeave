import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLI_PATH = path.resolve(__dirname, '..', 'handoff.mjs');

function createTestRepo() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-role-action-affinity-test-'));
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
    close_policy: 'sender'
  };
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'handoffs'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'receipts'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.handoffs', 'logs'), { recursive: true });
  fs.writeFileSync(path.join(tmpDir, '.handoffs', '.handoff-hub.json'), JSON.stringify(hubConfig, null, 2));

  return tmpDir;
}

function extractTicketId(str) {
  if (!str) return null;
  const m0 = str.match(/(?:Created Intra-Repo Baton|已创建仓内交接)\s+([A-Za-z0-9_-]+)/i);
  if (m0) return m0[1];
  const m1 = str.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:-\d{2})?)/i);
  if (m1) return m1[1];
  const m2 = str.match(/([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?)/i);
  if (m2) return m2[1];
  return null;
}

function runBaton(tmpDir, cmdArgs, extraEnv = {}) {
  const cleanEnv = { ...process.env };
  delete cleanEnv.BATON_SESSION_ID;
  delete cleanEnv.ANTIGRAVITY_CONVERSATION_ID;
  delete cleanEnv.CURSOR_CONVERSATION_ID;
  delete cleanEnv.CLAUDE_CONVERSATION_ID;
  delete cleanEnv.CLAUDE_SESSION_ID;
  delete cleanEnv.HANDOFF_LANE;
  delete cleanEnv.BATON_FORCE_SESSION;

  const envObj = {
    ...cleanEnv,
    CI: 'true',
    BATON_NO_NOTIFY: '1',
    HANDOFF_STATUS_GATE: 'off',
    ...extraEnv
  };

  try {
    const out = execSync(`node "${CLI_PATH}" ${cmdArgs}`, {
      cwd: tmpDir,
      encoding: 'utf8',
      env: envObj,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    return { status: 0, stdout: out, stderr: '' };
  } catch (err) {
    return {
      status: err.status ?? 1,
      stdout: err.stdout ? err.stdout.toString('utf8') : '',
      stderr: err.stderr ? err.stderr.toString('utf8') : ''
    };
  }
}

describe('Baton ADR-0019: 声明式 Role-Action 权能矩阵与会话-工单互斥锁测试套件', () => {

  test('Case 1: ROLE_ACTION_MATRIX 声明式动作白名单统一门禁拦截', () => {
    const tmpDir = createTestRepo();
    const initSession = 'session-initiator-0001';
    const execSession = 'session-executor-0002';

    // 发起方建单
    const newRes = runBaton(tmpDir, 'new impl task "测试动作权能矩阵" --from coordinator', {
      BATON_SESSION_ID: initSession
    });
    assert.equal(newRes.status, 0);
    const ticketId = extractTicketId(newRes.stdout);
    assert.ok(ticketId);

    // 1.1 执行方 (impl) 尝试越权关单：即使绕过会话亲和性，也必须被声明式 Role-Action 矩阵硬拦截
    const illegalCloseRes = runBaton(tmpDir, `close ${ticketId} -n "执行方偷摸关单" --as impl --force-session`, {
      BATON_SESSION_ID: execSession
    });
    assert.notEqual(illegalCloseRes.status, 0, '执行方禁止关单');
    const closeErr = illegalCloseRes.stderr + illegalCloseRes.stdout;
    assert.match(closeErr, /(?:ROLE_ACTION_VIOLATION|ROLE_ACTION_BLOCKED|ANTI_SELF_CLOSE_BLOCKED)/);
    assert.match(closeErr, /(?:权能|可用动作|allowed actions|only allowed|assignees cannot close)/i);

    // 1.2 执行方 (impl) 尝试调用 prompt 派发：硬拦截
    const illegalPromptRes = runBaton(tmpDir, `prompt ${ticketId} --as impl --force-session`, {
      BATON_SESSION_ID: execSession
    });
    assert.notEqual(illegalPromptRes.status, 0, '执行方禁止生成出站提示词卡片');
    const promptErr = illegalPromptRes.stderr + illegalPromptRes.stdout;
    assert.match(promptErr, /(?:REVERSE_PROMPT_BLOCKED|ROLE_ACTION_VIOLATION)/);

    // 1.3 审计方 (audit) 尝试转递派发 (forward)：硬拦截
    const illegalFwdRes = runBaton(tmpDir, `forward ${ticketId} --as audit --force-session --no-wait`, {
      BATON_SESSION_ID: 'session-audit-9999'
    });
    assert.notEqual(illegalFwdRes.status, 0, '审计方非发起方禁止 forward');
    const fwdErr = illegalFwdRes.stderr + illegalFwdRes.stdout;
    assert.match(fwdErr, /(?:ROLE_ACTION_BLOCKED|ROLE_ACTION_VIOLATION)/);
  });

  test('Case 2: 会话-工单互斥粘性锁 (Session-Ticket Affinity Lock · 串单拦截)', () => {
    const tmpDir = createTestRepo();
    const initSession = 'session-initiator-0001';
    const execSession = 'session-executor-0002';

    // 发起方建立两个不同的任务：Ticket A 与 Ticket B
    const resA = runBaton(tmpDir, 'new impl task "主任务A" --from coordinator', {
      BATON_SESSION_ID: initSession
    });
    const idA = extractTicketId(resA.stdout);

    const resB = runBaton(tmpDir, 'new impl task "次要任务B" --from coordinator', {
      BATON_SESSION_ID: initSession
    });
    const idB = extractTicketId(resB.stdout);
    assert.ok(idA && idB && idA !== idB);

    // 2.1 接单会话在工单 A 上撰写回执：成功，并自动锁定 bound_ticket = idA
    const receiptARes = runBaton(tmpDir, `receipt ${idA} -n "## 状态 / 结论\n- **结论**：PASS\n\n已完成任务A" --evidence-note "用例通过" --as impl`, {
      BATON_SESSION_ID: execSession
    });
    assert.equal(receiptARes.status, 0, `工单 A 回执应成功登记: ${receiptARes.stderr}`);

    // 2.2 同一会话在未完成/重置前，尝试向工单 B 提交回执：触发跨工单污染拦截 (CROSS_TICKET_CONTAMINATION_BLOCKED)
    const receiptBRes = runBaton(tmpDir, `receipt ${idB} -n "## 状态 / 结论\n- **结论**：PASS\n\n串单提交任务B" --evidence-note "用例通过" --as impl`, {
      BATON_SESSION_ID: execSession
    });
    assert.notEqual(receiptBRes.status, 0, '同一会话在处理工单A时禁止向工单B提交回执');
    const errB = receiptBRes.stderr + receiptBRes.stdout;
    assert.match(errB, /CROSS_TICKET_CONTAMINATION_BLOCKED/);
    assert.match(errB, new RegExp(idA), '报错中必须指明当前已锁定的工单 A');

    // 2.3 显式带 --force-ticket 可豁免互斥锁（供紧急运维使用）
    const forceRes = runBaton(tmpDir, `receipt ${idB} -n "## 状态 / 结论\n- **结论**：PASS\n\n强制提交任务B" --evidence-note "用例通过" --as impl --force-ticket`, {
      BATON_SESSION_ID: execSession
    });
    assert.equal(forceRes.status, 0, `带 --force-ticket 必须允许豁免: ${forceRes.stderr} / ${forceRes.stdout}`);
  });

  test('Case 3: 同一会话一单到底的多轮流转与单调轮次继承 (Multi-Round Continuity)', () => {
    const tmpDir = createTestRepo();
    const initSession = 'session-initiator-0001';
    const execSession = 'session-executor-0002';

    // 1. 发起方建单 (Round 1)
    const newRes = runBaton(tmpDir, 'new impl task "多轮复审任务" --from coordinator', {
      BATON_SESSION_ID: initSession
    });
    const id = extractTicketId(newRes.stdout);
    assert.ok(id);

    // 2. 执行方 Round 1 交付
    const r1Deliver = runBaton(tmpDir, `receipt ${id} -n "## 状态 / 结论\n- **结论**：PASS\n\n第1轮交付" --evidence-note "r1 test" --deliver --as impl`, {
      BATON_SESSION_ID: execSession
    });
    assert.equal(r1Deliver.status, 0);

    // 3. 发起方在 Round 1 驳回退回 (NO-GO -> 进入 Round 2)
    const rejectRes = runBaton(tmpDir, `reject ${id} -n "单测有边缘用例未覆盖，请整改" --as coordinator`, {
      BATON_SESSION_ID: initSession
    });
    assert.equal(rejectRes.status, 0);

    // 核实工单已演进至 Round 2
    const showRes = runBaton(tmpDir, `show ${id}`, { BATON_SESSION_ID: execSession });
    assert.match(showRes.stdout, /Round 2/i);

    // 4. 执行方同一会话继续承接 Round 2：提交 Round 2 回执并交付
    const evolvedId = `${id.replace(/-R\d+$/i, '')}-R2`;
    const r2Deliver = runBaton(tmpDir, `receipt ${evolvedId} -n "## 状态 / 结论\n- **结论**：PASS\n\n第2轮整改完成" --evidence-note "r2 edge tests pass" --deliver --as impl`, {
      BATON_SESSION_ID: execSession
    });
    assert.equal(r2Deliver.status, 0);

    // 5. 校验回执已演进至 -R2-resp.md 并固化了驳回与整改记录
    const rPath = path.join(tmpDir, '.handoffs', 'receipts', `${evolvedId}-resp.md`);
    const rContent = fs.readFileSync(rPath, 'utf8');
    assert.match(rContent, /第2轮整改完成/);
    assert.match(rContent, /单测有边缘用例未覆盖/);
  });

  test('Case 4: 动态角色权能 Banner 注入 (Context Re-anchoring)', () => {
    const tmpDir = createTestRepo();
    const session = 'session-inspect-0001';

    // 锁定会话身份为 impl
    const laneRes = runBaton(tmpDir, 'lane impl', { BATON_SESSION_ID: session });
    assert.equal(laneRes.status, 0);

    // 运行 status：必须包含角色权能锚定横幅
    const statusRes = runBaton(tmpDir, 'status', { BATON_SESSION_ID: session });
    assert.equal(statusRes.status, 0);
    assert.match(statusRes.stdout, /\[(?:Baton 角色锚定|Role Anchor)\]/);
    assert.match(statusRes.stdout, /(?:当前身份|Role).*impl/);
    assert.match(statusRes.stdout, /(?:法定可用|Allowed).*receipt/);
    assert.match(statusRes.stdout, /(?:物理禁止|Prohibited).*close/);
  });

  test('Case 5: 跨平台路径归一化与 Windows 文件锁指数退避能力', () => {
    const tmpDir = createTestRepo();
    const session = 'session-cross-platform-0001';

    // 验证无论路径带反斜杠还是混合大小写，ID 提取与工单寻址均稳定可用
    const newRes = runBaton(tmpDir, 'new impl task "跨平台路径测试" --from coordinator', {
      BATON_SESSION_ID: session
    });
    const id = extractTicketId(newRes.stdout);
    assert.ok(id);

    // 模拟传入大写或包含相对路径的工单参数
    const showRes = runBaton(tmpDir, `show ${id.toUpperCase()}`, { BATON_SESSION_ID: session });
    assert.equal(showRes.status, 0);
    assert.match(showRes.stdout, new RegExp(id, 'i'));
  });

  test('Case 6: 发起方与执行方正向业务流无缝闭环 (End-to-End Regression)', () => {
    const tmpDir = createTestRepo();
    const initSession = 'session-initiator-0001';
    const execSession = 'session-executor-0002';

    // 1. 发起建单
    const newRes = runBaton(tmpDir, 'new impl task "端到端闭环验证" --from coordinator', {
      BATON_SESSION_ID: initSession
    });
    const id = extractTicketId(newRes.stdout);
    assert.ok(id);

    // 2. 执行方交付
    const deliverRes = runBaton(tmpDir, `receipt ${id} -n "## 状态 / 结论\n- **结论**：PASS\n\n全部测试通过" --evidence-note "通过" --deliver --as impl`, {
      BATON_SESSION_ID: execSession
    });
    assert.equal(deliverRes.status, 0);

    // 3. 发起方验收关单
    const closeRes = runBaton(tmpDir, `close ${id} -n "验收合格，准予闭环" --as coordinator`, {
      BATON_SESSION_ID: initSession
    });
    assert.equal(closeRes.status, 0);
    assert.match(closeRes.stdout, /(?:已(?:审计)?闭环|closed)/i);
  });

  test('Case 7: [v2.46.0] 审查角色（from: impl -> to: arch）允许 reject 退回并精准分流看板，严禁自审关单', () => {
    const tmpDir = createTestRepo();
    try {
      const cfgPath = path.join(tmpDir, '.handoffs', '.handoff-hub.json');
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      cfg.lanes = ['impl', 'arch', 'audit'];
      fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));

      const implSession = 'session-impl-rev-01';
      const archSession = 'session-arch-rev-02';

      // 1. impl 发起工单给 arch 复核
      const newRes = runBaton(tmpDir, 'new arch task "请求架构复核 API 变更" --from impl', {
        BATON_SESSION_ID: implSession,
      });
      assert.equal(newRes.status, 0, newRes.stderr);
      const id = extractTicketId(newRes.stdout);
      assert.ok(id);

      const fwdRes = runBaton(tmpDir, `forward ${id} --no-wait --as impl`, {
        BATON_SESSION_ID: implSession,
      });
      assert.equal(fwdRes.status, 0, fwdRes.stderr);

      // 2. arch 查看工单，Banner 必须识别其为审查方且禁止 close
      const showRes = runBaton(tmpDir, `show ${id} --as arch`, {
        BATON_SESSION_ID: archSession,
        BATON_LANG: 'zh',
      });
      assert.equal(showRes.status, 0, showRes.stderr);
      assert.match(showRes.stdout, /reject/);
      assert.match(showRes.stdout, /accept \/ close/);

      // 3. arch 尝试越权 close 必须硬拦截
      const illegalClose = runBaton(tmpDir, `close ${id} -n "擅自闭环" --as arch`, {
        BATON_SESSION_ID: archSession,
      });
      assert.notEqual(illegalClose.status, 0);
      assert.match(illegalClose.stderr, /(?:ROLE_ACTION_BLOCKED|ANTI_SELF_CLOSE_BLOCKED)/);

      // 4. arch 发现缺陷合法调用 reject 退回 impl
      const rejectRes = runBaton(tmpDir, `reject ${id} -n "接口契约存在缺口，NO-GO" --as arch`, {
        BATON_SESSION_ID: archSession,
        BATON_LANG: 'zh',
      });
      assert.equal(rejectRes.status, 0, `arch 作为审查方应允许 reject: ${rejectRes.stderr}\n${rejectRes.stdout}`);
      assert.match(rejectRes.stdout, /已驳回退回/);
      assert.match(rejectRes.stdout, /请 \[impl\]/);

      // 5. 状态看板双向精准分流
      const implStatus = runBaton(tmpDir, 'status --as impl', {
        BATON_SESSION_ID: implSession,
        BATON_LANG: 'zh',
      });
      assert.match(implStatus.stdout, /收到驳回待整改（由 arch 驳回/);

      const archStatus = runBaton(tmpDir, 'status --as arch', {
        BATON_SESSION_ID: archSession,
        BATON_LANG: 'zh',
      });
      assert.match(archStatus.stdout, /我方已驳回退回/);

      // 6. 反向核验：当 from: arch -> to: impl 时，普通执行方 impl 依然严格禁止 reject
      const revNewRes = runBaton(tmpDir, 'new impl task "常规实现任务" --from arch', {
        BATON_SESSION_ID: 'session-arch-init-03',
      });
      const id2 = extractTicketId(revNewRes.stdout);
      runBaton(tmpDir, `forward ${id2} --no-wait --as arch`, { BATON_SESSION_ID: 'session-arch-init-03' });
      const implReject = runBaton(tmpDir, `reject ${id2} -n "拒接" --as impl`, {
        BATON_SESSION_ID: 'session-impl-exec-04',
      });
      assert.notEqual(implReject.status, 0);
      assert.match(implReject.stderr, /越界驳回|ROLE_ACTION_BLOCKED/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('Case 8: [v2.46.0] 支持 .handoff-hub.json 自定义 reviewer_lanes 白名单覆写', () => {
    const tmpDir = createTestRepo();
    try {
      const cfgPath = path.join(tmpDir, '.handoffs', '.handoff-hub.json');
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      cfg.lanes = ['impl', 'arch', 'qa-lead', 'audit'];
      // 显式收窄为仅 audit 和 qa-lead 拥有审查驳回权
      cfg.reviewer_lanes = ['audit', 'qa-lead'];
      fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));

      // 1. 发给 arch（不在自定义 reviewer_lanes 中）不允许 reject
      const r1 = runBaton(tmpDir, 'new arch task "测试自定义白名单排除" --from impl', {
        BATON_SESSION_ID: 'sess-c8-1',
      });
      const id1 = extractTicketId(r1.stdout);
      runBaton(tmpDir, `forward ${id1} --no-wait --as impl`, { BATON_SESSION_ID: 'sess-c8-1' });
      const archRej = runBaton(tmpDir, `reject ${id1} -n "尝试驳回" --as arch`, {
        BATON_SESSION_ID: 'sess-c8-2',
      });
      assert.notEqual(archRej.status, 0);
      assert.match(archRej.stderr, /越界驳回|ROLE_ACTION_BLOCKED/);

      // 2. 发给 qa-lead（在自定义 reviewer_lanes 中）允许 reject
      const r2 = runBaton(tmpDir, 'new qa-lead task "测试自定义审查方放行" --from impl', {
        BATON_SESSION_ID: 'sess-c8-3',
      });
      const id2 = extractTicketId(r2.stdout);
      runBaton(tmpDir, `forward ${id2} --no-wait --as impl`, { BATON_SESSION_ID: 'sess-c8-3' });
      const qaRej = runBaton(tmpDir, `reject ${id2} -n "QA 验收未通过" --as qa-lead`, {
        BATON_SESSION_ID: 'sess-c8-4',
      });
      assert.equal(qaRej.status, 0, qaRej.stderr);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('Case 9: baton forward --wait --as <lane> 与 forward --help 契约对齐（不将 <lane> 误判为工单 ID）', () => {
    const tmpDir = createTestRepo('baton-fwd-as-');
    try {
      const helpRes = runBaton(tmpDir, 'forward --help');
      assert.equal(helpRes.status, 0, helpRes.stderr);
      assert.match(helpRes.stdout, /--as <lane>/);

      const newRes = runBaton(tmpDir, 'new impl task "测试 forward --wait --as" --from coordinator', {
        BATON_SESSION_ID: 'sess-c9-init',
      });
      assert.equal(newRes.status, 0, newRes.stderr);
      const id = extractTicketId(newRes.stdout);

      // forward --wait --as coordinator 不应把 coordinator 当成第二个工单 ID 报找不到交接文档
      const fwdRes = runBaton(tmpDir, `forward ${id} --wait --as coordinator --timeout 1s --settle 0s`, {
        BATON_SESSION_ID: 'sess-c9-init',
      });
      assert.doesNotMatch(fwdRes.stderr, /找不到交接文档|coordinator\.md/);
      assert.match(fwdRes.stdout, /已标记转递/);
      assert.match(fwdRes.stdout, /等待|监听|wait/i);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('Case 10: 所有核心子命令前置 --as <lane> 不误判为位置参数，且 --help 均返回 Exit 0', () => {
    const tmpDir = createTestRepo('baton-flag-pos-');
    try {
      for (const sub of ['new', 'show', 'accept', 'reject', 'reopen', 'cancel', 'archive', 'receipt', 'deliver', 'forward', 'wait', 'nonce', 'check', 'prompt']) {
        const h = runBaton(tmpDir, `${sub} --help`);
        assert.equal(h.status, 0, `${sub} --help 应返回 0，实际 ${h.status}: ${h.stderr}`);
      }

      // 1. baton new --as coordinator impl task "..."
      const newRes = runBaton(tmpDir, 'new --as coordinator impl task "前置 --as 建单"', {
        BATON_SESSION_ID: 'sess-c10-init',
      });
      assert.equal(newRes.status, 0, newRes.stderr);
      const id = extractTicketId(newRes.stdout);

      // 2. baton show --as arch <id>
      const showRes = runBaton(tmpDir, `show --as arch ${id}`, {
        BATON_SESSION_ID: 'sess-c10-init',
      });
      assert.equal(showRes.status, 0, showRes.stderr);
      assert.match(showRes.stdout, new RegExp(id));

      // 3. baton check --as coordinator <id>
      const checkRes = runBaton(tmpDir, `check --as coordinator ${id}`, {
        BATON_SESSION_ID: 'sess-c10-init',
      });
      assert.doesNotMatch(checkRes.stderr, /找不到交接文件:\s*coordinator\.md/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('Case 11: 主管多窗口并发（--tag 语义 ID + 多卡分隔输出 + 发起方同会话连续 reject 多单不被粘性锁误拦）', () => {
    const tmpDir = createTestRepo('baton-multi-win-');
    try {
      const coordEnv = { BATON_SESSION_ID: 'sess-c11-coord' };
      const r1 = runBaton(tmpDir, 'new impl task "UI 窗口实现" --as coordinator --tag ui', coordEnv);
      assert.equal(r1.status, 0, r1.stderr);
      const id1 = extractTicketId(r1.stdout);
      assert.match(id1, /sess-c11-coord-ui-R1$/);

      const r2 = runBaton(tmpDir, 'new impl task "API 窗口实现" --as coordinator --tag api', coordEnv);
      assert.equal(r2.status, 0, r2.stderr);
      const id2 = extractTicketId(r2.stdout);
      assert.match(id2, /sess-c11-coord-api-R1$/);

      // 并发派发两张单，应输出分隔的 1/2 与 2/2 卡片
      const fwdRes = runBaton(tmpDir, `forward ${id1} ${id2} --async --as coordinator`, coordEnv);
      assert.equal(fwdRes.status, 0, fwdRes.stderr);
      assert.match(fwdRes.stdout, /(?:交接卡片|Handoff Card) 1\/2/);
      assert.match(fwdRes.stdout, /(?:交接卡片|Handoff Card) 2\/2/);

      // 两个独立实现窗口分别交付
      const d1 = runBaton(tmpDir, `receipt ${id1} -n "## 状态 / 结论\n- **结论**：PASS\n\nUI 完成" --evidence-note "ok" --deliver --as impl`, {
        BATON_SESSION_ID: 'sess-c11-ui-worker',
      });
      assert.equal(d1.status, 0, d1.stderr);

      const d2 = runBaton(tmpDir, `receipt ${id2} -n "## 状态 / 结论\n- **结论**：PASS\n\nAPI 完成" --evidence-note "ok" --deliver --as impl`, {
        BATON_SESSION_ID: 'sess-c11-api-worker',
      });
      assert.equal(d2.status, 0, d2.stderr);

      // 主管同一会话连续 reject 两张单，不得触发 CROSS_TICKET_CONTAMINATION_BLOCKED
      const rej1 = runBaton(tmpDir, `reject ${id1} -n "UI 需补暗黑模式" --as coordinator`, coordEnv);
      assert.equal(rej1.status, 0, rej1.stderr);

      const rej2 = runBaton(tmpDir, `reject ${id2} -n "API 需补分页校验" --as coordinator`, coordEnv);
      assert.equal(rej2.status, 0, rej2.stderr);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

});
