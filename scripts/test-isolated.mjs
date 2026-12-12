import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync, execFileSync } from 'node:child_process';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-suite-'));
try {
  const doctor = process.argv[2] === 'doctor';
  const root = doctor ? process.cwd() : path.join(home, 'source');
  const bin = path.join(home, 'bin');
  const ignored = new Set(['.git', '.worktrees', 'node_modules', '.code-review-graph', '.workbuddy',
    'receipts', 'inbox', 'archive', '.handoff-hub.json', '.audit-challenges.json']);
  if (!doctor) fs.cpSync(process.cwd(), root, {
    recursive: true, verbatimSymlinks: true,
    filter: src => !ignored.has(path.basename(src)) && path.relative(process.cwd(), src) !== path.join('units', 'handoffs', 'handoffs'),
  });
  fs.mkdirSync(bin);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const [name, rel] of Object.entries(pkg.bin)) {
    const target = path.join(root, rel);
    const file = path.join(bin, name);
    if (process.platform === 'win32') fs.writeFileSync(file + '.cmd', `@node "${target}" %*\r\n`);
    else fs.symlinkSync(target, file);
  }
  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'),
    XDG_CACHE_HOME: path.join(home, 'cache'), APPDATA: path.join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(home, 'AppData', 'Local'), USERPROFILE: home, REASONWEAVE_DEV_ROOT: root,
    LAB_CONSUMER_ROOTS: '', LAB_MCP_CONFIGS: '', npm_config_prefix: home, npm_config_cache: path.join(home, 'cache'),
    npm_config_userconfig: path.join(home, '.npmrc'), PATH: bin + path.delimiter + process.env.PATH };
  for (const key of ['CODEX_THREAD_ID', 'CODEX_SESSION_ID', 'BATON_SESSION_ID', 'HANDOFF_LANE', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) delete env[key];
  if (!doctor) execFileSync('git', ['init', '-q'], { cwd: root, env });
  const args = doctor ? [pkg.bin.lab, ...process.argv.slice(2)] : [process.env.npm_execpath, 'run', 'test:suite'];
  const result = spawnSync(process.execPath, args, {
    env, cwd: root, stdio: 'inherit',
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}
