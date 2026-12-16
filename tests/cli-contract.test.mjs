import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function readSemVer(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const m = content.match(/v?(\d+\.\d+\.\d+)/);
  assert.ok(m, `Could not parse SemVer from ${filePath}: ${content}`);
  return m[1];
}

const PKG = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));

const UNIT_VERSION_DIRS = [
  'adr',
  'backlog',
  'handoffs',
  'mcp-server',
  'orphan',
  'preflight',
  'review-gate',
  'skills',
  'spec-guard',
  'worktree',
];

const CLI_TARGETS = [
  {
    name: 'reasonweave',
    binPath: path.join(REPO_ROOT, 'bin', 'lab.mjs'),
    expectedVersion: PKG.version,
    sourceFile: 'package.json',
  },
  {
    name: 'lab',
    binPath: path.join(REPO_ROOT, 'bin', 'lab.mjs'),
    expectedVersion: PKG.version,
    sourceFile: 'package.json',
  },
  {
    name: 'baton (units/handoffs)',
    binPath: path.join(REPO_ROOT, 'units', 'handoffs', 'handoff.mjs'),
    expectedVersion: PKG.version,
    sourceFile: 'package.json (Lockstep SSOT)',
  },
  {
    name: 'lab-orphan (units/orphan)',
    binPath: path.join(REPO_ROOT, 'units', 'orphan', 'bin', 'lab-orphan.mjs'),
    expectedVersion: PKG.version,
    sourceFile: 'package.json (Lockstep SSOT)',
  },
  {
    name: 'spec-guard (units/spec-guard)',
    binPath: path.join(REPO_ROOT, 'units', 'spec-guard', 'bin', 'spec-guard.mjs'),
    expectedVersion: PKG.version,
    sourceFile: 'package.json (Lockstep SSOT)',
  },
  {
    name: 'baton-worktree (units/worktree)',
    binPath: path.join(REPO_ROOT, 'units', 'worktree', 'worktree.mjs'),
    expectedVersion: PKG.version,
    sourceFile: 'package.json (Lockstep SSOT)',
  },
  {
    name: 'baton-audit-runner (units/review-gate)',
    binPath: path.join(REPO_ROOT, 'units', 'review-gate', 'clean-runner.mjs'),
    expectedVersion: PKG.version,
    sourceFile: 'package.json (Lockstep SSOT)',
  },
  {
    name: 'lab-skills (units/skills)',
    binPath: path.join(REPO_ROOT, 'units', 'skills', 'skills.mjs'),
    expectedVersion: PKG.version,
    sourceFile: 'package.json (Lockstep SSOT)',
  },
  {
    name: 'rw-mcp (units/mcp-server)',
    binPath: path.join(REPO_ROOT, 'units', 'mcp-server', 'mcp-server.mjs'),
    expectedVersion: PKG.version,
    sourceFile: 'package.json (Lockstep SSOT)',
  },
  {
    name: 'adr-init (units/adr)',
    binPath: path.join(REPO_ROOT, 'units', 'adr', 'scripts', 'adr-init.mjs'),
    expectedVersion: PKG.version,
    sourceFile: 'package.json (Lockstep SSOT)',
  },
];

describe('全仓 Lockstep 统一版本对齐门禁 (package.json == 全部 Unit VERSION.md)', () => {
  for (const unit of UNIT_VERSION_DIRS) {
    it(`units/${unit}/VERSION.md 与根目录 package.json (v${PKG.version}) 严格一致`, () => {
      const vPath = path.join(REPO_ROOT, 'units', unit, 'VERSION.md');
      assert.ok(fs.existsSync(vPath), `缺少 units/${unit}/VERSION.md`);
      assert.equal(readSemVer(vPath), PKG.version);
    });
  }
});

