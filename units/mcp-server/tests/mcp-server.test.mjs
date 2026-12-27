import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createReasonWeaveMcpServer, getVersion } from '../mcp-server.mjs';
import {
  SESSION_PROP,
  assertSessionId,
  SessionIdError,
  isSameExecutablePath,
  HOST_SESSION_ENV_KEYS,
  GENERIC_SESSION_ENV_KEYS,
  resolveHostSessionId,
} from '../src/core/bridge-utils.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLI_PATH = path.resolve(__dirname, '..', 'mcp-server.mjs');
const VERSION_FILE = path.resolve(__dirname, '..', 'VERSION.md');
const REPO_ROOT_FOR_TEST = path.resolve(__dirname, '..', '..', '..');

function readExpectedVersion() {
  const content = fs.readFileSync(VERSION_FILE, 'utf8').trim();
  const m = content.match(/v?(\d+\.\d+\.\d+)/);
  return m ? m[1] : '0.2.0';
}

function createSandbox() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reasonweave-mcp-test-'));
  // 初始化简易 git 仓库和 .handoffs 目录 (包含仓内模式配置)
  execFileSync('git', ['init', tmp], { stdio: 'ignore' });
  const dotHandoffs = path.join(tmp, '.handoffs');
  fs.mkdirSync(path.join(dotHandoffs, 'handoffs'), { recursive: true });
  fs.mkdirSync(path.join(dotHandoffs, 'receipts'), { recursive: true });
  fs.writeFileSync(
    path.join(dotHandoffs, '.handoff-hub.json'),
    JSON.stringify({
      mode: 'intra-repo',
      lanes: ['impl', 'audit', 'arch'],
    })
  );

  // 初始化简易 docs/backlogs
  const bDir = path.join(tmp, 'docs', 'backlogs');
  fs.mkdirSync(bDir, { recursive: true });
  fs.writeFileSync(
    path.join(bDir, '01-demo-task.md'),
    `# 1. 待办示例\n\n- **ID**: DEMO-001\n- **状态**: 待排期\n- **优先级**: P1\n\n待办内容说明。\n`
  );

  return {
    dir: tmp,
    bDir,
    cleanup: () => {
      try {
        fs.rmSync(tmp, { recursive: true, force: true });
      } catch {}
    },
  };
}

// 会话身份环境变量全集（宿主专属 + 通用兜底 + BAGGAGE），用于在测试内做确定性环境隔离，
// 避免宿主客户端（WorkBuddy / Codex / Claude Code 等）注入的会话变量污染「缺失→拒绝」等断言。
const SESSION_ENV_KEYS = [...HOST_SESSION_ENV_KEYS, ...GENERIC_SESSION_ENV_KEYS, 'BAGGAGE'];

/**
 * 在干净的会话环境中运行 fn：清空全部受支持会话变量与 BAGGAGE，再按 overrides 注入，执行后还原。
 * 用于让「缺失/映射/冲突」类回归用例在任何宿主环境下确定性通过。
 * @param {object} [overrides]
 * @param {() => (void|Promise<void>)} fn
 */
async function withSessionEnv(overrides, fn) {
  const saved = new Map();
  for (const k of SESSION_ENV_KEYS) {
    if (process.env[k] !== undefined) saved.set(k, process.env[k]);
    delete process.env[k];
  }
  for (const [k, v] of Object.entries(overrides || {})) {
    if (v === undefined || v === null) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return await fn();
  } finally {
    for (const k of SESSION_ENV_KEYS) delete process.env[k];
    for (const [k, v] of saved) process.env[k] = v;
  }
}

