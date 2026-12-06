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

  it('写入已存在提交的完整 hash，拒绝不存在的 commit', () => {
    const sandbox = createSandbox();
    try {
      const ok = execFileSync(process.execPath, [
        CLI, 'anchor', 'TEST-anchor-continuation', '--commit', sandbox.head.slice(0, 8),
        '--repo', sandbox.dir, '--root', sandbox.hub,
      ], { encoding: 'utf8' });
      assert.match(ok, /anchor_commit:/);
      const content = fs.readFileSync(path.join(sandbox.hub, 'handoffs', 'TEST-anchor-continuation.md'), 'utf8');
      assert.match(content, new RegExp(`^anchor_commit: ${sandbox.head}$`, 'm'));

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
});
