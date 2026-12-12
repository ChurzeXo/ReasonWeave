import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCleanRunnerEnv } from '../clean-runner-env.mjs';

test('clean-runner keeps Windows process and user environment needed by cmd.exe', () => {
  const safeEnv = buildCleanRunnerEnv({
    platform: 'win32',
    env: {
      PATH: 'C:\\Windows\\System32',
      USERPROFILE: 'C:\\Users\\dev',
      APPDATA: 'C:\\Users\\dev\\AppData\\Roaming',
      COMSPEC: 'C:\\Windows\\System32\\cmd.exe',
      PATHEXT: '.COM;.EXE;.BAT;.CMD',
      SYSTEMROOT: 'C:\\Windows',
      WINDIR: 'C:\\Windows',
      TEMP: 'C:\\Users\\dev\\AppData\\Local\\Temp',
      HOME: '',
      SHELL: '/bin/sh',
      SECRET_AGENT_CONTEXT: 'must-not-leak',
    },
    homeDir: 'C:\\Users\\dev',
    tempDir: 'C:\\Temp',
  });

  assert.equal(safeEnv.HOME, 'C:\\Users\\dev');
  assert.equal(safeEnv.TMPDIR, 'C:\\Users\\dev\\AppData\\Local\\Temp');
  assert.equal(safeEnv.COMSPEC, 'C:\\Windows\\System32\\cmd.exe');
  assert.equal(safeEnv.SYSTEMROOT, 'C:\\Windows');
  assert.equal(safeEnv.SHELL, undefined);
  assert.equal(safeEnv.SECRET_AGENT_CONTEXT, undefined);
});

test('clean-runner keeps the POSIX shell setting on Unix', () => {
  const safeEnv = buildCleanRunnerEnv({
    platform: 'linux',
    env: { PATH: '/usr/bin', SHELL: '/bin/bash', TMPDIR: '/tmp/test' },
    homeDir: '/home/dev',
    tempDir: '/tmp',
  });

  assert.equal(safeEnv.SHELL, '/bin/bash');
  assert.equal(safeEnv.TMPDIR, '/tmp/test');
});