describe('全 CLI 对称契约与版本单一事实源（SSOT）门禁测试', () => {
  for (const target of CLI_TARGETS) {
    describe(`CLI 契约: ${target.name}`, () => {
      it(`支持 --version 与 -v 选项，且版本精准对齐 ${target.sourceFile} (v${target.expectedVersion})`, () => {
        for (const flag of ['--version', '-v']) {
          const out = execSync(`node "${target.binPath}" ${flag}`, {
            encoding: 'utf8',
            stdio: 'pipe',
          }).trim();
          assert.match(
            out,
            new RegExp(`v?${target.expectedVersion.replace(/\./g, '\\.')}`),
            `${target.name} ${flag} 输出 (${out}) 未包含预期版本 v${target.expectedVersion}`
          );
        }
      });

      it(`支持 --help 与 -h 选项，且帮助 Banner 版本不发生硬编码漂移`, () => {
        for (const flag of ['--help', '-h']) {
          const out = execSync(`node "${target.binPath}" ${flag}`, {
            encoding: 'utf8',
            stdio: 'pipe',
          }).trim();
          assert.match(
            out,
            new RegExp(`v?${target.expectedVersion.replace(/\./g, '\\.')}`),
            `${target.name} ${flag} 帮助文本未包含预期版本 v${target.expectedVersion}`
          );
        }
      });

      it(`在外部工作区运行 (cwd: /tmp) 时路径解析正常，无模块丢失崩溃`, () => {
        const out = execSync(`node "${target.binPath}" --version`, {
          cwd: os.tmpdir(),
          encoding: 'utf8',
          stdio: 'pipe',
        }).trim();
        assert.match(
          out,
          new RegExp(`v?${target.expectedVersion.replace(/\./g, '\\.')}`),
          `从 ${os.tmpdir()} 跨目录调用 ${target.name} 失败`
        );
      });
    });
  }

  it('baton progress 提供成功退出的命令用法和结构化字段提示', () => {
    const batonPath = path.join(REPO_ROOT, 'units', 'handoffs', 'handoff.mjs');
    const out = execSync(`node "${batonPath}" progress --help`, {
      encoding: 'utf8',
      stdio: 'pipe',
    });
    assert.match(out, /baton progress <id>/);
    assert.match(out, /--state in_progress\|blocked/);
    assert.match(out, /--summary/);
  });
});

describe('文档与规约联动对账门禁（Doc-Code Invariant & Anti-Drift）', () => {
  it('INSTALL.md 核心快照表与 package.json / 各 Unit VERSION.md 保持 100% 对齐', () => {
    const installDoc = fs.readFileSync(path.join(REPO_ROOT, 'INSTALL.md'), 'utf8');
    assert.ok(installDoc.includes(PKG.version), `INSTALL.md 未包含当前 package.json 版本 ${PKG.version}`);
    for (const target of CLI_TARGETS) {
      if (target.name === 'lab' || target.name === 'reasonweave') continue;
      assert.ok(
        installDoc.includes(`v${target.expectedVersion}`) || installDoc.includes(target.expectedVersion),
        `INSTALL.md 缺少 ${target.name} 当前版本 v${target.expectedVersion}`
      );
    }
  });

  it('README.md 与 使用说明.md 包含当前 Baton 核心版本与各 Unit 真实版本', () => {
    const readmeDoc = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');
    const userDoc = fs.readFileSync(path.join(REPO_ROOT, '使用说明.md'), 'utf8');
    const batonVer = CLI_TARGETS.find(t => t.name.startsWith('baton (units/handoffs)')).expectedVersion;
    assert.ok(readmeDoc.includes(`v${batonVer}`), `README.md 未同步 Baton 最新版本 v${batonVer}`);
    assert.ok(userDoc.includes(`v${batonVer}`), `使用说明.md 未同步 Baton 最新版本 v${batonVer}`);
  });

  it('docs/CONSUMER-PROMPTS.md 升级提示词与当前 Baton 契约版本一致', () => {
    const promptDoc = fs.readFileSync(path.join(REPO_ROOT, 'docs', 'CONSUMER-PROMPTS.md'), 'utf8');
    const batonVer = CLI_TARGETS.find(t => t.name.startsWith('baton (units/handoffs)')).expectedVersion;
    assert.ok(promptDoc.includes(`v${batonVer}`), `docs/CONSUMER-PROMPTS.md 缺少当前 Baton 版本 v${batonVer}`);
  });
});

