import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/publish-package.yml'), 'utf8');

test('workflow_dispatch recovery validates tag, main version and ancestry before tests or publish', () => {
  const versionCheck = workflow.indexOf('- name: Version consistency + semver validation');
  const recoveryCheck = workflow.indexOf('- name: Validate workflow_dispatch recovery source');
  const runTests = workflow.indexOf('- name: Run tests');
  const publish = workflow.indexOf('- name: Publish to npm (idempotent)');

  assert.ok(versionCheck >= 0, 'version check must remain in the workflow');
  assert.ok(recoveryCheck > versionCheck, 'recovery validation must follow version resolution');
  assert.ok(runTests > recoveryCheck, 'recovery validation must run before tests');
  assert.ok(publish > recoveryCheck, 'recovery validation must run before npm publish');

  const preflight = workflow.slice(recoveryCheck, runTests);
  for (const requirement of [
    "if: github.event_name == 'workflow_dispatch'",
    'refs/heads/main',
    'refs/tags/v${TARGET_VERSION}',
    'origin/main:package.json',
    'refs/tags/v${TARGET_VERSION}^{commit}',
    'git merge-base --is-ancestor',
    'git checkout --detach "$TAG_COMMIT"',
  ]) {
    assert.ok(preflight.includes(requirement), `dispatch recovery must enforce ${requirement}`);
  }
});

test('workflow serializes publishing and keeps hard gates fail-closed', () => {
  assert.match(workflow, /concurrency:\n(?:  #.*\n)?  group: publish-package\n  cancel-in-progress: false/);
  assert.match(workflow, /name: Verify release objects[\s\S]*verify-release\.mjs "\$\{\{ steps\.ver\.outputs\.version \}\}" --wait/);
  assert.doesNotMatch(workflow, /continue-on-error\s*:\s*true/);
  assert.doesNotMatch(workflow, /\|\|\s*true/);
});
