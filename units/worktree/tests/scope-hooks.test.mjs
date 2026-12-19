import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const WORKTREE_BIN = path.join(ROOT, 'units/worktree/worktree.mjs');
const HOOK_BIN = path.join(ROOT, 'units/worktree/hooks/scope-hook.mjs');
const CODEX_HOOK_BIN = path.join(ROOT, '.codex/hooks/check-worktree-scope.mjs');
const SCOPE_ARGS = ['--require-scope', '--protect-main', '--allow-main', 'docs/**,*.md'];

function initRepo() {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-scope-hook-'));
  execFileSync('git', ['init', '-b', 'main'], { cwd: repo, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repo, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repo, stdio: 'pipe' });
  fs.writeFileSync(path.join(repo, 'README.md'), '# Fixture\n');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src', 'app.js'), 'export const app = true;\n');
  execFileSync('git', ['add', 'README.md', 'src/app.js'], { cwd: repo, stdio: 'pipe' });
  execFileSync('git', ['commit', '-m', 'fixture'], { cwd: repo, stdio: 'pipe' });
  const allocate = spawnSync(process.execPath, [WORKTREE_BIN, 'allocate', 'HOOK-FIXTURE', '--scope', 'src/**'], {
    cwd: repo,
    encoding: 'utf8',
  });
  assert.equal(allocate.status, 0, allocate.stderr);
  return { repo, worktree: path.join(repo, '.worktrees', 'HOOK-FIXTURE') };
}

function payloadFor(host, cwd, file) {
  if (host === 'codex') {
    return {
      hook_event_name: 'PreToolUse',
      tool_name: 'apply_patch',
      tool_input: { command: `*** Begin Patch\n*** Update File: ${file}\n@@\n-old\n+new\n*** End Patch` },
      cwd,
    };
  }
  if (host === 'workbuddy') {
    return {
      hook_event_name: 'PreToolUse',
      tool_name: 'Write',
      tool_input: { file_path: file, content: 'new' },
      cwd,
    };
  }
  return {
    hookEventName: 'PreToolUse',
    toolCall: { name: 'write_file', args: { Path: file, Content: 'new' } },
    cwd,
    workspacePaths: [cwd],
  };
}

function runHook(host, event) {
  const script = host === 'codex' ? CODEX_HOOK_BIN : HOOK_BIN;
  const hostArgs = host === 'codex' ? [] : ['--host', host];
  return spawnSync(process.execPath, [script, ...hostArgs, ...SCOPE_ARGS], {
    cwd: event.cwd,
    input: JSON.stringify(event),
    encoding: 'utf8',
  });
}

function mcpPayloadFor(host, cwd, file, operation = 'write_file') {
  if (host === 'codex') {
    return {
      hook_event_name: 'PreToolUse',
      tool_name: `mcp__filesystem__${operation}`,
      tool_input: { path: file, content: 'new' },
      cwd,
    };
  }
  if (host === 'workbuddy') {
    return {
      hook_event_name: 'PreToolUse',
      tool_name: `mcp_filesystem_${operation}`,
      tool_input: { path: file, content: 'new' },
      cwd,
    };
  }
  return {
    hookEventName: 'PreToolUse',
    toolCall: {
      name: 'call_mcp_tool',
      args: { ServerName: 'filesystem', ToolName: operation, Arguments: { path: file, content: 'new' } },
    },
    cwd,
    workspacePaths: [cwd],
  };
}

function isDenied(host, result) {
  if (host === 'workbuddy') return result.status === 2;
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout || '{}');
  if (host === 'codex') return output.hookSpecificOutput?.permissionDecision === 'deny';
  return output.decision === 'deny';
}

