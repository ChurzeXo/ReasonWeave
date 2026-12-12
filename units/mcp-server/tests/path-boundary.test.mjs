import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { isPathInside } from '../src/core/path-boundary.mjs';

test('MCP evidence path containment follows Windows casing and drive semantics', () => {
  assert.equal(isPathInside('C:\\Work\\Repo', 'c:\\work\\repo\\evidence.md', path.win32), true);
  assert.equal(isPathInside('C:\\Work\\Repo', 'C:\\Work\\Repository\\secret.md', path.win32), false);
  assert.equal(isPathInside('C:\\Work\\Repo', 'D:\\Work\\Repo\\secret.md', path.win32), false);
});
