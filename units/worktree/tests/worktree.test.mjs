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

      // list --all --json 包含 main + managed + 2× legacy-external（legacyKind 保留 codex/sibling 细节）
      const allList = JSON.parse(runWt(repoDir, ['list', '--all', '--json']).stdout);
      assert.equal(allList.length, 4);
      const sources = new Set(allList.map((e) => e.source));
      assert.ok(sources.has('main'));
      assert.ok(sources.has('managed'));
      assert.ok(sources.has('legacy-external'));
      const legacyKinds = new Set(allList.filter((e) => e.source === 'legacy-external').map((e) => e.legacyKind));
      assert.ok(legacyKinds.has('codex'));
      assert.ok(legacyKinds.has('sibling'));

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

  it('scope check 单树隔离：同仓多 worktree 互不干扰，且支持 --path 指定目标树', () => {
    const tmpDir = initRepo('wt-scope-check-iso-');
    try {
      fs.mkdirSync(path.join(tmpDir, 'units', 'alpha'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'units', 'beta'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, 'units', 'alpha', 'a.js'), 'export const a = 1;\n');
      fs.writeFileSync(path.join(tmpDir, 'units', 'beta', 'b.js'), 'export const b = 1;\n');
      execFileSync('git', ['add', '.'], { cwd: tmpDir, stdio: 'pipe' });
      execFileSync('git', ['commit', '-m', 'add units'], { cwd: tmpDir, stdio: 'pipe' });

      assert.equal(runWt(tmpDir, ['allocate', 'T-ALPHA', '--scope', 'units/alpha/**']).status, 0);
      assert.equal(runWt(tmpDir, ['allocate', 'T-BETA', '--scope', 'units/beta/**']).status, 0);
      const wtAlpha = path.join(tmpDir, '.worktrees', 'T-ALPHA');
      const wtBeta = path.join(tmpDir, '.worktrees', 'T-BETA');

      // T-ALPHA 故意越界修改 units/beta/b.js
      fs.writeFileSync(path.join(wtAlpha, 'units', 'beta', 'b.js'), 'export const b = 999;\n');
      // T-BETA 仅在自己 scope 内修改 units/beta/b.js
      fs.writeFileSync(path.join(wtBeta, 'units', 'beta', 'b.js'), 'export const b = 2;\n');

      // 在 T-BETA 内检查：绝不因 T-ALPHA 的越界而失败
      const betaRes = runWt(wtBeta, ['scope', 'check', '--json']);
      assert.equal(betaRes.status, 0, betaRes.stderr);
      const betaJson = JSON.parse(betaRes.stdout);
      assert.equal(betaJson.ok, true);
      assert.equal(betaJson.engine, 'baton-worktree-scope-check');
      assert.equal(betaJson.mode, 'working-tree');
      assert.deepEqual(betaJson.checkedFiles, ['units/beta/b.js']);
      assert.equal(betaJson.violations.length, 0);

      // 在主仓通过 --path 检查 T-ALPHA：准确拦截越界
      const alphaRes = runWt(tmpDir, ['scope', 'check', '--path', wtAlpha, '--json']);
      assert.equal(alphaRes.status, 1);
      const alphaJson = JSON.parse(alphaRes.stdout);
      assert.equal(alphaJson.ok, false);
      assert.equal(alphaJson.violations.length, 1);
      assert.equal(alphaJson.violations[0].file, 'units/beta/b.js');
      assert.equal(alphaJson.violations[0].reason, 'outside_include');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('scope check --staged 仅校验暂存区变更，支持 include 与 exclude 拦截', () => {
    const tmpDir = initRepo('wt-scope-staged-');
    try {
      fs.mkdirSync(path.join(tmpDir, 'units', 'alpha', 'generated'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'units', 'beta'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, 'units', 'alpha', 'a.js'), 'export const a = 1;\n');
      fs.writeFileSync(path.join(tmpDir, 'units', 'alpha', 'generated', 'g.js'), 'export const g = 1;\n');
      fs.writeFileSync(path.join(tmpDir, 'units', 'beta', 'b.js'), 'export const b = 1;\n');
      execFileSync('git', ['add', '.'], { cwd: tmpDir, stdio: 'pipe' });
      execFileSync('git', ['commit', '-m', 'init files'], { cwd: tmpDir, stdio: 'pipe' });

      assert.equal(
        runWt(tmpDir, ['allocate', 'T-STAGED', '--scope', 'units/alpha/**', '--exclude', 'units/alpha/generated/**']).status,
        0
      );
      const wt = path.join(tmpDir, '.worktrees', 'T-STAGED');

      // 暂存合法文件，同时工作区有未暂存的越界文件 -> --staged 应放行
      fs.writeFileSync(path.join(wt, 'units', 'alpha', 'a.js'), 'export const a = 2;\n');
      fs.writeFileSync(path.join(wt, 'units', 'beta', 'b.js'), 'export const b = 2;\n');
      execFileSync('git', ['add', 'units/alpha/a.js'], { cwd: wt, stdio: 'pipe' });

      const passRes = runWt(wt, ['scope', 'check', '--staged', '--json']);
      assert.equal(passRes.status, 0, passRes.stderr);
      const passJson = JSON.parse(passRes.stdout);
      assert.equal(passJson.ok, true);
      assert.equal(passJson.mode, 'staged');
      assert.deepEqual(passJson.checkedFiles, ['units/alpha/a.js']);

      // 暂存越界文件与 exclude 文件 -> --staged 应阻断返回 1
      fs.writeFileSync(path.join(wt, 'units', 'alpha', 'generated', 'g.js'), 'export const g = 2;\n');
      execFileSync('git', ['add', 'units/beta/b.js', 'units/alpha/generated/g.js'], { cwd: wt, stdio: 'pipe' });

      const failRes = runWt(wt, ['scope', 'check', '--staged', '--json']);
      assert.equal(failRes.status, 1);
      const failJson = JSON.parse(failRes.stdout);
      assert.equal(failJson.ok, false);
      assert.equal(failJson.violations.length, 2);
      const byFile = Object.fromEntries(failJson.violations.map((v) => [v.file, v.reason]));
      assert.equal(byFile['units/beta/b.js'], 'outside_include');
      assert.equal(byFile['units/alpha/generated/g.js'], 'excluded');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('scope check --files 拦截越界路径（含相对路径、逗号列表与尚未创建的绝对路径）', () => {
    const tmpDir = initRepo('wt-scope-files-');
    try {
      assert.equal(runWt(tmpDir, ['allocate', 'T-FILES', '--scope', 'units/alpha/**']).status, 0);
      const wt = path.join(tmpDir, '.worktrees', 'T-FILES');

      // 合法相对路径与尚未创建的新文件绝对路径 -> 放行
      const newAllowedAbs = path.join(wt, 'units', 'alpha', 'new-subdir', 'fresh.js');
      const okRes = runWt(wt, ['scope', 'check', '--files', `units/alpha/index.js,${newAllowedAbs}`, '--json']);
      assert.equal(okRes.status, 0, okRes.stderr);
      const okJson = JSON.parse(okRes.stdout);
      assert.equal(okJson.ok, true);
      assert.equal(okJson.mode, 'files');
      assert.deepEqual(okJson.checkedFiles, ['units/alpha/index.js', 'units/alpha/new-subdir/fresh.js']);

      // 越界文件 -> 拦截返回 1
      const badRes = runWt(wt, ['scope', 'check', '--files', 'units/alpha/index.js,units/beta/secret.js', '--json']);
      assert.equal(badRes.status, 1);
      const badJson = JSON.parse(badRes.stdout);
      assert.equal(badJson.ok, false);
      assert.equal(badJson.violations.length, 1);
      assert.equal(badJson.violations[0].file, 'units/beta/secret.js');
      assert.equal(badJson.violations[0].reason, 'outside_include');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('scope check --file 保留路径逗号，并校验 owner 与 writer session', () => {
    const tmpDir = initRepo('wt-scope-owner-');
    try {
      assert.equal(runWt(tmpDir, [
        'allocate', 'T-OWNER', '--scope', 'src/**', '--owner', 'arch', '--session-id', 'writer-a',
      ]).status, 0);
      const wt = path.join(tmpDir, '.worktrees', 'T-OWNER');

      const commaPath = runWt(wt, ['scope', 'check', '--file', 'src/a,b.js', '--owner', 'arch', '--session-id', 'writer-a', '--json']);
      assert.equal(commaPath.status, 0, commaPath.stderr);
      assert.deepEqual(JSON.parse(commaPath.stdout).checkedFiles, ['src/a,b.js']);

      const wrongOwner = runWt(wt, ['scope', 'check', '--file', 'src/ok.js', '--owner', 'impl', '--session-id', 'writer-a', '--json']);
      assert.equal(wrongOwner.status, 1);
      assert.ok(JSON.parse(wrongOwner.stdout).violations.some((v) => v.reason === 'owner_mismatch'));

      const wrongSession = runWt(wt, ['scope', 'check', '--file', 'src/ok.js', '--owner', 'arch', '--session-id', 'writer-b', '--json']);
      assert.equal(wrongSession.status, 1);
      assert.ok(JSON.parse(wrongSession.stdout).violations.some((v) => v.reason === 'owner_mismatch'));

      const missingSession = runWt(wt, ['scope', 'check', '--file', 'src/ok.js', '--owner', 'arch', '--json']);
      assert.equal(missingSession.status, 1);
      assert.ok(JSON.parse(missingSession.stdout).violations.some((v) => v.reason === 'owner_mismatch'));

      // 显式 set 可将唯一写入权交给下一 lane/session，同时保留原 include 范围。
      const transfer = runWt(tmpDir, ['scope', 'set', '--path', wt, '--owner', 'impl', '--session-id', 'writer-b', '--json']);
      assert.equal(transfer.status, 0, transfer.stderr);
      assert.deepEqual(JSON.parse(transfer.stdout).scope.include, ['src/**']);
      const newWriter = runWt(wt, ['scope', 'check', '--file', 'src/ok.js', '--owner', 'impl', '--session-id', 'writer-b', '--json']);
      assert.equal(newWriter.status, 0, newWriter.stderr);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('owner 解析为空但 writerSession 精确匹配时放行，session 不匹配仍 owner_mismatch（fail-closed 不削弱）', () => {
    const tmpDir = initRepo('wt-scope-session-fallback-');
    try {
      assert.equal(runWt(tmpDir, [
        'allocate', 'T-SFALLBACK', '--scope', 'src/**', '--owner', 'arch', '--session-id', 'writer-a',
      ]).status, 0);
      const wt = path.join(tmpDir, '.worktrees', 'T-SFALLBACK');

      // owner 缺省（等价于会话 lane 解析失败落空），但 session 精确匹配 writerSession → 放行，不误判为 owner_mismatch。
      const sessionMatch = runWt(wt, ['scope', 'check', '--file', 'src/ok.js', '--session-id', 'writer-a', '--json']);
      assert.equal(sessionMatch.status, 0, sessionMatch.stderr);
      assert.ok(!JSON.parse(sessionMatch.stdout).violations.some((v) => v.reason === 'owner_mismatch'));

      // session 不匹配 → 仍 owner_mismatch（fail-closed 不因兜底被削弱）。
      const sessionMismatch = runWt(wt, ['scope', 'check', '--file', 'src/ok.js', '--session-id', 'writer-b', '--json']);
      assert.equal(sessionMismatch.status, 1, sessionMismatch.stderr);
      assert.ok(JSON.parse(sessionMismatch.stdout).violations.some((v) => v.reason === 'owner_mismatch'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('resolves owner lane from session lock file when HANDOFF_LANE/--owner missing (pre-commit/adapter compat)', () => {
    const tmpDir = initRepo('wt-scope-session-resolve-');
    try {
      assert.equal(runWt(tmpDir, [
        'allocate', 'T-SESSION-LANE', '--scope', 'src/**', '--owner', 'dev', '--session-id', 'sess-1',
      ]).status, 0);
      const wt = path.join(tmpDir, '.worktrees', 'T-SESSION-LANE');
      fs.mkdirSync(path.join(wt, '.handoffs', '.sessions'), { recursive: true });
      fs.writeFileSync(path.join(wt, '.handoffs', '.sessions', 'sess-1.json'), JSON.stringify({ lane: 'dev' }));

      // Simulates git pre-commit / mcp-write-adapter: no --owner, no HANDOFF_LANE, but session env points to locked lane.
      const ok = runWt(wt, ['scope', 'check', '--staged', '--require-scope', '--json'], {
        HANDOFF_LANE: '',
        BATON_SESSION_ID: 'sess-1',
      });
      assert.equal(ok.status, 0, ok.stderr || ok.stdout);
      assert.equal(JSON.parse(ok.stdout).ok, true);

      // Explicit wrong owner still fails closed.
      const wrongOwner = runWt(wt, ['scope', 'check', '--file', 'src/ok.js', '--owner', 'ops', '--json'], {
        HANDOFF_LANE: '',
        BATON_SESSION_ID: 'sess-1',
      });
      assert.equal(wrongOwner.status, 1, wrongOwner.stderr);
      assert.ok(JSON.parse(wrongOwner.stdout).violations.some((v) => v.reason === 'owner_mismatch'));

      // Wrong HANDOFF_LANE still fails closed.
      const wrongLane = runWt(wt, ['scope', 'check', '--file', 'src/ok.js', '--json'], {
        HANDOFF_LANE: 'ops',
        BATON_SESSION_ID: 'sess-1',
      });
      assert.equal(wrongLane.status, 1, wrongLane.stderr);
      assert.ok(JSON.parse(wrongLane.stdout).violations.some((v) => v.reason === 'owner_mismatch'));

      // Wrong session id still fails closed.
      const wrongSession = runWt(wt, ['scope', 'check', '--file', 'src/ok.js', '--json'], {
        HANDOFF_LANE: '',
        BATON_SESSION_ID: 'sess-other',
      });
      assert.equal(wrongSession.status, 1, wrongSession.stderr);
      assert.ok(JSON.parse(wrongSession.stdout).violations.some((v) => v.reason === 'owner_mismatch'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('scope check --protect-main 放行白名单文档、阻断源码，且不阻断特性分支', () => {
    const tmpDir = initRepo('wt-protect-main-');
    try {
      // main 分支：白名单文档放行
      const allowDoc = runWt(tmpDir, [
        'scope', 'check',
        '--files', 'docs/guide.md,README.md',
        '--protect-main',
        '--allow-main', 'docs/**,*.md',
        '--json',
      ]);
      assert.equal(allowDoc.status, 0, allowDoc.stderr);
      const allowJson = JSON.parse(allowDoc.stdout);
      assert.equal(allowJson.ok, true);
      assert.equal(allowJson.worktree.branch, 'main');
      assert.equal(allowJson.worktree.isMainBranch, true);
      assert.equal(allowJson.protectMain.blocked, false);

      // main 分支：源码修改被阻断
      const blockSrc = runWt(tmpDir, [
        'scope', 'check',
        '--files', 'docs/guide.md,src/app.js',
        '--protect-main',
        '--allow-main', 'docs/**,*.md',
        '--json',
      ]);
      assert.equal(blockSrc.status, 1);
      const blockJson = JSON.parse(blockSrc.stdout);
      assert.equal(blockJson.ok, false);
      assert.equal(blockJson.protectMain.blocked, true);
      assert.equal(blockJson.violations.length, 1);
      assert.equal(blockJson.violations[0].file, 'src/app.js');
      assert.equal(blockJson.violations[0].reason, 'protected_main');

      // 特性分支 worktree：--protect-main 不阻断源码
      assert.equal(runWt(tmpDir, ['allocate', 'T-FEAT']).status, 0);
      const wt = path.join(tmpDir, '.worktrees', 'T-FEAT');
      const featRes = runWt(wt, [
        'scope', 'check',
        '--files', 'src/app.js',
        '--protect-main',
        '--allow-main', 'docs/**,*.md',
        '--json',
      ]);
      assert.equal(featRes.status, 0, featRes.stderr);
      assert.equal(JSON.parse(featRes.stdout).ok, true);

      // 无 scope 特性分支：默认放行，加 --require-scope 时阻断返回 1
      const reqScopeRes = runWt(wt, ['scope', 'check', '--files', 'src/app.js', '--require-scope', '--json']);
      assert.equal(reqScopeRes.status, 1);
      const reqScopeJson = JSON.parse(reqScopeRes.stdout);
      assert.equal(reqScopeJson.ok, false);
      assert.equal(reqScopeJson.violations[0].reason, 'missing_scope');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

it('A02/A09/E03/E08 refuses takeover, ignored data loss and unknown directories', () => {
  const root = initRepo('rw 安全 ');
  try {
    const wt = (...args) => runWt(root, args);
    const tree = path.join(root, '.worktrees', 'demo');
    assert.equal(wt('allocate', 'demo', '--owner', 'alice', '--scope', 'src/**').status, 0);
    const takeover = wt('allocate', 'demo', '--owner', 'bob');
    const file = path.join(tree, 'secret');
    fs.writeFileSync(path.join(root,'.git','info','exclude'), 'secret\n', {flag:'a'});
    fs.writeFileSync(file, 'keep');
    const ignored = wt('prune','demo','--force');
    const other = path.join(root,'.worktrees','unknown');
    fs.mkdirSync(other);
    fs.writeFileSync(path.join(other,'data'), 'keep');
    const unknown = wt('prune','unknown','--force');
    assert.deepEqual([takeover.status, ignored.status, unknown.status, fs.existsSync(file), fs.existsSync(other)], [1,1,1,true,true]);
    assert.match(takeover.stderr,/OWNER/);
    assert.match(ignored.stderr,/DATA/);
    assert.match(unknown.stderr,/IDENTITY/);
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
});

it('A01 A03 A04 A12 B01 B04 policy checkout from bare remote, no cache aliases', async () => {
  const root = initRepo('rw policy ');
  try {
    const git = (...args) => execFileSync('git',args,{cwd:root,stdio:'pipe'});
    const file = path.join(root,'.reasonweave','delivery.json');
    fs.mkdirSync(path.dirname(file));
    fs.mkdirSync(path.join(root,'node_modules'));
    fs.writeFileSync(file,JSON.stringify({version:1,base:'main',repository:'acme/app',checks:['test'],gates:[],maxActive:3}));
    fs.writeFileSync(path.join(root,'.gitignore'),'.worktrees/\n');
    git('init','--bare','remote.git');
    git('remote','add','origin',path.join(root,'remote.git'));
    git('push','origin','main');
    const args = ['allocate','demo','--owner','alice','--scope','src/**','--base','origin/main','--json'];
    const denied = runWt(root,args);
    assert.equal(denied.status,1);
    assert.match(denied.stderr,/REMOTE/);
    git('remote','set-url','origin','https://github.com/acme/app.git');
    const {execFile} = await import('node:child_process');
    const race = () => new Promise(resolve => execFile(process.execPath,[WORKTREE_BIN,...args],{cwd:root},
      (err,out,stderr)=>resolve(err ? stderr : JSON.parse(out).status)));
    const results = await Promise.all([race(),race()]);
    assert.equal(results.filter(x=>x==='allocated').length,1,JSON.stringify(results));
    assert.equal(JSON.parse(runWt(root,args).stdout).status,'existing');
    assert.equal(fs.existsSync(path.join(root,'.worktrees','demo','node_modules')),false);
    const clash = runWt(root,args.map(a=>a==='demo'?'other':a));
    assert.equal(clash.status,1);
    assert.match(clash.stderr,/COLLISION/);
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
});

it('A10 lease operations preserve identity, enforce pause and refuse takeover', () => {
  const root = initRepo();
  try {
    const run = (...args) => runWt(root,args);
    const allocate = ['allocate','lease','--scope','src/**','--owner','impl','--ttl-hours','1'];
    assert.equal(run(...allocate).status,0);
    const op = (action,owner='impl')=>run('scope',action,'lease','--owner',owner,'--json');
    assert.equal(op('pause','other').status,1);
    assert.equal(op('pause').status,0);
    assert.equal(run(...allocate).status,1);
    const blocked = run('scope','check','lease','--files','src/test','--json');
    assert.match(blocked.stdout,/lease_paused/);
    assert.equal(blocked.status,1);
    assert.equal(op('renew').status,1);
    assert.equal(op('resume').status,0);
    const renewed = JSON.parse(op('renew').stdout).scope;
    assert.deepEqual(renewed.include,['src/**']);
    assert.equal(renewed.owner,'impl');
    assert.equal(run(...allocate).status,0);
  } finally {fs.rmSync(root,{recursive:true,force:true});}
});

it('scope transfer 移交写者锁：baseSha 非空放行、授权校验防抢占（ADR-0040）', () => {
  const root = initRepo('wt-transfer-');
  try {
    const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
    const file = path.join(root, '.reasonweave', 'delivery.json');
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, JSON.stringify({ version: 1, base: 'main', repository: 'acme/app', checks: ['test'], gates: [], maxActive: 3 }));
    fs.writeFileSync(path.join(root, '.gitignore'), '.worktrees/\n');
    git('init', '--bare', 'remote.git');
    git('remote', 'add', 'origin', path.join(root, 'remote.git'));
    git('push', 'origin', 'main');
    git('remote', 'set-url', 'origin', 'https://github.com/acme/app.git');

    const allocate = runWt(root, ['allocate', 'demo', '--owner', 'alice', '--scope', 'src/**', '--base', 'origin/main', '--session-id', 'writer-a', '--json']);
    assert.equal(allocate.status, 0, allocate.stderr);
    assert.ok(JSON.parse(allocate.stdout).scope.baseSha, 'allocate 应锁定 baseSha（交付基线）');

    // 无授权（非持锁者、无 --force）→ 拒绝
    const noAuth = runWt(root, ['scope', 'transfer', 'demo', '--owner', 'bob', '--session-id', 'writer-b', '--json'], { HANDOFF_LANE: 'mallory', BATON_SESSION_ID: 'writer-x' });
    assert.equal(noAuth.status, 1);
    assert.match(noAuth.stderr, /TRANSFER_NOT_AUTHORIZED/);

    // 持锁者自证（HANDOFF_LANE 匹配 owner）→ 放行，baseSha/include 保留
    const selfAuth = runWt(root, ['scope', 'transfer', 'demo', '--owner', 'bob', '--session-id', 'writer-b', '--json'], { HANDOFF_LANE: 'alice', BATON_SESSION_ID: 'writer-a' });
    assert.equal(selfAuth.status, 0, selfAuth.stderr);
    const selfScope = JSON.parse(selfAuth.stdout).scope;
    assert.equal(selfScope.owner, 'bob');
    assert.equal(selfScope.writerSession, 'writer-b');
    assert.ok(selfScope.baseSha, 'transfer 应保留 baseSha（交付基线不可动）');
    assert.deepEqual(selfScope.include, ['src/**']);

    // 协调方授权（--force）→ 免持锁自证
    const coordAuth = runWt(root, ['scope', 'transfer', 'demo', '--owner', 'carol', '--session-id', 'writer-c', '--force', '--json'], { HANDOFF_LANE: 'intruder', BATON_SESSION_ID: 'writer-x' });
    assert.equal(coordAuth.status, 0, coordAuth.stderr);
    const coordScope = JSON.parse(coordAuth.stdout).scope;
    assert.equal(coordScope.owner, 'carol');
    assert.equal(coordScope.writerSession, 'writer-c');
    assert.ok(coordScope.baseSha, '--force 移交后 baseSha 仍保留');

    // 无 Scope 声明 → 拒绝
    const noScope = runWt(root, ['scope', 'transfer', 'ghost', '--owner', 'bob', '--force', '--json']);
    assert.equal(noScope.status, 1);
    assert.match(noScope.stderr, /TRANSFER_NO_SCOPE/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it('create enforces 三段式 branch whitelist, hard-blocks main/master and lands in .worktrees/<slug>', () => {
  const root = initRepo('wt-create-');
  try {
    fs.writeFileSync(path.join(root, '.gitignore'), '/.worktrees/\n');
    execFileSync('git', ['add', '.gitignore'], { cwd: root, stdio: 'pipe' });
    execFileSync('git', ['commit', '-m', 'gitignore'], { cwd: root, stdio: 'pipe' });

    const ok = runWt(root, ['create', 'feat/demo/smoke', '--json']);
    assert.equal(ok.status, 0, ok.stderr);
    const created = JSON.parse(ok.stdout);
    assert.equal(created.branch, 'feat/demo/smoke');
    assert.equal(created.slug, 'feat-demo-smoke');
    assert.ok(fs.existsSync(path.join(root, '.worktrees', 'feat-demo-smoke')));

    for (const bad of ['main', 'master', 'bad/foo/bar', 'feat/onlytwo', 'Feat/Demo/Smoke']) {
      const res = runWt(root, ['create', bad]);
      assert.equal(res.status, 1, `${bad} should be blocked`);
      assert.match(res.stderr, /Blocked/);
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

it('verify-zero-write passes read-only commands and flags any write to the target worktree', () => {
  const root = initRepo('wt-zw-');
  try {
    fs.writeFileSync(path.join(root, '.gitignore'), '/.worktrees/\n');
    execFileSync('git', ['add', '.gitignore'], { cwd: root, stdio: 'pipe' });
    execFileSync('git', ['commit', '-m', 'gitignore'], { cwd: root, stdio: 'pipe' });
    assert.equal(runWt(root, ['create', 'feat/zw/probe']).status, 0);
    const wt = path.join(root, '.worktrees', 'feat-zw-probe');

    const pass = runWt(root, ['verify-zero-write', wt, '--', 'git', 'status', '--short']);
    assert.equal(pass.status, 0, pass.stderr);
    assert.match(pass.stdout, /ZERO_WRITE_PASS/);

    const violation = runWt(root, ['verify-zero-write', wt, '--', 'touch', 'forbidden.txt']);
    assert.equal(violation.status, 1);
    assert.match(violation.stderr, /ZERO_WRITE_VIOLATION/);
    assert.ok(fs.existsSync(path.join(wt, 'forbidden.txt')));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
