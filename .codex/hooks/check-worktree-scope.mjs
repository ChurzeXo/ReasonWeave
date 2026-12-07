#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

function deny(reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }));
}

function extractPaths(patch) {
  const paths = new Set();
  for (const match of patch.matchAll(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm)) paths.add(match[1].trim());
  for (const match of patch.matchAll(/^\*\*\* Move to: (.+)$/gm)) paths.add(match[1].trim());
  return [...paths];
}

let event;
try {
  event = JSON.parse(fs.readFileSync(0, 'utf8'));
} catch {
  deny('Scope guard could not parse Codex hook input; edit blocked.');
  process.exit(0);
}
if (event.hook_event_name !== 'PreToolUse' || event.tool_name !== 'apply_patch') process.exit(0);

const patch = event.tool_input?.command;
if (typeof patch !== 'string') {
  deny('Scope guard could not read the apply_patch payload; edit blocked.');
  process.exit(0);
}
const files = extractPaths(patch);
if (files.length === 0) {
  deny('Scope guard found no target paths in the patch; edit blocked.');
  process.exit(0);
}
if (files.some((file) => file.includes(','))) {
  deny('A target path contains a comma, which the Scope CLI cannot represent safely; split or rename the path.');
  process.exit(0);
}

const cwd = event.cwd;
if (typeof cwd !== 'string' || !cwd.trim()) {
  deny('Scope guard could not read the Codex worktree path; edit blocked.');
  process.exit(0);
}
const rootResult = spawnSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
if (rootResult.status !== 0 || !rootResult.stdout.trim()) {
  deny('Scope guard could not identify the Git worktree; edit blocked.');
  process.exit(0);
}
const repoRoot = rootResult.stdout.trim();
const cli = path.join(repoRoot, 'units', 'worktree', 'worktree.mjs');
for (const file of files) {
  const result = spawnSync(process.execPath, [
    cli, 'scope', 'check', '--path', repoRoot, '--files', file,
    '--require-scope', '--protect-main', '--allow-main', 'docs/**,*.md', '--json',
  ], { cwd: repoRoot, encoding: 'utf8' });
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || 'Scope validation failed.').trim().slice(0, 1200);
    deny(`Worktree Scope blocked this edit: ${detail}`);
    process.exit(0);
  }
}
process.exit(0);
