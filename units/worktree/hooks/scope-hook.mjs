#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORKTREE_BIN = path.resolve(HERE, '..', 'worktree.mjs');
const HOSTS = new Set(['codex', 'workbuddy', 'antigravity']);
const NATIVE_WRITERS = new Set([
  'apply_patch', 'edit', 'write', 'write_file', 'edit_file', 'write_to_file', 'replace_in_file',
]);
const PATH_KEYS = new Set([
  'path', 'filepath', 'target', 'targetpath', 'filepathname', 'filename', 'destination', 'dest',
  'oldpath', 'newpath', 'sourcepath', 'file', 'targetfile', 'sourcefile', 'oldfile', 'newfile',
  'inputfile', 'outputfile', 'destinationfile', 'destfile',
]);
const TEXT_PAYLOAD_KEYS_BY_TOOL = Object.freeze({
  edit_file: new Set(['target', 'replacement', 'edits']),
  replace_in_file: new Set(['target', 'replacement', 'edits']),
});

function parseOptions(args) {
  const options = { host: '', requireScope: false, protectMain: false, allowMain: '' };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--host') options.host = args[++i] || '';
    else if (arg === '--require-scope') options.requireScope = true;
    else if (arg === '--protect-main') options.protectMain = true;
    else if (arg === '--allow-main') options.allowMain = args[++i] || '';
    else throw new Error(`Unknown hook option: ${arg}`);
  }
  if (!HOSTS.has(options.host)) throw new Error('Specify --host codex, --host workbuddy, or --host antigravity.');
  if (options.allowMain && !options.protectMain) throw new Error('--allow-main requires --protect-main.');
  return options;
}

function outputDenied(host, reason) {
  if (host === 'codex') {
    process.stdout.write(`${JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    })}\n`);
  } else if (host === 'workbuddy') {
    process.stderr.write(`${reason}\n`);
    process.exitCode = 2;
  } else {
    process.stdout.write(`${JSON.stringify({ decision: 'deny', reason })}\n`);
  }
}

function toolDetails(host, event) {
  if (host !== 'antigravity') {
    return { name: event.tool_name, args: event.tool_input || {} };
  }
  return {
    name: event.toolCall?.name,
    args: event.toolCall?.args || {},
  };
}

function unwrapMcpCall(host, tool) {
  if (tool.name !== 'call_mcp_tool') return tool;
  const name = tool.args.ToolName || tool.args.tool_name || tool.args.name;
  const server = tool.args.ServerName || tool.args.server_name || 'mcp';
  const args = tool.args.Arguments || tool.args.arguments || tool.args.params || {};
  return { name: `mcp_${server}_${name || ''}`, args };
}

function isMcpName(name) {
  return typeof name === 'string' && /^(?:mcp__|mcp_)/i.test(name);
}

function isMcpFileWriter(name) {
  if (!isMcpName(name)) return false;
  const operation = '(?:write|edit|patch|save|append|create|update|delete|remove|move|rename|copy)';
  const object = '(?:file|path|directory|dir)';
  return new RegExp(`(?:${operation}.*${object}|${object}.*${operation})`, 'i').test(name);
}

