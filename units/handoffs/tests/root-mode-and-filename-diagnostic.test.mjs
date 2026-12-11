import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../handoff.mjs');

function createHub(root, mode) {
  fs.mkdirSync(path.join(root, 'handoffs'), { recursive: true });
  fs.mkdirSync(path.join(root, 'receipts'), { recursive: true });
  fs.writeFileSync(path.join(root, '.handoff-hub.json'), JSON.stringify({
    mode,
    project: 'root-mode-test',
    lanes: ['impl', 'audit'],
    targets: ['consumer'],
    types: ['bug', 'feature', 'task'],
    workspace_default: 'same',
    close_policy: 'sender'
  }));
  return root;
}

function runCheck(cwd) {
  const bin = path.join(cwd, '.bin');
  fs.mkdirSync(bin, { recursive: true });
  for (const name of ['baton', 'handoff']) fs.symlinkSync(CLI, path.join(bin, name));
  return spawnSync(process.execPath, [CLI, 'check'], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, HANDOFF_ROOT: '', BATON_ROOT: '' }
  });
}

describe('handoff root mode and filename diagnostics', () => {
  it('automatic root discovery respects an explicit cross mode', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-cross-root-'));
    try {
      createHub(tmp, 'cross');
      const result = runCheck(tmp);
      assert.equal(result.status, 0, `${result.stderr}\n${result.stdout}`);
      assert.match(result.stdout, /✅ check 通过: 0 份交接/);
      assert.doesNotMatch(result.stdout, /仓内模式/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('intra-repo filename errors explain the ASCII ticket ID rule accurately', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'baton-filename-diagnostic-'));
    try {
      const hub = path.join(tmp, '.handoffs');
      createHub(hub, 'intra-repo');
      fs.mkdirSync(path.join(hub, 'handoffs'), { recursive: true });
      fs.writeFileSync(path.join(hub, 'handoffs', '一期一卉花-20261211-01-bug.md'), '# ticket\n');
      const bin = path.join(tmp, '.bin');
      fs.mkdirSync(bin, { recursive: true });
      for (const name of ['baton', 'handoff']) fs.symlinkSync(CLI, path.join(bin, name));
      const result = spawnSync(process.execPath, [CLI, 'check'], {
        cwd: tmp,
        encoding: 'utf8',
        env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, HANDOFF_ROOT: '', BATON_ROOT: '' }
      });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /文件名必须为 ASCII 工单 ID/);
      assert.doesNotMatch(result.stderr, /<LANE>-<YYYYMMDD>-<NN>-<TYPE>/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
