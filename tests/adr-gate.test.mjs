import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GATE = path.join(REPO_ROOT, '.githooks', 'pre-commit.d', '12-adr-check');
const ADR_CLI = path.join(REPO_ROOT, 'units', 'adr', 'scripts', 'adr-init.mjs');

function git(cwd, args) {
  return execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' });
}

function setupRepo(prefix = 'adr-gate-test-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  git(dir, ['init', '-b', 'main']);
  git(dir, ['config', 'user.name', 'GateTest']);
  git(dir, ['config', 'user.email', 'gate@test.local']);
  // 建最小 ADR 目录：一份基线 ADR-0001 + 空白 INDEX（4 列宽格式）
  const adrDir = path.join(dir, 'group', 'architecture', 'adr');
  fs.mkdirSync(adrDir, { recursive: true });
  fs.writeFileSync(path.join(adrDir, '0001-bootstrap.md'), '# ADR-0001: Bootstrap\n');
  fs.writeFileSync(
    path.join(adrDir, 'INDEX.md'),
    ['# ADR INDEX', '', '| ADR | 标题 | 状态 | 日期 | 范围/Unit | 文件 |',
     '|-----|------|------|------|-----------|------|',
     '| 0001 | Bootstrap | Accepted | 2026-12-18 | global | `0001-bootstrap.md` |', ''].join('\n')
  );
  git(dir, ['add', '.']);
  git(dir, ['commit', '-m', 'init adr']);
  return { dir, adrDir };
}

function runGate(cwd) {
  const res = spawnSync('bash', [GATE], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ADR_INIT_BIN: ADR_CLI },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return { status: res.status ?? 1, out: (res.stdout || '') + (res.stderr || '') };
}

describe('pre-commit 12-adr-check 门禁', () => {
  it('无 ADR 暂存变更时放行（空检查，历史撞号不误伤无关提交）', () => {
    const { dir } = setupRepo();
    try {
      fs.writeFileSync(path.join(dir, 'README.md'), 'hello\n');
      git(dir, ['add', 'README.md']);
      const r = runGate(dir);
      assert.equal(r.status, 0, r.out);
      assert.match(r.out, /检查 0 个编号/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('暂存唯一 ADR 编号时放行', () => {
    const { dir, adrDir } = setupRepo();
    try {
      fs.writeFileSync(path.join(adrDir, '0002-decision.md'), '# ADR-0002: Decision\n');
      git(dir, ['add', '.']);
      const r = runGate(dir);
      assert.equal(r.status, 0, r.out);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('暂存编号与另一未合入分支同号不同文件 → Exit 1 阻断', () => {
    const { dir, adrDir } = setupRepo();
    try {
      // 分支 feat/other 提交 0002-other.md
      git(dir, ['checkout', '-b', 'feat/other']);
      fs.writeFileSync(path.join(adrDir, '0002-other.md'), '# ADR-0002: Other\n');
      git(dir, ['add', '.']);
      git(dir, ['commit', '-m', 'adr 0002 on feat/other']);
      // 回 main 暂存同号不同名的 0002-main.md
      git(dir, ['checkout', 'main']);
      fs.writeFileSync(path.join(adrDir, '0002-main.md'), '# ADR-0002: Main\n');
      git(dir, ['add', '.']);

      const r = runGate(dir);
      assert.equal(r.status, 1, `应阻断撞号，实际输出: ${r.out}`);
      assert.match(r.out, /撞号|collision|0002/i, r.out);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('工具缺失时 fail-open 放行（不阻断开发）', () => {
    const { dir } = setupRepo();
    try {
      // 指向不存在的 CLI，验证降级放行
      const res = spawnSync('bash', [GATE], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, ADR_INIT_BIN: path.join(os.tmpdir(), 'no-such-adr-cli.mjs') },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      assert.equal(res.status ?? 1, 0, res.stdout + res.stderr);
      assert.match(res.stdout, /跳过 ADR 撞号门禁/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('CI workflow 接线', () => {
  it('workspace.yml 含 fetch 全分支 + adr check --include-remotes', () => {
    const wf = fs.readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'workspace.yml'), 'utf8');
    assert.match(wf, /fetch-depth:\s*0/);
    assert.match(wf, /git fetch origin '\+refs\/heads\/\*:refs\/remotes\/origin\/\*'/);
    assert.match(wf, /adr check --include-remotes/);
  });
});
