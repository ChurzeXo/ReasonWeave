import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  withFileRetry,
  isDirInPath,
  isUnderDir,
  whichBin,
  resolvesToEngine,
  inspectShimStatus,
} from '../shim-resolver.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const HANDOFF_BIN = path.join(REPO_ROOT, 'units', 'handoffs', 'handoff.mjs');
const ENGINE_REAL = fs.realpathSync(HANDOFF_BIN);

function createShimSandbox() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'baton-win-shim-test-'));
}

describe('Windows & Cross-Platform Shim Resolver (shim-resolver.mjs)', () => {
  it('1. 识别 npm cmd-shim 标准 Windows .cmd（%dp0%\\node_modules\\... 相对路径 + npm link junction/symlink 穿透）', () => {
    const tmp = createShimSandbox();
    try {
      const npmDir = path.join(tmp, 'AppData', 'Roaming', 'npm');
      fs.mkdirSync(path.join(npmDir, 'node_modules'), { recursive: true });
      fs.symlinkSync(REPO_ROOT, path.join(npmDir, 'node_modules', 'reasonweave'), 'junction');

      const cmdPath = path.join(npmDir, 'baton.cmd');
      fs.writeFileSync(
        cmdPath,
        [
          '@ECHO off',
          'GOTO start',
          ':find_dp0',
          'SET dp0=%~dp0',
          'EXIT /b',
          ':start',
          'SETLOCAL',
          'CALL :find_dp0',
          'IF EXIST "%dp0%\\node.exe" (',
          '  SET "_prog=%dp0%\\node.exe"',
          ') ELSE (',
          '  SET "_prog=node"',
          ')',
          'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\reasonweave\\units\\handoffs\\handoff.mjs" %*',
          '',
        ].join('\r\n'),
        'utf8'
      );

      assert.equal(resolvesToEngine(cmdPath, ENGINE_REAL, { platform: 'win32' }), true);
      assert.equal(
        whichBin('baton', { platform: 'win32', envPath: npmDir, pathext: '.COM;.EXE;.BAT;.CMD' }),
        cmdPath
      );

      const status = inspectShimStatus({
        binName: 'baton',
        dir: npmDir,
        engine: ENGINE_REAL,
        platform: 'win32',
        envPath: npmDir,
        pathext: '.COM;.EXE;.BAT;.CMD',
      });
      assert.equal(status.status, 'ok');
      assert.match(status.message, /✅ \[Shim 正常\]/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('2. 识别 npm 标准 .ps1 与无扩展名 bash shim（$basedir/node_modules/... 与 %~dp0.. 相对路径）', () => {
    const tmp = createShimSandbox();
    try {
      const npmDir = path.join(tmp, 'npm');
      fs.mkdirSync(path.join(npmDir, 'node_modules'), { recursive: true });
      fs.symlinkSync(REPO_ROOT, path.join(npmDir, 'node_modules', 'reasonweave'), 'junction');

      const ps1Path = path.join(npmDir, 'baton.ps1');
      fs.writeFileSync(
        ps1Path,
        [
          '#!/usr/bin/env pwsh',
          '$basedir=Split-Path $MyInvocation.MyCommand.Definition -Parent',
          '& "$basedir/node$exe" "$basedir/node_modules/reasonweave/units/handoffs/handoff.mjs" $args',
          '',
        ].join('\r\n'),
        'utf8'
      );

      const shPath = path.join(npmDir, 'baton');
      fs.writeFileSync(
        shPath,
        '#!/bin/sh\nbasedir=$(dirname "$0")\nexec node "$basedir/node_modules/reasonweave/units/handoffs/handoff.mjs" "$@"\n',
        { mode: 0o755 }
      );

      const tildeDp0Cmd = path.join(npmDir, 'handoff.cmd');
      fs.writeFileSync(
        tildeDp0Cmd,
        '@ECHO off\r\nnode "%~dp0node_modules\\reasonweave\\units\\handoffs\\handoff.mjs" %*\r\n',
        'utf8'
      );

      assert.equal(resolvesToEngine(ps1Path, ENGINE_REAL, { platform: 'win32' }), true);
      assert.equal(resolvesToEngine(shPath, ENGINE_REAL, { platform: 'win32' }), true);
      assert.equal(resolvesToEngine(tildeDp0Cmd, ENGINE_REAL, { platform: 'win32' }), true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('3. 根除 baton doctor 假绿灯：空文件或指向外部路径的 baton.cmd 严禁报 [Shim 正常]', () => {
    const tmp = createShimSandbox();
    try {
      const npmDir = path.join(tmp, 'AppData', 'Roaming', 'npm');
      fs.mkdirSync(npmDir, { recursive: true });

      const emptyCmd = path.join(npmDir, 'baton.cmd');
      fs.writeFileSync(emptyCmd, '@ECHO off\r\necho unrelated tool\r\n', 'utf8');

      assert.equal(resolvesToEngine(emptyCmd, ENGINE_REAL, { platform: 'win32' }), false);

      const status = inspectShimStatus({
        binName: 'baton',
        dir: npmDir,
        engine: ENGINE_REAL,
        platform: 'win32',
        envPath: npmDir,
        pathext: '.COM;.EXE;.BAT;.CMD',
      });
      assert.equal(status.status, 'mismatch');
      assert.doesNotMatch(status.message, /Shim 正常/);
      assert.match(status.message, /⚠️ \[Shim 需同步\]/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('4. 识别 PATH 遮蔽与未入 PATH 状态，以及 Windows 大小写不敏感 PATH/Home 匹配', () => {
    const tmp = createShimSandbox();
    try {
      const canonicalDir = path.join(tmp, 'AppData', 'Roaming', 'npm');
      const shadowingDir = path.join(tmp, 'workbuddy-bin');
      fs.mkdirSync(canonicalDir, { recursive: true });
      fs.mkdirSync(shadowingDir, { recursive: true });

      const validCmd = path.join(canonicalDir, 'baton.cmd');
      fs.writeFileSync(validCmd, `@ECHO off\r\nnode "${ENGINE_REAL}" %*\r\n`, 'utf8');

      const staleCmd = path.join(shadowingDir, 'baton.cmd');
      fs.writeFileSync(staleCmd, '@ECHO off\r\nnode "C:\\legacy\\handoff.mjs" %*\r\n', 'utf8');

      // 4a. canonicalDir 不在 PATH 中 → not_in_path
      const notInPath = inspectShimStatus({
        binName: 'baton',
        dir: canonicalDir,
        engine: ENGINE_REAL,
        platform: 'win32',
        envPath: 'C:\\Windows\\System32',
        pathext: '.COM;.EXE;.BAT;.CMD',
      });
      assert.equal(notInPath.status, 'not_in_path');
      assert.match(notInPath.message, /⚠️ \[Shim 未入 PATH\]/);

      // 4b. shadowingDir 排在 canonicalDir 前 → mismatch (被遮蔽)
      const shadowed = inspectShimStatus({
        binName: 'baton',
        dir: canonicalDir,
        engine: ENGINE_REAL,
        platform: 'win32',
        envPath: `${shadowingDir};${canonicalDir}`,
        pathext: '.COM;.EXE;.BAT;.CMD',
      });
      assert.equal(shadowed.status, 'mismatch');
      assert.match(shadowed.message, /⚠️ \[Shim 被遮蔽\]/);

      // 4c. Windows 大小写/末尾斜杠 PATH 与前缀判定
      assert.equal(
        isDirInPath('C:\\Users\\Alice\\AppData\\Roaming\\npm', '"c:\\users\\alice\\appdata\\roaming\\npm\\";C:\\Windows', 'win32'),
        true
      );
      assert.equal(
        isUnderDir('c:\\users\\alice\\bin', 'C:\\Users\\Alice', 'win32'),
        true
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('5. 端到端 CLI：npm 标准相对变量 shim 通过 baton check 且 baton doctor 不报假绿灯', () => {
    const tmp = createShimSandbox();
    try {
      const npmBin = path.join(tmp, 'npm');
      fs.mkdirSync(path.join(npmBin, 'node_modules'), { recursive: true });
      fs.symlinkSync(REPO_ROOT, path.join(npmBin, 'node_modules', 'reasonweave'), 'junction');
      for (const name of ['baton', 'handoff']) {
        fs.writeFileSync(
          path.join(npmBin, name),
          '#!/bin/sh\nbasedir=$(dirname "$0")\nexec node "$basedir/node_modules/reasonweave/units/handoffs/handoff.mjs" "$@"\n',
          { mode: 0o755 }
        );
      }

      const repo = path.join(tmp, 'repo');
      fs.mkdirSync(path.join(repo, '.handoffs', 'handoffs'), { recursive: true });
      fs.mkdirSync(path.join(repo, '.handoffs', 'receipts'), { recursive: true });
      fs.writeFileSync(
        path.join(repo, '.handoffs', '.handoff-hub.json'),
        JSON.stringify({ mode: 'intra-repo', project: 'shim-e2e', targets: ['core'], lanes: ['impl', 'audit'], types: ['task'] })
      );

      const checkRes = spawnSync(process.execPath, [HANDOFF_BIN, 'check'], {
        cwd: repo,
        env: { ...process.env, PATH: `${npmBin}${path.delimiter}/usr/bin:/bin`, HOME: tmp },
        encoding: 'utf8',
      });
      assert.equal(checkRes.status, 0, `baton check 应兼容 npm 标准相对 shim: ${checkRes.stderr}\n${checkRes.stdout}`);
      assert.match(checkRes.stdout, /✅ check 通过/);

      const docRes = spawnSync(process.execPath, [HANDOFF_BIN, 'doctor'], {
        cwd: repo,
        env: { ...process.env, PATH: `${npmBin}${path.delimiter}/usr/bin:/bin`, HOME: tmp },
        encoding: 'utf8',
      });
      assert.equal(docRes.status, 0);
      assert.match(docRes.stdout, /✅ \[Shim 正常\]/);

      // 破坏 shim 后，doctor 必须立即降级为 ⚠️ [Shim 需同步]，绝不假绿
      fs.writeFileSync(path.join(npmBin, 'baton'), '#!/bin/sh\necho fake\n', { mode: 0o755 });
      const brokenDoc = spawnSync(process.execPath, [HANDOFF_BIN, 'doctor'], {
        cwd: repo,
        env: { ...process.env, PATH: `${npmBin}${path.delimiter}/usr/bin:/bin`, HOME: tmp },
        encoding: 'utf8',
      });
      assert.equal(brokenDoc.status, 0);
      assert.match(brokenDoc.stdout, /⚠️ \[Shim 需同步\]/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

it('skips dangling links and non-executable files, rejects ambiguous or commented shim paths', () => {
  const dir = createShimSandbox();
  try {
    const file = path.join(dir, 'baton');
    if (process.platform !== 'win32') {
      fs.symlinkSync(path.join(dir, 'gone'), file);
      assert.equal(whichBin('baton', { envPath: dir }), null);
      fs.unlinkSync(file);
      fs.writeFileSync(file, 'not executable', { mode: 0o600 });
      assert.equal(whichBin('baton', { envPath: dir }), null);
    }
    const ps = path.join(dir, 'baton.ps1');
    fs.writeFileSync(ps, `# node "${ENGINE_REAL}"\r\n`);
    assert.equal(resolvesToEngine(ps, ENGINE_REAL, { platform: 'win32' }), false);
    fs.writeFileSync(ps, `& node "$PSScriptRoot/${path.basename(ENGINE_REAL)}" $args\r\n`);
    const target = path.join(dir, path.basename(ENGINE_REAL));
    fs.writeFileSync(target, '');
    assert.ok(resolvesToEngine(ps, target, { platform: 'win32' }));
    fs.appendFileSync(ps, `& node "${ENGINE_REAL}" $args\r\n`);
    assert.equal(resolvesToEngine(ps, target, { platform: 'win32' }), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

it('retries transient file locks and propagates persistent errors', () => {
  let attempts = 0;
  assert.equal(withFileRetry(() => {
    if (++attempts < 3) throw Object.assign(new Error('locked'), { code: 'EBUSY' });
    return 'ok';
  }), 'ok');
  for (const code of ['EPERM', 'EACCES']) {
    let count = 0;
    assert.throws(() => withFileRetry(() => {
      count++;
      throw Object.assign(new Error('denied'), { code });
    }, 1), { code });
    assert.equal(count, code === 'EPERM' ? 2 : 1);
  }
});
