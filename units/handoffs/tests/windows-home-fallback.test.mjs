import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const HANDOFF_BIN = path.join(REPO_ROOT, 'units', 'handoffs', 'handoff.mjs');

function run(cwd, homeDir, ...args) {
  const env = { ...process.env, USERPROFILE: homeDir, CI: 'true', BATON_NO_NOTIFY: '1' };
  delete env.HOME;
  return spawnSync(process.execPath, [HANDOFF_BIN, ...args], {
    cwd,
    encoding: 'utf8',
    env,
  });
}

describe('Windows HOME fallback', () => {
  it('install succeeds without HOME and uses USERPROFILE for global carriers', () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-no-home-install-'));
    const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-userprofile-'));
    try {
      const result = run(cwd, homeDir, 'install', '--global', '--lang', 'zh');
      assert.equal(result.status, 0, `${result.stderr}\n${result.stdout}`);
      assert.ok(fs.existsSync(path.join(homeDir, '.claude', 'CLAUDE.md')));
      assert.ok(fs.existsSync(path.join(homeDir, '.config', 'opencode', 'AGENTS.md')));
      assert.match(result.stdout, /桩已更新|已写入桩/);
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
      fs.rmSync(homeDir, { recursive: true, force: true });
    }
  });

  it('check inspects global carriers under USERPROFILE when HOME is absent', () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-no-home-check-'));
    const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-userprofile-'));
    try {
      const hubDir = path.join(cwd, '.handoffs');
      fs.mkdirSync(path.join(hubDir, 'handoffs'), { recursive: true });
      fs.mkdirSync(path.join(hubDir, 'receipts'), { recursive: true });
      fs.writeFileSync(path.join(hubDir, '.handoff-hub.json'), JSON.stringify({
        mode: 'intra-repo', project: 'test', lanes: ['impl', 'audit'],
        types: ['task', 'bug', 'feature'], workspace_default: 'same', close_policy: 'sender',
      }));
      const claudeDir = path.join(homeDir, '.claude');
      fs.mkdirSync(claudeDir, { recursive: true });
      const carrier = fs.readFileSync(path.join(REPO_ROOT, 'AGENTS.md'), 'utf8')
        .replace('Agent Baton', 'Tampered Baton');
      fs.writeFileSync(path.join(claudeDir, 'CLAUDE.md'), carrier);

      const result = run(cwd, homeDir, 'check');
      assert.notEqual(result.status, 0, `${result.stderr}\n${result.stdout}`);
      assert.match(result.stderr + result.stdout, /桩载体.*问题/);
      assert.match(result.stderr + result.stdout, /\.claude[\\/]CLAUDE\.md/);
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
      fs.rmSync(homeDir, { recursive: true, force: true });
    }
  });
});
