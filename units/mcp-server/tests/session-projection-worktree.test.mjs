import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildSessionBrief } from '../src/core/session-projection.mjs';

function createMainRepoWithWorktree({ withMainHandoffs = true, branchName }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-proj-wt-test-'));
  const mainDir = path.join(root, 'main-repo');
  const wtDir = path.join(root, 'linked-wt');
  fs.mkdirSync(mainDir, { recursive: true });
  execFileSync('git', ['init', mainDir], { stdio: 'ignore' });

  const bDir = path.join(mainDir, 'docs', 'backlogs');
  fs.mkdirSync(bDir, { recursive: true });
  fs.writeFileSync(
    path.join(bDir, '01-demo.md'),
    ['---', 'id: 1', 'title: Demo backlog', 'type: future', 'priority: high', 'status: open',
      'owner: impl', 'dep_on: none', 'created: 2026-12-09', 'updated: 2026-12-09', '---', '', '- Detail'].join('\n')
  );

  if (withMainHandoffs) {
    fs.mkdirSync(path.join(mainDir, '.handoffs', 'handoffs'), { recursive: true });
    fs.writeFileSync(
      path.join(mainDir, '.handoffs', '.handoff-hub.json'),
      JSON.stringify({ mode: 'intra-repo', lanes: ['impl', 'audit'] })
    );
  }

  // Ensure .handoffs is ignored so linked worktree does not inherit tracked .handoffs
  fs.writeFileSync(path.join(mainDir, '.gitignore'), '.handoffs/\n');
  execFileSync('git', ['-C', mainDir, 'add', '-A'], { stdio: 'ignore' });
  execFileSync(
    'git',
    ['-C', mainDir, '-c', 'user.email=test@example.com', '-c', 'user.name=Test', 'commit', '-m', 'init'],
    { stdio: 'ignore' }
  );
  execFileSync('git', ['-C', mainDir, 'worktree', 'add', '-b', branchName, wtDir], { stdio: 'ignore' });

  const wtHead = execFileSync('git', ['-C', wtDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  return {
    mainDir,
    wtDir,
    wtHead,
    cleanup: () => {
      try {
        execFileSync('git', ['-C', mainDir, 'worktree', 'remove', '--force', wtDir], { stdio: 'ignore' });
      } catch {}
      try {
        fs.rmSync(root, { recursive: true, force: true });
      } catch {}
    },
  };
}

describe('session-projection: linked worktree .handoffs/handoffs 回退与本地优先 (ADR-0022)', () => {
  it('1. linked worktree 缺少本地 .handoffs 时回退主工作树 worktrees[0].path 并解析 continuation anchor', async () => {
    const env = createMainRepoWithWorktree({ withMainHandoffs: true, branchName: 'feat/linked-fallback' });
    try {
      assert.equal(fs.existsSync(path.join(env.wtDir, '.handoffs')), false);
      fs.writeFileSync(
        path.join(env.mainDir, '.handoffs', 'handoffs', 'linked-cont-R1.md'),
        ['---', 'handoff_id: linked-cont-R1', 'type: continuation', 'status: draft', 'to_lane: impl',
          'branch: feat/linked-fallback', `anchor_commit: ${env.wtHead}`, 'created: 2026-12-09', '---', '',
          '# Linked worktree 续办', '', '## 断点摘要', '- 从主工作树 .handoffs 回退读取'].join('\n')
      );

      const brief = await buildSessionBrief({ cwd: env.wtDir, lane: 'impl' });
      assert.equal(brief.verdict, 'GO');
      assert.equal(brief.partial, false);
      assert.equal(brief.sources.handoffs.ok, true);
      assert.deepEqual(brief.sources.handoffs.tickets.map((t) => t.id), ['linked-cont-R1']);
      assert.equal(brief.sources.git.branch, 'feat/linked-fallback');
      assert.equal(brief.sources.git.anchor_commit, env.wtHead);
      assert.equal(brief.sources.git.anchor_valid, true);
      assert.equal(brief.sources.git.increment_complete, true);
    } finally {
      env.cleanup();
    }
  });

  it('2. linked worktree 存在本地 .handoffs/handoffs 时坚持本地优先，不读取主工作树工单', async () => {
    const env = createMainRepoWithWorktree({ withMainHandoffs: true, branchName: 'feat/linked-local' });
    try {
      fs.writeFileSync(
        path.join(env.mainDir, '.handoffs', 'handoffs', 'main-only-R1.md'),
        ['---', 'handoff_id: main-only-R1', 'type: continuation', 'status: draft', 'to_lane: impl',
          'branch: feat/linked-local', `anchor_commit: ${env.wtHead}`, 'created: 2026-12-09', '---', '', '# 主仓工单'].join('\n')
      );

      fs.mkdirSync(path.join(env.wtDir, '.handoffs', 'handoffs'), { recursive: true });
      fs.writeFileSync(
        path.join(env.wtDir, '.handoffs', 'handoffs', 'local-wt-R1.md'),
        ['---', 'handoff_id: local-wt-R1', 'type: continuation', 'status: draft', 'to_lane: impl',
          'branch: feat/linked-local', `anchor_commit: ${env.wtHead}`, 'created: 2026-12-09', '---', '', '# 本地工单'].join('\n')
      );

      const brief = await buildSessionBrief({ cwd: env.wtDir, lane: 'impl' });
      assert.equal(brief.verdict, 'GO');
      assert.equal(brief.partial, false);
      assert.equal(brief.sources.handoffs.ok, true);
      assert.deepEqual(brief.sources.handoffs.tickets.map((t) => t.id), ['local-wt-R1']);
    } finally {
      env.cleanup();
    }
  });

  it('3. linked worktree 与主工作树均无 .handoffs/handoffs 时显式返回 BLOCKED', async () => {
    const env = createMainRepoWithWorktree({ withMainHandoffs: false, branchName: 'feat/linked-missing' });
    try {
      const brief = await buildSessionBrief({ cwd: env.wtDir, lane: 'impl' });
      assert.equal(brief.verdict, 'BLOCKED');
      assert.equal(brief.partial, true);
      assert.equal(brief.sources.handoffs.ok, false);
      assert.equal(brief.sources.handoffs.status, 'BLOCKED');
      assert.ok(brief.warnings.some((w) => w.includes('handoffs 源不可用')));
    } finally {
      env.cleanup();
    }
  });
});
