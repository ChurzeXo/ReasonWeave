import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { extractReleaseNotes } from '../scripts/extract-release-notes.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const script = path.resolve(HERE, '..', 'scripts', 'extract-release-notes.mjs');

const CHANGELOG = `# Release Notes

## [2.11.1] - 2026-12-09

### ① 摘要
发布改造。

### ② 变更
- 单一 tag 入口。

## [2.11.0] - 2026-12-09

### ① 摘要
上一版。
`;

test('提取对应版本段并剥除标题行', () => {
  const r = extractReleaseNotes('2.11.1', CHANGELOG);
  assert.equal(r.ok, true);
  assert.ok(r.body.startsWith('### ① 摘要'));
  assert.ok(r.body.includes('单一 tag 入口'));
  assert.ok(!r.body.includes('[2.11.0]'), '不得越段带入下一版本内容');
});

test('带 v 前缀版本号可正常匹配', () => {
  const r = extractReleaseNotes('v2.11.0', CHANGELOG);
  assert.equal(r.ok, true);
  assert.ok(r.body.includes('上一版'));
});

test('缺失段报错', () => {
  const r = extractReleaseNotes('9.9.9', CHANGELOG);
  assert.equal(r.ok, false);
  assert.match(r.error, /缺少 \[9\.9\.9\] 段/);
});

test('空段报错', () => {
  const empty = '# Notes\n\n## [1.0.0] - 2026-01-01\n\n## [0.9.0] - 2025-01-01\n\n内容\n';
  const r = extractReleaseNotes('1.0.0', empty);
  assert.equal(r.ok, false);
  assert.match(r.error, /段为空/);
});

test('空版本号报错', () => {
  const r = extractReleaseNotes('', CHANGELOG);
  assert.equal(r.ok, false);
});

test('CLI 对真实 CHANGELOG 文件工作', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'extract-notes-'));
  const file = path.join(dir, 'CHANGELOG.md');
  fs.writeFileSync(file, CHANGELOG);
  const out = execFileSync('node', [script, '2.11.1', '--file', file], { encoding: 'utf8' });
  assert.match(out, /单一 tag 入口/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('CLI 缺失段退出码 1', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'extract-notes-'));
  const file = path.join(dir, 'CHANGELOG.md');
  fs.writeFileSync(file, CHANGELOG);
  let r;
  try {
    execFileSync('node', [script, '9.9.9', '--file', file], { encoding: 'utf8' });
    assert.fail('应非零退出');
  } catch (err) {
    r = String(err.stdout || '') + String(err.stderr || '');
  }
  assert.match(r, /缺少 \[9\.9\.9\] 段/);
  fs.rmSync(dir, { recursive: true, force: true });
});
