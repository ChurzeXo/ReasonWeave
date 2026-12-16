import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  buildPinnedEnv,
  findRepoPin,
  getVersionLayout,
  inspectInstalledVersion,
  prependPath,
} from '../bin/toolchain-dispatch.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CURRENT_PKG = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));

function runNpm(args, { cwd, env }) {
  if (process.platform === 'win32') {
    const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    if (fs.existsSync(npmCli)) {
      return execFileSync(process.execPath, [npmCli, ...args], { cwd, env, encoding: 'utf8' });
    }
    return execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'npm.cmd', ...args], {
      cwd,
      env,
      encoding: 'utf8',
    });
  }
  return execFileSync('npm', args, { cwd, env, encoding: 'utf8' });
}

function createFakeReasonWeaveTarball(tmpDir, version, npmEnv) {
  const srcDir = path.join(tmpDir, `fake-rw-${version}`);
  fs.mkdirSync(path.join(srcDir, 'bin'), { recursive: true });
  fs.mkdirSync(path.join(srcDir, 'units', 'handoffs'), { recursive: true });
  fs.mkdirSync(path.join(srcDir, 'units', 'orphan', 'bin'), { recursive: true });

  const fakePkg = {
    name: 'reasonweave',
    version,
    type: 'module',
    bin: {
      reasonweave: 'bin/lab.mjs',
      rw: 'bin/lab.mjs',
      lab: 'bin/lab.mjs',
      baton: 'units/handoffs/handoff.mjs',
      'lab-orphan': 'units/orphan/bin/lab-orphan.mjs',
    },
  };
  fs.writeFileSync(path.join(srcDir, 'package.json'), JSON.stringify(fakePkg, null, 2));

  fs.writeFileSync(
    path.join(srcDir, 'bin', 'lab.mjs'),
    `#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (args[0] === '--version' || args[0] === '-v') {
  console.log('${version}');
} else if (args[0] === 'path' && args[1] === 'orphan') {
  console.log(path.join(root, 'units', 'orphan'));
} else {
  console.log('fake-lab ${version}');
}
`,
    { mode: 0o755 }
  );

  fs.writeFileSync(
    path.join(srcDir, 'units', 'handoffs', 'handoff.mjs'),
    `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === '--version' || args[0] === '-v') {
  console.log('${version}');
} else {
  console.log('fake-baton ${version}');
}
`,
    { mode: 0o755 }
  );

  fs.writeFileSync(
    path.join(srcDir, 'units', 'orphan', 'bin', 'lab-orphan.mjs'),
    `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === '--version' || args[0] === '-v') {
  console.log('${version}');
} else if (args[0] === 'check-diff') {
  console.log('orphan-ok:${version}');
} else {
  console.log('fake-orphan ${version}');
}
`,
    { mode: 0o755 }
  );

  const packOut = runNpm(['pack', '--silent', '--ignore-scripts', '--pack-destination', tmpDir], {
    cwd: srcDir,
    env: npmEnv,
  }).trim();
  const tgzName = packOut.split(/\r?\n/).at(-1).trim();
  return path.join(tmpDir, tgzName);
}

