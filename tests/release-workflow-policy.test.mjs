import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/publish-package.yml'), 'utf8');
const referenceWorkflow = fs.readFileSync(
  path.join(ROOT, 'docs/release-pipeline/.github/workflows/publish-package.yml'),
  'utf8',
);

function assertDispatchRecovery(doc, names) {
  const versionCheck = doc.indexOf(`- name: ${names.versionCheck}`);
  const recoveryCheck = doc.indexOf('- name: Validate workflow_dispatch recovery source');
  const nextStep = doc.indexOf(`- name: ${names.nextAfterRecovery}`);
  const publish = doc.indexOf(`- name: ${names.publish}`);

  assert.ok(versionCheck >= 0, `workflow must keep ${names.versionCheck}`);
  assert.ok(recoveryCheck > versionCheck, 'recovery validation must follow version resolution');
  assert.ok(nextStep > recoveryCheck, `recovery validation must run before ${names.nextAfterRecovery}`);
  assert.ok(publish > recoveryCheck, 'recovery validation must run before npm publish');

  const preflight = doc.slice(recoveryCheck, nextStep);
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
}

test('workflow_dispatch recovery validates the published tag before any package publish', () => {
  assertDispatchRecovery(workflow, {
    versionCheck: 'Version consistency (tag vs package.json)',
    nextAfterRecovery: 'Link CLIs',
    publish: 'Publish to npm (idempotent)',
  });
});

test('release workflow serializes publishing and finishes with --wait verification', () => {
  assert.match(workflow, /concurrency:\n(?:  #.*\n)?  group: publish-package\n  cancel-in-progress: false/);
  assert.match(workflow, /name: Verify five release objects[\s\S]*release verify "\$\{\{ steps\.ver\.outputs\.version \}\}" --wait/);
  assert.doesNotMatch(workflow, /continue-on-error\s*:\s*true/);
  assert.doesNotMatch(workflow, /\|\|\s*true/);
  assert.match(workflow, /INPUT_VERSION: \$\{\{ inputs\.version \}\}/);
  assert.match(workflow, /VERSION="\$INPUT_VERSION"/);
});

test('reusable release pipeline template enforces the same dispatch recovery guard', () => {
  assertDispatchRecovery(referenceWorkflow, {
    versionCheck: 'Version consistency + semver validation',
    nextAfterRecovery: 'Run tests',
    publish: 'Publish to npm (idempotent)',
  });
  assert.match(referenceWorkflow, /concurrency:\n(?:  #.*\n)?  group: publish-package\n  cancel-in-progress: false/);
  assert.doesNotMatch(referenceWorkflow, /continue-on-error\s*:\s*true/);
  assert.doesNotMatch(referenceWorkflow, /\|\|\s*true/);
});
