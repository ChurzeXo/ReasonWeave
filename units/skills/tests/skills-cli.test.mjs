import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLI_PATH = path.resolve(__dirname, '..', 'skills.mjs');
const VERSION_FILE = path.resolve(__dirname, '..', 'VERSION.md');

function readVersion() {
  const content = fs.readFileSync(VERSION_FILE, 'utf8').trim();
  const m = content.match(/v?(\d+\.\d+\.\d+)/);
  return m ? m[1] : '0.1.0';
}

function createSandbox() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reasonweave-skills-test-'));
  return {
    dir: tmp,
    cleanup: () => {
      try {
        fs.rmSync(tmp, { recursive: true, force: true });
      } catch {}
    },
  };
}

describe('units/skills: CLI 物理契约与沙箱安装测试 (ADR-0013 / ADR-0015)', () => {
  const expectedVersion = readVersion();

  it('支持 --version 与 -v 选项，且版本与 VERSION.md 严格一致', () => {
    const out1 = execFileSync(process.execPath, [CLI_PATH, '--version'], { encoding: 'utf8' }).trim();
    assert.equal(out1, `v${expectedVersion}`);

    const out2 = execFileSync(process.execPath, [CLI_PATH, '-v'], { encoding: 'utf8' }).trim();
    assert.equal(out2, `v${expectedVersion}`);
  });

  it('支持 --help 与 -h 选项，退出码为 0', () => {
    const out1 = execFileSync(process.execPath, [CLI_PATH, '--help'], { encoding: 'utf8' });
    assert.match(out1, /ReasonWeave Skills CLI/);
    assert.match(out1, /用法:/);

    const out2 = execFileSync(process.execPath, [CLI_PATH, '-h'], { encoding: 'utf8' });
    assert.match(out2, /ReasonWeave Skills CLI/);
  });

  it('在外部工作区 (cwd: /tmp) 运行 list 正常输出且退出码为 0', () => {
    const out = execFileSync(process.execPath, [CLI_PATH, 'list'], {
      cwd: os.tmpdir(),
      encoding: 'utf8',
    });
    assert.match(out, /systematic-debugging/);
    assert.match(out, /test-driven-development/);
    assert.match(out, /verification-before-completion/);
    assert.match(out, /brainstorming/);
  });

  it('check 子命令通过且 Exit 0', () => {
    const out = execFileSync(process.execPath, [CLI_PATH, 'check'], { encoding: 'utf8' });
    assert.match(out, /正在核验官方微观技能规范/);
    assert.match(out, /✅ systematic-debugging/);
  });

  it('install --project 在沙箱中正确挂载 .agents/skills/ 软链', () => {
    const sandbox = createSandbox();
    try {
      execFileSync(process.execPath, [CLI_PATH, 'install', '--project'], {
        cwd: sandbox.dir,
        encoding: 'utf8',
      });

      const installedSkillsDir = path.join(sandbox.dir, '.agents', 'skills');
      assert.ok(fs.existsSync(installedSkillsDir));

      const installed = fs.readdirSync(installedSkillsDir);
      assert.ok(installed.includes('systematic-debugging'));
      assert.ok(installed.includes('test-driven-development'));

      const skillFile = path.join(installedSkillsDir, 'systematic-debugging', 'SKILL.md');
      assert.ok(fs.existsSync(skillFile));
    } finally {
      sandbox.cleanup();
    }
  });

  it('install --client claude-code 将技能挂载到 .claude/skills/，作为宿主原生斜杠技能', () => {
    const sandbox = createSandbox();
    try {
      execFileSync(process.execPath, [CLI_PATH, 'install', '--project', '--client', 'claude-code'], {
        cwd: sandbox.dir,
        encoding: 'utf8',
      });
      const installed = path.join(sandbox.dir, '.claude', 'skills');
      for (const name of ['rw-start', 'rw-close', 'rw-audit', 'rw-audit-matrix']) {
        const skillDir = path.join(installed, name);
        assert.ok(fs.lstatSync(skillDir).isSymbolicLink());
        assert.ok(fs.existsSync(path.join(skillDir, 'SKILL.md')));
      }
    } finally {
      sandbox.cleanup();
    }
  });

  it('install 拒绝覆盖同名消费方技能并保留原内容', () => {
    const sandbox = createSandbox();
    try {
      const protectedSkill = path.join(sandbox.dir, '.claude', 'skills', 'rw-start');
      fs.mkdirSync(protectedSkill, { recursive: true });
      fs.writeFileSync(path.join(protectedSkill, 'SKILL.md'), 'consumer-owned');
      const result = spawnSync(process.execPath, [CLI_PATH, 'install', '--client', 'claude-code'], {
        cwd: sandbox.dir,
        encoding: 'utf8',
      });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /拒绝覆盖/);
      assert.equal(fs.readFileSync(path.join(protectedSkill, 'SKILL.md'), 'utf8'), 'consumer-owned');
      assert.equal(fs.existsSync(path.join(sandbox.dir, '.claude', 'skills', 'brainstorming')), false,
        '发现冲突时应在写入任何官方 Skill 前失败');
    } finally {
      sandbox.cleanup();
    }
  });

  it('install --copy 在沙箱中完成物理拷贝', () => {
    const sandbox = createSandbox();
    try {
      execFileSync(process.execPath, [CLI_PATH, 'install', '--project', '--copy'], {
        cwd: sandbox.dir,
        encoding: 'utf8',
      });

      const skillDir = path.join(sandbox.dir, '.agents', 'skills', 'brainstorming');
      const stat = fs.lstatSync(skillDir);
      assert.ok(!stat.isSymbolicLink(), '应当为物理目录而非软链');
      assert.ok(fs.existsSync(path.join(skillDir, 'SKILL.md')));
    } finally {
      sandbox.cleanup();
    }
  });

  it('Fail-Closed 守卫：install --help / brief --help 不写入磁盘，未知选项退出 2', () => {
    const sandbox = createSandbox();
    try {
      const helpInstall = execFileSync(process.execPath, [CLI_PATH, 'install', '--help'], {
        cwd: sandbox.dir,
        encoding: 'utf8',
      });
      assert.match(helpInstall, /ReasonWeave Skills CLI/);
      assert.deepEqual(fs.readdirSync(sandbox.dir), []);

      const helpBrief = execFileSync(process.execPath, [CLI_PATH, 'brief', '--help'], {
        cwd: sandbox.dir,
        encoding: 'utf8',
      });
      assert.match(helpBrief, /task-brief/);

      const unknownFlag = spawnSync(process.execPath, [CLI_PATH, 'install', '--dry-run'], {
        cwd: sandbox.dir,
        encoding: 'utf8',
      });
      assert.equal(unknownFlag.status, 2);
      assert.deepEqual(fs.readdirSync(sandbox.dir), []);
    } finally {
      sandbox.cleanup();
    }
  });
});
