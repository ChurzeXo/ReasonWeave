import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const LAB_BIN = path.resolve('bin/lab.mjs');
const PKG_VERSION = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')).version;

describe('bin/lab.mjs: list tiers/pointers, path resolution & cross-platform unit routing', () => {
  it('node bin/lab.mjs path preflight resolves from external cwd without global shim', () => {
    const out = execFileSync(process.execPath, [LAB_BIN, 'path', 'preflight'], {
      cwd: os.tmpdir(),
      encoding: 'utf8',
    }).trim();
    assert.ok(out.endsWith(path.join('units', 'preflight')), `Unexpected path: ${out}`);
    assert.ok(fs.existsSync(out));
  });

  it('lab list --json classifies core/optional and detects adopted units in a consumer repo', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-list-consumer-'));
    try {
      // Simulate Tappy-like partial adoption: handoffs + preflight + adr + backlog + orphan + review-gate
      fs.mkdirSync(path.join(tmpDir, '.handoffs'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'scripts'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, 'scripts', 'preflight.sh'), '#!/bin/bash\n');
      fs.writeFileSync(path.join(tmpDir, '.semgrepignore'), 'node_modules/\n');
      fs.mkdirSync(path.join(tmpDir, 'docs', 'backlogs'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'group', 'architecture', 'adr'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, '.githooks', 'pre-commit.d'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, '.githooks', 'pre-commit.d', '30-orphan-guard'), '');

      const res = JSON.parse(execFileSync(
        process.execPath,
        [LAB_BIN, 'list', '--json', '--dir', tmpDir],
        { cwd: os.tmpdir(), encoding: 'utf8' }
      ));

      assert.equal(res.version, PKG_VERSION);
      assert.equal(res.engine, 'lab-list');
      assert.equal(res.summary.total, 11);
      assert.equal(res.summary.adopted, 6);

      const byName = Object.fromEntries(res.units.map(u => [u.name, u]));
      assert.equal(byName.handoffs.adopted, true);
      assert.equal(byName.preflight.adopted, true);
      assert.equal(byName.playbook.adopted, false);
      assert.equal(byName.handoffs.tier, 'core');
      assert.equal(byName.playbook.tier, 'optional');

      // --pointers generates concise Markdown table ONLY for adopted units
      const pointers = execFileSync(
        process.execPath,
        [LAB_BIN, 'list', '--pointers', '--dir', tmpDir],
        { cwd: os.tmpdir(), encoding: 'utf8' }
      );
      assert.match(pointers, /`handoffs`/);
      assert.match(pointers, /`preflight`/);
      assert.match(pointers, /`orphan`/);
      assert.doesNotMatch(pointers, /`playbook`/);
      assert.doesNotMatch(pointers, /`worktree`/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('routes backlog, preflight, adr, and review-gate doctor via cross-platform Node CLIs', () => {
    for (const unit of ['backlog', 'preflight', 'adr']) {
      const ver = execFileSync(process.execPath, [LAB_BIN, unit, '--version'], {
        cwd: os.tmpdir(),
        encoding: 'utf8',
      }).trim();
      assert.ok(ver.includes(PKG_VERSION), `${unit} --version output "${ver}" missing ${PKG_VERSION}`);
    }

    const doc = JSON.parse(execFileSync(process.execPath, [LAB_BIN, 'review-gate', 'doctor', '--json'], {
      cwd: os.tmpdir(),
      encoding: 'utf8',
    }));
    assert.ok(['opengrep', 'fallback-ruff-bandit', 'none'].includes(doc.engine));
  });
});
