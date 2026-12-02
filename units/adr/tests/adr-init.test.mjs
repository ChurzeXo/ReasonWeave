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
});
