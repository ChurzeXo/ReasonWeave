import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync, spawnSync } from 'node:child_process';

const HANDOFF_BIN = path.resolve('units/handoffs/handoff.mjs');

function createTestRepo() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-v215-'));
  execSync('git init -b main', { cwd: d, stdio: 'ignore' });
  execSync('git config user.name "Test Runner"', { cwd: d, stdio: 'ignore' });
  execSync('git config user.email "test@example.com"', { cwd: d, stdio: 'ignore' });
  for (const p of ['handoffs', 'receipts', 'logs', '.sessions']) {
    fs.mkdirSync(path.join(d, '.handoffs', p), { recursive: true });
  }
  fs.writeFileSync(
    path.join(d, '.handoffs', '.handoff-hub.json'),
    JSON.stringify({ mode: 'intra-repo', project: 'test', lanes: ['impl', 'audit'], types: ['task'], workspace_default: 'same', close_policy: 'sender' })
  );
  fs.writeFileSync(path.join(d, 'README.md'), '# probe\n');
  return d;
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

function runBaton(d, args, extraEnv = {}) {
  const clean = { ...process.env };
  for (const k of ['BATON_SESSION_ID', 'CODEBUDDY_SESSION_ID', 'CODEBUDDY_CONVERSATION_ID', 'WORKBUDDY_SESSION_ID', 'CLAUDE_SESSION_ID', 'BAGGAGE', 'BATON_ID_FORMAT']) {
    delete clean[k];
  }
  const env = { ...clean, CI: 'true', BATON_NO_NOTIFY: '1', HANDOFF_STATUS_GATE: 'off', HANDOFF_LANE: '', BATON_ID_FORMAT: 'session', ...extraEnv };
  const c = spawnSync('node', [HANDOFF_BIN, ...parseArgs(args)], { cwd: d, encoding: 'utf8', env, timeout: 20000 });
  return { status: c.status ?? 1, out: (c.stdout || '') + (c.stderr || '') };
}

const idFrom = (s) => (s.match(/(?:Created Intra-Repo Baton|已创建仓内交接)\s+([A-Za-z0-9_.-]+)/) || [])[1];
const ticketPath = (d, id) => path.join(d, '.handoffs', 'handoffs', `${id}.md`);
const receiptPath = (d, id) => path.join(d, '.handoffs', 'receipts', `${id}-resp.md`);
const sessionPath = (d, s) => path.join(d, '.handoffs', '.sessions', `${s}.json`);

