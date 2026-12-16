import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const HANDOFF_BIN = path.join(REPO_ROOT, 'units', 'handoffs', 'handoff.mjs');

function sandbox() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'baton-linkcheck-strict-'));
}

function run(cwd, ...args) {
  return spawnSync(process.execPath, [HANDOFF_BIN, ...args], {
    cwd,
    encoding: 'utf8',
  });
}

describe('link --check 严格桩判定（v2.11.0 反假绿灯）', () => {
  it('1. 无桩目录 link --check 必须 exit 1 并给出 install 自愈指引', () => {
    const dir = sandbox();
    try {
      const res = run(dir, 'link', '--check');
      const out = res.stderr + res.stdout;
      assert.equal(res.status, 1, '无桩时不得再静默 exit 0 冒充接线通过');
      assert.match(out, /当前目录未发现接入桩，接线检查不通过/);
      assert.match(out, /可运行: lab consumer plan/);
      assert.match(out, /--engine-only/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('2. --engine-only 显式声明无需桩时 exit 0，但如实标注桩判定未执行', () => {
    const dir = sandbox();
    try {
      const res = run(dir, 'link', '--check', '--engine-only');
      const out = res.stderr + res.stdout;
      assert.equal(res.status, 0);
      assert.match(out, /桩指纹判定未执行/);
      assert.match(out, /事实源对账/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('3. doctor 保持体检语义 exit 0，但明确提示验收须用 link --check', () => {
    const dir = sandbox();
    try {
      const res = run(dir, 'doctor');
      const out = res.stderr + res.stdout;
      assert.equal(res.status, 0);
      assert.match(out, /体检模式不作为失败/);
      assert.match(out, /验收请用 baton link --check/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('4. 装桩后 link --check 恢复 exit 0 且输出桩指纹一致', () => {
    const dir = sandbox();
    try {
      const install = run(dir, 'install', '--project');
      assert.equal(install.status, 0, `install 应成功: ${install.stderr}`);
      const res = run(dir, 'link', '--check');
      const out = res.stderr + res.stdout;
      assert.equal(res.status, 0, `装桩后应通过: ${out}`);
      assert.match(out, /桩指纹一致/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('5. link --help 暴露 --engine-only，避免逃生舱不可发现', () => {
    const dir = sandbox();
    try {
      const res = run(dir, 'link', '--help');
      assert.equal(res.status, 0);
      assert.match(res.stdout, /--engine-only/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

it('linked checkout cannot replace user shims, including Windows gitdir markers', () => {
  const home = sandbox();
  try {
    const root = path.join(home, 'release');
    for (const rel of ['package.json', 'bin/version.mjs', 'bin/toolchain-dispatch.mjs', 'units/handoffs/handoff.mjs',
      'units/handoffs/shim-resolver.mjs', 'units/handoffs/path-boundary.mjs']) {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      fs.copyFileSync(path.join(REPO_ROOT, rel), path.join(root, rel));
    }
    const dir = process.platform === 'win32' ? path.join(home, 'AppData', 'Roaming', 'npm') : path.join(home, '.local', 'bin');
    fs.mkdirSync(dir, { recursive: true });
    const shim = path.join(dir, process.platform === 'win32' ? 'baton.cmd' : 'baton');
    fs.writeFileSync(shim, 'stable');
    for (const gitdir of ['/repo/.git/worktrees/release\n', 'C:\\repo\\.git\\worktrees\\release\r\n']) {
      fs.writeFileSync(path.join(root, '.git'), 'gitdir: ' + gitdir);
      const r = spawnSync(process.execPath, [path.join(root, 'units/handoffs/handoff.mjs'), 'link'], {
        cwd: home, encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home, PATH: dir },
      });
      assert.equal(r.status, 1);
      assert.match(r.stderr, /Git worktree/);
      assert.equal(fs.readFileSync(shim, 'utf8'), 'stable');
      assert.equal(fs.readdirSync(dir).length, 1);
    }
  } finally {
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  }
});

it('preview, retry and remove are confined to verified user shims', () => {
  const home = sandbox();
  try {
    const win = process.platform === 'win32';
    const dir = win ? path.join(home, 'AppData', 'Roaming', 'npm') : path.join(home, '.local', 'bin');
    const invoke = (...args) => spawnSync(process.execPath, [HANDOFF_BIN, 'link', ...args], {
      cwd: home, encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home, PATH: dir },
    });
    assert.equal(invoke('--dry-run').status, 0);
    assert.ok(!fs.existsSync(dir));
    assert.equal(invoke().status, 0);
    assert.equal(invoke().status, 0);
    const files = fs.readdirSync(dir);
    assert.equal(files.length, win ? 4 : 2);
    assert.equal(invoke('--remove').status, 0);
    assert.deepEqual(fs.readdirSync(dir), []);
    const file = path.join(dir, win ? 'baton.cmd' : 'baton');
    fs.writeFileSync(file, 'third party');
    assert.equal(invoke().status, 1);
    assert.equal(invoke('--remove').status, 1);
    assert.equal(fs.readFileSync(file, 'utf8'), 'third party');
    assert.equal(fs.readdirSync(dir).length, 1);
  } finally {
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  }
});

it('rejects unsupported carrier encodings before creating other files',()=>{
  const dir=sandbox();
  try {
    const file=path.join(dir,'README.md');
    const bytes=Buffer.from([255,254,97,0]);
    fs.writeFileSync(file,bytes);
    assert.match(run(dir,'install','--project').stderr,/INVALID_TEXT/);
    assert.deepEqual(fs.readdirSync(dir),['README.md']);
    assert.deepEqual(fs.readFileSync(file),bytes);
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