// Exercise the public router with a disposable HOME and actual PATH precedence.
describe('CLI reachability during consumer sync', () => {
  it('blocks shadowed engines before writing and keeps documentation warnings separate', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-sync-'));
    try {
      const good = path.join(home, 'stable bin');
      const stale = path.join(home, 'old bin');
      const parent = path.join(home, 'projects');
      const repo = path.join(parent, 'consumer');
      for (const dir of [good, stale, path.join(repo, 'docs')]) fs.mkdirSync(dir, { recursive: true });
      const carrier = path.join(repo, 'AGENTS.md');
      fs.writeFileSync(carrier, '# Local instructions\n');
      fs.writeFileSync(path.join(repo, 'docs', 'ARCHITECTURE.md'), '~/Documents/lab/handoffs\r\n');
      const lab = path.join(REPO_ROOT, PKG.bin.lab);
      const shim = (dir, name, target) => {
        if (process.platform === 'win32') {
          fs.writeFileSync(path.join(dir, name + '.cmd'), `@"${process.execPath}" "${target}" %*\r\n`);
        } else {
          fs.symlinkSync(target, path.join(dir, name));
        }
      };
      for (const name of Object.keys(PKG.bin)) shim(good, name, path.join(REPO_ROOT, PKG.bin[name]));
      for (const name of ['baton', 'handoff']) shim(stale, name, lab);
      const run = (dirs, ...args) => {
        const env = { ...process.env, HOME: home, USERPROFILE: home, REASONWEAVE_DEV_ROOT: REPO_ROOT, LAB_CONSUMER_ROOTS: '',
          PATH: [...dirs, path.dirname(process.execPath)].join(path.delimiter) };
        const r = spawnSync(process.execPath, [lab, ...args], { cwd: home, env, encoding: 'utf8' });
        if (r.error) throw r.error;
        return { status: r.status, out: r.stdout + r.stderr };
      };
      for (const args of [['doctor'], ['sync-consumers', parent]]) {
        const blocked = run([stale, good], ...args);
        assert.equal(blocked.status, 1, blocked.out);
        assert.ok(blocked.out.includes(stale), blocked.out);
        assert.match(blocked.out, /期望 .*handoff\.mjs/);
        assert.match(blocked.out, /PATH 首位/);
        assert.equal(fs.readFileSync(carrier, 'utf8'), '# Local instructions\n');
      }
      const synced = run([good, stale], 'sync-consumers', parent);
      assert.equal(synced.status, 0, synced.out);
      assert.match(synced.out, /READ_ONLY/);
      assert.equal(fs.readFileSync(carrier,'utf8'),'# Local instructions\n');
      const consumerHelp=run([good],'consumer','--help');
      assert.equal(consumerHelp.status,0);
      assert.match(consumerHelp.out,/consumer inspect.*dispatch.*probe-hooks/);
      assert.match(consumerHelp.out,/--json/);
      assert.match(consumerHelp.out,/workflow.*review-inputs.*verify/);
      assert.match(synced.out, /能力代差提示 .*ARCHITECTURE.md:1/);
      assert.doesNotMatch(synced.out, /刷新全局 npm link/);
      const again = run([good, stale], 'sync-consumers', parent);
      assert.equal(again.status, 0, again.out);
      assert.match(again.out, /READ_ONLY/);
      const snapshot = fs.readFileSync(carrier, 'utf8');
      // Relative PATH entries can resolve differently after changing to a consumer.
      const shadow = path.join(repo, 'shadow-bin');
      fs.mkdirSync(shadow);
      for (const name of ['baton', 'handoff']) shim(shadow, name, lab);
      const failed = run(['shadow-bin', good], 'sync-consumers', parent);
      assert.equal(fs.readFileSync(carrier, 'utf8'), snapshot);
      assert.equal(failed.status, 1, failed.out);
      assert.match(failed.out, /CLI 可达性/);
      assert.match(failed.out, /裸 baton 与 handoff.*自愈/);
      assert.match(failed.out, /0\/1 个消费方实测通过/);
    } finally {
      fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
    }
  });
});

