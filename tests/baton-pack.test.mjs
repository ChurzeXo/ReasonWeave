import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('offline npm prefixes isolate all published commands, including same-version MCP shadows', () => {
  const cwd = fs.mkdtempSync(path.join(tmpdir(), 'rw 中文 pack-'));
  try {
    const win = process.platform === 'win32';
    const env = { ...process.env, HOME: cwd, USERPROFILE: cwd, npm_config_cache: path.join(cwd, 'cache'),
      npm_config_prefix: cwd, npm_config_userconfig: path.join(cwd, '.npmrc') };
    delete env.REASONWEAVE_DEV_ROOT;
    delete env.npm_config_allow_scripts;
    // Windows npm exports cmd scripts. Only pass simple, validated tokens to cmd.exe.
    const command = (name, args) => {
      if (!win) return [name, args];
      for (const token of [name, ...args]) assert.match(token, /^[a-zA-Z0-9_./-]+$/);
      return [process.env.ComSpec || 'cmd.exe', ['/d', '/c', name + '.cmd', ...args]];
    };
    const npm = (dir, ...args) => execFileSync(...command('npm', args), {
      env, cwd: dir, encoding: 'utf8',
    });
    env.npm_config_pack_destination = cwd;
    npm(root, 'pack', '--silent', '--ignore-scripts');
    delete env.npm_config_pack_destination;
    const archive = pkg.name + '-' + pkg.version + '.tgz';
    const prefixes = ['node-A', 'node-B'];
    const bins = prefixes.map(prefix => path.join(cwd, prefix, win ? '' : 'bin'));
    for (const prefix of prefixes) {
      npm(cwd, 'install', '-g', '--ignore-scripts', '--prefix', prefix, '--offline', '--no-audit', '--no-fund', './' + archive);
    }
    const run = (dirs, name, ...args) => {
      const r = spawnSync(...command(name, args), { cwd, encoding: 'utf8',
        env: { ...env, PATH: [...dirs, path.dirname(process.execPath)].join(path.delimiter) } });
      if (r.error) throw r.error;
      return r;
    };
    for (const name of Object.keys(pkg.bin)) {
      for (const flag of ['--version', '--help']) {
        const r = run(bins, name, flag);
        assert.equal(r.status, 0, name + r.stderr);
        assert.ok((r.stdout + r.stderr).trim(), name);
      }
    }
    for (const dirs of [bins, [...bins].reverse()]) {
      const r = run(dirs, 'lab', 'doctor', '--json');
      assert.equal(r.status, 0, r.stdout + r.stderr);
      const report = JSON.parse(r.stdout);
      assert.equal(report.expected.mode, 'npm');
      assert.equal(report.commands.length, Object.keys(pkg.bin).length);
      assert.equal(report.commands.every(c => c.hit.matches), true);
      assert.ok(report.expected.root.includes(dirs[0] === bins[0] ? 'node-A' : 'node-B'));
    }
    const old = path.join(cwd, '.local', 'bin');
    fs.mkdirSync(old, { recursive: true });
    const alias = path.join(old, win ? 'rw-mcp.cmd' : 'rw-mcp');
    if (win) fs.writeFileSync(alias, `@node "${path.join(bins[1], 'node_modules', pkg.name, pkg.bin['rw-mcp'])}" %*\r\n`);
    else fs.symlinkSync(path.join(bins[1], 'rw-mcp'), alias);
    const r = run([old, ...bins], 'lab', 'doctor', '--json');
    assert.equal(r.status, 1, r.stdout);
    const report = JSON.parse(r.stdout);
    const conflict = report.commands.find(c => c.name === 'rw-mcp');
    assert.equal(conflict.severity, 'error');
    assert.equal(conflict.hit.version, report.expected.version);
    assert.notEqual(conflict.hit.root, report.expected.root);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 5 });
  }
});
