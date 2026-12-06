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

  it('兼容 ADR-NNN-*.md 命名与 3 列 INDEX.md（Markdown 链接/ADR-NNN/NNN），跨 worktree 与分支正确防撞与占号', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adr-tappy-compat-'));
    try {
      execFileSync('git', ['init', '-b', 'main'], { cwd: tmpDir, stdio: 'pipe' });
      execFileSync('git', ['config', 'user.name', 'Test'], { cwd: tmpDir, stdio: 'pipe' });
      execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: tmpDir, stdio: 'pipe' });

      const adrDir = path.join(tmpDir, 'group', 'architecture', 'adr');
      fs.mkdirSync(adrDir, { recursive: true });
      fs.writeFileSync(path.join(adrDir, 'ADR-001-bootstrap.md'), '# ADR-001: Bootstrap\n');
      fs.writeFileSync(path.join(adrDir, 'ADR-113-douyin-cli.md'), '# ADR-113: Douyin\n');
      fs.writeFileSync(path.join(adrDir, 'ADR-114-laya-gate.md'), '# ADR-114: Laya\n');
      fs.writeFileSync(path.join(adrDir, 'ADR-INFRA-FREEZE-2026-09-28.md'), '# Infra Freeze\n');
      fs.writeFileSync(
        path.join(adrDir, 'INDEX.md'),
        [
          '# ADR INDEX',
          '',
          '| ID | 标题 | 状态 |',
          '|---|---|---|',
          '| [ADR-001](./ADR-001-bootstrap.md) | Bootstrap | 🔒 Frozen (2026-09-28) |',
          '| ADR-113 | Douyin CLI | Proposed (2026-12-05) |',
          '| 114 | Laya Gate | Proposed (2026-12-06) |',
          '',
        ].join('\n')
      );
      execFileSync('git', ['add', '.'], { cwd: tmpDir, stdio: 'pipe' });
      execFileSync('git', ['commit', '-m', 'init 3-col adr index'], { cwd: tmpDir, stdio: 'pipe' });

      // 1. main 干净状态：必须检查出 3 个编号（0001, 0113, 0114），忽略 ADR-INFRA-FREEZE
      const okMain = runAdr(tmpDir, ['check', '--dir', tmpDir, '--json']);
      assert.equal(okMain.status, 0, okMain.stdout + okMain.stderr);
      const okJson = JSON.parse(okMain.stdout);
      assert.equal(okJson.ok, true);
      assert.equal(okJson.checkedIds, 3);

      // 2. worktree 创建 ADR-115-runtime.md，并在另一个分支创建撞号的 ADR-113-conflict.md
      const wtDir = path.join(tmpDir, '.worktrees', 'wt-115');
      execFileSync('git', ['worktree', 'add', '-b', 'feat/115', wtDir, 'main'], { cwd: tmpDir, stdio: 'pipe' });
      fs.writeFileSync(path.join(wtDir, 'group', 'architecture', 'adr', 'ADR-115-runtime.md'), '# ADR-115: Runtime\n');
      fs.writeFileSync(
        path.join(wtDir, 'group', 'architecture', 'adr', 'INDEX.md'),
        [
          '# ADR INDEX',
          '',
          '| ID | 标题 | 状态 |',
          '|---|---|---|',
          '| [ADR-001](./ADR-001-bootstrap.md) | Bootstrap | 🔒 Frozen (2026-09-28) |',
          '| [ADR-113](./ADR-113-douyin-cli.md) | Douyin CLI | Proposed (2026-12-05) |',
          '| [ADR-114](./ADR-114-laya-gate.md) | Laya Gate | Proposed (2026-12-06) |',
          '| [ADR-115](./ADR-115-runtime.md) | Runtime | Proposed (2026-12-06) |',
          '',
        ].join('\n')
      );

      // 在分支 feat/113-b 提交撞号的 ADR-113-conflict.md 与 3 列 INDEX.md 条目 116
      execFileSync('git', ['checkout', '-b', 'feat/113-b'], { cwd: tmpDir, stdio: 'pipe' });
      fs.rmSync(path.join(adrDir, 'ADR-113-douyin-cli.md'));
      fs.writeFileSync(path.join(adrDir, 'ADR-113-conflict.md'), '# ADR-113: Conflict\n');
      fs.writeFileSync(
        path.join(adrDir, 'INDEX.md'),
        [
          '# ADR INDEX',
          '',
          '| ID | 标题 | 状态 |',
          '|---|---|---|',
          '| [ADR-001](./ADR-001-bootstrap.md) | Bootstrap | 🔒 Frozen (2026-09-28) |',
          '| [ADR-113](./ADR-113-conflict.md) | Conflict | Proposed |',
          '| 116 | Reserved In Index | Proposed |',
          '',
        ].join('\n')
      );
      execFileSync('git', ['add', '.'], { cwd: tmpDir, stdio: 'pipe' });
      execFileSync('git', ['commit', '-m', 'conflict 113 and index 116'], { cwd: tmpDir, stdio: 'pipe' });

      // 切回 main 检查：应只报 0113 跨分支撞号，不误报 0001/0114 同源条目
      execFileSync('git', ['checkout', 'main'], { cwd: tmpDir, stdio: 'pipe' });
      const collideRes = runAdr(tmpDir, ['check', '--dir', tmpDir, '--json']);
      assert.equal(collideRes.status, 1, collideRes.stdout);
      const collideJson = JSON.parse(collideRes.stdout);
      assert.equal(collideJson.ok, false);
      assert.equal(collideJson.checkedIds, 3);
      assert.ok(collideJson.collisions.some((c) => c.type === 'cross_branch_collision' && c.id === '0113'));
      assert.ok(!collideJson.collisions.some((c) => c.id === '0001'), '同源 ADR-001 不应误报撞号');

      // 3. reserve 应跨 worktree/分支/3列INDEX 避开 115 与 116，分配 0117
      // 且沿用目标仓库的 ADR-NNN-*.md + 3 列 [ADR-NNN](./...) 风格（含 --create 正文标题）
      fs.mkdirSync(path.join(adrDir, 'templates'), { recursive: true });
      fs.writeFileSync(
        path.join(adrDir, 'templates', 'adr-template.md'),
        '# ADR-XXX: <标题>\n\n- **状态（Status）**：Proposed\n- **冻结日期**：YYYY-MM-DD\n'
      );
      const resv = runAdr(tmpDir, ['reserve', 'Next Compatible ADR', '--create', '--dir', tmpDir, '--json']);
      assert.equal(resv.status, 0, resv.stderr);
      const resvJson = JSON.parse(resv.stdout);
      assert.equal(resvJson.id, '0117');
      assert.equal(resvJson.suggestedFile, 'ADR-117-next-compatible-adr.md');
      assert.equal(resvJson.suggestedPath, 'group/architecture/adr/ADR-117-next-compatible-adr.md');
      assert.match(
        resvJson.indexRow,
        /^\|\s*\[ADR-117\]\(\.\/ADR-117-next-compatible-adr\.md\)\s*\|\s*Next Compatible ADR\s*\|\s*Proposed \(\d{4}-\d{2}-\d{2}\)\s*\|$/
      );
      assert.ok(fs.existsSync(resvJson.createdPath), '--create 应生成 ADR-117-... 草案文件');
      const createdBody = fs.readFileSync(resvJson.createdPath, 'utf8');
      assert.match(createdBody, /^# ADR-117: Next Compatible ADR/m);
      fs.rmSync(resvJson.createdPath);

      // 4. 缺参/未知参数/help/--dry-run Fail-Closed 守卫：绝不误占号
      const emptyTitleRes = runAdr(tmpDir, ['reserve', '--dir', tmpDir, '--json']);
      assert.equal(emptyTitleRes.status, 2);
      assert.equal(JSON.parse(emptyTitleRes.stdout).error, 'MISSING_TITLE');

      const helpReserveRes = runAdr(tmpDir, ['reserve', '--help']);
      assert.equal(helpReserveRes.status, 0);
      assert.match(helpReserveRes.stdout, /adr-init/);

      const badReserveFlag = runAdr(tmpDir, ['reserve', 'Valid Title', '--bogus', '--dir', tmpDir]);
      assert.equal(badReserveFlag.status, 2);

      const badTtl = runAdr(tmpDir, ['reserve', 'Valid Title', '--ttl-hours', 'abc', '--dir', tmpDir]);
      assert.equal(badTtl.status, 2);

      const badTier = runAdr(tmpDir, ['reserve', 'Valid Title', '--tier', 'bogus', '--dir', tmpDir]);
      assert.equal(badTier.status, 2);

      const beforeDry = JSON.parse(runAdr(tmpDir, ['reservations', '--dir', tmpDir, '--json']).stdout).reservations.length;
      const dryRes = runAdr(tmpDir, ['reserve', 'Dry Run Preview', '--dry-run', '--create', '--dir', tmpDir, '--json']);
      assert.equal(dryRes.status, 0, dryRes.stderr);
      const dryJson = JSON.parse(dryRes.stdout);
      assert.equal(dryJson.dryRun, true);
      assert.equal(dryJson.id, '0118');
      assert.equal(dryJson.createdPath, null);
      const afterDry = JSON.parse(runAdr(tmpDir, ['reservations', '--dir', tmpDir, '--json']).stdout).reservations.length;
      assert.equal(afterDry, beforeDry, '--dry-run 不应写入占号账本');

      const missingRelease = runAdr(tmpDir, ['reservations', '--release', '--dir', tmpDir]);
      assert.equal(missingRelease.status, 2);

      // 5. 3 列 INDEX.md 断链检查 & NNN 与 ADR-NNN 同号混用去重检查
      fs.writeFileSync(
        path.join(adrDir, 'INDEX.md'),
        [
          '# ADR INDEX',
          '',
          '| ID | 标题 | 状态 |',
          '|---|---|---|',
          '| [ADR-001](./ADR-001-bootstrap.md) | Bootstrap | 🔒 Frozen |',
          '| [ADR-099](./ADR-099-missing.md) | Missing | Proposed |',
          '',
        ].join('\n')
      );
      fs.writeFileSync(path.join(adrDir, '0001-dup.md'), '# ADR-0001: Dup\n');
      const dupAndMissing = JSON.parse(runAdr(tmpDir, ['check', '--dir', tmpDir, '--json']).stdout);
      assert.ok(dupAndMissing.collisions.some((c) => c.type === 'duplicate_local_id' && c.id === '0001'));
      assert.ok(dupAndMissing.collisions.some((c) => c.type === 'missing_index_target' && c.id === '0099'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