function readFM(p) {
  const t = fs.readFileSync(p, 'utf8');
  const m = t.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const o = {};
  if (m) for (const l of m[1].split(/\r?\n/)) { const i = l.indexOf(':'); if (i > 0) o[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
  return o;
}

const PASS_NOTE = '## 状态 / 结论\\n- **结论**：PASS\\n\\n## 修复状态\\n- 无\\n\\n## 验收证据\\n- 独立实测通过\\n\\n## 转递提示词\\n审计完成：请 impl 收回执';

describe('v2.1.5 加固回归', () => {
  let d;
  beforeEach(() => { d = createTestRepo(); });
  afterEach(() => { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} });

  it('1. 无 lane + 无 forward + --as audit：发起方会话必须被硬拦（P1 绕过修复）', () => {
    const S = 'v215-origin-0001';
    const env = { BATON_SESSION_ID: S };
    const created = runBaton(d, 'new audit task "无lane绕过探查" --from impl', env);
    const id = idFrom(created.out);
    assert.ok(id, `建单应成功: ${created.out}`);

    const fm0 = readFM(ticketPath(d, id));
    assert.equal(fm0.origin_session, S, '建单应固化 origin_session');
    const sessionFile = sessionPath(d, S);
    assert.equal(fs.existsSync(sessionFile), false, '未跑 lane/forward 时不应存在会话锁文件');

    const r = runBaton(d, `receipt ${id} -n "${PASS_NOTE}" --evidence-note "ok" --audit-nonce "${fm0.audit_nonce}" --as audit`, env);
    assert.equal(r.status, 1, `发起方会话伪装 audit 应被硬拦: ${r.out}`);
    assert.match(r.out, /CROSS_LANE_IMPERSONATION_BLOCKED/);
    assert.match(r.out, /origin_session/);

    const fm1 = readFM(ticketPath(d, id));
    assert.equal(fm1.status, 'draft', '被拦后工单状态不得推进');
    assert.equal(fs.existsSync(receiptPath(d, id)), false, '被拦后不得落盘回执');
    assert.notEqual(fm1.delivered_by_session, S, '不得污染 delivered_by_session');
  });

  it('2. 正常干净 audit 会话接单不受新硬锚误伤', () => {
    const S = 'v215-origin-0002';
    const env = { BATON_SESSION_ID: S };
    const created = runBaton(d, 'new audit task "正常接单" --from impl', env);
    const id = idFrom(created.out);
    runBaton(d, `forward ${id} --no-wait`, env);

    const A = 'v215-audit-0002';
    const aEnv = { BATON_SESSION_ID: A };
    assert.equal(runBaton(d, 'lane audit', aEnv).status, 0);
    const shown = runBaton(d, `show ${id}`, aEnv);
    assert.equal(shown.status, 0, `show 应放行: ${shown.out}`);
    const nonce = (shown.out.match(/audit_nonce:\s*(AUDIT-[^\s]+)/) || [])[1];
    assert.ok(nonce, '应读到 audit_nonce');

    const r = runBaton(d, `receipt ${id} -n "${PASS_NOTE}" --evidence-note "ok" --audit-nonce "${nonce}" --as audit`, aEnv);
    assert.equal(r.status, 0, `正常接单回执应成功: ${r.out}`);
    const fm = readFM(ticketPath(d, id));
    assert.equal(fm.assignee_session, A, '接单方应被认领');
    assert.equal(fm.origin_session, S, '发起方归属不变');
  });

  it('3. show 是只读操作：不得写会话粘性锁（含 --json）', () => {
    const S = 'v215-origin-0003';
    const env = { BATON_SESSION_ID: S };
    const created = runBaton(d, 'new audit task "show只读" --from impl', env);
    const id = idFrom(created.out);
    runBaton(d, `forward ${id} --no-wait`, env);

    for (const [sess, extra] of [['v215-observer-0003', ''], ['v215-observer-0003b', ' --json']]) {
      const r = runBaton(d, `show ${id}${extra}`, { BATON_SESSION_ID: sess });
      assert.equal(r.status, 0, `show${extra} 应放行: ${r.out}`);
      const sf = sessionPath(d, sess);
      if (fs.existsSync(sf)) {
        const sd = JSON.parse(fs.readFileSync(sf, 'utf8'));
        assert.equal(sd.bound_ticket || '', '', `show${extra} 不得写 bound_ticket`);
      }
    }
  });

  it('4. 被门禁拒收的回执不得提前认领 assignee_session', () => {
    const S = 'v215-origin-0004';
    const env = { BATON_SESSION_ID: S };
    const created = runBaton(d, 'new audit task "失败回执不认领" --from impl', env);
    const id = idFrom(created.out);
    runBaton(d, `forward ${id} --no-wait`, env);

    const A = 'v215-audit-0004';
    const aEnv = { BATON_SESSION_ID: A };
    runBaton(d, 'lane audit', aEnv);
    // 故意不传 audit-nonce，触发审计防伪门禁拒绝
    const bad = runBaton(d, `receipt ${id} -n "${PASS_NOTE}" --evidence-note "ok" --as audit`, aEnv);
    assert.equal(bad.status, 1, `缺 nonce 应被拒: ${bad.out}`);

    const fm = readFM(ticketPath(d, id));
    // 空值在 frontmatter 中写作 ''，readFM 不剥离引号
    assert.ok(!fm.assignee_session || fm.assignee_session === '' || fm.assignee_session === "''", '失败回执不得认领 assignee_session');
    assert.equal(fm.status, 'forwarded', '被拒后状态不得推进');

    // 真实接单会话随后重试仍可认领
    const shown = runBaton(d, `show ${id}`, aEnv);
    const nonce = (shown.out.match(/audit_nonce:\s*(AUDIT-[^\s]+)/) || [])[1];
    const good = runBaton(d, `receipt ${id} -n "${PASS_NOTE}" --evidence-note "ok" --audit-nonce "${nonce}" --as audit`, aEnv);
    assert.equal(good.status, 0, `修正后回执应成功: ${good.out}`);
    const claimed = readFM(ticketPath(d, id)).assignee_session;
    assert.equal(claimed, A, `真实接单方应能认领，实际=${claimed}`);
  });

  it('5. reopen 必须清空上一轮 assignee_session / assignee_lane', () => {
    const S = 'v215-origin-0005';
    const env = { BATON_SESSION_ID: S };
    const created = runBaton(d, 'new audit task "reopen释放接单方" --from impl', env);
    const id = idFrom(created.out);
    runBaton(d, `forward ${id} --no-wait`, env);

    // 手工模拟上一轮已闭环且已认领（避免依赖完整 deliver/accept 链路的 nonce/签章前置）
    const p = ticketPath(d, id);
    let raw = fs.readFileSync(p, 'utf8');
    raw = raw.replace(/^status:.*$/m, 'status: closed')
             .replace(/^assignee_session:.*$/m, 'assignee_session: v215-old-audit')
             .replace(/^assignee_lane:.*$/m, 'assignee_lane: audit');
    if (!/^assignee_session:/m.test(raw)) raw = raw.replace(/^(origin_session:.*)$/m, '$1\nassignee_session: v215-old-audit\nassignee_lane: audit');
    fs.writeFileSync(p, raw, 'utf8');
    assert.equal(readFM(p).assignee_session, 'v215-old-audit');
    assert.equal(readFM(p).status, 'closed');

    const re = runBaton(d, `reopen ${id} -n "发现新证据，重开复审"`, env);
    assert.equal(re.status, 0, `reopen 应成功: ${re.out}`);
    const fm = readFM(p);
    const blank = (v) => !v || v === '' || v === "''";
    assert.ok(blank(fm.assignee_session), `reopen 后 assignee_session 必须清空，实际=${fm.assignee_session}`);
    assert.ok(blank(fm.assignee_lane), `reopen 后 assignee_lane 必须清空，实际=${fm.assignee_lane}`);
    assert.equal(fm.status, 'forwarded');
  });

  it('6. assertSessionAffinity 前缀匹配收紧：sess-a 与 sess-ab 不得互认', () => {
    const S = 'v215-a';
    const env = { BATON_SESSION_ID: S };
    const created = runBaton(d, 'new impl task "前缀身份探查" --from impl', env);
    const id = idFrom(created.out);
    const p = ticketPath(d, id);
    // 把归属会话改成带共同前缀但不同的 ID
    let raw = fs.readFileSync(p, 'utf8');
    raw = raw.replace(/^origin_session:.*$/m, 'origin_session: v215-ab')
             .replace(/^conversation_id:.*$/m, 'conversation_id: v215-ab');
    fs.writeFileSync(p, raw, 'utf8');

    const r = runBaton(d, `forward ${id} --no-wait`, env);
    assert.equal(r.status, 1, `前缀相似但不同的会话必须被拦: ${r.out}`);
    assert.match(r.out, /CROSS_SESSION_MUTATION_BLOCKED/);
  });

  it('7. 会话锁同进程可重入：receipt 正向结论自动 deliver 不得自锁死', () => {
    const S = 'v215-origin-0007';
    const env = { BATON_SESSION_ID: S };
    const created = runBaton(d, 'new audit task "嵌套锁探查" --from impl', env);
    const id = idFrom(created.out);
    runBaton(d, `forward ${id} --no-wait`, env);

    const A = 'v215-audit-0007';
    const aEnv = { BATON_SESSION_ID: A };
    runBaton(d, 'lane audit', aEnv);
    const shown = runBaton(d, `show ${id}`, aEnv);
    const nonce = (shown.out.match(/audit_nonce:\s*(AUDIT-[^\s]+)/) || [])[1];
    // 正向结论 + 无 needs_change ⇒ shouldDeliver=true ⇒ receipt 内部同步调用 cmdDeliver
    const r = runBaton(d, `receipt ${id} -n "${PASS_NOTE}" --evidence-note "ok" --audit-nonce "${nonce}" --as audit`, aEnv);
    assert.equal(r.status, 0, `嵌套锁不得导致超时/失败: ${r.out}`);
    assert.doesNotMatch(r.out, /TICKET_LOCK_TIMEOUT/);
    const fm = readFM(ticketPath(d, id));
    assert.equal(fm.status, 'delivered', '应自动推进到 delivered');
  });
});