describe('repo-scoped toolchain pin & auto-dispatch (ADR-0039)', () => {
  it('enforces fail-closed mismatch, installs isolated prefix via rw use, and survives global upgrade + pre-commit hooks', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-pin-e2e-'));
    try {
      const rwHome = path.join(tmp, 'rw-home');
      const npmCache = path.join(tmp, 'npm-cache');
      const baseEnv = {
        ...process.env,
        HOME: tmp,
        USERPROFILE: tmp,
        REASONWEAVE_HOME: rwHome,
        npm_config_cache: npmCache,
        npm_config_userconfig: path.join(tmp, '.npmrc'),
      };
      delete baseEnv.REASONWEAVE_DEV_ROOT;
      delete baseEnv.REASONWEAVE_ALLOW_VERSION_MISMATCH;
      delete baseEnv.REASONWEAVE_DISPATCHED_VERSION;

      // 1. Pack an older 2.17.3 tarball
      const tgz2173 = createFakeReasonWeaveTarball(tmp, '2.17.3', baseEnv);

      // 2. Prepare a clean consumer repository pinned to 2.17.3
      const consumerDir = path.join(tmp, 'cowbell-consumer');
      fs.mkdirSync(path.join(consumerDir, '.reasonweave'), { recursive: true });
      fs.mkdirSync(path.join(consumerDir, '.githooks', 'pre-commit.d'), { recursive: true });

      const git = (...args) =>
        execFileSync('git', args, { cwd: consumerDir, env: baseEnv, encoding: 'utf8' });
      git('init', '-q', '-b', 'main');
      git('config', 'user.name', 'Test User');
      git('config', 'user.email', 'test@example.com');
      git('config', 'core.hooksPath', '.githooks');

      fs.writeFileSync(
        path.join(consumerDir, '.reasonweave', 'consumer.json'),
        JSON.stringify({ version: '2.17.3' }, null, 2) + '\n'
      );

      // Install pre-commit dispatcher from template + toolchain check + 30-orphan-guard
      fs.copyFileSync(
        path.join(REPO_ROOT, 'units', 'preflight', 'templates', 'pre-commit'),
        path.join(consumerDir, '.githooks', 'pre-commit')
      );
      fs.chmodSync(path.join(consumerDir, '.githooks', 'pre-commit'), 0o755);

      fs.writeFileSync(
        path.join(consumerDir, '.githooks', 'pre-commit.d', '10-check-toolchain'),
        `#!/usr/bin/env bash
set -euo pipefail
ACTUAL=$(rw --version | tr -d '\\r\\n')
if [ "$ACTUAL" != "2.17.3" ]; then
  echo "TOOLCHAIN_ERROR: expected reasonweave@2.17.3, got $ACTUAL" >&2
  exit 1
fi
`,
        { mode: 0o755 }
      );

      fs.copyFileSync(
        path.join(REPO_ROOT, 'units', 'orphan', 'templates', 'pre-commit.d', '30-orphan-guard'),
        path.join(consumerDir, '.githooks', 'pre-commit.d', '30-orphan-guard')
      );
      fs.chmodSync(path.join(consumerDir, '.githooks', 'pre-commit.d', '30-orphan-guard'), 0o755);

      // Expose current repo (2.18.0+) as simulated "global" bin on PATH (no npm link!)
      const globalBin = path.join(tmp, 'global-bin');
      fs.mkdirSync(globalBin, { recursive: true });
      for (const [name, rel] of Object.entries({
        rw: 'bin/lab.mjs',
        lab: 'bin/lab.mjs',
        baton: 'units/handoffs/handoff.mjs',
        'lab-orphan': 'units/orphan/bin/lab-orphan.mjs',
      })) {
        const target = path.join(REPO_ROOT, rel);
        if (process.platform === 'win32') {
          fs.writeFileSync(path.join(globalBin, `${name}.cmd`), `@"${process.execPath}" "${target}" %*\r\n`);
        } else {
          fs.symlinkSync(target, path.join(globalBin, name));
        }
      }

      const consumerEnv = buildPinnedEnv(baseEnv, globalBin);
      const runGlobal = (binRel, args = [], extraEnv = {}) =>
        spawnSync(process.execPath, [path.join(REPO_ROOT, binRel), ...args], {
          cwd: consumerDir,
          env: { ...consumerEnv, ...extraEnv },
          encoding: 'utf8',
        });

      // 3. Negative test: BEFORE rw use, CLI & pre-commit MUST fail-closed with actionable guidance
      const beforeRw = runGlobal('bin/lab.mjs', ['--version']);
      assert.equal(beforeRw.status, 1, 'rw --version must fail-closed before prefix is installed');
      assert.match(beforeRw.stderr, /TOOLCHAIN_VERSION_MISMATCH/);
      assert.match(beforeRw.stderr, /2\.17\.3/);
      assert.match(beforeRw.stderr, new RegExp(CURRENT_PKG.version.replaceAll('.', '\\.')));
      assert.match(beforeRw.stderr, /rw use/);

      const beforeBaton = runGlobal('units/handoffs/handoff.mjs', ['--version']);
      assert.equal(beforeBaton.status, 1, 'baton --version must fail-closed');
      assert.match(beforeBaton.stderr, /TOOLCHAIN_VERSION_MISMATCH/);

      const beforeOrphan = runGlobal('units/orphan/bin/lab-orphan.mjs', ['--version']);
      assert.equal(beforeOrphan.status, 1, 'lab-orphan --version must fail-closed');
      assert.match(beforeOrphan.stderr, /TOOLCHAIN_VERSION_MISMATCH/);

      // Explicit opt-out allows running current version
      const allowed = runGlobal('bin/lab.mjs', ['--version'], {
        REASONWEAVE_ALLOW_VERSION_MISMATCH: '1',
      });
      assert.equal(allowed.status, 0, allowed.stderr);
      assert.match(allowed.stdout.trim(), new RegExp(CURRENT_PKG.version.replaceAll('.', '\\.')));

      // Pre-commit must also fail-closed before rw use
      fs.writeFileSync(path.join(consumerDir, 'hello.txt'), 'hello\n');
      git('add', 'hello.txt');
      const commitBefore = spawnSync('git', ['commit', '-m', 'chore: initial'], {
        cwd: consumerDir,
        env: consumerEnv,
        encoding: 'utf8',
      });
      assert.notEqual(commitBefore.status, 0, 'git commit must fail-closed when pinned prefix is missing');
      assert.match(commitBefore.stderr + commitBefore.stdout, /TOOLCHAIN_VERSION_MISMATCH/);

      // 4. Positive test: run `rw use --from <tgz2173> --json`
      const useRes = runGlobal('bin/lab.mjs', ['use', '--from', tgz2173, '--json']);
      assert.equal(useRes.status, 0, useRes.stderr);
      const useJson = JSON.parse(useRes.stdout);
      assert.equal(useJson.engine, 'toolchain');
      assert.equal(useJson.targetVersion, '2.17.3');
      assert.equal(useJson.reused, false);
      assert.ok(useJson.prefixDir.startsWith(path.join(rwHome, 'versions', '2.17.3')));

      // Status reports aligned
      const statusRes = runGlobal('bin/lab.mjs', ['use', '--status', '--json']);
      assert.equal(statusRes.status, 0, statusRes.stderr);
      const statusJson = JSON.parse(statusRes.stdout);
      assert.equal(statusJson.aligned, true);
      assert.equal(statusJson.prefixValid, true);
      assert.equal(statusJson.pinnedVersion, '2.17.3');

      // All CLI commands now dispatch to 2.17.3 automatically!
      const afterRw = runGlobal('bin/lab.mjs', ['--version']);
      assert.equal(afterRw.status, 0, afterRw.stderr);
      assert.equal(afterRw.stdout.trim(), '2.17.3');

      const afterBaton = runGlobal('units/handoffs/handoff.mjs', ['--version']);
      assert.equal(afterBaton.status, 0, afterBaton.stderr);
      assert.equal(afterBaton.stdout.trim(), '2.17.3');

      const afterOrphan = runGlobal('units/orphan/bin/lab-orphan.mjs', ['--version']);
      assert.equal(afterOrphan.status, 0, afterOrphan.stderr);
      assert.equal(afterOrphan.stdout.trim(), '2.17.3');

      // Real git commit with pre-commit (10-check-toolchain + 30-orphan-guard) now passes!
      const commitAfter = spawnSync('git', ['commit', '-m', 'chore: initial'], {
        cwd: consumerDir,
        env: consumerEnv,
        encoding: 'utf8',
      });
      assert.equal(commitAfter.status, 0, commitAfter.stdout + commitAfter.stderr);
      assert.match(commitAfter.stdout + commitAfter.stderr, /orphan-ok:2\.17\.3/);

      // 5. Simulate global upgrade (still invoking newer global CLI) -> consumer repo remains pinned to 2.17.3
      fs.writeFileSync(path.join(consumerDir, 'hello.txt'), 'hello v2\n');
      git('add', 'hello.txt');
      const commitAfterUpgrade = spawnSync('git', ['commit', '-m', 'feat: second commit'], {
        cwd: consumerDir,
        env: consumerEnv,
        encoding: 'utf8',
      });
      assert.equal(commitAfterUpgrade.status, 0, commitAfterUpgrade.stdout + commitAfterUpgrade.stderr);

      // 6. Negative test: corrupted prefix must fail-closed again
      const installedPkgJson = path.join(useJson.pkgDir, 'package.json');
      const tampered = JSON.parse(fs.readFileSync(installedPkgJson, 'utf8'));
      tampered.version = '2.99.0';
      fs.writeFileSync(installedPkgJson, JSON.stringify(tampered, null, 2));

      const corruptedRes = runGlobal('bin/lab.mjs', ['--version']);
      assert.equal(corruptedRes.status, 1, 'corrupted prefix must fail-closed');
      assert.match(corruptedRes.stderr, /VERSION_MISMATCH/);
      assert.match(corruptedRes.stderr, /rw use --reinstall/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
    }
  });

  it('rw use <version> declares exact pin, preserves deliveryRequired, and rejects non-exact ranges', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-pin-write-'));
    try {
      const rwHome = path.join(tmp, 'rw-home');
      const npmCache = path.join(tmp, 'npm-cache');
      const env = {
        ...process.env,
        HOME: tmp,
        USERPROFILE: tmp,
        REASONWEAVE_HOME: rwHome,
        npm_config_cache: npmCache,
        npm_config_userconfig: path.join(tmp, '.npmrc'),
      };
      delete env.REASONWEAVE_DEV_ROOT;

      const tgz2173 = createFakeReasonWeaveTarball(tmp, '2.17.3', env);
      const repoDir = path.join(tmp, 'repo');
      fs.mkdirSync(path.join(repoDir, '.reasonweave'), { recursive: true });
      execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repoDir, env });
      fs.writeFileSync(
        path.join(repoDir, '.reasonweave', 'consumer.json'),
        JSON.stringify({ deliveryRequired: true }, null, 2) + '\n'
      );

      // Reject range pin
      const rangeRes = spawnSync(process.execPath, [path.join(REPO_ROOT, 'bin/lab.mjs'), 'use', '^2.17.3'], {
        cwd: repoDir,
        env,
        encoding: 'utf8',
      });
      assert.equal(rangeRes.status, 2);

      // --install-only must not write consumer.json
      const installOnly = spawnSync(
        process.execPath,
        [path.join(REPO_ROOT, 'bin/lab.mjs'), 'use', '2.17.3', '--install-only', '--from', tgz2173, '--json'],
        { cwd: repoDir, env, encoding: 'utf8' }
      );
      assert.equal(installOnly.status, 0, installOnly.stderr);
      const cfgAfterInstallOnly = JSON.parse(
        fs.readFileSync(path.join(repoDir, '.reasonweave', 'consumer.json'), 'utf8')
      );
      assert.equal('version' in cfgAfterInstallOnly, false);

      // Explicit `rw use 2.17.3` writes version while preserving deliveryRequired
      const declareRes = spawnSync(
        process.execPath,
        [path.join(REPO_ROOT, 'bin/lab.mjs'), 'use', '2.17.3', '--from', tgz2173, '--json'],
        { cwd: repoDir, env, encoding: 'utf8' }
      );
      assert.equal(declareRes.status, 0, declareRes.stderr);
      const cfgAfterDeclare = JSON.parse(
        fs.readFileSync(path.join(repoDir, '.reasonweave', 'consumer.json'), 'utf8')
      );
      assert.deepEqual(cfgAfterDeclare, { deliveryRequired: true, version: '2.17.3' });

      // --exec prepends pinned bin to PATH
      const execRes = spawnSync(
        process.execPath,
        [
          path.join(REPO_ROOT, 'bin/lab.mjs'),
          'use',
          '--exec',
          '--',
          process.execPath,
          '-e',
          'console.log(process.env.PATH.split(require("node:path").delimiter)[0])',
        ],
        { cwd: repoDir, env, encoding: 'utf8' }
      );
      assert.equal(execRes.status, 0, execRes.stderr);
      assert.equal(execRes.stdout.trim(), JSON.parse(declareRes.stdout).binDir);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
    }
  });

  it('supports Windows prefix layout, semicolon PATH deduplication, and CRLF + BOM consumer.json (simulated)', () => {
    const winLayout = getVersionLayout('2.17.3', {
      platform: 'win32',
      env: { REASONWEAVE_HOME: 'C:\\Users\\Dev\\.reasonweave' },
    });
    assert.equal(winLayout.binDir, winLayout.prefixDir);
    assert.ok(winLayout.pkgDir.endsWith(path.join('node_modules', 'reasonweave')));
    assert.ok(!winLayout.pkgDir.includes(path.join('lib', 'node_modules')));

    const mergedPath = prependPath(
      'C:\\Users\\Dev\\.reasonweave\\versions\\2.17.3',
      'C:\\Windows\\System32;c:\\users\\dev\\.reasonweave\\versions\\2.17.3\\;C:\\Tools',
      'win32'
    );
    assert.equal(
      mergedPath,
      'C:\\Users\\Dev\\.reasonweave\\versions\\2.17.3;C:\\Windows\\System32;C:\\Tools'
    );

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-pin-crlf-'));
    try {
      fs.mkdirSync(path.join(tmp, '.git'));
      fs.mkdirSync(path.join(tmp, '.reasonweave'));
      fs.writeFileSync(
        path.join(tmp, '.reasonweave', 'consumer.json'),
        '\uFEFF{\r\n  "version": "2.17.3",\r\n  "deliveryRequired": true\r\n}\r\n',
        'utf8'
      );
      const pin = findRepoPin(tmp);
      assert.equal(pin.valid, true);
      assert.equal(pin.version, '2.17.3');

      // Invalid semver range in consumer.json is rejected
      fs.writeFileSync(
        path.join(tmp, '.reasonweave', 'consumer.json'),
        '{\r\n  "version": "^2.17.3"\r\n}\r\n',
        'utf8'
      );
      const badPin = findRepoPin(tmp);
      assert.equal(badPin.valid, false);
      assert.equal(badPin.error, 'INVALID_VERSION');

      // Missing prefix reports NOT_INSTALLED cleanly
      const missing = inspectInstalledVersion('2.17.3', {
        env: { REASONWEAVE_HOME: path.join(tmp, 'empty-home') },
      });
      assert.equal(missing.installed, false);
      assert.equal(missing.valid, false);
      assert.equal(missing.reason, 'NOT_INSTALLED');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
