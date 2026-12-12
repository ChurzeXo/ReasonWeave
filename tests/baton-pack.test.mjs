import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

test('baton --version works from an offline installation of the npm tarball', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'baton-pack-'));
  try {
    // npm test can export a CLI-only option rejected by nested project installs.
    const env = { ...process.env, npm_config_pack_destination: cwd };
    delete env.npm_config_allow_scripts;
    const npm = (dir, ...args) => execFileSync('npm', args, {
      env,
      cwd: dir, encoding: 'utf8', shell: process.platform === 'win32',
    });
    npm(root, 'pack', '--silent', '--ignore-scripts');
    npm(cwd, 'install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund',
      '--no-save', './' + pkg.name + '-' + pkg.version + '.tgz');
    const entry = join(cwd, 'node_modules', pkg.name, pkg.bin.baton);
    const version = execFileSync(process.execPath, [entry, '--version'], { cwd, encoding: 'utf8' });
    assert.ok(version.trim().split(/\s+/).includes('v' + pkg.version), version);
  } finally {
    rmSync(cwd, { recursive: true, force: true, maxRetries: 5 });
  }
});
