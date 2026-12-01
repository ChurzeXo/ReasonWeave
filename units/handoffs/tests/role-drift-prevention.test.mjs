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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-role-drift-test-'));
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
    const stdout = execSync(`node "${CLI_PATH}" ${cmdArgs}`, {
      cwd: tmpDir,
      env: envObj,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe']
    });
    return { status: 0, stdout, stderr: '' };
  } catch (err) {
    return {
      status: err.status ?? 1,
      stdout: err.stdout ? err.stdout.toString() : '',
      stderr: err.stderr ? err.stderr.toString() : ''
    };
  }
}

describe('Baton ADR-0018: 防角色漂移、CLI 权能物理白名单与确定性 FSM 授权测试套件', () => {
  let tmpDir;

  test.beforeEach(() => {
    tmpDir = createTestRepo();
  });

  test.afterEach(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  });

  test('Case 1: audit 角色物理白名单硬拦截（禁止 close/accept/forward/reopen）', () => {
    const sessInit = '11111111-1111-4111-8111-111111111111';
    const initRes = runBaton(tmpDir, 'new audit task "测试审计防漂移"', {
      BATON_SESSION_ID: sessInit,
      HANDOFF_LANE: 'coordinator'
    });
    assert.equal(initRes.status, 0, `新建工单失败: ${initRes.stderr}`);
    const ticketId = extractTicketId(initRes.stdout);
    assert.ok(ticketId, '应成功提取工单 ID');

    // 1.1 audit 角色调用 close
    const closeRes = runBaton(tmpDir, `close ${ticketId} -n "audit pass" --as audit`, {
      BATON_SESSION_ID: '22222222-2222-4222-8222-222222222222'
    });
    assert.equal(closeRes.status, 1, 'audit 调用 close 必须返回 Exit 1');
    assert.match(closeRes.stderr, /ROLE_ACTION_BLOCKED/, '应拦截并报 ROLE_ACTION_BLOCKED');
    assert.match(closeRes.stderr, /only allowed to submit receipt or reject|独立审查方/i, '错误信息应明确说明 audit 权能');

    // 1.2 audit 角色调用 forward（即便追加 --force-session 也必被 ROLE_ACTION_BLOCKED 物理拦截）
    const fwdRes = runBaton(tmpDir, `forward ${ticketId} --no-wait --as audit --force-session`, {
      BATON_SESSION_ID: '22222222-2222-4222-8222-222222222222'
    });
    assert.equal(fwdRes.status, 1, 'audit 调用 forward 必须返回 Exit 1');
    assert.match(fwdRes.stderr, /ROLE_ACTION_BLOCKED/, '应拦截并报 ROLE_ACTION_BLOCKED');

    // 1.3 audit 角色调用 reopen（即便追加 --force-session 也必被 ROLE_ACTION_BLOCKED 物理拦截）
    const reopenRes = runBaton(tmpDir, `reopen ${ticketId} -n "reopen test" --as audit --force-session`, {
      BATON_SESSION_ID: '22222222-2222-4222-8222-222222222222'
    });
    assert.equal(reopenRes.status, 1, 'audit 调用 reopen 必须返回 Exit 1');
    assert.match(reopenRes.stderr, /ROLE_ACTION_BLOCKED/, '应拦截并报 ROLE_ACTION_BLOCKED');
  });

  test('Case 2: 目标方 to_lane 反向关单拦截（ANTI_SELF_CLOSE_BLOCKED）', () => {
    const sessInit = '33333333-3333-4333-8333-333333333333';
    const initRes = runBaton(tmpDir, 'new impl task "实现业务功能"', {
      BATON_SESSION_ID: sessInit,
      HANDOFF_LANE: 'coordinator'
    });
    assert.equal(initRes.status, 0);
    const ticketId = extractTicketId(initRes.stdout);
    assert.ok(ticketId);

    // impl 尝试关单
    const closeRes = runBaton(tmpDir, `close ${ticketId} -n "impl done" --as impl`, {
      BATON_SESSION_ID: '44444444-4444-4444-8444-444444444444'
    });
    assert.equal(closeRes.status, 1, 'to_lane 尝试关闭自身工单必须返回 Exit 1');
    assert.match(closeRes.stderr, /ANTI_SELF_CLOSE_BLOCKED/, '应拦截并报 ANTI_SELF_CLOSE_BLOCKED');
    assert.match(closeRes.stderr, /assignees cannot close their own tickets|执行方严禁自审自闭环/i, '应说明接收方不能关自身工单');
  });

  test('Case 3: 交付会话自我闭环拦截（SESSION_SELF_CLOSE_BLOCKED）', () => {
    const sessInit = '55555555-5555-4555-8555-555555555555';
    const sessWorker = '66666666-6666-4666-8666-666666666666';

    const initRes = runBaton(tmpDir, 'new impl task "复杂任务交付"', {
      BATON_SESSION_ID: sessInit,
      HANDOFF_LANE: 'coordinator'
    });
    assert.equal(initRes.status, 0);
    const ticketId = extractTicketId(initRes.stdout);

    // 转递
    runBaton(tmpDir, `forward ${ticketId} --no-wait`, { BATON_SESSION_ID: sessInit });

    // worker 登记回执并交付
    const receiptContent = `## 状态
已完成
## 结论
- **结论**：PASS
`;
    const delivRes = runBaton(tmpDir, `receipt ${ticketId} -n "${receiptContent}" --deliver --as impl --evidence-note "done"`, {
      BATON_SESSION_ID: sessWorker
    });
    assert.equal(delivRes.status, 0, `交付失败: ${delivRes.stderr}`);

    // worker 会话试图通过声明 coordinator 伪造发起方身份进行关单
    const selfCloseRes = runBaton(tmpDir, `close ${ticketId} -n "self close" --as coordinator`, {
      BATON_SESSION_ID: sessWorker
    });
    assert.equal(selfCloseRes.status, 1, '交付会话尝试自我闭环必须返回 Exit 1');
    assert.match(selfCloseRes.stderr, /SESSION_SELF_CLOSE_BLOCKED/, '应拦截并报 SESSION_SELF_CLOSE_BLOCKED');
  });

  test('Case 4: 接收方直接调用 baton prompt 硬拦截（REVERSE_PROMPT_BLOCKED）', () => {
    const sessInit = '77777777-7777-4777-8777-777777777777';
    const initRes = runBaton(tmpDir, 'new audit task "代码审计"', {
      BATON_SESSION_ID: sessInit,
      HANDOFF_LANE: 'coordinator'
    });
    assert.equal(initRes.status, 0);
    const ticketId = extractTicketId(initRes.stdout);

    // 接收方 audit 调用 baton prompt 生成出站卡片
    const promptRes = runBaton(tmpDir, `prompt ${ticketId} --as audit`, {
      BATON_SESSION_ID: '88888888-8888-4888-8888-888888888888'
    });
    assert.equal(promptRes.status, 1, '接收方调用 prompt 必须返回 Exit 1');
    assert.match(promptRes.stderr, /REVERSE_PROMPT_BLOCKED/, '应拦截并报 REVERSE_PROMPT_BLOCKED');
    assert.match(promptRes.stderr, /Reverse Prompt Blocked|反向提示词拦截/i, '应说明接收方禁止生成出站卡片');
  });

  test('Case 5: 回执内容中的反向交接提示词卡片自动清洗', () => {
    const sessInit = '99999999-9999-4999-8999-999999999999';
    const sessWorker = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

    const initRes = runBaton(tmpDir, 'new impl task "防回执卡片污染测试"', {
      BATON_SESSION_ID: sessInit,
      HANDOFF_LANE: 'coordinator'
    });
    assert.equal(initRes.status, 0);
    const ticketId = extractTicketId(initRes.stdout);

    runBaton(tmpDir, `forward ${ticketId} --no-wait`, { BATON_SESSION_ID: sessInit });

    // 模拟 LLM 产生幻觉在回执正文中追加出站交接卡片
    const pollutiveReceipt = `## 状态
代码已编写完毕
## 结论
- **结论**：PASS

## 交接提示词
请 [coordinator] 接单：
[发起角色] [impl]
[任务主题] 防回执卡片污染测试
[工单编号] [${ticketId}]
[工单路径] .handoffs/handoffs/${ticketId}.md
[接单指令] baton lane coordinator
`;

    const receiptRes = runBaton(tmpDir, `receipt ${ticketId} -n "${pollutiveReceipt}" --deliver --as impl --evidence-note "done"`, {
      BATON_SESSION_ID: sessWorker
    });
    assert.equal(receiptRes.status, 0, `提交回执失败: ${receiptRes.stderr}`);

    // 读取物理落盘的回执文件，断言反向卡片已被自动剔除
    const receiptPath = path.join(tmpDir, '.handoffs', 'receipts', `${ticketId}-resp.md`);
    assert.ok(fs.existsSync(receiptPath), '回执文件必须存在');
    const savedReceipt = fs.readFileSync(receiptPath, 'utf8');

    assert.ok(savedReceipt.includes('代码已编写完毕'), '正文核心信息应保留');
    assert.ok(savedReceipt.includes('- **结论**：PASS'), '结论应保留');
    assert.ok(!savedReceipt.includes('## 交接提示词'), '出站交接提示词标题必须被清洗剥离');
    assert.ok(!savedReceipt.includes('请 [coordinator] 接单'), '出站卡片内容必须被清洗剥离');
  });

  test('Case 6: 发起方合法身份正常闭环（回归安全性与易用性）', () => {
    const sessInit = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const sessWorker = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

    const initRes = runBaton(tmpDir, 'new impl task "正常闭环测试"', {
      BATON_SESSION_ID: sessInit,
      HANDOFF_LANE: 'coordinator'
    });
    assert.equal(initRes.status, 0);
    const ticketId = extractTicketId(initRes.stdout);

    runBaton(tmpDir, `forward ${ticketId} --no-wait`, { BATON_SESSION_ID: sessInit });

    const cleanReceipt = `## 状态
已通过全部单元测试
## 结论
- **结论**：PASS
`;
    const delivRes = runBaton(tmpDir, `receipt ${ticketId} -n "${cleanReceipt}" --deliver --as impl --evidence-note "pass"`, {
      BATON_SESSION_ID: sessWorker
    });
    assert.equal(delivRes.status, 0);

    // 发起方在自己会话中执行 close
    const closeRes = runBaton(tmpDir, `close ${ticketId} -n "验收通过" --as coordinator`, {
      BATON_SESSION_ID: sessInit
    });
    assert.equal(closeRes.status, 0, `合法发起方关单失败: ${closeRes.stderr}`);
    assert.match(closeRes.stdout, /已.*闭环|closed/i, '应成功闭环');
  });
});
