import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ADR_INIT_MJS = path.resolve('units/adr/scripts/adr-init.mjs');
const PKG_VERSION = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')).version;

describe('units/adr: adr-init.mjs cross-platform CLI', () => {
  it('supports --version, -v, --help, -h and external cwd execution', () => {
    for (const flag of ['--version', '-v']) {
      const out = execFileSync(process.execPath, [ADR_INIT_MJS, flag], {
        cwd: os.tmpdir(),
        encoding: 'utf8',
      }).trim();
      assert.ok(out.includes(PKG_VERSION), `Expected ${PKG_VERSION} in ${out}`);
    }

    for (const flag of ['--help', '-h']) {
      const out = execFileSync(process.execPath, [ADR_INIT_MJS, flag], {
        cwd: os.tmpdir(),
        encoding: 'utf8',
      });
      assert.match(out, /adr-init/);
      assert.ok(out.includes(PKG_VERSION));
    }

    // Bare invocation (0 args) must show help without creating ./adr in cwd
    const emptyTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'adr-empty-guard-'));
    try {
      const bareOut = execFileSync(process.execPath, [ADR_INIT_MJS], {
        cwd: emptyTmp,
        encoding: 'utf8',
      });
      assert.match(bareOut, /adr-init/);
      assert.deepEqual(fs.readdirSync(emptyTmp), []);

      const badFlag = spawnSync(process.execPath, [ADR_INIT_MJS, '--bogus'], {
        cwd: emptyTmp,
        encoding: 'utf8',
      });
      assert.equal(badFlag.status, 2);
      assert.deepEqual(fs.readdirSync(emptyTmp), []);
    } finally {
      fs.rmSync(emptyTmp, { recursive: true, force: true });
    }
  });

  it('initializes light, standard, and frozen tiers cleanly', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'adr-init-test-'));
    try {
      for (const tier of ['light', 'standard', 'frozen']) {
        const repoDir = path.join(tmpRoot, `repo-${tier}`);
        fs.mkdirSync(repoDir, { recursive: true });

        execFileSync(process.execPath, [ADR_INIT_MJS, repoDir, tier, `Demo${tier}`], {
          cwd: os.tmpdir(),
          encoding: 'utf8',
        });

        const indexPath = path.join(repoDir, 'adr', 'INDEX.md');
        const bootPath = path.join(repoDir, 'adr', `0001-Demo${tier}-bootstrap.md`);
        const tplCopyPath = path.join(repoDir, 'adr', 'templates', 'adr-template.md');

        assert.ok(fs.existsSync(indexPath));
        assert.ok(fs.existsSync(bootPath));
        assert.ok(fs.existsSync(tplCopyPath));

        const indexContent = fs.readFileSync(indexPath, 'utf8');
        assert.match(indexContent, new RegExp(`Adopted: adr-template v1\\.0 \\(tier: ${tier}\\)`));
        assert.ok(!indexContent.includes('~/Documents/lab'));

        const bootContent = fs.readFileSync(bootPath, 'utf8');
        assert.match(bootContent, new RegExp(`^# ADR-0001: Demo${tier} bootstrap 决策`, 'm'));
      }
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('exits with code 2 on unknown tier', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adr-bad-tier-'));
    try {
      const res = spawnSync(process.execPath, [ADR_INIT_MJS, tmpDir, 'bogus'], {
        encoding: 'utf8',
      });
      assert.equal(res.status, 2);
      assert.match(res.stderr, /未知档位/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('matches relevant Frozen ADRs by explicit paths or git diff and extracts H-1..H-n invariants', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adr-match-test-'));
    try {
      execFileSync('git', ['init'], { cwd: tmpDir, stdio: 'pipe' });
      execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: tmpDir, stdio: 'pipe' });
      execFileSync('git', ['config', 'user.name', 'Test'], { cwd: tmpDir, stdio: 'pipe' });

      const adrDir = path.join(tmpDir, 'docs', 'adr');
      fs.mkdirSync(adrDir, { recursive: true });
      fs.writeFileSync(path.join(adrDir, 'INDEX.md'), [
        '# ADR INDEX',
        '',
        '| ADR | 标题 | 状态 | 日期 | 范围/Unit | 文件 |',
        '|---|---|---|---|---|---|',
        '| 0001 | Preflight 门禁契约 | 🔒 Frozen | 2026-11-01 | preflight | `0001-preflight.md` |',
        '| 0002 | 草案决策 | Proposed | 2026-11-02 | preflight | `0002-draft.md` |',
        '| 0003 | 支付网关 | Accepted | 2026-11-03 | billing | `0003-billing.md` |',
      ].join('\n'));

      fs.writeFileSync(path.join(adrDir, '0001-preflight.md'), [
        '# ADR-0001: Preflight 门禁契约',
        '- **状态（Status）**：🔒 Frozen',
        '',
        '## 5. Consequences / Invariants（冻结后不可变量）',
        '1. **H-1**: 必须保留 preflight.conf 覆盖优先级',
        '2. **H-2**: 禁止静默吞掉退出码',
      ].join('\n'));

      fs.writeFileSync(path.join(adrDir, '0002-draft.md'), [
        '# ADR-0002: 草案决策',
        '- **状态（Status）**：Proposed',
      ].join('\n'));

      fs.writeFileSync(path.join(adrDir, '0003-billing.md'), [
        '# ADR-0003: 支付网关',
        '- **状态（Status）**：Accepted',
        '## 5. Consequences / Invariants',
        '1. 幂等键不可复用',
      ].join('\n'));

      // Commit a file and modify it so git diff --name-only picks it up
      fs.mkdirSync(path.join(tmpDir, 'units', 'preflight'), { recursive: true });
      const pfFile = path.join(tmpDir, 'units', 'preflight', 'preflight-cli.mjs');
      fs.writeFileSync(pfFile, '// v1\n');
      execFileSync('git', ['add', '.'], { cwd: tmpDir, stdio: 'pipe' });
      execFileSync('git', ['commit', '-m', 'init'], { cwd: tmpDir, stdio: 'pipe' });
      fs.writeFileSync(pfFile, '// v2\n');

      // 1. Default git diff --name-only match (Frozen only)
      const diffRes = JSON.parse(execFileSync(
        process.execPath,
        [ADR_INIT_MJS, 'match', '--dir', tmpDir, '--json'],
        { encoding: 'utf8' }
      ));
      assert.equal(diffRes.matched.length, 1);
      assert.equal(diffRes.matched[0].id, '0001');
      assert.ok(diffRes.matched[0].invariants.some(i => i.startsWith('H-1:')));
      assert.ok(diffRes.matched[0].invariants.some(i => i.startsWith('H-2:')));

      // 2. Explicit path with --include-accepted
      const accRes = JSON.parse(execFileSync(
        process.execPath,
        [ADR_INIT_MJS, 'match', 'src/billing/invoice.ts', '--dir', tmpDir, '--include-accepted', '--json'],
        { encoding: 'utf8' }
      ));
      assert.equal(accRes.matched.length, 1);
      assert.equal(accRes.matched[0].id, '0003');
      assert.ok(accRes.matched[0].invariants.some(i => i.includes('幂等键不可复用')));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('matches ADR-NNN-*.md with 3-column Markdown link INDEX.md', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adr-match-tappy-'));
    try {
      const adrDir = path.join(tmpDir, 'group', 'architecture', 'adr');
      fs.mkdirSync(adrDir, { recursive: true });
      fs.writeFileSync(path.join(adrDir, 'INDEX.md'), [
        '# ADR INDEX',
        '',
        '| ID | 标题 | 状态 |',
        '|---|---|---|',
        '| [ADR-016](./ADR-016-main-module-split.md) | main.py 模块拆分 | 🔒 Frozen (2026-10-16) |',
        '| [ADR-018](./ADR-018-draft-only.md) | 草案条目 | Proposed (2026-10-22) |',
      ].join('\n'));

      fs.writeFileSync(path.join(adrDir, 'ADR-016-main-module-split.md'), [
        '# ADR-016: main.py 模块拆分',
        '- **状态（Status）**：🔒 Frozen（2026-10-16）',
        '- **关联证据**：`mcp-server/main.py`',
        '',
        '## Invariants',
        '- **H-1**: 禁止 `from main import` 循环依赖',
      ].join('\n'));

      fs.writeFileSync(path.join(adrDir, 'ADR-018-draft-only.md'), [
        '# ADR-018: 草案条目',
        '- **状态（Status）**：Proposed（2026-10-22）',
        '涉及 `mcp-server/main.py`',
      ].join('\n'));

      const res = JSON.parse(execFileSync(
        process.execPath,
        [ADR_INIT_MJS, 'match', 'mcp-server/main.py', '--dir', tmpDir, '--json'],
        { encoding: 'utf8' }
      ));
      assert.equal(res.matched.length, 1);
      assert.equal(res.matched[0].id, '0016');
      assert.equal(res.matched[0].file, 'group/architecture/adr/ADR-016-main-module-split.md');
      assert.ok(res.matched[0].invariants.some(i => i.startsWith('H-1:')));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
