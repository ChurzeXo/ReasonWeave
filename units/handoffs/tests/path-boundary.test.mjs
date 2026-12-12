import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { isPathInside } from '../path-boundary.mjs';

test('Windows path containment ignores drive and directory casing', () => {
  assert.equal(isPathInside('C:\\Work\\Repo', 'c:\\work\\repo\\units', path.win32), true);
  assert.equal(isPathInside('C:\\Work\\Repo', 'C:\\Work\\Repository', path.win32), false);
});

test('Windows path containment rejects traversal and other drives', () => {
  assert.equal(isPathInside('C:\\Work\\Repo', 'C:\\Work\\Repo\\..\\Secret', path.win32), false);
  assert.equal(isPathInside('C:\\Work\\Repo', 'D:\\Work\\Repo', path.win32), false);
});

test('POSIX path containment accepts descendants and rejects sibling prefixes', () => {
  assert.equal(isPathInside('/work/repo', '/work/repo/units'), true);
  assert.equal(isPathInside('/work/repo', '/work/repository'), false);
});
