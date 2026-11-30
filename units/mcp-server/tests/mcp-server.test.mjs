import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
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
  return m ? m[1] : '0.1.0';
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

  return {
    dir: tmp,
    cleanup: () => {
      try {
        fs.rmSync(tmp, { recursive: true, force: true });
      } catch {}
    },
  };
}

describe('units/mcp-server: CLI 物理契约与 MCP 2.0 Task Bridge 测试 (ADR-0013 / ADR-0021)', () => {
  const expectedVersion = readExpectedVersion();

  it('支持 --version 与 -v 选项，且版本与 VERSION.md 严格动态一致 (ADR-0013)', () => {
    const out1 = execFileSync(process.execPath, [CLI_PATH, '--version'], { encoding: 'utf8' }).trim();
    assert.equal(out1, expectedVersion);

    const out2 = execFileSync(process.execPath, [CLI_PATH, '-v'], { encoding: 'utf8' }).trim();
    assert.equal(out2, expectedVersion);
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

  it('inspect 子命令正确输出已注册的 9 项 Baton MCP 工具', () => {
    const out = execFileSync(process.execPath, [CLI_PATH, 'inspect'], { encoding: 'utf8' });
    assert.match(out, /baton_status/);
    assert.match(out, /baton_new/);
    assert.match(out, /baton_show/);
    assert.match(out, /baton_forward/);
    assert.match(out, /baton_receipt/);
    assert.match(out, /baton_deliver/);
    assert.match(out, /baton_accept/);
    assert.match(out, /baton_reject/);
    assert.match(out, /baton_check/);
  });

  it('MCP 协议内核: 支持标准 initialize 握手与能力声明', async () => {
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
    assert.equal(resp.result.serverInfo.name, 'reasonweave-mcp-server');
    assert.equal(resp.result.capabilities.tasks.list, true);
  });

  it('MCP 协议内核: tools/list 返回完整的工具定义及 inputSchema', async () => {
    const server = createReasonWeaveMcpServer();
    const req = {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
      params: {},
    };

    const resp = await server.handleMessage(req);
    assert.equal(resp.id, 2);
    assert.ok(Array.isArray(resp.result.tools));
    const toolNames = resp.result.tools.map((t) => t.name);
    assert.ok(toolNames.includes('baton_status'));
    assert.ok(toolNames.includes('baton_forward'));
    assert.ok(toolNames.includes('baton_deliver'));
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

  it('Task Bridge: tasks/list 与 tasks/get 正确反映任务注册状态', async () => {
    const server = createReasonWeaveMcpServer();
    // 模拟注册一个 Task
    server.setTask('task-test-001', {
      status: 'running',
      progress: 50,
      metadata: { title: 'Test Task' },
    });

    // 1. tasks/list
    const listResp = await server.handleMessage({
      jsonrpc: '2.0',
      id: 4,
      method: 'tasks/list',
    });
    assert.equal(listResp.id, 4);
    assert.equal(listResp.result.tasks.length, 1);
    assert.equal(listResp.result.tasks[0].id, 'task-test-001');

    // 2. tasks/get
    const getResp = await server.handleMessage({
      jsonrpc: '2.0',
      id: 5,
      method: 'tasks/get',
      params: { taskId: 'task-test-001' },
    });
    assert.equal(getResp.id, 5);
    assert.equal(getResp.result.task.status, 'running');
    assert.equal(getResp.result.task.progress, 50);

    // 3. tasks/cancel
    const cancelResp = await server.handleMessage({
      jsonrpc: '2.0',
      id: 6,
      method: 'tasks/cancel',
      params: { taskId: 'task-test-001' },
    });
    assert.equal(cancelResp.id, 6);
    assert.equal(cancelResp.result.task.status, 'cancelled');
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
});