describe('units/mcp-server: CLI 物理契约与 MCP 2.0 全能力双桥测试 (ADR-0013 / ADR-0021)', () => {
  const expectedVersion = readExpectedVersion();

  it('支持 --version 与 -v 选项，且版本与 VERSION.md 严格动态一致 (ADR-0013)', () => {
    const out1 = execFileSync(process.execPath, [CLI_PATH, '--version'], { encoding: 'utf8' }).trim();
    assert.equal(out1, expectedVersion);

    const out2 = execFileSync(process.execPath, [CLI_PATH, '-v'], { encoding: 'utf8' }).trim();
    assert.equal(out2, expectedVersion);
  });

  it('兼容 npm link 全局符号链接执行 (--version / inspect 正常输出)', () => {
    const sandbox = createSandbox();
    try {
      const symlinkPath = path.join(sandbox.dir, 'rw-mcp-link');
      fs.symlinkSync(CLI_PATH, symlinkPath);
      const out = execFileSync(process.execPath, [symlinkPath, '--version'], { encoding: 'utf8' }).trim();
      assert.equal(out, expectedVersion);
    } finally {
      sandbox.cleanup();
    }
  });

  it('兼容 Windows 盘符大小写与正反斜杠差异的主入口判定 (isSameExecutablePath)', () => {
    assert.equal(
      isSameExecutablePath('c:\\Users\\Dev\\ReasonWeave\\units\\mcp-server\\mcp-server.mjs', 'C:/users/dev/reasonweave/units/mcp-server/mcp-server.mjs', 'win32'),
      true
    );
    assert.equal(
      isSameExecutablePath('C:\\Users\\Dev\\other.mjs', 'C:\\Users\\Dev\\mcp-server.mjs', 'win32'),
      false
    );
    assert.equal(isSameExecutablePath('', CLI_PATH), false);
  });

  it('支持 --help 与 -h 选项，退出码为 0 且包含关键命令说明', () => {
    const out1 = execFileSync(process.execPath, [CLI_PATH, '--help'], { encoding: 'utf8' });
    assert.match(out1, /ReasonWeave MCP Server CLI/);
    assert.match(out1, /用法:/);
    assert.match(out1, /start/);
    assert.match(out1, /inspect/);

    const out2 = execFileSync(process.execPath, [CLI_PATH, '-h'], { encoding: 'utf8' });
    assert.match(out2, /ReasonWeave MCP Server CLI/);
  });

  it('inspect 子命令正确输出已注册的全部 MCP 工具与 Skills 清单', () => {
    const out = execFileSync(process.execPath, [CLI_PATH, 'inspect'], { encoding: 'utf8' });
    assert.match(out, /baton_status/);
    assert.match(out, /baton_forward/);
    assert.match(out, /baton_progress/);
    assert.match(out, /baton_lane/);
    assert.match(out, /reasonweave_skills_list/);
    assert.match(out, /gate_baton_accept/);
    assert.match(out, /evidence_attach/);
    assert.match(out, /backlog_list/);
    assert.match(out, /test-driven-development/);
    assert.match(out, /goal-driven-execution/);
  });

  it('MCP 协议内核: 支持标准 initialize 握手与全部能力声明', async () => {
    const server = createReasonWeaveMcpServer();
    const initReq = {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'test-client', version: '1.0.0' },
      },
    };

    const resp = await server.handleMessage(initReq);
    assert.equal(resp.jsonrpc, '2.0');
    assert.equal(resp.id, 1);
    assert.equal(resp.result.protocolVersion, '2024-11-05');
    // MCP ServerTasksCapabilitySchema 要求 list/cancel 为对象 {} 而非布尔值 true
    assert.deepEqual(resp.result.capabilities.tasks.list, {});
    assert.deepEqual(resp.result.capabilities.tasks.cancel, {});
    assert.equal(resp.result.capabilities.experimental.skills.list, true);
    assert.equal(resp.result.capabilities.experimental.elicitation.form, true);

    // 协商 2025-11-25 协议版本并兼容 resources/list、prompts/list 探测
    const initNewer = await server.handleMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'initialize',
      params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'codex', version: '1.0' } },
    });
    assert.equal(initNewer.result.protocolVersion, '2025-11-25');
    const resList = await server.handleMessage({ jsonrpc: '2.0', id: 3, method: 'resources/list' });
    assert.deepEqual(resList.result, { resources: [] });
    const promptList = await server.handleMessage({ jsonrpc: '2.0', id: 4, method: 'prompts/list' });
    assert.deepEqual(promptList.result, { prompts: [] });
  });

  it('Task Bridge: 在沙箱中通过 tools/call 执行 baton_status 并返回正常内容', async () => {
    const sandbox = createSandbox();
    try {
      const server = createReasonWeaveMcpServer({ cwd: sandbox.dir });
      const callReq = {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'baton_status',
          arguments: { as: 'impl', session_id: 'mcp-test-session-001' },
        },
      };

      const resp = await server.handleMessage(callReq);
      assert.equal(resp.id, 3);
      assert.equal(resp.result.isError, false);
      assert.ok(Array.isArray(resp.result.content));
      assert.match(resp.result.content[0].text, /0 open item/i);
    } finally {
      sandbox.cleanup();
    }
  });

  it('Session Prop 收口 (v2.1.6): assertSessionId 单元直测（trim 规范化 / 三类拒绝 / 宿主回退）', () => {
    // 合法值（含首尾空白，应 trim 规范化）
    assert.equal(assertSessionId({ session_id: '  sess-42  ' }), 'sess-42');
    // 宿主回退：参数缺失但 env 注入
    assert.equal(assertSessionId({}, { BATON_SESSION_ID: ' host-sess ' }), 'host-sess');
    // 三类拒绝
    for (const bad of ['', '   ', 123, null]) {
      assert.throws(
        () => assertSessionId({ session_id: bad }),
        (e) => e instanceof SessionIdError && e.code === 'INVALID_SESSION_ID' && /InvalidParams: session_id/.test(e.message)
      );
    }
    // 双缺失拒绝（含明确指引文案）
    assert.throws(
      () => assertSessionId({}, {}),
      (e) => /refusing to silently fall back/.test(e.message)
    );
    // SESSION_PROP 单一事实源结构断言
    assert.equal(SESSION_PROP.type, 'string');
    assert.equal(SESSION_PROP.minLength, 1);
    assert.equal(SESSION_PROP.pattern, '^\\S');
    assert.ok(SESSION_PROP.description.includes('严禁复用工单'));
    assert.ok(SESSION_PROP.description.includes('CODEX_THREAD_ID'), '描述应包含 Codex 宿主变量指引');
  });

  it('会话身份归一化 (v2.5.0): 宿主变量链优先级、冲突 fail-closed、通用兜底与 BAGGAGE', () => {
    // 空环境 → 解析为空
    assert.equal(resolveHostSessionId({}), '');

    // Codex 宿主：CODEX_THREAD_ID / CODEX_SESSION_ID 均可识别（补齐缺失的宿主映射）
    assert.equal(assertSessionId({}, { CODEX_THREAD_ID: 'codex-thread-abc' }), 'codex-thread-abc');
    assert.equal(assertSessionId({}, { CODEX_SESSION_ID: 'codex-sess-abc' }), 'codex-sess-abc');

    // WorkBuddy/CodeBuddy 多别名同值 → 不冲突，正确归一化
    assert.equal(
      assertSessionId({}, { CLAUDE_SESSION_ID: 'wb-1', CODEBUDDY_SESSION_ID: 'wb-1', CODEBUDDY_SANDBOX_BROKER_SESSION_ID: 'wb-1' }),
      'wb-1'
    );

    // 显式参数优先级最高：即使环境注入，参数仍赢（不触发冲突）
    assert.equal(assertSessionId({ session_id: 'explicit-wins' }, { BATON_SESSION_ID: 'env-value' }), 'explicit-wins');

    // 冲突 fail-closed：宿主注入多个互不一致的宿主专属身份
    assert.throws(
      () => assertSessionId({}, { BATON_SESSION_ID: 'a', CLAUDE_SESSION_ID: 'b' }),
      (e) => e instanceof SessionIdError && e.code === 'INVALID_SESSION_ID' && /conflicting host session identities/.test(e.message)
    );
    assert.throws(
      () => assertSessionId({}, { CODEX_SESSION_ID: 'x', CODEX_THREAD_ID: 'y' }),
      (e) => /conflicting host session identities/.test(e.message)
    );

    // 通用兜底：TERM_SESSION_ID / SESSION_ID 仅在无宿主专属变量时生效
    assert.equal(assertSessionId({}, { TERM_SESSION_ID: 'term-1' }), 'term-1');
    assert.equal(assertSessionId({}, { SESSION_ID: 'generic-1' }), 'generic-1');
    // 宿主专属与通用变量同时存在 → 宿主专属优先，且不与通用变量冲突
    assert.equal(assertSessionId({}, { CODEX_THREAD_ID: 'codex-1', TERM_SESSION_ID: 'term-different' }), 'codex-1');

    // BAGGAGE 兜底（codebuddy.session_id / workbuddy.session_id / session_id）
    assert.equal(assertSessionId({}, { BAGGAGE: 'foo=1,codebuddy.session_id=bag-1,bar=2' }), 'bag-1');
    assert.equal(assertSessionId({}, { BAGGAGE: 'workbuddy.session_id=bag-2' }), 'bag-2');

    // 规范化：剥离非法字符（与 units/handoffs getSessionId() 对齐）
    assert.equal(assertSessionId({}, { CODEX_THREAD_ID: 'thread.with/special:chars' }), 'thread_with_special_chars');
  });

  it('Session Prop 收口 (v2.1.6): 缺失/空串/全空白 session_id 被 14 个 Baton 工具统一拒绝', async () => {
    const sandbox = createSandbox();
    try {
      await withSessionEnv({}, async () => {
        const server = createReasonWeaveMcpServer({ cwd: sandbox.dir });
        // 代表性工具覆盖两个 bridge 的共享路径：task-bridge 与 gate-bridge（均经 buildBatonEnv）
        const probeTools = [
          { name: 'baton_status', arguments: {} },
          { name: 'baton_status', arguments: { session_id: '' } },
          { name: 'baton_status', arguments: { session_id: '   ' } },
          { name: 'baton_lane', arguments: { lane: 'audit' } },
          { name: 'baton_lane', arguments: { lane: 'audit', session_id: '  ' } },
        ];
        for (const p of probeTools) {
          const resp = await server.handleMessage({
            jsonrpc: '2.0',
            id: 90,
            method: 'tools/call',
            params: { name: p.name, arguments: p.arguments },
          });
          assert.equal(resp.result.isError, true, `${p.name} ${JSON.stringify(p.arguments)} 应被拒绝`);
          assert.match(resp.result.content[0].text, /InvalidParams: session_id/);
          // 干净错误：不带堆栈噪音
          assert.doesNotMatch(resp.result.content[0].text, /at .*\(/);
        }
        // gate-bridge 同样被集中拦截（未确认时 Elicitation 先行，故用 confirmed+缺 session 验证）
        const gateResp = await server.handleMessage({
          jsonrpc: '2.0',
          id: 91,
          method: 'tools/call',
          params: { name: 'gate_baton_accept', arguments: { ticket_id: 'FAKE-20260101-01-task-R1', confirmed: true } },
        });
        assert.equal(gateResp.result.isError, true);
        assert.match(gateResp.result.content[0].text, /InvalidParams: session_id/);

        // 合法 session_id 正常通过（非字符串也应被拒）
        const nonStr = await server.handleMessage({
          jsonrpc: '2.0',
          id: 92,
          method: 'tools/call',
          params: { name: 'baton_status', arguments: { session_id: 12345 } },
        });
        assert.equal(nonStr.result.isError, true);
        assert.match(nonStr.result.content[0].text, /InvalidParams: session_id/);
      });
    } finally {
      sandbox.cleanup();
    }
  });

  it('Session Prop 收口 (v2.1.6): tools/list 中全部 baton_*/gate_* 工具 schema 均带 minLength 与 pattern', async () => {
    const server = createReasonWeaveMcpServer();
    const resp = await server.handleMessage({ jsonrpc: '2.0', id: 95, method: 'tools/list' });
    const bridged = resp.result.tools.filter(
      (t) => (t.name.startsWith('baton_') || t.name.startsWith('gate_')) && t.inputSchema?.properties?.session_id
    );
    // 12 个 baton_* + 3 个 gate_baton_* = 15 个会话亲和工具（gate_orphan_clean 桥接 lab-orphan，不属此类）
    assert.ok(bridged.length >= 14, `应至少 14 个带 session_id 的 Baton 桥接工具，实际 ${bridged.length}`);
    for (const t of bridged) {
      const sid = t.inputSchema.properties.session_id;
      assert.ok(sid, `${t.name} 缺 session_id 属性`);
      assert.equal(sid.minLength, 1, `${t.name} session_id 缺 minLength`);
      assert.equal(sid.pattern, '^\\S', `${t.name} session_id 缺 pattern`);
      assert.ok(t.inputSchema.properties.cwd, `${t.name} 缺 cwd 属性`);
      assert.ok(
        typeof sid.description === 'string' && sid.description.includes('严禁复用工单'),
        `${t.name} session_id description 应包含「严禁复用工单」指引`
      );
    }
  });

  it('Session Prop 收口 (v2.1.6): 宿主注入 BATON_SESSION_ID 时未传参数可合法回退', async () => {
    const sandbox = createSandbox();
    try {
      await withSessionEnv({ BATON_SESSION_ID: 'host-injected-session-xyz' }, async () => {
        const server = createReasonWeaveMcpServer({ cwd: sandbox.dir });
        const resp = await server.handleMessage({
          jsonrpc: '2.0',
          id: 96,
          method: 'tools/call',
          params: { name: 'baton_status', arguments: { as: 'impl' } },
        });
        assert.equal(resp.result.isError, false, '宿主已注入 BATON_SESSION_ID 应合法回退');
      });
    } finally {
      sandbox.cleanup();
    }
  });

  it('会话身份归一化 (v2.5.0): Codex 未传 session_id 但注入 CODEX_THREAD_ID 时 baton_status 可成功', async () => {
    const sandbox = createSandbox();
    try {
      await withSessionEnv({ CODEX_THREAD_ID: 'codex-thread-e2e' }, async () => {
        const server = createReasonWeaveMcpServer({ cwd: sandbox.dir });
        const resp = await server.handleMessage({
          jsonrpc: '2.0',
          id: 97,
          method: 'tools/call',
          params: { name: 'baton_status', arguments: { as: 'impl' } },
        });
        assert.equal(resp.result.isError, false, 'Codex 注入 CODEX_THREAD_ID 应被归一化后放行');
      });
    } finally {
      sandbox.cleanup();
    }
  });

  it('会话身份归一化 (v2.5.0): CODEX_THREAD_ID 归一化后作为 origin_session 透传到新建工单', async () => {
    const sandbox = createSandbox();
    try {
      await withSessionEnv({ CODEX_THREAD_ID: 'codex-thread-e2e' }, async () => {
        const server = createReasonWeaveMcpServer({ cwd: sandbox.dir });
        const newResp = await server.handleMessage({
          jsonrpc: '2.0',
          id: 98,
          method: 'tools/call',
          params: {
            name: 'baton_new',
            arguments: {
              cwd: sandbox.dir,
              to_lane: 'audit',
              from_lane: 'impl',
              type: 'task',
              title: 'Codex 会话身份归一化回执测试',
            },
          },
        });
        assert.equal(newResp.result.isError, false, newResp.result.content[0].text);

        // 未显式传 session_id，但宿主 CODEX_THREAD_ID 应被归一化并绑定为 origin_session
        const hDir = path.join(sandbox.dir, '.handoffs', 'handoffs');
        const files = fs.readdirSync(hDir).filter((f) => f.endsWith('.md') && !f.startsWith('README'));
        assert.ok(files.length >= 1, '应至少新建一张工单');
        let matched = false;
        for (const f of files) {
          const content = fs.readFileSync(path.join(hDir, f), 'utf8');
          if (/origin_session:\s*codex-thread-e2e/.test(content)) matched = true;
        }
        assert.ok(matched, 'CODEX_THREAD_ID 应作为 origin_session 透传到新建工单 frontmatter');
      });
    } finally {
      sandbox.cleanup();
    }
  });

  it('Skills over MCP: skills/list 与 skills/get 返回微观原子技能正文 (零污染切片)', async () => {
    const server = createReasonWeaveMcpServer();

    // 1. skills/list
    const listResp = await server.handleMessage({
      jsonrpc: '2.0',
      id: 10,
      method: 'skills/list',
    });
    assert.equal(listResp.id, 10);
    assert.ok(listResp.result.skills.length >= 4);
    const names = listResp.result.skills.map((s) => s.name);
    assert.ok(names.includes('test-driven-development'));
    assert.ok(names.includes('systematic-debugging'));
    assert.ok(names.includes('rw-start'), 'MCP Skills Bridge 应公开窗口入口技能');
    assert.ok(names.includes('rw-close'), 'MCP Skills Bridge 应公开对称关窗技能');
    assert.ok(names.includes('rw-audit'), 'MCP Skills Bridge 应公开单份审计入口技能');
    assert.ok(names.includes('rw-audit-matrix'), 'MCP Skills Bridge 应公开多维审计入口技能');

    // 2. skills/get
    const getResp = await server.handleMessage({
      jsonrpc: '2.0',
      id: 11,
      method: 'skills/get',
      params: { name: 'test-driven-development' },
    });
    assert.equal(getResp.id, 11);
    assert.match(getResp.result.skill.content, /NO PRODUCTION CODE WITHOUT A FAILING TEST FIRST/);

    const startResp = await server.handleMessage({
      jsonrpc: '2.0',
      id: 12,
      method: 'skills/get',
      params: { name: 'rw-start' },
    });
    assert.equal(startResp.id, 12);
    assert.match(startResp.result.skill.content, /READ THE PROJECT STATE, DECLARE ONE GOAL/);
  });

  it('官方 MCP Skills 扩展：能力声明、完整清单、skills/get 与 resources/read 可校验 rw-start', async () => {
    const server = createReasonWeaveMcpServer();
    const requestMeta = { _meta: {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientInfo': { name: 'extension-host', version: '1.0' },
      'io.modelcontextprotocol/clientCapabilities': {},
    } };
    const discover = await server.handleMessage({
      jsonrpc: '2.0',
      id: 20,
      method: 'server/discover',
      params: requestMeta,
    });
    assert.equal(discover.result.resultType, 'complete');
    assert.deepEqual(discover.result.supportedVersions, ['2026-07-28']);
    assert.deepEqual(discover.result.capabilities.resources, {});
    assert.deepEqual(discover.result.capabilities.extensions['io.modelcontextprotocol/skills'], {});
    assert.deepEqual(discover.result._meta['io.modelcontextprotocol/serverInfo'], {
      name: 'reasonweave-mcp-server', version: getVersion(),
    });

    const initializeModern = await server.handleMessage({
      jsonrpc: '2.0', id: 27, method: 'initialize',
      params: { protocolVersion: '2026-07-28', capabilities: {}, clientInfo: { name: 'legacy-host', version: '1.0' } },
    });
    assert.equal(initializeModern.result.protocolVersion, '2025-11-25', 'modern clients must use server/discover, not initialize');
    assert.ok(initializeModern.result.capabilities.tasks, 'initialize fallback preserves the legacy Task capability');

    const tools = await server.handleMessage({ jsonrpc: '2.0', id: 24, method: 'tools/list', params: requestMeta });
    assert.equal(tools.result.resultType, 'complete');
    assert.equal(tools.result.ttlMs, 0);
    assert.equal(tools.result.cacheScope, 'private');

    const listed = await server.handleMessage({ jsonrpc: '2.0', id: 21, method: 'skills/list', params: requestMeta });
    assert.equal(listed.result.resultType, 'complete');
    assert.equal(listed.result.cacheScope, 'private');
    const entry = listed.result.skills.find((skill) => skill.frontmatter?.name === 'rw-start');
    assert.ok(entry, 'official skills/list must expose rw-start frontmatter');
    assert.equal(entry.uri, 'skill://rw-start/SKILL.md');
    const resourceList = await server.handleMessage({ jsonrpc: '2.0', id: 25, method: 'resources/list', params: requestMeta });
    const skillResource = resourceList.result.resources.find((resource) => resource.uri === entry.uri);
    assert.equal(skillResource.name, 'rw-start');
    assert.equal(skillResource.description, entry.frontmatter.description);
    assert.equal(skillResource.mimeType, 'text/markdown');
    assert.equal(resourceList.result.resultType, 'complete');
    const missingMeta = await server.handleMessage({
      jsonrpc: '2.0', id: 26, method: 'skills/list',
      params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } },
    });
    assert.equal(missingMeta.error.code, -32602, '2026 requests without required extension metadata must fail closed');
    const manifest = entry.resources.find((resource) => resource.uri === entry.uri);
    assert.ok(manifest, 'the complete manifest must include SKILL.md');
    const skillPath = path.join(REPO_ROOT_FOR_TEST, 'units/skills/catalog/rw-start/SKILL.md');
    const skillBytes = fs.readFileSync(skillPath);
    assert.equal(manifest.size, skillBytes.length);
    assert.equal(manifest.digest, `sha256:${createHash('sha256').update(skillBytes).digest('hex')}`);

    const fetched = await server.handleMessage({
      jsonrpc: '2.0', id: 22, method: 'resources/read',
      params: { ...requestMeta, uri: entry.uri },
    });
    assert.equal(fetched.result.contents[0].uri, entry.uri);
    assert.equal(fetched.result.contents[0].text, skillBytes.toString('utf8'));

    const byUri = await server.handleMessage({
      jsonrpc: '2.0', id: 23, method: 'skills/get',
      params: { ...requestMeta, uri: entry.uri },
    });
    assert.deepEqual(byUri.result.skill, entry);
    assert.equal(byUri.result.resultType, 'complete');
  });

  it('官方 MCP Skills 扩展：不支持的 YAML block/flow/typed scalar 必须 fail-closed', () => {
    const sandbox = createSandbox();
    const previousCatalog = process.env.REASONWEAVE_SKILLS_DIR;
    const unsupported = [
      ['block', 'description: |'],
      ['block-indent-chomp', 'description: |2-'],
      ['block-chomp-indent', 'description: >+2'],
      ['flow', 'description: [not-a-scalar]'],
      ['typed', 'description: true'],
      ['hex', 'description: 0x10'],
      ['octal', 'description: 0o10'],
      ['binary', 'description: 0b11'],
      ['numeric-separator', 'description: 1_000'],
    ];
    try {
      for (const [name, field] of unsupported) {
        const catalog = path.join(sandbox.dir, `catalog-${name}`);
        const skillDir = path.join(catalog, `bad-${name}`);
        fs.mkdirSync(skillDir, { recursive: true });
        fs.writeFileSync(
          path.join(skillDir, 'SKILL.md'),
          ['---', `name: bad-${name}`, field, '---', '', '# Invalid YAML value'].join('\n')
        );
        process.env.REASONWEAVE_SKILLS_DIR = catalog;
        assert.throws(
          () => createReasonWeaveMcpServer({ cwd: sandbox.dir }),
          /Unsupported MCP Skill frontmatter scalar syntax/,
          `${field} must not be published as a plain string`
        );
      }
    } finally {
      if (previousCatalog === undefined) delete process.env.REASONWEAVE_SKILLS_DIR;
      else process.env.REASONWEAVE_SKILLS_DIR = previousCatalog;
      sandbox.cleanup();
    }
  });

  it('Gate Bridge: gate_baton_accept 未确认时返回 ELICITATION_REQUIRED 拦截卡片', async () => {
    const sandbox = createSandbox();
    try {
      const server = createReasonWeaveMcpServer({ cwd: sandbox.dir });
      const callReq = {
        jsonrpc: '2.0',
        id: 20,
        method: 'tools/call',
        params: {
          name: 'gate_baton_accept',
          arguments: { ticket_id: 'TASK-20261130-01' },
        },
      };

      const resp = await server.handleMessage(callReq);
      assert.equal(resp.id, 20);
      assert.equal(resp.result.isError, false);
      const parsed = JSON.parse(resp.result.content[0].text);
      assert.equal(parsed.status, 'ELICITATION_REQUIRED');
      assert.ok(parsed.elicitationId);
    } finally {
      sandbox.cleanup();
    }
  });

  it('Evidence Bridge: evidence_attach 直传日志并落盘，evidence_query 局部切片检索', async () => {
    const sandbox = createSandbox();
    try {
      const server = createReasonWeaveMcpServer({ cwd: sandbox.dir });
      const sampleLog = 'Line 1: start\nLine 2: running test\nLine 3: PASS Exit 0\nLine 4: end';

      // 1. attach
      const attachResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 30,
        method: 'tools/call',
        params: {
          name: 'evidence_attach',
          arguments: {
            title: 'unit_test_run',
            content: sampleLog,
          },
        },
      });
      assert.equal(attachResp.id, 30);
      const attachResult = JSON.parse(attachResp.result.content[0].text);
      assert.equal(attachResult.success, true);
      assert.ok(attachResult.path);
      assert.ok(attachResult.sha256);

      // 2. query with keyword
      const queryResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 31,
        method: 'tools/call',
        params: {
          name: 'evidence_query',
          arguments: {
            path: attachResult.path,
            keyword: 'PASS',
          },
        },
      });
      assert.equal(queryResp.id, 31);
      assert.match(queryResp.result.content[0].text, /Line 3: PASS Exit 0/);
    } finally {
      sandbox.cleanup();
    }
  });

  it('Backlog Bridge: backlog_list 列出待办，backlog_triage 交互式原地翻转状态', async () => {
    const sandbox = createSandbox();
    try {
      const server = createReasonWeaveMcpServer({ cwd: sandbox.dir });

      // 1. backlog_list
      const listResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 40,
        method: 'tools/call',
        params: { name: 'backlog_list', arguments: {} },
      });
      assert.equal(listResp.id, 40);
      const listResult = JSON.parse(listResp.result.content[0].text);
      assert.equal(listResult.total, 1);
      assert.equal(listResult.backlogs[0].id, 'DEMO-001');

      // 2. backlog_triage 拍板采纳
      const triageResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 41,
        method: 'tools/call',
        params: {
          name: 'backlog_triage',
          arguments: {
            backlog_id: 'DEMO-001',
            decision: 'ADOPT',
            confirmed: true,
            notes: '夜间长跑批准采纳',
          },
        },
      });
      assert.equal(triageResp.id, 41);
      const triageResult = JSON.parse(triageResp.result.content[0].text);
      assert.equal(triageResult.success, true);

      // 验证文件已被原地更新
      const updated = fs.readFileSync(path.join(sandbox.bDir, '01-demo-task.md'), 'utf8');
      assert.match(updated, /实施中 \(In Progress\)/);
      assert.match(updated, /夜间长跑批准采纳/);
    } finally {
      sandbox.cleanup();
    }
  });

  it('防御性处理: 针对未知工具调用回传 MethodNotFound 错误码，进程不崩溃', async () => {
    const server = createReasonWeaveMcpServer();
    const req = {
      jsonrpc: '2.0',
      id: 99,
      method: 'tools/call',
      params: {
        name: 'non_existent_tool',
        arguments: {},
      },
    };

    const resp = await server.handleMessage(req);
    assert.equal(resp.id, 99);
    assert.ok(resp.error);
    assert.equal(resp.error.code, -32601);
  });

  it('Elicitation 闭环流转: 拦截 -> elicitation/respond -> 传入 elicitation_id 自动放行', async () => {
    const sandbox = createSandbox();
    try {
      const server = createReasonWeaveMcpServer({ cwd: sandbox.dir });

      // 1. 首次调用未确认 -> 触发 Elicitation 拦截
      const firstResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 101,
        method: 'tools/call',
        params: {
          name: 'backlog_triage',
          arguments: { backlog_id: 'DEMO-001' },
        },
      });
      const firstBody = JSON.parse(firstResp.result.content[0].text);
      assert.equal(firstBody.status, 'ELICITATION_REQUIRED');
      const elicitId = firstBody.elicitationId;
      assert.ok(elicitId);

      // 2. 人类通过协议层响应 Elicitation 表单
      const respondResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 102,
        method: 'elicitation/respond',
        params: {
          elicitationId: elicitId,
          status: 'confirmed',
          data: { decision: 'DEFER', notes: '协议表单确认延后' },
        },
      });
      assert.equal(respondResp.result.success, true);

      // 3. 携 elicitation_id 重试 -> 自动继承表单数据并执行落地
      const retryResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 103,
        method: 'tools/call',
        params: {
          name: 'backlog_triage',
          arguments: { backlog_id: 'DEMO-001', elicitation_id: elicitId },
        },
      });
      const retryBody = JSON.parse(retryResp.result.content[0].text);
      assert.equal(retryBody.success, true);
      assert.equal(retryBody.decision, 'DEFER');

      const updated = fs.readFileSync(path.join(sandbox.bDir, '01-demo-task.md'), 'utf8');
      assert.match(updated, /已延后 \(Deferred\)/);
      assert.match(updated, /协议表单确认延后/);
    } finally {
      sandbox.cleanup();
    }
  });

  it('Gate Bridge: gate_orphan_clean 拦截后确认可真实触发 lab-orphan dry-run 演练', async () => {
    const sandbox = createSandbox();
    try {
      fs.writeFileSync(path.join(sandbox.dir, 'index.js'), 'export const alive = 1;\n');
      execFileSync('git', ['add', '.'], { cwd: sandbox.dir });
      execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'init'], {
        cwd: sandbox.dir,
        stdio: 'ignore',
      });

      const server = createReasonWeaveMcpServer({ cwd: sandbox.dir });
      // 1. 未确认拦截
      const blockedResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 110,
        method: 'tools/call',
        params: { name: 'gate_orphan_clean', arguments: {} },
      });
      const blockedBody = JSON.parse(blockedResp.result.content[0].text);
      assert.equal(blockedBody.status, 'ELICITATION_REQUIRED');

      // 2. 确认并 dry-run 演练
      const cleanResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 111,
        method: 'tools/call',
        params: {
          name: 'gate_orphan_clean',
          arguments: { confirmed: true, dry_run: true },
        },
      });
      assert.equal(cleanResp.result.isError, false);
      assert.match(cleanResp.result.content[0].text, /Orphan Clean/);
    } finally {
      sandbox.cleanup();
    }
  });

  it('Evidence Bridge 安全边界: evidence_query 拦截越界目录遍历访问', async () => {
    const sandbox = createSandbox();
    try {
      const server = createReasonWeaveMcpServer({ cwd: sandbox.dir });
      const resp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 120,
        method: 'tools/call',
        params: {
          name: 'evidence_query',
          arguments: { path: '../../etc/passwd' },
        },
      });
      assert.equal(resp.result.isError, true);
      assert.match(resp.result.content[0].text, /拒绝越界路径访问/);
    } finally {
      sandbox.cleanup();
    }
  });

  it('Stdio E2E: 真实子进程通过 rw-mcp start 支持旧握手与 MCP 2026 server/discover', async () => {
    const child = spawn(process.execPath, [CLI_PATH, 'start'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const lines = [];
    let buffer = '';
    const waitForResponses = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Stdio E2E timeout')), 5000);
      child.stdout.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        let idx;
        while ((idx = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, idx).trim();
          buffer = buffer.slice(idx + 1);
          if (line) {
            lines.push(JSON.parse(line));
            if (lines.length >= 4) {
              clearTimeout(timer);
              resolve();
            }
          }
        }
      });
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    try {
      child.stdin.write(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'e2e', version: '1.0' } },
        }) + '\n'
      );
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n');
      const modernParams = { _meta: {
        'io.modelcontextprotocol/protocolVersion': '2026-07-28',
        'io.modelcontextprotocol/clientInfo': { name: 'modern-e2e', version: '1.0' },
        'io.modelcontextprotocol/clientCapabilities': {},
      } };
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'server/discover', params: modernParams }) + '\n');
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'skills/list', params: modernParams }) + '\n');

      await waitForResponses;
      assert.equal(lines[0].id, 1);
      assert.equal(lines[0].result.serverInfo.name, 'reasonweave-mcp-server');
      assert.equal(lines[1].id, 2);
      assert.equal(lines[1].result.tools.length, 29);
      assert.equal(lines[2].result.supportedVersions[0], '2026-07-28');
      assert.equal(lines[2].result.capabilities.extensions['io.modelcontextprotocol/skills'] !== undefined, true);
      assert.ok(lines[3].result.skills.some((skill) => skill.frontmatter?.name === 'rw-start'));
    } finally {
      child.stdin.end();
      child.kill();
    }
  });

  it('全局 MCP 模式跨工作区路由 (args.cwd / session_id / auto_nonce / -R1 后缀提取 & T6 跨会话防越权)', async () => {
    const sandbox = createSandbox();
    const savedEnv = {
      HANDOFF_LANE: process.env.HANDOFF_LANE,
      BATON_SESSION_ID: process.env.BATON_SESSION_ID,
      ANTIGRAVITY_CONVERSATION_ID: process.env.ANTIGRAVITY_CONVERSATION_ID,
      CODEBUDDY_SESSION_ID: process.env.CODEBUDDY_SESSION_ID,
    };
    delete process.env.HANDOFF_LANE;
    delete process.env.BATON_SESSION_ID;
    delete process.env.ANTIGRAVITY_CONVERSATION_ID;
    delete process.env.CODEBUDDY_SESSION_ID;

    try {
      // 模拟全局 MCP Server 在 os.tmpdir() 启动，而消费仓位于 sandbox.dir
      const server = createReasonWeaveMcpServer({ cwd: os.tmpdir() });
      const sessId = '11112222-3333-4444-5555-666677778888';
      const expectedTicketId = `${sessId}-R1`;

      // 1. baton_new 携带 cwd、session_id、profile='readonly'
      const newResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 101,
        method: 'tools/call',
        params: {
          name: 'baton_new',
          arguments: {
            cwd: sandbox.dir,
            session_id: sessId,
            to_lane: 'audit',
            type: 'task',
            title: 'MCP Bridge 跨工作区端到端测试',
            body: '## 验收判据\n- [ ] MCP 正文一次写入 draft 工单\n',
            from_lane: 'impl',
            profile: 'readonly',
          },
        },
      });
      assert.equal(newResp.result.isError, false, newResp.result.content[0].text);
      const hFile = path.join(sandbox.dir, '.handoffs', 'handoffs', `${expectedTicketId}.md`);
      assert.ok(fs.existsSync(hFile), '必须按显式 cwd 创建 -R1 工单文件');
      const handoffBody = fs.readFileSync(hFile, 'utf8');
      assert.match(handoffBody, /^status: draft$/m);
      assert.match(handoffBody, new RegExp(`^origin_session: ${sessId}$`, 'm'));
      assert.match(handoffBody, /## 验收判据\n- \[ \] MCP 正文一次写入 draft 工单/);
      assert.doesNotMatch(handoffBody, /<TITLE>/);
      const taskRecord = server.getTask(expectedTicketId);
      assert.ok(taskRecord, 'MCP Tasks 注册表必须保留完整 -R1 后缀');
      assert.equal(taskRecord.metadata.cwd, sandbox.dir);

      // 2. 异源 session_id 调用 baton_forward 必须被 T6 门禁阻断
      const crossFwd = await server.handleMessage({
        jsonrpc: '2.0',
        id: 102,
        method: 'tools/call',
        params: {
          name: 'baton_forward',
          arguments: {
            cwd: sandbox.dir,
            session_id: '99999999-aaaa-bbbb-cccc-dddddddddddd',
            ticket_id: expectedTicketId,
          },
        },
      });
      assert.equal(crossFwd.result.isError, true);
      assert.match(crossFwd.result.content[0].text, /CROSS_SESSION_MUTATION_BLOCKED/);

      // 3. 原会话调用 baton_forward 放行
      const okFwd = await server.handleMessage({
        jsonrpc: '2.0',
        id: 103,
        method: 'tools/call',
        params: {
          name: 'baton_forward',
          arguments: {
            cwd: sandbox.dir,
            session_id: sessId,
            ticket_id: expectedTicketId,
          },
        },
      });
      assert.equal(okFwd.result.isError, false, okFwd.result.content[0].text);

      // 4. 审计方先通过 baton_status 查待办，再通过 baton_receipt + auto_nonce + deliver 提交回执
      const auditStatusResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 1039,
        method: 'tools/call',
        params: {
          name: 'baton_status',
          arguments: {
            cwd: sandbox.dir,
            session_id: 'audit-mcp-session-1',
            as: 'audit',
          },
        },
      });
      assert.equal(auditStatusResp.result.isError, false, auditStatusResp.result.content[0].text);

      const receiptResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 104,
        method: 'tools/call',
        params: {
          name: 'baton_receipt',
          arguments: {
            cwd: sandbox.dir,
            session_id: 'audit-mcp-session-1',
            ticket_id: expectedTicketId,
            notes: '## 状态 / 结论\n- **结论**：PASS\n## 验证\n- 全量通过',
            auto_nonce: true,
            deliver: true,
            as: 'audit',
            evidence_note: '只读核验全绿',
          },
        },
      });
      assert.equal(receiptResp.result.isError, false, receiptResp.result.content[0].text);

      // 5. 发起方通过 gate_baton_accept (confirmed: true + cwd + session_id) 闭环
      const acceptResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 105,
        method: 'tools/call',
        params: {
          name: 'gate_baton_accept',
          arguments: {
            cwd: sandbox.dir,
            session_id: sessId,
            ticket_id: expectedTicketId,
            confirmed: true,
            as: 'impl',
            notes: '验收闭环通过',
          },
        },
      });
      assert.equal(acceptResp.result.isError, false, acceptResp.result.content[0].text);

      // 6. evidence_attach / evidence_query / backlog_list 均尊重 args.cwd
      const attachResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 106,
        method: 'tools/call',
        params: {
          name: 'evidence_attach',
          arguments: {
            cwd: sandbox.dir,
            title: 'mcp_smoke',
            content: 'line1\nPASS_KEY_MARKER\nline3\n',
          },
        },
      });
      assert.equal(attachResp.result.isError, false);
      const attached = JSON.parse(attachResp.result.content[0].text);

      const queryResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 107,
        method: 'tools/call',
        params: {
          name: 'evidence_query',
          arguments: {
            cwd: sandbox.dir,
            path: attached.path,
            keyword: 'PASS_KEY_MARKER',
          },
        },
      });
      assert.equal(queryResp.result.isError, false);
      assert.match(queryResp.result.content[0].text, /PASS_KEY_MARKER/);

      const blResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 108,
        method: 'tools/call',
        params: {
          name: 'backlog_list',
          arguments: { cwd: sandbox.dir },
        },
      });
      assert.equal(blResp.result.isError, false);
      const bl = JSON.parse(blResp.result.content[0].text);
      assert.equal(bl.total, 1);
    } finally {
      for (const [k, v] of Object.entries(savedEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      sandbox.cleanup();
    }
  });

  it('Test 17: tools/list 为全部 29 个工具暴露准确的 MCP ToolAnnotations (readOnlyHint/destructiveHint)', async () => {
    const server = createReasonWeaveMcpServer({ version: '0.2.4' });
    const listResp = await server.handleMessage({ jsonrpc: '2.0', id: 201, method: 'tools/list' });
    const tools = listResp.result.tools;
    assert.equal(tools.length, 29);

    const byName = new Map(tools.map((t) => [t.name, t]));
    const trust=byName.get('reasonweave_consumer_verify');
    assert.equal(trust.annotations.openWorldHint,true);
    assert.equal(trust.annotations.readOnlyHint,true);
    assert.deepEqual(trust.inputSchema.required,['cwd','session_id']);
    const delivery = byName.get('reasonweave_delivery_status');
    assert.equal(delivery.annotations.openWorldHint,true);
    assert.equal(delivery.annotations.readOnlyHint,true);
    assert.equal(delivery.annotations.destructiveHint,false);
    assert.deepEqual(delivery.inputSchema.required,['cwd','session_id']);
    const expectedReadOnly = [
      'reasonweave_consumer_inspect',
      'baton_status',
      'baton_show',
      'evidence_query',
      'backlog_list',
      'backlog_ready',
      'reasonweave_session_brief',
      'adr_match',
      'reasonweave_skills_list',
      'reasonweave_skills_get',
    ];
    for (const name of expectedReadOnly) {
      const ann = byName.get(name)?.annotations;
      assert.ok(ann, `${name} 必须包含 annotations`);
      assert.equal(ann.readOnlyHint, true, `${name} 应声明 readOnlyHint: true`);
      assert.equal(ann.destructiveHint, false, `${name} 应声明 destructiveHint: false`);
      assert.equal(ann.openWorldHint, false, `${name} 应声明 openWorldHint: false`);
    }

    assert.equal(byName.get('baton_check')?.annotations?.readOnlyHint, false);
    assert.equal(byName.get('baton_check')?.annotations?.idempotentHint, true);
    assert.equal(byName.get('baton_lane')?.annotations?.readOnlyHint, false);
    assert.equal(byName.get('baton_lane')?.annotations?.idempotentHint, true);
    assert.equal(byName.get('gate_orphan_clean')?.annotations?.destructiveHint, true);
    assert.equal(byName.get('baton_new')?.annotations?.readOnlyHint, false);
    assert.equal(byName.get('baton_new')?.annotations?.destructiveHint, false);
    assert.equal(byName.get('baton_new')?.inputSchema?.properties?.body?.type, 'string');
    assert.equal(byName.get('baton_progress')?.annotations?.readOnlyHint, false);
    assert.equal(byName.get('baton_progress')?.annotations?.destructiveHint, false);
    assert.deepEqual(byName.get('baton_progress')?.inputSchema?.required,
      ['ticket_id', 'as', 'state', 'summary']);
    assert.equal(byName.get('baton_cancel')?.annotations?.readOnlyHint, false);
    assert.equal(byName.get('baton_archive')?.annotations?.readOnlyHint, false);
    assert.equal(byName.get('gate_baton_cancel')?.annotations?.readOnlyHint, false);

    // Verify adr_match works via MCP tool call
    const adrResp = await server.handleMessage({
      jsonrpc: '2.0',
      id: 202,
      method: 'tools/call',
      params: { name: 'adr_match', arguments: { paths: ['units/preflight/preflight-cli.mjs'], limit: 3 } },
    });
    assert.equal(adrResp.result.isError, false);
    const adrData = JSON.parse(adrResp.result.content[0].text);
    assert.equal(adrData.ok, true);
    assert.ok(Array.isArray(adrData.matched));
  });

  it('Test 18: Gate & Task Bridge 联动 gate_baton_cancel 与 baton_archive 全流程可用', async () => {
    const sandbox = createSandbox();
    const sessionId = 'mcp-cancel-arch-0001';
    try {
      const server = createReasonWeaveMcpServer({ cwd: sandbox.dir });

      const newResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 210,
        method: 'tools/call',
        params: {
          name: 'baton_new',
          arguments: {
            cwd: sandbox.dir,
            session_id: sessionId,
            from_lane: 'arch',
            to_lane: 'impl',
            type: 'task',
            title: '测试MCP作废与归档',
          },
        },
      });
      assert.equal(newResp.result.isError, false);
      const match = newResp.result.content[0].text.match(/(?:Created Intra-Repo Baton|已创建仓内交接)\s+([A-Za-z0-9_.-]+)/);
      assert.ok(match, `应提取到工单 ID: ${newResp.result.content[0].text}`);
      const ticketId = match[1];

      // 1. gate_baton_cancel 未确认 -> 触发 ELICITATION_REQUIRED
      const gateBlocked = await server.handleMessage({
        jsonrpc: '2.0',
        id: 211,
        method: 'tools/call',
        params: {
          name: 'gate_baton_cancel',
          arguments: { cwd: sandbox.dir, session_id: sessionId, ticket_id: ticketId, reason: '需求已取消' },
        },
      });
      const gateBody = JSON.parse(gateBlocked.result.content[0].text);
      assert.equal(gateBody.status, 'ELICITATION_REQUIRED');

      // 2. 确认后作废 -> 转为 cancelled 且同步 MCP Task 状态
      const cancelOk = await server.handleMessage({
        jsonrpc: '2.0',
        id: 212,
        method: 'tools/call',
        params: {
          name: 'gate_baton_cancel',
          arguments: {
            cwd: sandbox.dir,
            session_id: sessionId,
            ticket_id: ticketId,
            reason: '需求已取消',
            as: 'arch',
            confirmed: true,
          },
        },
      });
      assert.equal(cancelOk.result.isError, false, cancelOk.result.content[0].text);
      assert.match(cancelOk.result.content[0].text, /cancelled/);
      assert.equal(server.getTask(ticketId)?.status, 'cancelled');

      // 3. baton_archive 物理归档
      const archOk = await server.handleMessage({
        jsonrpc: '2.0',
        id: 213,
        method: 'tools/call',
        params: {
          name: 'baton_archive',
          arguments: { cwd: sandbox.dir, session_id: sessionId, ticket_id: ticketId, reason: '定期收纳', as: 'arch' },
        },
      });
      assert.equal(archOk.result.isError, false, archOk.result.content[0].text);
      assert.match(archOk.result.content[0].text, /archived/);
      assert.equal(fs.existsSync(path.join(sandbox.dir, '.handoffs', 'handoffs', `${ticketId}.md`)), false);
    } finally {
      sandbox.cleanup();
    }
  });

  it('Test 19: baton_lane 工具可在 MCP 侧接单前锁定 audit 身份并结构化回读', async () => {
    const sandbox = createSandbox();
    const sessionId = 'mcp-lane-audit-0001';
    try {
      const server = createReasonWeaveMcpServer({ cwd: sandbox.dir });

      // 1. 初始为 unbound
      const before = await server.handleMessage({
        jsonrpc: '2.0',
        id: 220,
        method: 'tools/call',
        params: { name: 'baton_lane', arguments: { cwd: sandbox.dir, session_id: sessionId, json: true } },
      });
      assert.equal(before.result.isError, false, before.result.content[0].text);
      assert.match(before.result.content[0].text, /"effective_lane":\s*"unbound"/);

      // 2. 接单第一步：锁定 audit
      const bind = await server.handleMessage({
        jsonrpc: '2.0',
        id: 221,
        method: 'tools/call',
        params: { name: 'baton_lane', arguments: { cwd: sandbox.dir, session_id: sessionId, lane: 'audit' } },
      });
      assert.equal(bind.result.isError, false, bind.result.content[0].text);
      assert.match(bind.result.content[0].text, /audit/);

      // 3. 结构化回读确认落盘
      const after = await server.handleMessage({
        jsonrpc: '2.0',
        id: 222,
        method: 'tools/call',
        params: { name: 'baton_lane', arguments: { cwd: sandbox.dir, session_id: sessionId, json: true } },
      });
      assert.equal(after.result.isError, false, after.result.content[0].text);
      assert.match(after.result.content[0].text, /"session_lane":\s*"audit"/);
      assert.match(after.result.content[0].text, /"effective_lane":\s*"audit"/);

      // 4. 清除后恢复 unbound
      const cleared = await server.handleMessage({
        jsonrpc: '2.0',
        id: 223,
        method: 'tools/call',
        params: { name: 'baton_lane', arguments: { cwd: sandbox.dir, session_id: sessionId, clear: true, json: true } },
      });
      assert.equal(cleared.result.isError, false, cleared.result.content[0].text);
      assert.match(cleared.result.content[0].text, /"cleared":\s*true/);
    } finally {
      sandbox.cleanup();
    }
  });

  it('Test 20: 双会话模型回归 — origin/receiver session_id 互换硬拦截，接收方自身 session_id 走通状态流转与进度记录', async () => {
    const sandbox = createSandbox();
    const savedEnv = {
      HANDOFF_LANE: process.env.HANDOFF_LANE,
      BATON_SESSION_ID: process.env.BATON_SESSION_ID,
      ANTIGRAVITY_CONVERSATION_ID: process.env.ANTIGRAVITY_CONVERSATION_ID,
      CODEBUDDY_SESSION_ID: process.env.CODEBUDDY_SESSION_ID,
    };
    delete process.env.HANDOFF_LANE;
    delete process.env.BATON_SESSION_ID;
    delete process.env.ANTIGRAVITY_CONVERSATION_ID;
    delete process.env.CODEBUDDY_SESSION_ID;

    try {
      const server = createReasonWeaveMcpServer({ cwd: os.tmpdir() });
      const originSession = 'aaaa1111-2222-3333-4444-555566667777';
      const receiverSession = 'bbbb9999-8888-7777-6666-555544443333';
      const r1Id = `${originSession}-R1`;
      const r2Id = `${originSession}-R2`;

      // 1. 发起方建单并转递
      const newResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 301,
        method: 'tools/call',
        params: {
          name: 'baton_new',
          arguments: {
            cwd: sandbox.dir,
            session_id: originSession,
            to_lane: 'audit',
            from_lane: 'impl',
            type: 'task',
            title: '双会话互换拦截回归测试',
          },
        },
      });
      assert.equal(newResp.result.isError, false, newResp.result.content[0].text);

      const fwdResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 302,
        method: 'tools/call',
        params: {
          name: 'baton_forward',
          arguments: { cwd: sandbox.dir, session_id: originSession, ticket_id: r1Id },
        },
      });
      assert.equal(fwdResp.result.isError, false, fwdResp.result.content[0].text);

      // 2. 接收方误传 originSession 提交回执 → 必须硬拦截，状态保持 forwarded
      const spoofReceipt = await server.handleMessage({
        jsonrpc: '2.0',
        id: 303,
        method: 'tools/call',
        params: {
          name: 'baton_receipt',
          arguments: {
            cwd: sandbox.dir,
            session_id: originSession,
            ticket_id: r1Id,
            as: 'audit',
            deliver: true,
            auto_nonce: true,
            notes: '## 结论 (Verdict)\n- **结论**：GO\n## 状态\n- ok\n## 证据\n- ok',
            evidence_note: '误用发起方会话',
          },
        },
      });
      assert.equal(spoofReceipt.result.isError, true, '误传 originSession 提交 audit 回执必须被拒绝');
      const r1TextAfterSpoof = fs.readFileSync(path.join(sandbox.dir, '.handoffs', 'handoffs', `${r1Id}.md`), 'utf8');
      assert.match(r1TextAfterSpoof, /status:\s*forwarded/);

      // 3. 接收方使用自身 receiverSession：lane → show → gate_baton_reject (NO-GO 演进至 -R2)
      const laneResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 304,
        method: 'tools/call',
        params: { name: 'baton_lane', arguments: { cwd: sandbox.dir, session_id: receiverSession, lane: 'audit' } },
      });
      assert.equal(laneResp.result.isError, false, laneResp.result.content[0].text);

      const statusResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 3041,
        method: 'tools/call',
        params: {
          name: 'baton_status',
          arguments: { cwd: sandbox.dir, session_id: receiverSession, current: true, as: 'audit' },
        },
      });
      assert.equal(statusResp.result.isError, false, statusResp.result.content[0].text);

      const showResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 305,
        method: 'tools/call',
        params: { name: 'baton_show', arguments: { cwd: sandbox.dir, session_id: receiverSession, ticket_id: r1Id } },
      });
      assert.equal(showResp.result.isError, false, showResp.result.content[0].text);

      const progressResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 3051,
        method: 'tools/call',
        params: {
          name: 'baton_progress',
          arguments: {
            cwd: sandbox.dir,
            session_id: receiverSession,
            ticket_id: r1Id,
            as: 'audit',
            state: 'blocked',
            summary: '等待补充边界测试',
            next: '要求发起方补充测试后复审',
            rejected: '仅凭单元测试通过不能证明接线完成',
          },
        },
      });
      assert.equal(progressResp.result.isError, false, progressResp.result.content[0].text);
      const r1TextAfterProgress = fs.readFileSync(path.join(sandbox.dir, '.handoffs', 'handoffs', `${r1Id}.md`), 'utf8');
      assert.match(r1TextAfterProgress, /## Progress Log \(append-only\)/);
      assert.match(r1TextAfterProgress, /等待补充边界测试/);

      const rejectResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 306,
        method: 'tools/call',
        params: {
          name: 'gate_baton_reject',
          arguments: {
            cwd: sandbox.dir,
            session_id: receiverSession,
            ticket_id: r1Id,
            as: 'audit',
            confirmed: true,
            reason: 'NO-GO Round 1: 缺少边界测试',
          },
        },
      });
      assert.equal(rejectResp.result.isError, false, rejectResp.result.content[0].text);
      assert.ok(fs.existsSync(path.join(sandbox.dir, '.handoffs', 'handoffs', `${r2Id}.md`)), '驳回后应演进为 -R2');

      // 4. 发起方整改后用 originSession 重新转递 -R2
      const fwd2Resp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 307,
        method: 'tools/call',
        params: {
          name: 'baton_forward',
          arguments: { cwd: sandbox.dir, session_id: originSession, ticket_id: r2Id },
        },
      });
      assert.equal(fwd2Resp.result.isError, false, fwd2Resp.result.content[0].text);

      // 5. 接收方用自身 receiverSession 提交 Round 2 通过回执并交付
      const passReceipt = await server.handleMessage({
        jsonrpc: '2.0',
        id: 308,
        method: 'tools/call',
        params: {
          name: 'baton_receipt',
          arguments: {
            cwd: sandbox.dir,
            session_id: receiverSession,
            ticket_id: r2Id,
            as: 'audit',
            deliver: true,
            auto_nonce: true,
            notes: '## 结论 (Verdict)\n- **结论**：GO — Round 2 全量实测通过\n## 修复状态\n- 已闭环\n## 验收证据\n- 实测 pass',
            evidence_note: 'Round 2 独立实测通过',
          },
        },
      });
      assert.equal(passReceipt.result.isError, false, passReceipt.result.content[0].text);

      // 6. 接收方会话误调 gate_baton_accept 必须被硬拦截
      const spoofAccept = await server.handleMessage({
        jsonrpc: '2.0',
        id: 309,
        method: 'tools/call',
        params: {
          name: 'gate_baton_accept',
          arguments: {
            cwd: sandbox.dir,
            session_id: receiverSession,
            ticket_id: r2Id,
            confirmed: true,
            as: 'impl',
            notes: '越权自闭环测试',
          },
        },
      });
      assert.equal(spoofAccept.result.isError, true, 'receiverSession 不得代替发起方闭环工单');
      const r2TextAfterSpoofAccept = fs.readFileSync(path.join(sandbox.dir, '.handoffs', 'handoffs', `${r2Id}.md`), 'utf8');
      assert.match(r2TextAfterSpoofAccept, /status:\s*delivered/);

      // 7. 发起方用 originSession 合法验收闭环 + baton_check 通过
      const okAccept = await server.handleMessage({
        jsonrpc: '2.0',
        id: 310,
        method: 'tools/call',
        params: {
          name: 'gate_baton_accept',
          arguments: {
            cwd: sandbox.dir,
            session_id: originSession,
            ticket_id: r2Id,
            confirmed: true,
            as: 'impl',
            notes: 'Round 2 独立复核通过，验收闭环',
          },
        },
      });
      assert.equal(okAccept.result.isError, false, okAccept.result.content[0].text);

      const finalStatusResp = await server.handleMessage({
        jsonrpc: '2.0',
        id: 311,
        method: 'tools/call',
        params: {
          name: 'baton_status',
          arguments: { cwd: sandbox.dir, session_id: originSession, current: true, as: 'impl' },
        },
      });
      assert.equal(finalStatusResp.result.isError, false, finalStatusResp.result.content[0].text);
    } finally {
      for (const [k, v] of Object.entries(savedEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      sandbox.cleanup();
    }
  });

  it('ADR-0022 P1: backlog_ready 与 session_brief 只读投影给出 GO/BLOCKED', async () => {
    const sandbox = createSandbox();
    const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-brief-empty-'));
    let worktreePath = '';
    try {
      fs.writeFileSync(
        path.join(sandbox.bDir, '02-ready.md'),
        ['---', 'id: 2', 'title: Ready item', 'type: future', 'priority: medium', 'status: open',
          'owner: 待拍板', 'dep_on: none', 'created: 2026-12-05', 'updated: 2026-12-05', '---', '', '- Ready'].join('\n')
      );
      fs.writeFileSync(
        path.join(sandbox.bDir, '03-blocked.md'),
        ['---', 'id: 3', 'title: Blocked item', 'type: future', 'priority: medium', 'status: open',
          'owner: 待拍板', 'dep_on: 2', 'created: 2026-12-05', 'updated: 2026-12-05', '---', '', '- Blocked'].join('\n')
      );
      execFileSync('git', ['-C', sandbox.dir, 'checkout', '-b', 'main'], { stdio: 'ignore' });
      execFileSync('git', ['-C', sandbox.dir, 'add', '-A'], { stdio: 'ignore' });
      execFileSync('git', ['-C', sandbox.dir, '-c', 'user.email=test@example.com', '-c', 'user.name=Test', 'commit', '-m', 'init'], { stdio: 'ignore' });
      const head = execFileSync('git', ['-C', sandbox.dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
      worktreePath = path.join(os.tmpdir(), `reasonweave feature worktree ${process.pid}-${Date.now()}`);
      execFileSync('git', ['-C', sandbox.dir, 'worktree', 'add', '-b', 'feat/session-resume', worktreePath], { stdio: 'ignore' });
      fs.writeFileSync(
        path.join(sandbox.dir, '.handoffs', 'handoffs', '01-continuation.md'),
        ['---', 'handoff_id: cont-1', 'type: continuation', 'status: draft', 'to_lane: impl',
          `anchor_commit: ${head}`, '---', '', '# 续办', '', '## 断点摘要',
          '- 已完成 A 并跑通门禁', '- 下一步做 B', '- 注意 X 依赖 Y', '',
          '## Progress Log (append-only)', '### 2026-12-05T08:00:00.000Z', '- State: BLOCKED',
          '- Summary: 等待独立测试机窗口', '- Next: 请求消费方安排窗口', '- Evidence: .handoffs/evidence/host.log',
          '- Rejected option: 用本机模拟冒充实机', '', '## 其它'].join('\n')
      );
      fs.writeFileSync(
        path.join(sandbox.dir, '.handoffs', 'handoffs', '02-delivered.md'),
        ['---', 'handoff_id: delivered-1', 'type: feature', 'status: delivered', 'to_lane: impl', '---', '',
          '# 已交付，等待发起方验收', '', '## Progress Log (append-only)',
          '### 2026-12-05T08:30:00.000Z', '- State: IN_PROGRESS', '- Summary: 实现方已交付',
          '- Next: 发起方独立复核', '- Evidence: .handoffs/evidence/delivered.log', '- Rejected option: (none)'].join('\n')
      );
      fs.writeFileSync(
        path.join(sandbox.dir, '.handoffs', 'handoffs', '03-closed.md'),
        ['---', 'handoff_id: closed-1', 'type: feature', 'status: closed', 'to_lane: impl', '---', '', '# 已闭环'].join('\n')
      );

      const server = createReasonWeaveMcpServer({ cwd: sandbox.dir });
      const readyResp = await server.handleMessage({
        jsonrpc: '2.0', id: 401, method: 'tools/call',
        params: { name: 'backlog_ready', arguments: { cwd: sandbox.dir } },
      });
      const ready = JSON.parse(readyResp.result.content[0].text);
      assert.equal(ready.status, 'READY');
      assert.equal(ready.ready_count, 2);
      assert.equal(ready.blocked_count, 1);

      const delivery = await server.handleMessage({
        jsonrpc:'2.0',id:499,method:'tools/call',
        params:{name:'reasonweave_delivery_status',arguments:{cwd:sandbox.dir,session_id:'delivery-test'}},
      });
      assert.equal(delivery.result.isError,true);
      assert.deepEqual(JSON.parse(delivery.result.content[0].text).blockers,['POLICY']);

      const briefResp = await server.handleMessage({
        jsonrpc: '2.0', id: 402, method: 'tools/call',
        params: { name: 'reasonweave_session_brief', arguments: { cwd: sandbox.dir, lane: 'impl', stale_days: 30 } },
      });
      const brief = JSON.parse(briefResp.result.content[0].text);
      assert.equal(briefResp.result.isError, false);
      assert.equal(brief.verdict, 'GO');
      assert.equal(brief.partial, false);
      assert.equal(brief.sources.backlog.ready_count, 2);
      assert.equal(brief.sources.handoffs.count, 2);
      assert.equal(brief.schema, 'reasonweave_session_brief/v5');
      assert.equal(brief.compact, true);
      assert.equal(brief.sources.handoffs.tickets[0].breakpoint_summary,
        '已完成 A 并跑通门禁 / 下一步做 B / 注意 X 依赖 Y');
      assert.deepEqual(brief.sources.handoffs.tickets[0].locked_constraints, []);
      assert.deepEqual(brief.sources.handoffs.tickets[0].progress, {
        recorded_at: '2026-12-05T08:00:00.000Z', state: 'blocked',
        summary: '等待独立测试机窗口', next: '请求消费方安排窗口',
        evidence_paths: ['.handoffs/evidence/host.log'], rejected: '用本机模拟冒充实机',
      });
      const ticketsById = new Map(brief.sources.handoffs.tickets.map((ticket) => [ticket.id, ticket]));
      assert.equal(ticketsById.get('delivered-1')?.status, 'delivered',
        'delivered tickets remain visible while originator verification is pending');
      assert.deepEqual(ticketsById.get('delivered-1')?.progress, {
        recorded_at: '2026-12-05T08:30:00.000Z', state: 'in_progress',
        summary: '实现方已交付', next: '发起方独立复核',
        evidence_paths: ['.handoffs/evidence/delivered.log'], rejected: '',
      });
      assert.equal(ticketsById.has('closed-1'), false, 'closed tickets are terminal and excluded');
      assert.equal(brief.sources.git.anchor_commit, head);
      assert.equal(brief.sources.git.increment_complete, true);
      assert.equal(brief.sources.git.head, head);
      assert.deepEqual(brief.sources.git.worktrees.find((item) => item.branch === 'feat/session-resume'), {
        path: fs.realpathSync(worktreePath),
        branch: 'feat/session-resume',
        head,
      });
      assert.ok(brief.sources.git.worktrees.some((item) => item.branch === 'main'));

      const blockedResp = await server.handleMessage({
        jsonrpc: '2.0', id: 403, method: 'tools/call',
        params: { name: 'reasonweave_session_brief', arguments: { cwd: emptyDir, lane: 'impl' } },
      });
      const blocked = JSON.parse(blockedResp.result.content[0].text);
      assert.equal(blocked.verdict, 'BLOCKED');
      assert.equal(blocked.partial, true);
      assert.ok(blocked.warnings.length >= 2);
    } finally {
      if (worktreePath) fs.rmSync(worktreePath, { recursive: true, force: true });
      fs.rmSync(emptyDir, { recursive: true, force: true });
      sandbox.cleanup();
    }
  });

  it('ADR-0022 P3: lab board CLI 与 MCP 投影同源，BLOCKED 用非零退出码', () => {
    const boardCli = path.resolve(__dirname, '..', 'bin', 'board-cli.mjs');
    const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-board-cli-'));
    try {
      // --help / --version 物理契约
      const help = execFileSync(process.execPath, [boardCli, '--help'], { encoding: 'utf8' });
      assert.ok(help.includes('lab board'));
      const ver = execFileSync(process.execPath, [boardCli, '--version'], { encoding: 'utf8' }).trim();
      assert.match(ver, /^\d+\.\d+\.\d+$/);

      // 当前仓可能因无 anchor 或工作区未提交而按 ADR-0022 正确返回 BLOCKED。
      // CLI 退出码必须与同一只读投影中的 verdict 一致，不把脏工作区伪报为 GO。
      const repoProjection = spawnSync(process.execPath,
        [boardCli, '--cwd', REPO_ROOT_FOR_TEST, '--lane', 'impl', '--limit', '2', '--json'],
        { encoding: 'utf8' });
      const ok = JSON.parse(repoProjection.stdout);
      assert.equal(ok.schema, 'reasonweave_session_brief/v5');
      assert.ok(['GO', 'BLOCKED'].includes(ok.verdict));
      assert.equal(repoProjection.status, ok.verdict === 'GO' ? 0 : 1);

      // BLOCKED 路径（空仓）→ 非零退出码
      let blockedOut = '';
      let blockedRc = 0;
      try {
        blockedOut = execFileSync(process.execPath,
          [boardCli, '--cwd', emptyDir, '--lane', 'impl', '--json'], { encoding: 'utf8' });
      } catch (err) {
        blockedRc = err.status;
        blockedOut = err.stdout || '';
      }
      assert.equal(blockedRc, 1);
      assert.equal(JSON.parse(blockedOut).verdict, 'BLOCKED');

      // 缺参 → 退出码 2
      let argRc = 0;
      try {
        execFileSync(process.execPath, [boardCli, '--cwd', emptyDir], { stdio: 'ignore' });
      } catch (err) {
        argRc = err.status;
      }
      assert.equal(argRc, 2);
    } finally {
      fs.rmSync(emptyDir, { recursive: true, force: true });
    }
  });

  it('Test 21: baton_lane 支持 coordinator 且 baton_cancel / baton_archive 暴露 worktree 与归档选项', async () => {
    const sandbox = createSandbox();
    const server = createReasonWeaveMcpServer({ cwd: sandbox.dir });
    try {
      const listResp = await server.handleMessage({ jsonrpc: '2.0', id: 501, method: 'tools/list', params: {} });
      const byName = new Map(listResp.result.tools.map((t) => [t.name, t]));
      const laneProp = byName.get('baton_lane')?.inputSchema?.properties?.lane;
      assert.equal(laneProp?.enum, undefined, 'baton_lane.lane 不得硬编码 enum 阻断 coordinator/自定义 lane');
      assert.ok(byName.get('baton_cancel')?.inputSchema?.properties?.archive, 'baton_cancel 应暴露 archive');
      assert.ok(byName.get('baton_cancel')?.inputSchema?.properties?.keep_worktree, 'baton_cancel 应暴露 keep_worktree');
      assert.ok(byName.get('baton_archive')?.inputSchema?.properties?.prune_worktree, 'baton_archive 应暴露 prune_worktree');
      assert.ok(byName.get('gate_baton_cancel')?.inputSchema?.properties?.archive, 'gate_baton_cancel 应暴露 archive');

      const laneResp = await server.handleMessage({
        jsonrpc: '2.0', id: 502, method: 'tools/call',
        params: { name: 'baton_lane', arguments: { cwd: sandbox.dir, session_id: 'mcp-coord-sess-1', lane: 'coordinator' } },
      });
      assert.equal(laneResp.result.isError, false, laneResp.result.content[0].text);
      assert.match(laneResp.result.content[0].text, /coordinator/);
    } finally {
      sandbox.cleanup();
    }
  });

  it('Test 22: reasonweave_session_brief/v5 多分支 continuation anchor 隔离、防跨分支误 BLOCKED 与 locked_constraints 提取', async () => {
    const sandbox = createSandbox();
    try {
      fs.mkdirSync(sandbox.bDir, { recursive: true });
      fs.writeFileSync(
        path.join(sandbox.bDir, '01-ready.md'),
        ['---', 'id: 1', 'title: Ready item', 'type: future', 'priority: high', 'status: open',
          'owner: 待拍板', 'dep_on: none', 'created: 2026-12-07', 'updated: 2026-12-07', '---', '', '- Ready'].join('\n')
      );
      execFileSync('git', ['-C', sandbox.dir, 'add', '-A'], { stdio: 'ignore' });
      execFileSync('git', ['-C', sandbox.dir, '-c', 'user.email=test@example.com', '-c', 'user.name=Test', 'commit', '-m', 'base'], { stdio: 'ignore' });

      // 分支 A 独立提交
      execFileSync('git', ['-C', sandbox.dir, 'checkout', '-b', 'feat/branch-a'], { stdio: 'ignore' });
      fs.writeFileSync(path.join(sandbox.dir, 'a.txt'), 'branch-a\n');
      execFileSync('git', ['-C', sandbox.dir, 'add', 'a.txt'], { stdio: 'ignore' });
      execFileSync('git', ['-C', sandbox.dir, '-c', 'user.email=test@example.com', '-c', 'user.name=Test', 'commit', '-m', 'commit on A'], { stdio: 'ignore' });
      const headA = execFileSync('git', ['-C', sandbox.dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

      // 分支 B 从 base 分叉独立提交
      execFileSync('git', ['-C', sandbox.dir, 'checkout', '-b', 'feat/branch-b', 'HEAD~1'], { stdio: 'ignore' });
      fs.writeFileSync(path.join(sandbox.dir, 'b.txt'), 'branch-b\n');
      execFileSync('git', ['-C', sandbox.dir, 'add', 'b.txt'], { stdio: 'ignore' });
      execFileSync('git', ['-C', sandbox.dir, '-c', 'user.email=test@example.com', '-c', 'user.name=Test', 'commit', '-m', 'commit on B'], { stdio: 'ignore' });
      const headB = execFileSync('git', ['-C', sandbox.dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

      // 写入两条分别绑定 A / B 分支的 continuation（A 文件名排在 B 前面，复现原盲取 Bug）
      fs.writeFileSync(
        path.join(sandbox.dir, '.handoffs', 'handoffs', '01-cont-a.md'),
        ['---', 'handoff_id: cont-a', 'type: continuation', 'status: draft', 'to_lane: impl',
          'branch: feat/branch-a', `anchor_commit: ${headA}`, 'created: 2026-12-07', '---', '',
          '# A 分支续办', '', '## 断点摘要', '- A 断点', '', '## 已锁定约束', '- 仅限 A 范围'].join('\n')
      );
      fs.writeFileSync(
        path.join(sandbox.dir, '.handoffs', 'handoffs', '02-cont-b.md'),
        ['---', 'handoff_id: cont-b', 'type: continuation', 'status: draft', 'to_lane: impl',
          'branch: feat/branch-b', `anchor_commit: ${headB}`, 'created: 2026-12-07', '---', '',
          '# B 分支续办', '', '## 断点摘要', '- B 断点', '',
          '## 已锁定约束', '- 当前只覆盖 App1/App2/App3', '- X 模块非发布阻断', '- 禁止改动核心协议', '- 第四行应被截断'].join('\n')
      );

      const server = createReasonWeaveMcpServer({ cwd: sandbox.dir });
      // 在 branch-b 上调用：必须命中 cont-b，绝不误取 cont-a 报 BLOCKED
      const respB = await server.handleMessage({
        jsonrpc: '2.0', id: 601, method: 'tools/call',
        params: { name: 'reasonweave_session_brief', arguments: { cwd: sandbox.dir, lane: 'impl' } },
      });
      const briefB = JSON.parse(respB.result.content[0].text);
      assert.equal(briefB.verdict, 'GO');
      assert.equal(briefB.sources.git.branch, 'feat/branch-b');
      assert.equal(briefB.sources.git.anchor_commit, headB);
      assert.equal(briefB.sources.git.anchor_ticket_id, 'cont-b');
      assert.equal(briefB.sources.git.increment_complete, true);
      assert.equal(briefB.sources.handoffs.tickets[0].id, 'cont-b');
      assert.equal(briefB.sources.handoffs.other_branch_count, 1);
      assert.deepEqual(briefB.sources.handoffs.tickets[0].locked_constraints, [
        '当前只覆盖 App1/App2/App3',
        'X 模块非发布阻断',
        '禁止改动核心协议',
      ]);

      // 切到无 continuation 的分支 C：严禁拿 A/B 的 anchor 误报 BLOCKED
      execFileSync('git', ['-C', sandbox.dir, 'checkout', '-b', 'feat/branch-c', 'HEAD~1'], { stdio: 'ignore' });
      const respC = await server.handleMessage({
        jsonrpc: '2.0', id: 602, method: 'tools/call',
        params: { name: 'reasonweave_session_brief', arguments: { cwd: sandbox.dir, lane: 'impl' } },
      });
      const briefC = JSON.parse(respC.result.content[0].text);
      assert.equal(briefC.verdict, 'GO');
      assert.equal(briefC.sources.git.anchor_commit, null);
      assert.equal(briefC.sources.git.increment_complete, false);
      assert.ok(briefC.warnings.some((w) => w.includes('已忽略 2 张其他分支')));
    } finally {
      sandbox.cleanup();
    }
  });

  it('Test 23: reasonweave_session_brief/v5 默认精简模式（backlog_limit / stale_count）与 full=true 全量模式', async () => {
    const sandbox = createSandbox();
    try {
      fs.rmSync(sandbox.bDir, { recursive: true, force: true });
      fs.mkdirSync(sandbox.bDir, { recursive: true });
      for (let i = 1; i <= 15; i += 1) {
        const prio = i <= 3 ? 'high' : i <= 10 ? 'medium' : 'low';
        fs.writeFileSync(
          path.join(sandbox.bDir, `${String(i).padStart(2, '0')}-item.md`),
          ['---', `id: ${i}`, `title: Ready item ${i}`, 'type: future', `priority: ${prio}`, 'status: open',
            'owner: 待拍板', 'dep_on: none', 'created: 2026-12-07', 'updated: 2026-12-07', '---', '', `- Detail ${i}`].join('\n')
        );
      }
      execFileSync('git', ['-C', sandbox.dir, 'add', '-A'], { stdio: 'ignore' });
      execFileSync('git', ['-C', sandbox.dir, '-c', 'user.email=test@example.com', '-c', 'user.name=Test', 'commit', '-m', 'init'], { stdio: 'ignore' });
      const head = execFileSync('git', ['-C', sandbox.dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
      const curBranch = execFileSync('git', ['-C', sandbox.dir, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).trim();

      // 1 张当前分支 continuation + 3 张超期陈旧工单（2025-01-01）+ 1 张虽旧但待验收的 delivered 工单
      fs.writeFileSync(
        path.join(sandbox.dir, '.handoffs', 'handoffs', '01-cur.md'),
        ['---', 'handoff_id: cur-cont', 'type: continuation', 'status: draft', 'to_lane: impl',
          `branch: ${curBranch}`, `anchor_commit: ${head}`, 'created: 2026-12-07', '---', '',
          '# 当前续办', '', '## Locked Constraints', '- Keep scope tight'].join('\n')
      );
      for (let s = 1; s <= 3; s += 1) {
        fs.writeFileSync(
          path.join(sandbox.dir, '.handoffs', 'handoffs', `1${s}-stale.md`),
          ['---', `handoff_id: stale-${s}`, 'type: task', 'status: draft', 'to_lane: impl',
            'created: 2025-01-01', 'updated: 2025-01-01', '---', '', `# 陈旧工单 ${s}`].join('\n')
        );
      }
      fs.writeFileSync(
        path.join(sandbox.dir, '.handoffs', 'handoffs', '20-delivered.md'),
        ['---', 'handoff_id: old-delivered', 'type: feature', 'status: delivered', 'to_lane: impl',
          'created: 2025-01-01', '---', '', '# 待验收旧单仍须可见'].join('\n')
      );

      const server = createReasonWeaveMcpServer({ cwd: sandbox.dir });
      const compactResp = await server.handleMessage({
        jsonrpc: '2.0', id: 701, method: 'tools/call',
        params: { name: 'reasonweave_session_brief', arguments: { cwd: sandbox.dir, lane: 'impl' } },
      });
      const compact = JSON.parse(compactResp.result.content[0].text);
      assert.equal(compact.compact, true);
      assert.equal(compact.sources.backlog.ready_count, 15);
      assert.equal(compact.sources.backlog.ready.length, 10);
      assert.equal(compact.sources.backlog.truncated, true);
      assert.deepEqual(Object.keys(compact.sources.backlog.ready[0]).sort(), ['id', 'priority', 'status', 'title', 'type']);
      assert.equal(compact.sources.handoffs.total_count, 5);
      assert.equal(compact.sources.handoffs.stale_count, 3);
      assert.equal(compact.sources.handoffs.count, 2);
      assert.equal(compact.sources.handoffs.tickets[0].id, 'cur-cont');
      assert.deepEqual(compact.sources.handoffs.tickets[0].locked_constraints, ['Keep scope tight']);
      assert.equal(compact.sources.handoffs.tickets[1].id, 'old-delivered');

      const fullResp = await server.handleMessage({
        jsonrpc: '2.0', id: 702, method: 'tools/call',
        params: { name: 'reasonweave_session_brief', arguments: { cwd: sandbox.dir, lane: 'impl', full: true } },
      });
      const full = JSON.parse(fullResp.result.content[0].text);
      assert.equal(full.compact, false);
      assert.equal(full.sources.backlog.ready.length, 15);
      assert.equal(full.sources.backlog.truncated, false);
      assert.equal(full.sources.handoffs.stale_count, 0);
      assert.equal(full.sources.handoffs.count, 5);
    } finally {
      sandbox.cleanup();
    }
  });

  it('Test 24: Token 优化守卫 — SESSION_PROP 预算、--profile core、紧凑 JSON 与合并参数', async () => {
    // 1. SESSION_PROP 描述必须保持紧凑（避免跨 20 个工具重复膨胀）
    assert.ok(
      Buffer.byteLength(SESSION_PROP.description, 'utf8') <= 240,
      `SESSION_PROP.description 体积超预算: ${Buffer.byteLength(SESSION_PROP.description, 'utf8')} bytes`
    );

    // 2. full vs core profile 工具集与 Schema 体积对比
    const fullServer = createReasonWeaveMcpServer({ cwd: process.cwd(), profile: 'full' });
    const coreServer = createReasonWeaveMcpServer({ cwd: process.cwd(), profile: 'core' });
    assert.equal(fullServer.tools.size, 29);
    assert.equal(coreServer.tools.size, 8);

    const calcSchemaBytes = (srv) => {
      let bytes = 0;
      for (const [name, t] of srv.tools.entries()) {
        bytes += Buffer.byteLength(JSON.stringify({ name, description: t.description, inputSchema: t.inputSchema }), 'utf8');
      }
      return bytes;
    };
    const fullBytes = calcSchemaBytes(fullServer);
    const coreBytes = calcSchemaBytes(coreServer);
    assert.ok(fullBytes < 28000, `full profile schema 应 < 28KB，实际 ${fullBytes}`);
    assert.ok(coreBytes < 9500, `core profile schema 应 < 9.5KB，实际 ${coreBytes}`);

    // 3. 合并往返参数存在性（baton_show.as 与 baton_receipt.check）
    assert.ok(coreServer.tools.get('baton_show').inputSchema.properties.as);
    assert.ok(coreServer.tools.get('baton_receipt').inputSchema.properties.check);

    // 4. 紧凑 JSON 输出（无 pretty-print 缩进换行）
    const listResp = await fullServer.handleMessage({
      jsonrpc: '2.0', id: 703, method: 'tools/call',
      params: { name: 'reasonweave_skills_list', arguments: {} },
    });
    const text = listResp.result.content[0].text;
    assert.ok(!text.includes('\n  '), 'MCP JSON 返回应使用紧凑序列化而非 pretty-print');
    assert.ok(Array.isArray(JSON.parse(text)));
  });
});
