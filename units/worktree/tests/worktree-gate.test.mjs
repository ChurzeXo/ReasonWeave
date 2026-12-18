import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';

const WORKTREE_BIN = path.resolve('units/worktree/worktree.mjs');

function initRepo(prefix = 'wt-gate-') {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  execFileSync('git', ['init', '-b', 'main'], { cwd: tmpDir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: tmpDir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: tmpDir, stdio: 'pipe' });
  fs.writeFileSync(path.join(tmpDir, 'init.txt'), 'base\n');
  execFileSync('git', ['add', 'init.txt'], { cwd: tmpDir, stdio: 'pipe' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: tmpDir, stdio: 'pipe' });
  return tmpDir;
}

function runWt(cwd, args, env = {}) {
  const res = spawnSync(process.execPath, [WORKTREE_BIN, ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...env },
  });
  return {
    status: res.status ?? 1,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
  };
}

describe('units/worktree: 主工作树落位守卫与仓外树登记巡检', () => {
  it('scope check 在主工作树停在特性分支且有并发托管树时阻断，给出 MAIN_WORKTREE_NON_MAIN_BRANCH', () => {
    const root = initRepo('wt-main-block-');
    try {
      assert.equal(runWt(root, ['create', 'feat/parallel/task', '--owner', 'impl', '--session-id', 'writer-1']).status, 0);
      execFileSync('git', ['switch', '-c', 'fix/security/remove-email-auth'], { cwd: root, stdio: 'pipe' });

      const blocked = runWt(root, ['scope', 'check', '--files', 'notes.md', '--json']);
      assert.equal(blocked.status, 1, blocked.stderr);
      const report = JSON.parse(blocked.stdout);
      assert.equal(report.ok, false);
      assert.ok(report.violations.some((v) => v.reason === 'main_worktree_branch'));
      assert.equal(report.mainWorktreeGuard.policy, 'block');
      assert.ok(report.mainWorktreeGuard.activeManagedWorktrees >= 1);
      assert.ok(report.findings.some((f) => f.code === 'MAIN_WORKTREE_NON_MAIN_BRANCH' && f.level === 'block'));

      const allowed = runWt(root, ['scope', 'check', '--files', 'notes.md', '--main-worktree-policy', 'allow', '--json']);
      assert.equal(allowed.status, 0, allowed.stderr);
      const allowReport = JSON.parse(allowed.stdout);
      assert.equal(allowReport.mainWorktreeGuard.policy, 'allow');
      assert.ok(!allowReport.violations.some((v) => v.reason === 'main_worktree_branch'));

      const invalid = runWt(root, ['scope', 'check', '--files', 'notes.md', '--main-worktree-policy', 'oops', '--json']);
      assert.equal(invalid.status, 2);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('scope check 在单树场景主工作树停在特性分支只告警不阻断', () => {
    const root = initRepo('wt-main-warn-');
    try {
      execFileSync('git', ['switch', '-c', 'feat/solo'], { cwd: root, stdio: 'pipe' });
      const res = runWt(root, ['scope', 'check', '--files', 'notes.md', '--json']);
      assert.equal(res.status, 0, res.stderr);
      const report = JSON.parse(res.stdout);
      assert.equal(report.ok, true);
      assert.equal(report.mainWorktreeGuard.policy, 'warn');
      assert.ok(report.warnings.some((w) => w.code === 'MAIN_WORKTREE_NON_MAIN_BRANCH'));
      assert.ok(report.warnings.some((w) => w.code === 'UNREGISTERED_FEATURE_BRANCH'));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('guard 子命令：主树+并发树阻断、托管树放行、文本输出含违规码', () => {
    const root = initRepo('wt-guard-cmd-');
    try {
      const help = runWt(root, ['guard', '--help']);
      assert.equal(help.status, 0, help.stderr);
      assert.match(help.stdout, /main-worktree-policy/);

      const onMain = runWt(root, ['guard', '--json']);
      assert.equal(onMain.status, 0, onMain.stderr);
      const mainReport = JSON.parse(onMain.stdout);
      assert.equal(mainReport.engine, 'baton-worktree-guard');
      assert.equal(mainReport.worktree.isMainWorktree, true);
      assert.equal(mainReport.ok, true);

      assert.equal(runWt(root, ['create', 'feat/guard/task', '--owner', 'impl', '--session-id', 'writer-2']).status, 0);
      const managed = path.join(root, '.worktrees', 'feat-guard-task');
      const fromManaged = runWt(managed, ['guard', '--json']);
      assert.equal(fromManaged.status, 0, fromManaged.stderr);
      assert.equal(JSON.parse(fromManaged.stdout).worktree.isMainWorktree, false);

      execFileSync('git', ['switch', '-c', 'feat/accidental-main'], { cwd: root, stdio: 'pipe' });
      const blocked = runWt(root, ['guard', '--json']);
      assert.equal(blocked.status, 1);
      assert.equal(JSON.parse(blocked.stdout).violations[0].code, 'MAIN_WORKTREE_NON_MAIN_BRANCH');

      const text = runWt(root, ['guard']);
      assert.equal(text.status, 1);
      assert.match(text.stderr, /MAIN_WORKTREE_NON_MAIN_BRANCH/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('Git 钩子环境（GIT_DIR/GIT_WORK_TREE 已设置）不把托管树误判为主工作树', () => {
    const root = initRepo('wt-hook-env-');
    try {
      assert.equal(runWt(root, ['create', 'feat/hook/task', '--owner', 'impl', '--session-id', 'writer-hook']).status, 0);
      const managed = path.join(root, '.worktrees', 'feat-hook-task');
      const absGitDir = (cwd) => execFileSync('git', ['-C', cwd, 'rev-parse', '--path-format=absolute', '--git-dir'], { encoding: 'utf8' }).trim();

      const fromManagedHook = runWt(managed, ['guard', '--json'], {
        GIT_DIR: absGitDir(managed),
        GIT_WORK_TREE: managed,
      });
      assert.equal(fromManagedHook.status, 0, fromManagedHook.stderr);
      const managedReport = JSON.parse(fromManagedHook.stdout);
      assert.equal(managedReport.worktree.isMainWorktree, false);
      assert.equal(managedReport.ok, true);

      execFileSync('git', ['switch', '-c', 'feat/accidental-hook'], { cwd: root, stdio: 'pipe' });
      const fromMainHook = runWt(root, ['guard', '--json'], {
        GIT_DIR: absGitDir(root),
        GIT_WORK_TREE: root,
      });
      assert.equal(fromMainHook.status, 1);
      const mainReport = JSON.parse(fromMainHook.stdout);
      assert.equal(mainReport.worktree.isMainWorktree, true);
      assert.equal(mainReport.violations[0].code, 'MAIN_WORKTREE_NON_MAIN_BRANCH');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('仓库级钩子模板已接线：可执行、语法正确且调用守卫 CLI', () => {
    const base = path.resolve('units/worktree/hooks/examples/git');
    for (const name of ['pre-commit', 'post-checkout']) {
      const file = path.join(base, name);
      assert.ok(fs.existsSync(file), `${name} template should exist`);
      assert.ok(fs.statSync(file).mode & 0o111, `${name} should be executable`);
      assert.equal(spawnSync('bash', ['-n', file]).status, 0, `${name} shell syntax`);
    }
    const pre = fs.readFileSync(path.join(base, 'pre-commit'), 'utf8');
    assert.match(pre, /scope check --staged/);
    const post = fs.readFileSync(path.join(base, 'post-checkout'), 'utf8');
    assert.match(post, /guard --json/);
    assert.ok(post.includes('"${3:-0}"'), 'post-checkout should only run on branch checkout');
    assert.ok(fs.existsSync(path.join(base, 'README.md')), 'install doc should ship with templates');
  });

  it('audit --strict 将仓外无 scope 树标为 unregistered 并阻断，非 strict 只告警，显式 --fail-on 不改变语义', () => {
    const root = initRepo('wt-unregistered-');
    try {
      const sibling = path.join(path.dirname(root), `${path.basename(root)}-worktrees`, 'external');
      fs.mkdirSync(path.dirname(sibling), { recursive: true });
      execFileSync('git', ['worktree', 'add', '-b', 'feat/external', sibling, 'main'], { cwd: root, stdio: 'pipe' });

      const warn = runWt(root, ['audit', '--json']);
      assert.equal(warn.status, 0, warn.stderr);
      const warnReport = JSON.parse(warn.stdout);
      assert.equal(warnReport.unregisteredWorktrees.length, 1);
      assert.equal(warnReport.unregisteredWorktrees[0].source, 'legacy-external');

      const strict = runWt(root, ['audit', '--strict', '--json']);
      assert.equal(strict.status, 1);
      const strictReport = JSON.parse(strict.stdout);
      assert.ok(strictReport.triggeredFailures.some((t) => t.startsWith('unregistered:')));

      const failOnOther = runWt(root, ['audit', '--fail-on', 'overlap', '--json']);
      assert.equal(failOnOther.status, 0, failOnOther.stderr);
      assert.equal(JSON.parse(failOnOther.stdout).unregisteredWorktrees.length, 1);

      assert.equal(runWt(root, ['scope', 'set', '--path', sibling, '--include', 'src/**', '--json']).status, 0);
      const after = runWt(root, ['audit', '--json']);
      assert.equal(JSON.parse(after.stdout).unregisteredWorktrees.length, 0);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
