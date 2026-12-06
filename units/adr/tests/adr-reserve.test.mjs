import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const ADR_INIT_MJS = path.resolve('units/adr/scripts/adr-init.mjs');

function setupAdrGitRepo(prefix = 'adr-reserve-test-') {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  execFileSync('git', ['init', '-b', 'main'], { cwd: tmpDir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: tmpDir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: tmpDir, stdio: 'pipe' });

  execFileSync(process.execPath, [ADR_INIT_MJS, tmpDir, 'standard', 'Demo'], { encoding: 'utf8' });
  execFileSync('git', ['add', '.'], { cwd: tmpDir, stdio: 'pipe' });
  execFileSync('git', ['commit', '-m', 'init adr'], { cwd: tmpDir, stdio: 'pipe' });
  return tmpDir;
}

function runAdr(cwd, args) {
  const res = spawnSync(process.execPath, [ADR_INIT_MJS, ...args], {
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

describe('units/adr: 并发占号 (reserve) 与跨分支/跨工作树撞号预检 (check)', () => {
  it('跳过 adr-init 空白占位行并支持跨 worktree 并发原子占号（含 --create 与 reservations）', async () => {
    const tmpDir = setupAdrGitRepo('adr-res-concurrent-');
    try {
      // 确认 adr-init 生成了 | 0002 | | | | | | 占位行，但 reserve 仍应从 0002 起步
      const r1 = runAdr(tmpDir, ['reserve', 'First Decision', '--scope', 'core', '--create', '--json']);
      assert.equal(r1.status, 0, r1.stderr);
      const j1 = JSON.parse(r1.stdout);
      assert.equal(j1.id, '0002');
      assert.ok(fs.existsSync(j1.createdPath), '--create 应生成草案文件');
      const draftBody = fs.readFileSync(j1.createdPath, 'utf8');
      assert.match(draftBody, /^# ADR-0002: First Decision/m);

      // 建一个 worktree 并从两个工作区并发调用 reserve，原子锁必须保证不撞号
      const wtDir = path.join(tmpDir, '.worktrees', 'wt-b');
      execFileSync('git', ['worktree', 'add', '-b', 'feat/b', wtDir, 'main'], { cwd: tmpDir, stdio: 'pipe' });

      const [pA, pB] = await Promise.all([
        execFileAsync(process.execPath, [ADR_INIT_MJS, 'reserve', 'Parallel Alpha', '--dir', tmpDir, '--json']),
        execFileAsync(process.execPath, [ADR_INIT_MJS, 'reserve', 'Parallel Beta', '--dir', wtDir, '--json']),
      ]);

      const jA = JSON.parse(pA.stdout);
      const jB = JSON.parse(pB.stdout);
      const ids = [jA.id, jB.id].sort();
      assert.deepEqual(ids, ['0003', '0004'], `并发占号必须严格递增不撞号，实际=${ids.join(',')}`);

      // reservations list & release
      const listRes = JSON.parse(runAdr(tmpDir, ['reservations', '--dir', tmpDir, '--json']).stdout);
      assert.equal(listRes.reservations.length, 3);

      const relRes = JSON.parse(runAdr(tmpDir, ['reservations', '--release', '0003', '--dir', tmpDir, '--json']).stdout);
      assert.equal(relRes.removed, 1);
      assert.equal(relRes.reservations.length, 2);

      // --prune 清理已落盘的 0002 占号
      const pruneRes = JSON.parse(runAdr(tmpDir, ['reservations', '--prune', '--dir', tmpDir, '--json']).stdout);
      assert.equal(pruneRes.removed, 1);
      assert.equal(pruneRes.reservations.length, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('reserve 扫描未合入分支中的 ADR 与 INDEX.md，自动避开已占编号', () => {
    const tmpDir = setupAdrGitRepo('adr-branch-scan-');
    try {
      // 在分支 feat/other 提交 0005-remote-branch.md，不合入 main
      execFileSync('git', ['checkout', '-b', 'feat/other'], { cwd: tmpDir, stdio: 'pipe' });
      fs.writeFileSync(path.join(tmpDir, 'adr', '0005-remote-branch.md'), '# ADR-0005: Other\n');
      execFileSync('git', ['add', '.'], { cwd: tmpDir, stdio: 'pipe' });
      execFileSync('git', ['commit', '-m', 'add adr 0005 on feat/other'], { cwd: tmpDir, stdio: 'pipe' });

      // 切回 main 调用 reserve，必须看到 feat/other 上的 0005 并分配 0006
      execFileSync('git', ['checkout', 'main'], { cwd: tmpDir, stdio: 'pipe' });
      const res = runAdr(tmpDir, ['reserve', 'Main Next Decision', '--dir', tmpDir, '--json']);
      assert.equal(res.status, 0, res.stderr);
      const parsed = JSON.parse(res.stdout);
      assert.equal(parsed.id, '0006');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('check 检出跨分支撞号、跨 worktree 未提交撞号与 INDEX 断链，并放行同源共有 ADR', () => {
    const tmpDir = setupAdrGitRepo('adr-check-');
    try {
      // 初始仅有共同祖先 0001 -> check 应通过
      const okInit = runAdr(tmpDir, ['check', '--dir', tmpDir, '--json']);
      assert.equal(okInit.status, 0, okInit.stderr);
      assert.equal(JSON.parse(okInit.stdout).ok, true);

      // 1. 分支 feat/x 提交 0002-x.md
      execFileSync('git', ['checkout', '-b', 'feat/x'], { cwd: tmpDir, stdio: 'pipe' });
      fs.writeFileSync(path.join(tmpDir, 'adr', '0002-x.md'), '# ADR-0002: X\n');
      execFileSync('git', ['add', '.'], { cwd: tmpDir, stdio: 'pipe' });
      execFileSync('git', ['commit', '-m', 'adr 0002 x'], { cwd: tmpDir, stdio: 'pipe' });

      // 切回 main 创建同编号不同文件的 0002-y.md -> 必须被 check 拦截 (Exit 1)
      execFileSync('git', ['checkout', 'main'], { cwd: tmpDir, stdio: 'pipe' });
      fs.writeFileSync(path.join(tmpDir, 'adr', '0002-y.md'), '# ADR-0002: Y\n');
      const branchCollide = runAdr(tmpDir, ['check', '--dir', tmpDir, '--json']);
      assert.equal(branchCollide.status, 1);
      const bcJson = JSON.parse(branchCollide.stdout);
      assert.equal(bcJson.ok, false);
      assert.ok(bcJson.collisions.some((c) => c.type === 'cross_branch_collision' && c.id === '0002'));

      // 删掉撞号文件 0002-y.md，改在另一个 worktree 创建未提交的 0003-wt1.md 与主仓 0003-wt2.md
      fs.rmSync(path.join(tmpDir, 'adr', '0002-y.md'));
      const wtDir = path.join(tmpDir, '.worktrees', 'wt-c');
      execFileSync('git', ['worktree', 'add', '-b', 'feat/wt-c', wtDir, 'main'], { cwd: tmpDir, stdio: 'pipe' });
      fs.writeFileSync(path.join(wtDir, 'adr', '0003-wt1.md'), '# ADR-0003: WT1\n');
      fs.writeFileSync(path.join(tmpDir, 'adr', '0003-wt2.md'), '# ADR-0003: WT2\n');

      const wtCollide = runAdr(tmpDir, ['check', '--dir', tmpDir, '--json']);
      assert.equal(wtCollide.status, 1);
      const wcJson = JSON.parse(wtCollide.stdout);
      assert.ok(wcJson.collisions.some((c) => c.type === 'cross_worktree_collision' && c.id === '0003'));

      // --staged 仅检查暂存区涉及的 ADR ID
      fs.rmSync(path.join(tmpDir, 'adr', '0003-wt2.md'));
      fs.writeFileSync(path.join(tmpDir, 'adr', '0004-clean.md'), '# ADR-0004: Clean\n');
      execFileSync('git', ['add', 'adr/0004-clean.md'], { cwd: tmpDir, stdio: 'pipe' });
      const stagedOk = runAdr(tmpDir, ['check', '--staged', '--dir', tmpDir, '--json']);
      assert.equal(stagedOk.status, 0, stagedOk.stdout);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
