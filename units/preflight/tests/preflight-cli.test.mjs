import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const PREFLIGHT_CLI = path.resolve('units/preflight/preflight-cli.mjs');
const TEMPLATES_DIR = path.resolve('units/preflight/templates');
const PKG_VERSION = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')).version;

describe('units/preflight: preflight-cli.mjs template drift inspector', () => {
  it('supports --version, -v, --help, -h', () => {
    for (const flag of ['--version', '-v']) {
      const out = execFileSync(process.execPath, [PREFLIGHT_CLI, flag], {
        cwd: os.tmpdir(),
        encoding: 'utf8',
      }).trim();
      assert.ok(out.includes(PKG_VERSION), `Expected ${PKG_VERSION} in ${out}`);
    }
    const help = execFileSync(process.execPath, [PREFLIGHT_CLI, '--help'], {
      cwd: os.tmpdir(),
      encoding: 'utf8',
    });
    assert.match(help, /lab preflight inspect/);
    assert.match(help, /lab preflight update/);
  });

  it('classifies synced (including CRLF), drifted, customized, and missing templates accurately', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'preflight-inspect-'));
    try {
      // 1. synced (with Windows CRLF line endings -> must STILL be synced!)
      const wrapSrc = fs.readFileSync(path.join(TEMPLATES_DIR, 'wrap-up.md'), 'utf8').replace(/\n/g, '\r\n');
      fs.mkdirSync(path.join(tmpDir, 'docs', 'templates'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, 'docs', 'templates', 'wrap-up.md'), wrapSrc);

      // 2. drifted (modified old comment without customization markers)
      const checkSrc = fs.readFileSync(path.join(TEMPLATES_DIR, 'check.sh'), 'utf8')
        .replace('reasonweave/units/preflight', '~/Documents/lab/preflight/');
      fs.mkdirSync(path.join(tmpDir, 'scripts'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, 'scripts', 'check-wrapup.sh'), checkSrc);

      // 3. customized (preflight.sh with overridden DOC_BUDGETS)
      const pfSrc = fs.readFileSync(path.join(TEMPLATES_DIR, 'preflight.sh'), 'utf8')
        .replace('DOC_BUDGETS="${DOC_BUDGETS:-AGENTS.md:150}"', 'DOC_BUDGETS="${DOC_BUDGETS:-AGENTS.md:200}"');
      fs.writeFileSync(path.join(tmpDir, 'scripts', 'preflight.sh'), pfSrc);

      // 4. .githooks/pre-commit & 20-preflight left missing intentionally
      const report = JSON.parse(execFileSync(
        process.execPath,
        [PREFLIGHT_CLI, 'inspect', '--dir', tmpDir, '--json'],
        { encoding: 'utf8' }
      ));

      assert.equal(report.version, PKG_VERSION);
      assert.equal(report.engine, 'preflight-inspector');
      assert.equal(report.summary.synced, 1);
      assert.equal(report.summary.drifted, 1);
      assert.equal(report.summary.customized, 1);
      assert.equal(report.summary.missing, 2);

      const byTarget = Object.fromEntries(report.templates.map(t => [t.target, t]));
      assert.equal(byTarget['docs/templates/wrap-up.md'].status, 'synced');
      assert.equal(byTarget['scripts/check-wrapup.sh'].status, 'drifted');
      assert.equal(byTarget['scripts/preflight.sh'].status, 'customized');
      assert.ok(byTarget['scripts/preflight.sh'].customization_reasons.includes('var:DOC_BUDGETS'));
      assert.equal(byTarget['.githooks/pre-commit'].status, 'missing');
      assert.equal(byTarget['.githooks/pre-commit.d/20-preflight'].status, 'missing');

      // update --dry-run must NOT modify disk and must mark customized as preserve-custom
      const dryPlan = JSON.parse(execFileSync(
        process.execPath,
        [PREFLIGHT_CLI, 'update', '--dry-run', '--dir', tmpDir, '--json'],
        { encoding: 'utf8' }
      ));
      assert.equal(dryPlan.dry_run, true);
      const planByTarget = Object.fromEntries(dryPlan.plan.map(p => [p.target, p]));
      assert.equal(planByTarget['scripts/preflight.sh'].action, 'preserve-custom');
      assert.equal(planByTarget['scripts/check-wrapup.sh'].action, 'update');
      assert.equal(planByTarget['.githooks/pre-commit'].action, 'create');
      assert.equal(fs.existsSync(path.join(tmpDir, '.githooks', 'pre-commit')), false);
      assert.match(fs.readFileSync(path.join(tmpDir, 'scripts', 'preflight.sh'), 'utf8'), /AGENTS\.md:200/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
