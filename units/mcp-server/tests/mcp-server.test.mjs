import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createReasonWeaveMcpServer, getVersion } from '../mcp-server.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLI_PATH = path.resolve(__dirname, '..', 'mcp-server.mjs');
const VERSION_FILE = path.resolve(__dirname, '..', 'VERSION.md');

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
    assert.match(out, /reasonweave_skills_list/);
    assert.match(out, /gate_baton_accept/);
    assert.match(out, /evidence_attach/);
    assert.match(out, /backlog_list/);
    assert.match(out, /test-driven-development/);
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
          arguments: { as: 'impl' },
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

    // 2. skills/get
    const getResp = await server.handleMessage({
      jsonrpc: '2.0',
      id: 11,
      method: 'skills/get',
      params: { name: 'test-driven-development' },
    });
    assert.equal(getResp.id, 11);
    assert.match(getResp.result.skill.content, /NO PRODUCTION CODE WITHOUT A FAILING TEST FIRST/);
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

  it('Stdio E2E: 真实子进程通过 rw-mcp start 完成 JSON-RPC 握手与工具查询', async () => {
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
            if (lines.length >= 2) {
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

      await waitForResponses;
      assert.equal(lines[0].id, 1);
      assert.equal(lines[0].result.serverInfo.name, 'reasonweave-mcp-server');
      assert.equal(lines[1].id, 2);
      assert.equal(lines[1].result.tools.length, 18);
    } finally {
      child.stdin.end();
      child.kill();
    }
  });
});
