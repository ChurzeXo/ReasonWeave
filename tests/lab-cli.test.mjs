import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { detectOutdatedCapabilityNotes } from '../scripts/sync-capability-check.mjs';

const LAB_BIN = path.resolve('bin/lab.mjs');
const PKG_VERSION = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')).version;

describe('bin/lab.mjs: list tiers/pointers, path resolution & cross-platform unit routing', () => {
  it('node bin/lab.mjs path preflight resolves from external cwd without global shim', () => {
    const out = execFileSync(process.execPath, [LAB_BIN, 'path', 'preflight'], {
      cwd: os.tmpdir(),
      encoding: 'utf8',
    }).trim();
    assert.ok(out.endsWith(path.join('units', 'preflight')), `Unexpected path: ${out}`);
    assert.ok(fs.existsSync(out));
  });

  it('lab list --json classifies core/optional and detects adopted units in a consumer repo', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-list-consumer-'));
    try {
      // Simulate Tappy-like partial adoption: handoffs + preflight + adr + backlog + orphan + review-gate
      fs.mkdirSync(path.join(tmpDir, '.handoffs'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'scripts'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, 'scripts', 'preflight.sh'), '#!/bin/bash\n');
      fs.writeFileSync(path.join(tmpDir, '.semgrepignore'), 'node_modules/\n');
      fs.mkdirSync(path.join(tmpDir, 'docs', 'backlogs'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'group', 'architecture', 'adr'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, '.githooks', 'pre-commit.d'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, '.githooks', 'pre-commit.d', '30-orphan-guard'), '');

      const res = JSON.parse(execFileSync(
        process.execPath,
        [LAB_BIN, 'list', '--json', '--dir', tmpDir],
        { cwd: os.tmpdir(), encoding: 'utf8' }
      ));

      assert.equal(res.version, PKG_VERSION);
      assert.equal(res.engine, 'lab-list');
      assert.equal(res.summary.total, 11);
      assert.equal(res.summary.adopted, 6);

      const byName = Object.fromEntries(res.units.map(u => [u.name, u]));
      assert.equal(byName.handoffs.adopted, true);
      assert.equal(byName.preflight.adopted, true);
      assert.equal(byName.playbook.adopted, false);
      assert.equal(byName.handoffs.tier, 'core');
      assert.equal(byName.playbook.tier, 'optional');

      // --pointers generates concise Markdown table ONLY for adopted units
      const pointers = execFileSync(
        process.execPath,
        [LAB_BIN, 'list', '--pointers', '--dir', tmpDir],
        { cwd: os.tmpdir(), encoding: 'utf8' }
      );
      assert.match(pointers, /`handoffs`/);
      assert.match(pointers, /`preflight`/);
      assert.match(pointers, /`orphan`/);
      assert.doesNotMatch(pointers, /`playbook`/);
      assert.doesNotMatch(pointers, /`worktree`/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('routes backlog, preflight, adr, and review-gate doctor via cross-platform Node CLIs', () => {
    for (const unit of ['backlog', 'preflight', 'adr']) {
      const ver = execFileSync(process.execPath, [LAB_BIN, unit, '--version'], {
        cwd: os.tmpdir(),
        encoding: 'utf8',
      }).trim();
      assert.ok(ver.includes(PKG_VERSION), `${unit} --version output "${ver}" missing ${PKG_VERSION}`);
    }

    const doc = JSON.parse(execFileSync(process.execPath, [LAB_BIN, 'review-gate', 'doctor', '--json'], {
      cwd: os.tmpdir(),
      encoding: 'utf8',
    }));
    assert.ok(['opengrep', 'fallback-ruff-bandit', 'none'].includes(doc.engine));
  });

  it('lab doctor --mcp detects duplicate mounts, naming conflicts, and invalid command paths', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-mcp-doctor-'));
    try {
      const validScript = path.resolve('units/mcp-server/mcp-server.mjs');
      const cfg1 = path.join(tmpDir, 'cursor-mcp.json');
      const cfg2 = path.join(tmpDir, 'claude.json');

      fs.writeFileSync(cfg1, JSON.stringify({
        mcpServers: {
          reasonweave: { command: process.execPath, args: [validScript, 'start'] },
          'rw-dup': { command: process.execPath, args: [validScript, 'start'] },
        },
      }));

      fs.writeFileSync(cfg2, JSON.stringify({
        projects: {
          '/tmp/proj': {
            mcpServers: {
              'rw-mcp': { command: '/nonexistent/bin/rw-mcp-missing', args: ['start'] },
            },
          },
        },
      }));

      const res = spawnSync(
        process.execPath,
        [LAB_BIN, 'doctor', '--mcp', '--json'],
        {
          cwd: os.tmpdir(),
          encoding: 'utf8',
          env: {
            ...process.env,
            LAB_MCP_CONFIGS: `${cfg1}${path.delimiter}${cfg2}`,
          },
        }
      );

      assert.equal(res.status, 1, 'Should exit 1 when invalid command path exists');
      const report = JSON.parse(res.stdout);
      assert.equal(report.ok, false);
      assert.equal(report.total_servers, 3);
      assert.ok(report.issues.some(i => i.type === 'invalid_command_path' && i.server === 'rw-mcp'));
      assert.ok(report.warnings.some(w => w.type === 'duplicate_mount'));
      assert.ok(report.warnings.some(w => w.type === 'multi_instance_naming_conflict'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('detectOutdatedCapabilityNotes flags stale orphan pyproject.toml and hardcoded lab paths', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-sync-cap-'));
    try {
      fs.writeFileSync(path.join(tmpDir, 'AGENTS.md'), [
        '# Project',
        '- Note: orphan check-deps 暂不支持 pyproject.toml',
        '- Guide: ~/Documents/lab/handoffs/README.md',
      ].join('\n'));
      const findings = detectOutdatedCapabilityNotes(tmpDir);
      assert.equal(findings.length, 2);
      assert.ok(findings.some(f => f.id === 'orphan-pyproject-outdated' && f.line === 2));
      assert.ok(findings.some(f => f.id === 'hardcoded-lab-path' && f.line === 3));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

it('reports a Codex ReasonWeave script mismatch without claiming unrelated MCP servers', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-mcp-'));
  try {
    const config = path.join(home, 'config.toml');
    const other = path.join(home, 'mcp-server.mjs');
    fs.writeFileSync(other, '');
    fs.writeFileSync(config, ['reasonweave', 'unrelated'].map(name =>
      `[mcp_servers.${name}]\ncommand = ${JSON.stringify(process.execPath)}\nargs = ${JSON.stringify([other, 'start'])}\n`
    ).join('\n'));
    const r = spawnSync(process.execPath, [LAB_BIN, 'doctor', '--mcp', '--json'], {
      cwd: home, encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home, LAB_MCP_CONFIGS: config },
    });
    assert.equal(r.status, 1);
    assert.deepEqual(JSON.parse(r.stdout).issues.map(i => [i.type, i.server]), [['engine_mismatch', 'reasonweave']]);
  } finally {
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  }
});
