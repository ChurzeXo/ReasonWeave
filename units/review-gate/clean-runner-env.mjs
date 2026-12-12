import os from 'node:os';

export function buildCleanRunnerEnv({
  platform = process.platform,
  env = process.env,
  homeDir = os.homedir(),
  tempDir = os.tmpdir(),
} = {}) {
  const safeEnv = {
    PATH: env.PATH || '',
    HOME: env.HOME || env.USERPROFILE || homeDir,
    USER: env.USER || env.USERNAME || '',
    LANG: env.LANG || 'en_US.UTF-8',
    TMPDIR: env.TMPDIR || env.TEMP || tempDir,
    CI: 'true',
    AUDIT_RUNNER: '1',
  };

  if (platform === 'win32') {
    for (const key of [
      'APPDATA',
      'COMSPEC',
      'LOCALAPPDATA',
      'PATHEXT',
      'PROGRAMDATA',
      'SYSTEMDRIVE',
      'SYSTEMROOT',
      'TEMP',
      'TMP',
      'USERPROFILE',
      'WINDIR',
    ]) {
      if (env[key]) safeEnv[key] = env[key];
    }
  } else {
    safeEnv.SHELL = env.SHELL || '/bin/sh';
  }

  return safeEnv;
}
