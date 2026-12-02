import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { OrphanDepsSolver } from '../core/orphan-deps.mjs';

describe('OrphanDepsSolver & Secrets Scanner (ADR-0011 / ADR-0012)', () => {
  test('detects orphan dependencies in Python requirements.txt', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orphan-py-'));
    try {
      fs.writeFileSync(
        path.join(tmpDir, 'requirements.txt'),
        'requests>=2.28.0\nflask==2.3.0\nnumpy\npython-dotenv>=1.0.0\n'
      );
      fs.writeFileSync(
        path.join(tmpDir, 'main.py'),
        'import requests\nfrom dotenv import load_dotenv\nload_dotenv()\n'
      );

      // 初始化临时 git 仓库以供 getTrackedFiles 识别
      execSync('git init && git add .', { cwd: tmpDir, stdio: 'pipe' });

      const solver = new OrphanDepsSolver({ repoDir: tmpDir });
      const results = await solver.scan();

      assert.equal(results.length, 1);
      const pyResult = results[0];
      assert.equal(pyResult.manifest, 'requirements.txt');
      assert.equal(pyResult.total_declared, 4);
      // flask 与 numpy 未导入，requests 与 python-dotenv (dotenv) 应被保留
      assert.ok(pyResult.orphans.includes('flask'));
      assert.ok(pyResult.orphans.includes('numpy'));
      assert.equal(pyResult.orphans.length, 2);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('detects orphan dependencies in Node package.json', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orphan-node-'));
    try {
      fs.writeFileSync(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({
          name: 'test-app',
          dependencies: {
            lodash: '^4.17.21',
            express: '^4.18.2',
            chalk: '^5.0.0'
          }
        }, null, 2)
      );
      fs.writeFileSync(
        path.join(tmpDir, 'index.mjs'),
        'import _ from "lodash";\nconsole.log(_);\n'
      );

      execSync('git init && git add .', { cwd: tmpDir, stdio: 'pipe' });

      const solver = new OrphanDepsSolver({ repoDir: tmpDir });
      const results = await solver.scan();

      assert.equal(results.length, 1);
      const nodeResult = results[0];
      assert.equal(nodeResult.manifest, 'package.json');
      assert.equal(nodeResult.total_declared, 3);
      assert.ok(nodeResult.orphans.includes('express'));
      assert.ok(nodeResult.orphans.includes('chalk'));
      assert.ok(!nodeResult.orphans.includes('lodash'));
      assert.equal(nodeResult.orphans.length, 2);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('scanSecrets detects real high-entropy tokens and ignores dummy placeholders', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'secrets-test-'));
    try {
      fs.writeFileSync(
        path.join(tmpDir, 'config.py'),
        '# Valid high-entropy fake token\n' +
        'ghp_token = "ghp_1234567890abcdefghijklmnopqrstuvwxyz"\n' +
        '# Placeholder token should be ignored\n' +
        'dummy_token = "your-token-here"\n' +
        'test_key = "dummy_key_placeholder"\n'
      );

      execSync('git init && git add .', { cwd: tmpDir, stdio: 'pipe' });

      const solver = new OrphanDepsSolver({ repoDir: tmpDir });
      const findings = solver.scanSecrets();

      assert.equal(findings.length, 1);
      assert.equal(findings[0].file, 'config.py');
      assert.match(findings[0].match, /ghp_1234567890/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('CLI --strict gate exits with code 1 upon findings', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-gate-'));
    const cliPath = path.resolve('units/orphan/bin/lab-orphan.mjs');

    try {
      fs.writeFileSync(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({
          name: 'gate-test',
          dependencies: { unused_pkg: '^1.0.0' }
        }, null, 2)
      );
      fs.writeFileSync(path.join(tmpDir, 'index.js'), 'console.log("hello");\n');
      execSync('git init && git add .', { cwd: tmpDir, stdio: 'pipe' });

      // 无 --strict 时 exit 0
      assert.doesNotThrow(() => {
        execSync(`node "${cliPath}" check-deps`, { cwd: tmpDir, stdio: 'pipe' });
      });

      // 带 --strict 时触发门禁 exit 1
      assert.throws(() => {
        execSync(`node "${cliPath}" check-deps --strict`, { cwd: tmpDir, stdio: 'pipe' });
      }, (err) => err.status === 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('detects nested mcp-server/pyproject.toml (PEP 621), optional deps, uv.lock, and multi-line/alias/dynamic Python imports', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orphan-tappy-py-'));
    try {
      fs.mkdirSync(path.join(tmpDir, 'mcp-server', 'src'), { recursive: true });
      fs.writeFileSync(
        path.join(tmpDir, 'mcp-server', 'pyproject.toml'),
        [
          '[project]',
          'name = "tappy-mcp"',
          'version = "0.1.0"',
          'dependencies = [',
          '  "httpx>=0.27.0",',
          '  "pyyaml[full]>=6.0", # inline comment',
          '  "pydantic-settings>=2.2.0; python_version >= \'3.10\'",',
          '  "unused-runtime-pkg>=1.0.0",',
          ']',
          '',
          '[project.optional-dependencies]',
          'dev = [',
          '  "pytest>=8.0",',
          '  "ruff>=0.4.0",',
          ']',
        ].join('\n')
      );
      fs.writeFileSync(path.join(tmpDir, 'mcp-server', 'uv.lock'), 'version = 1\n');
      fs.writeFileSync(
        path.join(tmpDir, 'mcp-server', 'src', 'server.py'),
        [
          'import importlib',
          'import yaml as y',
          'from httpx import (',
          '    AsyncClient,',
          '    Timeout,',
          ')',
          'settings_mod = importlib.import_module("pydantic_settings")',
        ].join('\n')
      );

      execSync('git init && git add .', { cwd: tmpDir, stdio: 'pipe' });

      const solver = new OrphanDepsSolver({ repoDir: tmpDir });
      const report = await solver.scanDetailed();

      assert.equal(report.summary.scanned_count, 1);
      assert.equal(report.summary.skipped_count, 1);
      assert.equal(report.skipped[0].manifest, 'mcp-server/uv.lock');

      const py = report.scanned[0];
      assert.equal(py.manifest, 'mcp-server/pyproject.toml');
      assert.equal(py.format, 'pyproject.toml');
      assert.deepEqual(py.orphans, ['unused-runtime-pkg']);
      assert.equal(py.active_imported, 3);
      assert.ok(py.optional_declared.includes('pytest'));
      assert.ok(py.optional_orphans.includes('pytest'));

      // --include-optional merges optional orphans
      const withOpt = await solver.scanDetailed({ includeOptional: true });
      assert.ok(withOpt.scanned[0].orphans.includes('pytest'));
      assert.ok(withOpt.scanned[0].orphans.includes('unused-runtime-pkg'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('parses Poetry & uv dependency-groups with CRLF line endings', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orphan-poetry-crlf-'));
    try {
      const toml = [
        '[tool.poetry.dependencies]',
        'python = "^3.11"',
        'fastapi = "^0.110.0"',
        'orphan-poetry = "^1.0.0"',
        '',
        '[dependency-groups]',
        'dev = [',
        '  { include-group = "lint" },',
        '  "pytest>=8.0",',
        ']',
      ].join('\r\n');
      fs.writeFileSync(path.join(tmpDir, 'pyproject.toml'), toml);
      fs.writeFileSync(path.join(tmpDir, 'app.py'), 'from fastapi import FastAPI\r\n');
      execSync('git init && git add .', { cwd: tmpDir, stdio: 'pipe' });

      const solver = new OrphanDepsSolver({ repoDir: tmpDir });
      const report = await solver.scanDetailed();

      assert.equal(report.scanned.length, 1);
      const entry = report.scanned[0];
      assert.ok(!entry.declared.includes('python'));
      assert.ok(entry.declared.includes('fastapi'));
      assert.deepEqual(entry.orphans, ['orphan-poetry']);
      assert.deepEqual(entry.optional_declared, ['pytest']);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('forceRegexFallback sets honest fallback metadata and still parses multi-line/alias imports', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orphan-regex-fb-'));
    try {
      fs.writeFileSync(
        path.join(tmpDir, 'pyproject.toml'),
        '[project]\nname = "fb"\ndependencies = ["httpx", "pyyaml", "pydantic-settings", "unused"]\n'
      );
      fs.writeFileSync(
        path.join(tmpDir, 'main.py'),
        'import yaml as y, importlib\r\nfrom httpx import (\r\n  AsyncClient\r\n)\r\nimportlib.import_module("pydantic_settings")\r\n'
      );
      execSync('git init && git add .', { cwd: tmpDir, stdio: 'pipe' });

      const solver = new OrphanDepsSolver({ repoDir: tmpDir, forceRegexFallback: true });
      const report = await solver.scanDetailed();

      assert.equal(report.engine.python, 'regex-fallback');
      assert.equal(report.engine.fallback, true);
      assert.deepEqual(report.scanned[0].orphans, ['unused']);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('CLI check-deps --json outputs structured metadata and --strict blocks unsupported or empty coverage', () => {
    const cliPath = path.resolve('units/orphan/bin/lab-orphan.mjs');

    // 1. JSON schema on repo with pyproject.toml + uv.lock
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orphan-json-'));
    try {
      fs.writeFileSync(
        path.join(tmpDir, 'pyproject.toml'),
        '[project]\nname = "ok"\ndependencies = ["requests"]\n'
      );
      fs.writeFileSync(path.join(tmpDir, 'uv.lock'), 'version = 1\n');
      fs.writeFileSync(path.join(tmpDir, 'run.py'), 'import requests\n');
      execSync('git init && git add .', { cwd: tmpDir, stdio: 'pipe' });

      const out = execSync(`node "${cliPath}" check-deps --json`, { cwd: tmpDir, encoding: 'utf8' });
      const parsed = JSON.parse(out);
      assert.ok(parsed.version);
      assert.ok(['python-ast', 'regex-fallback'].includes(parsed.engine.python));
      assert.equal(typeof parsed.engine.fallback, 'boolean');
      assert.equal(parsed.summary.scanned_count, 1);
      assert.equal(parsed.summary.skipped_count, 1);
      assert.equal(parsed.summary.unsupported_count, 0);
      assert.equal(parsed.summary.total_orphans, 0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    // 2. --strict blocks unsupported manifest (Cargo.toml) with exit 1
    const tmpUnsupported = fs.mkdtempSync(path.join(os.tmpdir(), 'orphan-unsup-'));
    try {
      fs.writeFileSync(path.join(tmpUnsupported, 'Cargo.toml'), '[package]\nname = "demo"\n');
      execSync('git init && git add .', { cwd: tmpUnsupported, stdio: 'pipe' });
      assert.throws(() => {
        execSync(`node "${cliPath}" check-deps --strict`, { cwd: tmpUnsupported, stdio: 'pipe' });
      }, (err) => err.status === 1);
    } finally {
      fs.rmSync(tmpUnsupported, { recursive: true, force: true });
    }

    // 3. --strict blocks 0 manifest coverage (no false green) with exit 1
    const tmpEmpty = fs.mkdtempSync(path.join(os.tmpdir(), 'orphan-empty-'));
    try {
      fs.writeFileSync(path.join(tmpEmpty, 'main.py'), 'print("hi")\n');
      execSync('git init && git add .', { cwd: tmpEmpty, stdio: 'pipe' });
      assert.throws(() => {
        execSync(`node "${cliPath}" check-deps --strict`, { cwd: tmpEmpty, stdio: 'pipe' });
      }, (err) => err.status === 1);
    } finally {
      fs.rmSync(tmpEmpty, { recursive: true, force: true });
    }
  });
});