it('creating and pruning a sandbox release checkout leaves stable CLI entries intact', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-release-'));
  try {
    const main = path.join(home, 'main');
    const release = path.join(home, 'release');
    const bin = path.join(home, 'bin');
    fs.mkdirSync(main);
    fs.mkdirSync(bin);
    const env = { ...process.env, HOME: home, USERPROFILE: home, PATH: bin + path.delimiter + process.env.PATH };
    delete env.REASONWEAVE_DEV_ROOT;
    const git = (...args) => {
      const r = spawnSync('git', args, { cwd: main, env, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
    };
    git('init', '-q');
    for (const rel of new Set(['package.json', 'bin/version.mjs', 'bin/toolchain-dispatch.mjs', 'units/handoffs/path-boundary.mjs',
      'units/handoffs/shim-resolver.mjs', ...Object.values(PKG.bin)])) {
      fs.mkdirSync(path.dirname(path.join(main, rel)), { recursive: true });
      fs.copyFileSync(path.join(REPO_ROOT, rel), path.join(main, rel));
    }
    git('add', '.');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'fixture');
    for (const [name, rel] of Object.entries(PKG.bin)) {
      const target = path.join(main, rel);
      if (process.platform === 'win32') fs.writeFileSync(path.join(bin, name + '.cmd'), `@node "${target}" %*\r\n`);
      else fs.symlinkSync(target, path.join(bin, name));
    }
    const snapshot = () => fs.readdirSync(bin).sort().map(name => {
      const file = path.join(bin, name);
      return [name, fs.realpathSync(file), fs.lstatSync(file).mtimeMs];
    });
    const before = snapshot();
    git('worktree', 'add', '-q', '-b', 'release', release);
    const r = spawnSync(process.execPath, [path.join(release, PKG.bin.baton), 'link'], { cwd: release, env, encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Git worktree/);
    git('worktree', 'remove', release);
    assert.deepEqual(snapshot(), before);
  } finally {
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  }
});

it('worktree refuses ambiguous task paths before touching Git', () => {
  const r = spawnSync(process.execPath,[path.join(REPO_ROOT,PKG.bin['baton-worktree']),'prune','..'],{cwd:os.tmpdir(),encoding:'utf8'});
  assert.equal(r.status,1);
  assert.match(r.stderr,/ticket-id/);
});

it('delivery reports missing project policy as blocked JSON', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(),'rw-delivery-'));
  try {
    execSync('git init -q',{cwd});
    const r = spawnSync(process.execPath,[path.join(REPO_ROOT,PKG.bin['baton-worktree']),'delivery','--json'],{cwd,encoding:'utf8'});
    assert.equal(r.status,1,r.stderr);
    const result = JSON.parse(r.stdout);
    assert.deepEqual(result.blockers,['POLICY']);
    assert.equal(result.mergeAuthorized,false);
  } finally { fs.rmSync(cwd,{recursive:true,force:true}); }
});

it('Baton forward advertises policy allocation options', () => {
  const help = execSync('node units/handoffs/handoff.mjs forward --help',{cwd:REPO_ROOT,encoding:'utf8'});
  assert.match(help,/--scope/);
  assert.match(help,/--base/);
});

it('worktree exposes lease controls via the standard CLI', () => {
  const help = execSync('node units/worktree/worktree.mjs --help',{cwd:REPO_ROOT,encoding:'utf8'});
  assert.match(help,/pause\|resume\|renew/);
});

it('lab use exposes repo-scoped toolchain pinning contract', () => {
  const help = execSync('node bin/lab.mjs use --help', { cwd: REPO_ROOT, encoding: 'utf8' });
  assert.match(help, /--status/);
  assert.match(help, /--print-bin/);
  assert.match(help, /--exec/);
  const status = JSON.parse(execSync('node bin/lab.mjs use --status --json', { cwd: REPO_ROOT, encoding: 'utf8' }));
  assert.equal(status.engine, 'toolchain');
  assert.equal(status.fallback, false);
  assert.equal(status.version, PKG.version);
});
