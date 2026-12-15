import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'handoff.mjs');

function createSandbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-anchor-'));
  execFileSync('git', ['init', dir], { stdio: 'ignore' });
  const hub = path.join(dir, '.handoffs');
  fs.mkdirSync(path.join(hub, 'handoffs'), { recursive: true });
  fs.mkdirSync(path.join(hub, 'receipts'), { recursive: true });
  fs.writeFileSync(
    path.join(hub, '.handoff-hub.json'),
    JSON.stringify({ mode: 'intra-repo', project: 'test', lanes: ['impl', 'audit'], workspace_default: 'same', close_policy: 'sender' })
  );
  fs.writeFileSync(
    path.join(hub, 'handoffs', 'TEST-anchor-continuation.md'),
    [
      '---',
      'handoff_id: TEST-anchor-continuation',
      'type: continuation',
      'status: draft',
      'to_lane: impl',
      'created: 2026-12-05',
      '---',
      '',
      '# 续办窗口',
      '',
      '## 验收判据',
      '- [ ] 测试',
    ].join('\n')
  );
  execFileSync('git', ['-C', dir, 'add', '-A'], { stdio: 'ignore' });
  execFileSync('git', ['-C', dir, '-c', 'user.email=test@example.com', '-c', 'user.name=Test', 'commit', '-m', 'init'], { stdio: 'ignore' });
  const head = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  return { dir, hub, head, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

describe('units/handoffs: continuation anchor_commit 落印 (ADR-0022 P2)', () => {
  it('anchor --help 与 anchor -h 显示帮助并以 Exit 0 退出，缺参仍以 Exit 2 退出', () => {
    const sandbox = createSandbox();
    try {
      for (const flag of ['--help', '-h']) {
        const help = spawnSync(process.execPath, [CLI, 'anchor', flag, '--root', sandbox.hub], {
          encoding: 'utf8',
        });
        assert.equal(help.status, 0, `${flag} 应退出 0，实际 ${help.status}`);
        assert.match(help.stdout, /用法: baton anchor/);
        assert.equal(help.stderr, '');
      }
      const missing = spawnSync(process.execPath, [CLI, 'anchor', '--root', sandbox.hub], {
        encoding: 'utf8',
      });
      assert.equal(missing.status, 2);
      assert.match(missing.stderr, /用法: baton anchor/);
    } finally {
      sandbox.cleanup();
    }
  });

  it('写入已存在提交的完整 hash 与当前分支 branch，拒绝不存在的 commit', () => {
    const sandbox = createSandbox();
    try {
      const expectedBranch = execFileSync('git', ['-C', sandbox.dir, 'rev-parse', '--abbrev-ref', 'HEAD'], {
        encoding: 'utf8',
      }).trim();
      const ok = execFileSync(process.execPath, [
        CLI, 'anchor', 'TEST-anchor-continuation', '--commit', sandbox.head.slice(0, 8),
        '--repo', sandbox.dir, '--root', sandbox.hub,
      ], { encoding: 'utf8' });
      assert.match(ok, /anchor_commit:/);
      const content = fs.readFileSync(path.join(sandbox.hub, 'handoffs', 'TEST-anchor-continuation.md'), 'utf8');
      assert.match(content, new RegExp(`^anchor_commit: ${sandbox.head}$`, 'm'));
      assert.match(content, new RegExp(`^branch: ${expectedBranch}$`, 'm'));

      // 支持 --branch 显式覆盖并幂等更新已有 branch 字段
      execFileSync(process.execPath, [
        CLI, 'anchor', 'TEST-anchor-continuation', '--commit', sandbox.head,
        '--branch', 'feat/custom-branch', '--repo', sandbox.dir, '--root', sandbox.hub,
      ], { encoding: 'utf8' });
      const updated = fs.readFileSync(path.join(sandbox.hub, 'handoffs', 'TEST-anchor-continuation.md'), 'utf8');
      assert.match(updated, /^branch: feat\/custom-branch$/m);
      assert.equal((updated.match(/^branch:/gm) || []).length, 1);

      const bad = spawnSync(process.execPath, [
        CLI, 'anchor', 'TEST-anchor-continuation', '--commit', 'deadbeefdeadbeef',
        '--repo', sandbox.dir, '--root', sandbox.hub,
      ], { encoding: 'utf8' });
      assert.equal(bad.status, 1);
      assert.match(bad.stderr, /不在/);
    } finally {
      sandbox.cleanup();
    }
  });

  it('baton new <lane> continuation 自动写入当前分支 branch 与断点摘要/已锁定约束模板段', () => {
    const sandbox = createSandbox();
    try {
      execFileSync('git', ['-C', sandbox.dir, 'checkout', '-b', 'feat/window-a'], { stdio: 'ignore' });
      const out = execFileSync(process.execPath, [
        CLI, 'new', 'impl', 'continuation', '跨窗口续办测试', '--as', 'impl', '--root', sandbox.hub,
      ], {
        cwd: sandbox.dir,
        encoding: 'utf8',
        env: { ...process.env, BATON_SESSION_ID: 'sess-cont-tpl-1', HANDOFF_LANE: '' },
      });
      assert.match(out, /已创建仓内交接|Created Intra-Repo Baton/);
      const files = fs.readdirSync(path.join(sandbox.hub, 'handoffs')).filter((f) => f !== 'TEST-anchor-continuation.md');
      assert.equal(files.length, 1);
      const raw = fs.readFileSync(path.join(sandbox.hub, 'handoffs', files[0]), 'utf8');
      assert.match(raw, /^type:\s*continuation$/m);
      assert.match(raw, /^branch:\s*feat\/window-a$/m);
      assert.match(raw, /^## 断点摘要$/m);
      assert.match(raw, /^## 已锁定约束$/m);
    } finally {
      sandbox.cleanup();
    }
  });

  it('baton new --body-file 在创建 draft 时直接写入正文', () => {
    const sandbox = createSandbox();
    try {
      const emptyBody = spawnSync(process.execPath, [
        CLI, 'new', 'audit', 'task', '空正文测试', '--body', '', '--root', sandbox.hub,
      ], {
        cwd: sandbox.dir,
        encoding: 'utf8',
        env: { ...process.env, BATON_SESSION_ID: 'sess-empty-body-1', HANDOFF_LANE: '' },
      });
      assert.equal(emptyBody.status, 2);
      assert.match(emptyBody.stderr, /工单正文不能为空/);

      const bodyFile = path.join(sandbox.dir, 'ticket-body.md');
      fs.writeFileSync(bodyFile, '## 验收判据\n- [ ] CLI 正文一次写入\n', 'utf8');
      const out = execFileSync(process.execPath, [
        CLI, 'new', 'audit', 'task', 'CLI 正文测试', '--body-file', bodyFile, '--root', sandbox.hub,
      ], {
        cwd: sandbox.dir,
        encoding: 'utf8',
        env: { ...process.env, BATON_SESSION_ID: 'sess-body-file-1', HANDOFF_LANE: '' },
      });
      assert.match(out, /已创建仓内交接|Created Intra-Repo Baton/);
      const files = fs.readdirSync(path.join(sandbox.hub, 'handoffs'))
        .filter((file) => file.endsWith('.md') && file !== 'TEST-anchor-continuation.md');
      assert.equal(files.length, 1);
      const raw = fs.readFileSync(path.join(sandbox.hub, 'handoffs', files[0]), 'utf8');
      assert.match(raw, /^status: draft$/m);
      assert.match(raw, /^origin_session: sess-body-file-1$/m);
      assert.match(raw, /## 验收判据\n- \[ \] CLI 正文一次写入/);
      assert.doesNotMatch(raw, /<TITLE>/);
    } finally {
      sandbox.cleanup();
    }
  });
});