function normalizeKey(key) {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function collectPaths(value, depth = 0, paths = [], ignoredKeys = null) {
  if (!value || typeof value !== 'object' || depth > 5) return paths;
  for (const [key, child] of Object.entries(value)) {
    const normalizedKey = normalizeKey(key);
    if (ignoredKeys?.has(normalizedKey)) continue;
    if (PATH_KEYS.has(normalizedKey) && typeof child === 'string' && child.trim()) {
      paths.push(child.trim());
    } else if (child && typeof child === 'object' && normalizedKey !== 'content') {
      collectPaths(child, depth + 1, paths, ignoredKeys);
    }
  }
  return paths;
}

function extractPatchPaths(command) {
  const paths = new Set();
  for (const match of command.matchAll(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm)) paths.add(match[1].trim());
  for (const match of command.matchAll(/^\*\*\* Move to: (.+)$/gm)) paths.add(match[1].trim());
  return [...paths];
}

function classifyWrite(host, event) {
  if ((event.hook_event_name || event.hookEventName) !== 'PreToolUse') return { ignored: true };
  const rawTool = toolDetails(host, event);
  if (typeof rawTool.name !== 'string') return { ignored: true };
  const tool = unwrapMcpCall(host, rawTool);
  const normalizedName = tool.name.toLowerCase();
  const nativeWriter = NATIVE_WRITERS.has(normalizedName);
  const mcpWriter = isMcpFileWriter(tool.name);
  if (!nativeWriter && !mcpWriter) return { ignored: true };

  let files = [];
  if (normalizedName === 'apply_patch') {
    const patch = tool.args.command;
    if (typeof patch === 'string') files = extractPatchPaths(patch);
  } else {
    files = collectPaths(tool.args, 0, [], TEXT_PAYLOAD_KEYS_BY_TOOL[normalizedName] || null);
  }
  if (!files.length) return { error: `Scope guard cannot identify a target path for ${tool.name}; write blocked.` };
  return { files };
}

function eventCwd(host, event) {
  const candidate = event.cwd || event.project_dir || event.projectDir
    || process.env.CODEBUDDY_PROJECT_DIR || process.env.CLAUDE_PROJECT_DIR;
  if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  if (host === 'antigravity' && Array.isArray(event.workspacePaths) && event.workspacePaths[0]) {
    return event.workspacePaths[0];
  }
  return '';
}

function resolveExistingRealpath(targetPath) {
  const absolute = path.resolve(targetPath);
  try { return fs.realpathSync(absolute); } catch {}
  const pending = [];
  let current = absolute;
  while (true) {
    const parent = path.dirname(current);
    if (parent === current) return absolute;
    pending.unshift(path.basename(current));
    current = parent;
    try { return path.join(fs.realpathSync(current), ...pending); } catch {}
  }
}

function findGitRoot(directory) {
  let probeDir = path.resolve(directory);
  while (true) {
    try {
      if (fs.statSync(probeDir).isDirectory()) break;
    } catch {}
    const parent = path.dirname(probeDir);
    if (parent === probeDir) return { root: '' };
    probeDir = parent;
  }
  probeDir = resolveExistingRealpath(probeDir);
  const result = spawnSync('git', ['-C', probeDir, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (result.error) return { error: result.error.message };
  if (result.status !== 0 || !result.stdout.trim()) return { root: '' };
  return { root: resolveExistingRealpath(result.stdout.trim()) };
}

function runScopeCheck(repoRoot, file, options) {
  const args = [WORKTREE_BIN, 'scope', 'check', '--path', repoRoot, '--file', file, '--json'];
  if (options.requireScope) args.push('--require-scope');
  if (options.protectMain) args.push('--protect-main');
  if (options.allowMain) args.push('--allow-main', options.allowMain);
  if (options.owner) args.push('--owner', options.owner);
  if (options.sessionId) args.push('--session-id', options.sessionId);
  const result = spawnSync(process.execPath, args, {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 5000,
    maxBuffer: 1024 * 1024,
    // Hook 与同目录 worktree.mjs 必须成对执行：避免目标 worktree 的
    // .reasonweave/consumer.json 把内部调用反向降级到旧版 CLI（参数不兼容）。
    // 不影响用户显式调用 baton-worktree 的版本锁行为。
    env: { ...process.env, REASONWEAVE_ALLOW_VERSION_MISMATCH: '1' },
  });
  if (result.error) return `Scope check could not run: ${result.error.message}`;
  if (result.status === 0) return '';
  try {
    const report = JSON.parse(result.stdout || '{}');
    const violations = Array.isArray(report.violations) ? report.violations : [];
    const detail = violations.map((entry) => `${entry.file || file} [${entry.reason || 'scope_violation'}]`).join('; ');
    if (detail) return `Worktree Scope blocked this write: ${detail}`;
  } catch {
    // Preserve the CLI diagnostic below when it does not emit JSON.
  }
  return `Worktree Scope blocked this write: ${(result.stderr || result.stdout || 'Scope validation failed.').trim().slice(0, 1200)}`;
}

/**
 * 当事件已携带 sessionId（如 Antigravity conversationId）但环境缺 HANDOFF_LANE 时，
 * 从 `.handoffs/.sessions/<sessionId>.json` 解析已锁定 lane 作为 owner，避免 owner_mismatch 误拦。
 * 会话 ID 须与 handoff.mjs getSessionId() 的清洗规则一致（非 [a-zA-Z0-9_-] 字符替换为 '_'）。
 * 会话粘性锁落点与 hub 落点对齐：hub 落在主仓根时写主仓根 `.handoffs/.sessions/`，
 * 落在工作树本地（workspace=same / 工作树内 .handoffs）时写工作树 `.handoffs/.sessions/`。
 */
function findMainRepoRoot(directory) {
  const probeDir = resolveExistingRealpath(directory);
  if (!probeDir) return '';
  const common = spawnSync('git', ['-C', probeDir, 'rev-parse', '--git-common-dir'], { encoding: 'utf8' });
  if (common.error || common.status !== 0 || !common.stdout.trim()) return '';
  let commonDir = path.resolve(probeDir, common.stdout.trim());
  try { commonDir = fs.realpathSync(commonDir); } catch {}
  if (path.basename(commonDir) === '.git') return path.dirname(commonDir);
  return commonDir;
}

function readSessionLane(file) {
  try {
    if (!fs.existsSync(file)) return '';
    const data = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
    return data.lane ? String(data.lane).toLowerCase() : '';
  } catch {
    return '';
  }
}

function resolveLaneFromSession(sessionId, startDir) {
  if (!sessionId || !startDir || sessionId === 'global' || sessionId.startsWith('ppid-')) return '';
  const key = String(sessionId).replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!key) return '';
  // 两级回退：先读主仓根（老会话向后兼容），未命中再读当前工作树根
  // （`--show-toplevel`，跨客户端新会话只在工作树本地注册）。与 hub 实际落点对齐。
  const candidates = [];
  const mainRoot = findMainRepoRoot(startDir);
  if (mainRoot) candidates.push(path.join(mainRoot, '.handoffs', '.sessions', `${key}.json`));
  candidates.push(path.join(startDir, '.handoffs', '.sessions', `${key}.json`));
  for (const file of new Set(candidates)) {
    const lane = readSessionLane(file);
    if (lane) return lane;
  }
  return '';
}

export function runScopeHook(host, args = process.argv.slice(2)) {
  let options;
  try {
    options = parseOptions(['--host', host, ...args]);
  } catch (error) {
    outputDenied(HOSTS.has(host) ? host : 'codex', error.message);
    return;
  }

  let event;
  try {
    event = JSON.parse(fs.readFileSync(0, 'utf8'));
  } catch {
    outputDenied(host, 'Scope guard could not parse hook input; write blocked.');
    return;
  }

  const request = classifyWrite(host, event);
  if (request.ignored) {
    if (host === 'antigravity') process.stdout.write('{"decision":"allow"}\n');
    return;
  }
  if (request.error) {
    outputDenied(host, request.error);
    return;
  }

  const cwd = eventCwd(host, event);
  const sessionId = event.session_id || event.sessionId || event.thread_id || event.threadId
    || event.conversation_id || event.conversationId || process.env.BATON_SESSION_ID
    || process.env.CODEX_THREAD_ID || process.env.CODEX_SESSION_ID
    || process.env.WORKBUDDY_CONVERSATION_ID || process.env.WORKBUDDY_SESSION_ID
    || process.env.ANTIGRAVITY_CONVERSATION_ID || '';
  const envLane = process.env.HANDOFF_LANE || '';
  const currentRepo = cwd ? findGitRoot(resolveExistingRealpath(cwd)) : { root: '' };
  if (cwd && currentRepo.error) {
    outputDenied(host, `Scope guard could not resolve the active worktree: ${currentRepo.error}`);
    return;
  }

  for (const file of request.files) {
    if (!cwd && !path.isAbsolute(file)) {
      outputDenied(host, 'Scope guard could not identify the active worktree for a relative path; write blocked.');
      return;
    }
    const absoluteFile = resolveExistingRealpath(path.resolve(cwd || '/', file));
    let targetDir = absoluteFile;
    try {
      if (!fs.statSync(absoluteFile).isDirectory()) targetDir = path.dirname(absoluteFile);
    } catch {
      targetDir = path.dirname(absoluteFile);
    }
    const targetRepo = findGitRoot(targetDir);
    if (targetRepo.error) {
      outputDenied(host, `Scope guard could not resolve the target Git worktree: ${targetRepo.error}`);
      return;
    }
    // Host artifact paths and other targets outside Git do not inherit the current repository's branch policy.
    if (!targetRepo.root) continue;

    // Resolve owner identity from the target repo's context first (the file being written),
    // then fall back to the event workspace cwd. This keeps scope checks anchored to the
    // target file's git toplevel instead of only event.workspacePaths[0].
    const laneStartDir = targetRepo.root || currentRepo.root || '';
    const optionsWithIdentity = {
      ...options,
      owner: envLane || resolveLaneFromSession(sessionId, laneStartDir),
      sessionId,
    };

    const reason = runScopeCheck(targetRepo.root, absoluteFile, optionsWithIdentity);
    if (reason) {
      outputDenied(host, reason);
      return;
    }
  }

  if (host === 'antigravity') process.stdout.write('{"decision":"allow"}\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const hostIndex = process.argv.indexOf('--host');
  const host = hostIndex === -1 ? '' : process.argv[hostIndex + 1];
  const args = process.argv.slice(2).filter((arg, index, all) => arg !== '--host' && all[index - 1] !== '--host');
  runScopeHook(host, args);
}
