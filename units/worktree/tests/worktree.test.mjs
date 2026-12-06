import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';

const WORKTREE_BIN = path.resolve('units/worktree/worktree.mjs');

function initRepo(prefix = 'wt-test-') {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  execFileSync('git', ['init', '-b', 'main'], { cwd: tmpDir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: tmpDir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: tmpDir, stdio: 'pipe' });
  fs.writeFileSync(path.join(tmpDir, 'init.txt'), 'base\n');
  execFileSync('git', ['add', 'init.txt'], { cwd: tmpDir, stdio: 'pipe' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: tmpDir, stdio: 'pipe' });
  return tmpDir;
}

function runWt(cwd, args) {
  const res = spawnSync(process.execPath, [WORKTREE_BIN, ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return {
    status: res.status ?? 1,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
  };
}

describe('units/worktree: 隔离、回收诚实状态与全景巡检测试', () => {
  it('prune 在分支无法安全删除时真实反映状态，不瞒报成功', () => {
    const tmpDir = initRepo('wt-prune-');
    try {
      const ticketId = 'TASK-001';
      assert.equal(runWt(tmpDir, ['allocate', ticketId]).status, 0);

      const wtPath = path.join(tmpDir, '.worktrees', ticketId);
      assert.ok(fs.existsSync(wtPath), 'Worktree directory should be created');

      fs.writeFileSync(path.join(wtPath, 'feature.txt'), 'feature branch commit\n');
      execFileSync('git', ['add', 'feature.txt'], { cwd: wtPath, stdio: 'pipe' });
      execFileSync('git', ['commit', '-m', 'work in progress'], { cwd: wtPath, stdio: 'pipe' });

      const pruneRes = runWt(tmpDir, ['prune', ticketId, '--json']);
      assert.equal(pruneRes.status, 0, pruneRes.stderr);
      const parsed = JSON.parse(pruneRes.stdout);
      assert.equal(parsed.status, 'worktree_removed_branch_retained');
      assert.equal(parsed.branchPruned, false);
      assert.ok(parsed.branchPruneError, 'Should report branch prune error');

      const forceRes = runWt(tmpDir, ['prune', ticketId, '--force', '--json']);
      assert.equal(forceRes.status, 0, forceRes.stderr);
      const forceParsed = JSON.parse(forceRes.stdout);
      assert.equal(forceParsed.status, 'pruned');
      assert.equal(forceParsed.branchPruned, true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('从 worktree 子目录内调用 list / allocate / prune 时仍解析到主仓根而非嵌套 .worktrees', () => {
    const tmpDir = initRepo('wt-nested-');
    try {
      const t1 = 'TASK-NEST-1';
      assert.equal(runWt(tmpDir, ['allocate', t1]).status, 0);
      const wtPath = path.join(tmpDir, '.worktrees', t1);

      const listRes = runWt(wtPath, ['list', '--json']);
      assert.equal(listRes.status, 0, listRes.stderr);
      const listed = JSON.parse(listRes.stdout);
      assert.equal(listed.length, 1);
      assert.equal(listed[0].ticketId, t1);
      assert.equal(listed[0].source, 'managed');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('list --all 与 audit 统一盘点 .worktrees/ 与外部目录（.codex/worktrees、sibling-worktrees）并检出僵尸树/dirty/TTL', () => {
    const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-panoramic-'));
    try {
      const repoDir = path.join(sandbox, 'demo');
      fs.mkdirSync(repoDir);
      execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir, stdio: 'pipe' });
      execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repoDir, stdio: 'pipe' });
      execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir, stdio: 'pipe' });
      fs.writeFileSync(path.join(repoDir, 'README.md'), '# Demo\n');
      execFileSync('git', ['add', 'README.md'], { cwd: repoDir, stdio: 'pipe' });
      execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir, stdio: 'pipe' });

      // 1. 托管 .worktrees/T-ACTIVE (1 commit ahead + 1 dirty)
      assert.equal(runWt(repoDir, ['allocate', 'T-ACTIVE']).status, 0);
      const activeWt = path.join(repoDir, '.worktrees', 'T-ACTIVE');
      fs.writeFileSync(path.join(activeWt, 'a.txt'), 'ahead commit\n');
      execFileSync('git', ['add', 'a.txt'], { cwd: activeWt, stdio: 'pipe' });
      execFileSync('git', ['commit', '-m', 'active commit'], { cwd: activeWt, stdio: 'pipe' });
      fs.writeFileSync(path.join(activeWt, 'dirty.txt'), 'uncommitted\n');

      // 2. 外部 .codex/worktrees/... 已合入 main（僵尸树）
      const codexWt = path.join(sandbox, '.codex', 'worktrees', 'feat-done', 'demo');
      fs.mkdirSync(path.dirname(codexWt), { recursive: true });
      execFileSync('git', ['worktree', 'add', '-b', 'feat/done', codexWt, 'main'], { cwd: repoDir, stdio: 'pipe' });
      fs.writeFileSync(path.join(codexWt, 'done.txt'), 'merged\n');
      execFileSync('git', ['add', 'done.txt'], { cwd: codexWt, stdio: 'pipe' });
      execFileSync('git', ['commit', '-m', 'done work'], { cwd: codexWt, stdio: 'pipe' });
      execFileSync('git', ['merge', '--ff-only', 'feat/done'], { cwd: repoDir, stdio: 'pipe' });

      // 3. 外部 sibling ../demo-worktrees/wt-sib
      const siblingWt = path.join(sandbox, 'demo-worktrees', 'wt-sib');
      fs.mkdirSync(path.dirname(siblingWt), { recursive: true });
      execFileSync('git', ['worktree', 'add', '-b', 'feat/sib', siblingWt, 'main'], { cwd: repoDir, stdio: 'pipe' });
      fs.writeFileSync(path.join(siblingWt, 'sib.txt'), 'wip\n');

      // 默认 list --json 保持向后兼容，仅列 managed
      const defaultList = JSON.parse(runWt(repoDir, ['list', '--json']).stdout);
      assert.equal(defaultList.length, 1);
      assert.equal(defaultList[0].ticketId, 'T-ACTIVE');

      // list --all --json 包含 main + managed + external:codex + external:sibling
      const allList = JSON.parse(runWt(repoDir, ['list', '--all', '--json']).stdout);
      assert.equal(allList.length, 4);
      const sources = new Set(allList.map((e) => e.source));
      assert.ok(sources.has('main'));
      assert.ok(sources.has('managed'));
      assert.ok(sources.has('external:codex'));
      assert.ok(sources.has('external:sibling'));

      // 故意回拨 activeWt 目录时间 + --ttl-hours 0 测试 TTL 告警
      const oldTime = new Date(Date.now() - 5 * 3600 * 1000);
      fs.utimesSync(siblingWt, oldTime, oldTime);
      const auditRes = runWt(repoDir, ['audit', '--base', 'main', '--ttl-hours', '0', '--json']);
      assert.equal(auditRes.status, 0);
      const report = JSON.parse(auditRes.stdout);
      assert.equal(report.engine, 'baton-worktree-audit');
      assert.equal(report.summary.managed, 1);
      assert.equal(report.summary.external, 2);
      assert.equal(report.zombies.length, 1);
      assert.equal(report.zombies[0].branch, 'feat/done');
      assert.equal(report.zombies[0].clean, true);
      assert.ok(report.ttlAlerts.length >= 1);

      const activeInfo = report.worktrees.find((w) => w.ticketId === 'T-ACTIVE');
      assert.equal(activeInfo.ahead, 1);
      assert.equal(activeInfo.dirtyCount, 1);

      // --strict 应返回非 0 退出码
      const strictRes = runWt(repoDir, ['audit', '--base', 'main', '--strict', '--json']);
      assert.equal(strictRes.status, 1);
      const strictJson = JSON.parse(strictRes.stdout);
      assert.equal(strictJson.ok, false);
    } finally {
      fs.rmSync(sandbox, { recursive: true, force: true });
    }
  });

  it('audit 检测 Scope 越界修改与跨活跃 worktree 热点文件重叠，且不污染工作区 untracked', () => {
    const tmpDir = initRepo('wt-scope-');
    try {
      fs.mkdirSync(path.join(tmpDir, 'units', 'alpha'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'units', 'beta'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, 'units', 'alpha', 'a.js'), 'export const a = 1;\n');
      fs.writeFileSync(path.join(tmpDir, 'units', 'beta', 'b.js'), 'export const b = 1;\n');
      execFileSync('git', ['add', '.'], { cwd: tmpDir, stdio: 'pipe' });
      execFileSync('git', ['commit', '-m', 'add units'], { cwd: tmpDir, stdio: 'pipe' });

      // T-ALPHA 限制只改 units/alpha/**，却越界修改 units/beta/b.js
      assert.equal(runWt(tmpDir, ['allocate', 'T-ALPHA', '--scope', 'units/alpha/**']).status, 0);
      const wtAlpha = path.join(tmpDir, '.worktrees', 'T-ALPHA');
      // 确认无 .worktree-scope.json 污染工作区 status
      const statusBefore = execFileSync('git', ['-C', wtAlpha, 'status', '--porcelain'], { encoding: 'utf8' });
      assert.equal(statusBefore.trim(), '');

      fs.writeFileSync(path.join(wtAlpha, 'units', 'alpha', 'a.js'), 'export const a = 2;\n');
      fs.writeFileSync(path.join(wtAlpha, 'units', 'beta', 'b.js'), 'export const b = 2;\n');

      // T-BETA 绑定 units/beta/** 并同样修改 units/beta/b.js -> 触发热点重叠
      assert.equal(runWt(tmpDir, ['allocate', 'T-BETA']).status, 0);
      assert.equal(runWt(tmpDir, ['scope', 'set', 'T-BETA', '--include', 'units/beta/**']).status, 0);
      const wtBeta = path.join(tmpDir, '.worktrees', 'T-BETA');
      fs.writeFileSync(path.join(wtBeta, 'units', 'beta', 'b.js'), 'export const b = 3;\n');
      execFileSync('git', ['add', 'units/beta/b.js'], { cwd: wtBeta, stdio: 'pipe' });
      execFileSync('git', ['commit', '-m', 'beta update'], { cwd: wtBeta, stdio: 'pipe' });

      const auditRes = runWt(tmpDir, ['audit', '--base', 'main', '--fail-on', 'scope,overlap', '--json']);
      assert.equal(auditRes.status, 1);
      const report = JSON.parse(auditRes.stdout);

      assert.equal(report.scopeViolations.length, 1);
      assert.equal(report.scopeViolations[0].ticketId, 'T-ALPHA');
      assert.equal(report.scopeViolations[0].file, 'units/beta/b.js');

      assert.equal(report.overlaps.length, 1);
      assert.equal(report.overlaps[0].file, 'units/beta/b.js');
      assert.equal(report.overlaps[0].count, 2);

      // scope show & clear 正常工作
      const showJson = JSON.parse(runWt(tmpDir, ['scope', 'show', 'T-ALPHA', '--json']).stdout);
      assert.deepEqual(showJson.scope.include, ['units/alpha/**']);
      assert.equal(runWt(tmpDir, ['scope', 'clear', 'T-ALPHA']).status, 0);
      const afterClear = JSON.parse(runWt(tmpDir, ['scope', 'show', 'T-ALPHA', '--json']).stdout);
      assert.equal(afterClear.scope, null);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('Fail-Closed 守卫：subcommand --help 零副作用退出 0，未知参数与缺值退出 2', () => {
    const tmpDir = initRepo('wt-guard-');
    try {
      const helpOut = execFileSync(process.execPath, [WORKTREE_BIN, 'allocate', '--help'], {
        cwd: tmpDir,
        encoding: 'utf8',
      });
      assert.match(helpOut, /Baton Worktree CLI/);

      execFileSync(process.execPath, [WORKTREE_BIN, 'allocate', 't-keep'], {
        cwd: tmpDir,
        encoding: 'utf8',
      });
      const dryClean = spawnSync(process.execPath, [WORKTREE_BIN, 'clean-all', '--dry-run'], {
        cwd: tmpDir,
        encoding: 'utf8',
      });
      assert.equal(dryClean.status, 2);
      assert.ok(fs.existsSync(path.join(tmpDir, '.worktrees', 't-keep')), '未知选项绝不能触发删除 worktree');

      const badBase = spawnSync(process.execPath, [WORKTREE_BIN, 'list', '--base', '--json'], {
        cwd: tmpDir,
        encoding: 'utf8',
      });
      assert.equal(badBase.status, 2);

      const badScope = spawnSync(process.execPath, [WORKTREE_BIN, 'scope', 'delete', 't-keep'], {
        cwd: tmpDir,
        encoding: 'utf8',
      });
      assert.equal(badScope.status, 2);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