describe('worktree scope pre-write host adapters', () => {
  it('ships valid host config templates that match their native file and MCP writer names', () => {
    const templates = [
      ['codex.hooks.json', /apply_patch/, /mcp__/],
      ['workbuddy.settings.json', /Write|Edit/, /mcp/],
      ['antigravity.hooks.json', /write_file|edit_file/, /call_mcp_tool|mcp_/],
    ];
    for (const [name, nativeMatcher, mcpMatcher] of templates) {
      const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'units/worktree/hooks/examples', name), 'utf8'));
      const hookGroups = name === 'antigravity.hooks.json'
        ? Object.values(config).flatMap((entry) => entry.PreToolUse)
        : config.hooks.PreToolUse;
      assert.ok(hookGroups.some((group) => nativeMatcher.test(group.matcher)), `${name} native matcher`);
      assert.ok(hookGroups.some((group) => mcpMatcher.test(group.matcher)), `${name} MCP matcher`);
      const serialized = JSON.stringify(config);
      assert.match(serialized, /\.handoffs\/handoffs\/\*\.md/);
      assert.match(serialized, /\.handoffs\/receipts\/\*\.md/);
      assert.doesNotMatch(serialized, /\.handoffs\/\*\*/);
      if (name === 'codex.hooks.json') {
        assert.match(serialized, /keep \.git read-only/);
        assert.match(serialized, /never grant a parent workspace/);
      }
    }
  });

  for (const host of ['codex', 'workbuddy', 'antigravity']) {
    it(`${host} allows an in-scope native file write and blocks an out-of-scope write`, () => {
      const { repo, worktree } = initRepo();
      try {
        const allowed = runHook(host, payloadFor(host, worktree, 'src/module.js'));
        assert.equal(allowed.status, 0, allowed.stderr);
        assert.equal(isDenied(host, allowed), false, allowed.stderr || allowed.stdout);

        const blocked = runHook(host, payloadFor(host, worktree, 'private/secret.txt'));
        assert.equal(isDenied(host, blocked), true, blocked.stderr || blocked.stdout);
        if (host === 'codex') {
          assert.match(JSON.parse(blocked.stdout).hookSpecificOutput.permissionDecisionReason, /outside_include/);
        } else if (host === 'antigravity') {
          assert.match(JSON.parse(blocked.stdout).reason, /outside_include/);
        } else {
          assert.match(blocked.stderr, /outside_include/);
        }
      } finally {
        fs.rmSync(repo, { recursive: true, force: true });
      }
    });
  }

  it('uses each host’s native writer payload shape and fails closed when a writer has no target path', () => {
    const { repo, worktree } = initRepo();
    try {
      const missingPathEvents = [
        { host: 'codex', event: { ...payloadFor('codex', worktree, 'src/a.js'), tool_input: { command: '*** Begin Patch\n*** End Patch' } } },
        { host: 'workbuddy', event: { ...payloadFor('workbuddy', worktree, 'src/a.js'), tool_input: { content: 'new' } } },
        { host: 'antigravity', event: { ...payloadFor('antigravity', worktree, 'src/a.js'), toolCall: { name: 'write_file', args: { Content: 'new' } } } },
      ];
      for (const { host, event } of missingPathEvents) {
        const result = runHook(host, event);
        assert.equal(isDenied(host, result), true, `${host}: ${result.stderr || result.stdout}`);
      }
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it('ignores Target/Edits text payloads in Antigravity edit_file while enforcing Path scope', () => {
    const { repo, worktree } = initRepo();
    try {
      const allowedSingle = runHook('antigravity', {
        hookEventName: 'PreToolUse',
        toolCall: {
          name: 'edit_file',
          args: { Path: 'src/module.js', Target: 'const a = [1, 2, 3];', Replacement: 'const a = [4, 5];' },
        },
        cwd: worktree,
        workspacePaths: [worktree],
      });
      assert.equal(isDenied('antigravity', allowedSingle), false, allowedSingle.stdout || allowedSingle.stderr);

      const allowedBatch = runHook('antigravity', {
        hookEventName: 'PreToolUse',
        toolCall: {
          name: 'edit_file',
          args: {
            Path: 'src/module.js',
            Edits: [{ Target: 'foo(a, b)', Replacement: 'bar(a, b)' }],
          },
        },
        cwd: worktree,
        workspacePaths: [worktree],
      });
      assert.equal(isDenied('antigravity', allowedBatch), false, allowedBatch.stdout || allowedBatch.stderr);

      const blockedOutside = runHook('antigravity', {
        hookEventName: 'PreToolUse',
        toolCall: {
          name: 'edit_file',
          args: { Path: 'private/secret.txt', Target: 'old, text', Replacement: 'new, text' },
        },
        cwd: worktree,
        workspacePaths: [worktree],
      });
      assert.equal(isDenied('antigravity', blockedOutside), true, blockedOutside.stdout);
      assert.match(JSON.parse(blockedOutside.stdout).reason, /outside_include/);

      const blockedMissingPath = runHook('antigravity', {
        hookEventName: 'PreToolUse',
        toolCall: {
          name: 'edit_file',
          args: { Target: 'src/module.js', Replacement: 'new' },
        },
        cwd: worktree,
        workspacePaths: [worktree],
      });
      assert.equal(isDenied('antigravity', blockedMissingPath), true, blockedMissingPath.stdout);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it('checks file-writing MCP tools when their tool name and arguments expose a target path', () => {
    const { repo, worktree } = initRepo();
    try {
      for (const host of ['codex', 'workbuddy', 'antigravity']) {
        for (const operation of ['write_file', 'create_file']) {
          const allowed = runHook(host, mcpPayloadFor(host, worktree, 'src/from-mcp.js', operation));
          assert.equal(allowed.status, 0, `${host}/${operation}: ${allowed.stderr}`);
          assert.equal(isDenied(host, allowed), false, `${host}/${operation}: ${allowed.stderr || allowed.stdout}`);

          const blocked = runHook(host, mcpPayloadFor(host, worktree, 'private/from-mcp.js', operation));
          assert.equal(isDenied(host, blocked), true, `${host}/${operation}: ${blocked.stderr || blocked.stdout}`);
        }
      }
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it('protects main and only permits configured documentation paths', () => {
    const { repo } = initRepo();
    try {
      const docs = runHook('antigravity', payloadFor('antigravity', repo, 'docs/guide.md'));
      assert.equal(docs.status, 0, docs.stderr);
      assert.equal(isDenied('antigravity', docs), false, docs.stdout);

      const source = runHook('antigravity', payloadFor('antigravity', repo, 'src/app.js'));
      assert.equal(isDenied('antigravity', source), true, source.stdout);
      assert.match(JSON.parse(source.stdout).reason, /protected_main/);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it('lets git-ignored files (e.g. .workbuddy/ memory) bypass main protection and scope include', () => {
    const { repo } = initRepo();
    try {
      fs.mkdirSync(path.join(repo, '.workbuddy', 'memory'), { recursive: true });
      fs.writeFileSync(path.join(repo, '.workbuddy', 'memory', '2026-12-16.md'), '# log\n');
      fs.appendFileSync(path.join(repo, '.gitignore'), '.workbuddy/\n');

      // 被 .gitignore 忽略的文件在 main 上写应放行（不触发 protected_main）。
      const memory = runHook('antigravity', payloadFor('antigravity', repo, path.join(repo, '.workbuddy', 'memory', '2026-12-16.md')));
      assert.equal(memory.status, 0, memory.stderr);
      assert.equal(isDenied('antigravity', memory), false, memory.stdout || memory.stderr);

      // 对照：受保护的源码仍应拦截。
      const source = runHook('antigravity', payloadFor('antigravity', repo, 'src/app.js'));
      assert.equal(isDenied('antigravity', source), true, source.stdout);
      assert.match(JSON.parse(source.stdout).reason, /protected_main/);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it('applies a separate Git repository’s own main protection to an external target', () => {
    const { repo } = initRepo();
    const external = initRepo();
    try {
      const write = runHook('antigravity', payloadFor('antigravity', repo, path.join(external.repo, 'src', 'app.js')));
      assert.equal(isDenied('antigravity', write), true, write.stdout || write.stderr);
      assert.match(JSON.parse(write.stdout).reason, /protected_main/);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
      fs.rmSync(external.repo, { recursive: true, force: true });
    }
  });

  it('resolves target git toplevel from the target file path, not only event workspacePaths[0]', () => {
    const { repo, worktree } = initRepo();
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-scope-outside-'));
    try {
      // workspacePaths[0] points at a non-git dir, but the actual write target is an absolute path
      // inside a scoped worktree. The guard must resolve git toplevel from the target file path.
      const allowed = runHook('antigravity', {
        ...payloadFor('antigravity', outside, path.join(worktree, 'src', 'from-absolute.js')),
        workspacePaths: [outside],
        cwd: outside,
      });
      assert.equal(isDenied('antigravity', allowed), false, allowed.stdout || allowed.stderr);

      // Same situation but target is on protected main -> must still block by target repo policy.
      const blocked = runHook('antigravity', {
        ...payloadFor('antigravity', outside, path.join(repo, 'src', 'app.js')),
        workspacePaths: [outside],
        cwd: outside,
      });
      assert.equal(isDenied('antigravity', blocked), true, blocked.stdout || blocked.stderr);
      assert.match(JSON.parse(blocked.stdout).reason, /protected_main/);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it('resolves each target worktree, blocks symlink traversal into main, and ignores paths outside Git', () => {
    const { repo, worktree } = initRepo();
    const artifactDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-scope-artifact-'));
    try {
      const nestedAlloc = spawnSync(process.execPath, [WORKTREE_BIN, 'allocate', 'NESTED-FEATURE', '--scope', 'src/**'], {
        cwd: repo,
        encoding: 'utf8',
      });
      assert.equal(nestedAlloc.status, 0, nestedAlloc.stderr);
      const nested = path.join(repo, '.worktrees', 'NESTED-FEATURE');

      // 当前事件 cwd 在外层 main，但目标实际位于 feature worktree，必须按目标树自己的分支与 Scope 判定。
      const nestedWrite = runHook('antigravity', payloadFor('antigravity', repo, path.join(nested, 'src', 'feature.js')));
      assert.equal(isDenied('antigravity', nestedWrite), false, nestedWrite.stdout || nestedWrite.stderr);

      // 符号链接指回 main 时按 realpath 解析，不能因调用方 cwd 在 feature worktree 而绕过保护。
      const symlink = path.join(worktree, 'main-source');
      fs.symlinkSync(path.join(repo, 'src'), symlink, 'dir');
      const linkedMainWrite = runHook('antigravity', payloadFor('antigravity', worktree, path.join(symlink, 'app.js')));
      assert.equal(isDenied('antigravity', linkedMainWrite), true, linkedMainWrite.stdout);
      assert.match(JSON.parse(linkedMainWrite.stdout).reason, /protected_main/);

      // 非 Git 的宿主 artifact 目录不应继承事件 cwd 所在仓库的 main 保护。
      const artifactWrite = runHook('antigravity', payloadFor('antigravity', repo, path.join(artifactDir, 'notes.md')));
      assert.equal(isDenied('antigravity', artifactWrite), false, artifactWrite.stdout || artifactWrite.stderr);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
      fs.rmSync(artifactDir, { recursive: true, force: true });
    }
  });

  it('passes target paths containing commas through the hook without ambiguous splitting', () => {
    const { repo, worktree } = initRepo();
    try {
      const result = runHook('antigravity', payloadFor('antigravity', worktree, 'src/a,b.js'));
      assert.equal(isDenied('antigravity', result), false, result.stdout || result.stderr);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it('resolves the locked lane from the session file when the event carries a sessionId but HANDOFF_LANE is absent', () => {
    const { repo } = initRepo();
    try {
      const ownerAlloc = spawnSync(process.execPath, [WORKTREE_BIN, 'allocate', 'OWNED-FEATURE', '--scope', 'src/**', '--owner', 'impl'], {
        cwd: repo,
        encoding: 'utf8',
      });
      assert.equal(ownerAlloc.status, 0, ownerAlloc.stderr);
      const owned = path.join(repo, '.worktrees', 'OWNED-FEATURE');
      const sessionId = 'conv-1234';
      fs.mkdirSync(path.join(repo, '.handoffs', '.sessions'), { recursive: true });
      fs.writeFileSync(path.join(repo, '.handoffs', '.sessions', `${sessionId}.json`), JSON.stringify({ lane: 'impl' }));

      const event = {
        hookEventName: 'PreToolUse',
        toolCall: { name: 'write_file', args: { Path: 'src/owned.js', Content: 'new' } },
        cwd: owned,
        workspacePaths: [owned],
        conversationId: sessionId,
      };
      const runWithEnv = () => spawnSync(process.execPath, [HOOK_BIN, '--host', 'antigravity', ...SCOPE_ARGS], {
        cwd: owned,
        input: JSON.stringify(event),
        encoding: 'utf8',
        env: { ...process.env, HANDOFF_LANE: '' },
      });

      // 会话文件 lane=impl 与 scope.owner=impl 一致 → 放行（无 owner_mismatch）。
      const allowed = runWithEnv();
      assert.equal(allowed.status, 0, allowed.stderr);
      assert.equal(isDenied('antigravity', allowed), false, allowed.stdout || allowed.stderr);

      // 删除会话文件 → owner 落空 → owner_mismatch 拦截。
      fs.rmSync(path.join(repo, '.handoffs', '.sessions', `${sessionId}.json`));
      const blocked = runWithEnv();
      assert.equal(isDenied('antigravity', blocked), true, blocked.stdout || blocked.stderr);
      assert.match(JSON.parse(blocked.stdout).reason, /owner_mismatch/);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it('does not downgrade to a pinned old worktree toolchain when hook invokes same-dir worktree.mjs', () => {
    const { repo } = initRepo();
    try {
      const ownerAlloc = spawnSync(process.execPath, [WORKTREE_BIN, 'allocate', 'PINNED-OLD', '--scope', 'src/**', '--owner', 'impl'], {
        cwd: repo,
        encoding: 'utf8',
      });
      assert.equal(ownerAlloc.status, 0, ownerAlloc.stderr);
      const wt = path.join(repo, '.worktrees', 'PINNED-OLD');
      // Simulate a stale consumer pin inside the target worktree.
      fs.mkdirSync(path.join(wt, '.reasonweave'), { recursive: true });
      fs.writeFileSync(path.join(wt, '.reasonweave', 'consumer.json'), JSON.stringify({ version: '2.17.2' }));

      // Create a fake pinned v2.17.2 install whose baton-worktree rejects new flags.
      const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-home-'));
      const pkgDir = path.join(fakeHome, 'versions', '2.17.2', 'lib', 'node_modules', 'reasonweave');
      const binDir = path.join(fakeHome, 'versions', '2.17.2', 'bin');
      fs.mkdirSync(path.join(pkgDir, 'units', 'worktree'), { recursive: true });
      fs.mkdirSync(binDir, { recursive: true });
      fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({
        name: 'reasonweave', version: '2.17.2', bin: { 'baton-worktree': 'units/worktree/worktree.mjs' },
      }));
      fs.writeFileSync(path.join(pkgDir, 'units', 'worktree', 'worktree.mjs'),
        "#!/usr/bin/env node\nconst a=process.argv.slice(2); if(a.includes('--file')||a.includes('--session-id')||a.includes('--owner')){ console.error('❌ 未知选项: '+(a.find(x=>x==='--file'||x==='--session-id'||x==='--owner'))); process.exit(2);} console.log(JSON.stringify({ok:true,violations:[]}));\n");
      const sessionId = 'conv-pin-1';
      fs.mkdirSync(path.join(repo, '.handoffs', '.sessions'), { recursive: true });
      fs.writeFileSync(path.join(repo, '.handoffs', '.sessions', `${sessionId}.json`), JSON.stringify({ lane: 'impl' }));

      const event = {
        hookEventName: 'PreToolUse',
        toolCall: { name: 'write_file', args: { Path: path.join(wt, 'src', 'app.js'), Content: 'new' } },
        cwd: repo,
        workspacePaths: [repo],
        conversationId: sessionId,
      };
      const result = spawnSync(process.execPath, [HOOK_BIN, '--host', 'antigravity', ...SCOPE_ARGS], {
        cwd: repo,
        input: JSON.stringify(event),
        encoding: 'utf8',
        env: { ...process.env, HANDOFF_LANE: '', REASONWEAVE_HOME: fakeHome, REASONWEAVE_ALLOW_VERSION_MISMATCH: '' },
      });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(isDenied('antigravity', result), false, result.stdout || result.stderr);

      // out-of-scope should still be denied by the real (current) scope check.
      const deniedEvent = {
        ...event,
        toolCall: { name: 'write_file', args: { Path: path.join(wt, 'units', 'web', 'src', 'probe.ts'), Content: 'x' } },
      };
      const denied = spawnSync(process.execPath, [HOOK_BIN, '--host', 'antigravity', ...SCOPE_ARGS], {
        cwd: repo,
        input: JSON.stringify(deniedEvent),
        encoding: 'utf8',
        env: { ...process.env, HANDOFF_LANE: '', REASONWEAVE_HOME: fakeHome, REASONWEAVE_ALLOW_VERSION_MISMATCH: '' },
      });
      assert.equal(isDenied('antigravity', denied), true, denied.stdout || denied.stderr);
      assert.match((JSON.parse(denied.stdout).reason || ''), /outside_include/);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it('从工作树本地的会话文件解析 lane（hub 落在工作树本地、主仓根无此会话）', () => {
    const { repo } = initRepo();
    try {
      const ownerAlloc = spawnSync(process.execPath, [WORKTREE_BIN, 'allocate', 'LOCAL-OWNED', '--scope', 'src/**', '--owner', 'impl'], {
        cwd: repo,
        encoding: 'utf8',
      });
      assert.equal(ownerAlloc.status, 0, ownerAlloc.stderr);
      const owned = path.join(repo, '.worktrees', 'LOCAL-OWNED');
      const sessionId = 'conv-local-5678';

      // 会话文件只落在工作树本地 .handoffs/.sessions/，主仓根 .handoffs/.sessions/ 无此文件。
      fs.mkdirSync(path.join(owned, '.handoffs', '.sessions'), { recursive: true });
      fs.writeFileSync(path.join(owned, '.handoffs', '.sessions', `${sessionId}.json`), JSON.stringify({ lane: 'impl' }));
      assert.equal(fs.existsSync(path.join(repo, '.handoffs', '.sessions', `${sessionId}.json`)), false);

      const event = {
        hookEventName: 'PreToolUse',
        toolCall: { name: 'write_file', args: { Path: 'src/local-owned.js', Content: 'new' } },
        cwd: owned,
        workspacePaths: [owned],
        conversationId: sessionId,
      };
      const runWithEnv = () => spawnSync(process.execPath, [HOOK_BIN, '--host', 'antigravity', ...SCOPE_ARGS], {
        cwd: owned,
        input: JSON.stringify(event),
        encoding: 'utf8',
        env: { ...process.env, HANDOFF_LANE: '' },
      });

      // 工作树本地的会话文件 lane=impl 与 scope.owner=impl 一致 → 放行（跨客户端接收方无需手动锁身份）。
      const allowed = runWithEnv();
      assert.equal(allowed.status, 0, allowed.stderr);
      assert.equal(isDenied('antigravity', allowed), false, allowed.stdout || allowed.stderr);

      // 删除工作树本地会话文件 → owner 落空 → owner_mismatch 拦截（证明落点确实被读取）。
      fs.rmSync(path.join(owned, '.handoffs', '.sessions', `${sessionId}.json`));
      const blocked = runWithEnv();
      assert.equal(isDenied('antigravity', blocked), true, blocked.stdout || blocked.stderr);
      assert.match(JSON.parse(blocked.stdout).reason, /owner_mismatch/);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });
});
