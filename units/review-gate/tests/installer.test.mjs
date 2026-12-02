import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { doctorReviewGate, installOpenGrep } from '../opengrep-installer.mjs';

const CLEAN_RUNNER = path.resolve('units/review-gate/clean-runner.mjs');

describe('Review-Gate Cross-Platform Installer & Doctor', () => {
  it('installOpenGrep --dry-run resolves assets for macOS, Linux, and Windows', async () => {
    const cases = [
      { platform: 'darwin', arch: 'arm64', expectedAsset: 'opengrep_osx_arm64', binName: 'opengrep' },
      { platform: 'darwin', arch: 'x64', expectedAsset: 'opengrep_osx_x86', binName: 'opengrep' },
      { platform: 'linux', arch: 'x64', expectedAsset: 'opengrep_manylinux_x86', binName: 'opengrep' },
      { platform: 'win32', arch: 'x64', expectedAsset: 'opengrep_windows_x86.exe', binName: 'opengrep.exe' },
    ];

    for (const c of cases) {
      const plan = await installOpenGrep({
        platform: c.platform,
        arch: c.arch,
        dryRun: true,
        env: { HOME: '/tmp/home', USERPROFILE: 'C:\\Users\\dev', LOCALAPPDATA: 'C:\\Users\\dev\\AppData\\Local' },
      });
      assert.equal(plan.dry_run, true);
      assert.equal(plan.installed, false);
      assert.equal(plan.asset, c.expectedAsset);
      assert.equal(plan.version, 'v1.30.2');
      assert.ok(plan.target_path.endsWith(c.binName), `target_path ${plan.target_path} should end with ${c.binName}`);
    }
  });

  it('installOpenGrep offline installs cleanly with matching SHA-256 and blocks mismatch (fail-closed)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rg-offline-'));
    try {
      const offlineDir = path.join(tmpDir, 'cache');
      const installDir = path.join(tmpDir, 'bin');
      fs.mkdirSync(offlineDir, { recursive: true });

      const asset = 'opengrep_windows_x86.exe';
      const payload = Buffer.from('mock-opengrep-binary-v1.30.2');
      const expectedSha = crypto.createHash('sha256').update(payload).digest('hex');
      fs.writeFileSync(path.join(offlineDir, asset), payload);

      // 1. 错误 SHA-256 必须 Fail-Closed 阻断，且目标文件不可写入
      await assert.rejects(
        () => installOpenGrep({
          platform: 'win32',
          arch: 'x64',
          offlineDir,
          installDir,
          sha256: '0'.repeat(64),
        }),
        /CHECKSUM_MISMATCH/
      );
      assert.equal(fs.existsSync(path.join(installDir, 'opengrep.exe')), false);

      // 2. 正确 SHA-256 必须成功落盘并标注 checksum_verified: true
      const res = await installOpenGrep({
        platform: 'win32',
        arch: 'x64',
        offlineDir,
        installDir,
        sha256: expectedSha,
      });
      assert.equal(res.installed, true);
      assert.equal(res.source, 'offline');
      assert.equal(res.checksum_verified, true);
      assert.equal(res.sha256, expectedSha);
      assert.ok(fs.existsSync(path.join(installDir, 'opengrep.exe')));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('installOpenGrep --require-checksum fails closed when no expected checksum is available', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rg-req-sha-'));
    try {
      const offlineDir = path.join(tmpDir, 'cache');
      fs.mkdirSync(offlineDir, { recursive: true });
      fs.writeFileSync(path.join(offlineDir, 'opengrep_osx_arm64'), 'binary');

      await assert.rejects(
        () => installOpenGrep({
          platform: 'darwin',
          arch: 'arm64',
          offlineDir,
          installDir: path.join(tmpDir, 'bin'),
          requireChecksum: true,
        }),
        /CHECKSUM_REQUIRED/
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('doctorReviewGate reports opengrep, ruff fallback, or none cleanly (with Windows path simulation)', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rg-doc-'));
    try {
      // 1. none state
      const emptyReport = doctorReviewGate({
        platform: 'darwin',
        arch: 'arm64',
        env: { PATH: tmpDir, HOME: tmpDir },
      });
      assert.equal(emptyReport.engine, 'none');
      assert.equal(emptyReport.fallback, false);
      assert.equal(emptyReport.expected_asset, 'opengrep_osx_arm64');

      // 2. mock opengrep binary
      const mockOg = path.join(tmpDir, 'opengrep');
      fs.writeFileSync(mockOg, '#!/bin/sh\necho "1.30.2"\n', { mode: 0o755 });
      const ogReport = doctorReviewGate({
        platform: 'darwin',
        arch: 'arm64',
        env: { PATH: tmpDir, HOME: tmpDir },
      });
      assert.equal(ogReport.engine, 'opengrep');
      assert.equal(ogReport.fallback, false);
      assert.equal(ogReport.version, '1.30.2');

      // 3. mock ruff fallback (no opengrep in isolated dir)
      const fbDir = path.join(tmpDir, 'fb');
      fs.mkdirSync(fbDir, { recursive: true });
      const mockRuff = path.join(fbDir, 'ruff');
      fs.writeFileSync(mockRuff, '#!/bin/sh\necho "ruff 0.6.0"\n', { mode: 0o755 });
      const fbReport = doctorReviewGate({
        platform: 'linux',
        arch: 'x64',
        env: { PATH: fbDir, HOME: fbDir },
      });
      assert.equal(fbReport.engine, 'fallback-ruff-bandit');
      assert.equal(fbReport.fallback, true);
      assert.match(fbReport.version, /ruff 0\.6\.0/);

      // 4. Windows simulation: LOCALAPPDATA\ReasonWeave\bin\opengrep.exe expected path
      const winEmpty = doctorReviewGate({
        platform: 'win32',
        arch: 'x64',
        env: { Path: fbDir, LOCALAPPDATA: path.join(tmpDir, 'Local'), PATHEXT: '.EXE;.CMD' },
      });
      assert.equal(winEmpty.expected_asset, 'opengrep_windows_x86.exe');
      assert.ok(winEmpty.default_install_dir.endsWith(path.join('ReasonWeave', 'bin')));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('CLI doctor --json and install-opengrep --dry-run --json return valid structured JSON', () => {
    const docOut = execFileSync(process.execPath, [CLEAN_RUNNER, 'doctor', '--json'], { encoding: 'utf8' });
    const doc = JSON.parse(docOut);
    assert.ok(['opengrep', 'fallback-ruff-bandit', 'none'].includes(doc.engine));
    assert.equal(typeof doc.fallback, 'boolean');
    assert.ok(doc.pinned_version);

    const dryOut = execFileSync(
      process.execPath,
      [CLEAN_RUNNER, 'install-opengrep', '--dry-run', '--json'],
      { encoding: 'utf8' }
    );
    const dry = JSON.parse(dryOut);
    assert.equal(dry.dry_run, true);
    assert.ok(dry.asset);
    assert.ok(dry.target_path);
  });
});
