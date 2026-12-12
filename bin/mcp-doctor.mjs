import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { resolvesToEngine, whichBin } from '../units/handoffs/shim-resolver.mjs';

const server = fileURLToPath(new URL('../units/mcp-server/mcp-server.mjs', import.meta.url));

// Read only simple Codex stdio declarations. Never include env values in reports.
function codexServers(text) {
  const mcpServers = Object.create(null);
  for (const block of text.split(/^\s*\[/m)) {
    const name = block.match(/^mcp_servers\.([\w-]+)\]/)?.[1];
    if (!name) continue;
    const command = block.match(/^command\s*=\s*(".*")/m)?.[1];
    const args = block.match(/^args\s*=\s*(\[.*\])/m)?.[1];
    if (command && /reasonweave|rw-mcp|mcp-server\.mjs/i.test(name + command + args)) {
      mcpServers[name] = { command: JSON.parse(command), args: JSON.parse(args || '[]') };
    }
  }
  return { mcpServers };
}

function getDefaultMcpConfigPaths({ homeDir = os.homedir(), cwd = process.cwd(), env = process.env } = {}) {
  if (env.LAB_MCP_CONFIGS) {
    return env.LAB_MCP_CONFIGS.split(path.delimiter).map(s => s.trim()).filter(Boolean);
  }
  return [
    path.join(homeDir, '.codex', 'config.toml'),
    path.join(homeDir, '.workbuddy', 'mcp.json'),
    path.join(homeDir, '.cursor', 'mcp.json'),
    path.join(homeDir, '.claude.json'),
    path.join(homeDir, '.codebuddy', 'mcp.json'),
    path.join(homeDir, '.gemini', 'antigravity', 'mcp_config.json'),
    path.join(cwd, '.mcp.json'),
    path.join(cwd, '.cursor', 'mcp.json'),
  ];
}

function expandHome(p, homeDir) {
  if (typeof p !== 'string') return p;
  if (p === '~') return homeDir;
  if (p.startsWith('~/') || p.startsWith('~\\')) {
    return path.join(homeDir, p.slice(2));
  }
  return p;
}

function extractServersFromConfig(json) {
  const servers = [];
  if (!json || typeof json !== 'object') return servers;

  if (json.mcpServers && typeof json.mcpServers === 'object') {
    for (const [name, cfg] of Object.entries(json.mcpServers)) {
      if (cfg && typeof cfg === 'object') {
        servers.push({ scope: 'global', name, ...cfg });
      }
    }
  }

  if (json.projects && typeof json.projects === 'object') {
    for (const [projPath, projCfg] of Object.entries(json.projects)) {
      if (projCfg && typeof projCfg === 'object' && projCfg.mcpServers && typeof projCfg.mcpServers === 'object') {
        for (const [name, cfg] of Object.entries(projCfg.mcpServers)) {
          if (cfg && typeof cfg === 'object') {
            servers.push({ scope: `project:${projPath}`, name, ...cfg });
          }
        }
      }
    }
  }

  return servers;
}

function computeTargetSignature(entry, homeDir) {
  const cmd = expandHome(String(entry.command || ''), homeDir);
  const args = Array.isArray(entry.args) ? entry.args.map(a => expandHome(String(a), homeDir)) : [];
  const joined = `${cmd} ${args.join(' ')}`.trim();

  const isRw = /(?:^|[\\/\s])(?:rw-mcp|reasonweave-mcp)(?:\.(?:cmd|ps1))?(?:\s|$)|units[\\/]mcp-server[\\/]mcp-server\.mjs/i.test(joined)
    || (entry.name === 'reasonweave' && /mcp-server\.mjs/i.test(joined));
  if (isRw) {
    const cwdIdx = args.indexOf('--cwd');
    const cwdVal = cwdIdx !== -1 && args[cwdIdx + 1] ? path.resolve(args[cwdIdx + 1]) : 'global';
    return `reasonweave-mcp:${cwdVal}`;
  }
  return joined;
}

export function auditMcpConfigs({
  configPaths,
  homeDir = os.homedir(),
  findExecutable = null,
} = {}) {
  const pathsToCheck = configPaths || getDefaultMcpConfigPaths({ homeDir });
  const existingFiles = [];
  const issues = [];
  const warnings = [];
  let totalServers = 0;

  const rwMounts = [];
  const seenByName = new Map();

  for (const cfgPath of pathsToCheck) {
    if (!fs.existsSync(cfgPath)) continue;
    existingFiles.push(cfgPath);

    let parsed;
    try {
      const text = fs.readFileSync(cfgPath, 'utf8');
      parsed = cfgPath.endsWith('.toml') ? codexServers(text) : JSON.parse(text);
    } catch (err) {
      issues.push({
        type: 'parse_error',
        file: cfgPath,
        message: `配置解析失败: ${err.message}`,
        fix: `检查并修复 ${cfgPath} 的配置语法`,
      });
      continue;
    }

    const servers = extractServersFromConfig(parsed);
    const sigInFileScope = new Map();

    for (const srv of servers) {
      totalServers++;
      const cmdRaw = srv.command;
      if (!cmdRaw && srv.url) {
        // Remote SSE/HTTP MCP server
        continue;
      }
      if (!cmdRaw || typeof cmdRaw !== 'string') {
        issues.push({
          type: 'missing_command',
          file: cfgPath,
          server: srv.name,
          message: `MCP 服务 "${srv.name}" 缺少 command 字段`,
          fix: `在 ${cfgPath} 中为 "${srv.name}" 补充有效的 command`,
        });
        continue;
      }

      const cmdExpanded = expandHome(cmdRaw, homeDir);
      const isPathLike = cmdExpanded.includes('/') || cmdExpanded.includes('\\') || path.isAbsolute(cmdExpanded);
      if (isPathLike) {
        if (!fs.existsSync(cmdExpanded)) {
          issues.push({
            type: 'invalid_command_path',
            file: cfgPath,
            server: srv.name,
            command: cmdRaw,
            message: `MCP 服务 "${srv.name}" 命令路径不存在: ${cmdRaw}`,
            fix: `更新 ${cfgPath} 中 "${srv.name}" 的 command 为有效路径（或改用全局 rw-mcp）`,
          });
        }
      } else if (typeof findExecutable === 'function') {
        const resolved = findExecutable(cmdExpanded);
        if (!resolved) {
          issues.push({
            type: 'command_not_found',
            file: cfgPath,
            server: srv.name,
            command: cmdRaw,
            message: `MCP 服务 "${srv.name}" 命令未在 PATH 中找到: ${cmdRaw}`,
            fix: `安装 ${cmdRaw} 或在 ${cfgPath} 中使用绝对路径`,
          });
        }
      }

      // Check script path args (e.g. node /path/to/mcp-server.mjs)
      const args = Array.isArray(srv.args) ? srv.args : [];
      for (const arg of args) {
        if (typeof arg !== 'string' || arg.startsWith('-')) continue;
        const expandedArg = expandHome(arg, homeDir);
        const looksLikeAbsFile = path.isAbsolute(expandedArg) || arg.startsWith('~/');
        if (looksLikeAbsFile && !fs.existsSync(expandedArg)) {
          issues.push({
            type: 'missing_script_path',
            file: cfgPath,
            server: srv.name,
            arg,
            message: `MCP 服务 "${srv.name}" 参数指向的本地路径不存在: ${arg}`,
            fix: `更新 ${cfgPath} 中 "${srv.name}" 的 args 路径，或核实全局安装后改用 command: "rw-mcp", args: ["start"]`,
          });
        }
      }

      // Duplicate mount detection within same file & scope
      const sig = computeTargetSignature(srv, homeDir);
      const scopeKey = `${srv.scope}::${sig}`;
      if (sigInFileScope.has(scopeKey)) {
        const prevName = sigInFileScope.get(scopeKey);
        warnings.push({
          type: 'duplicate_mount',
          file: cfgPath,
          scope: srv.scope,
          servers: [prevName, srv.name],
          target: sig,
          message: `同一配置 (${cfgPath} [${srv.scope}]) 中 "${prevName}" 与 "${srv.name}" 重复挂载了相同目标 (${sig})`,
          fix: `保留其中一个权威实例（推荐命名 "reasonweave"），移除重复条目以避免工具名冲突`,
        });
      } else {
        sigInFileScope.set(scopeKey, srv.name);
      }

      if (sig.startsWith('reasonweave-mcp:')) {
        const script = args.find(a => typeof a === 'string' && /mcp-server\.mjs$/i.test(a));
        const entry = script ? expandHome(script, homeDir) : isPathLike ? cmdExpanded : whichBin(cmdExpanded);
        if (!entry || !resolvesToEngine(entry, server)) {
          issues.push({ type: 'engine_mismatch', file: cfgPath, server: srv.name,
            message: `MCP 入口 ${entry || cmdRaw} 与预期 ${server} 不一致`,
            fix: '核对宿主 PATH 与脚本实路径，确认后更新挂载并重启客户端' });
        }
        rwMounts.push({ file: cfgPath, scope: srv.scope, name: srv.name, target: sig });
      }

      // Same server name mounted with conflicting commands across configs
      const prevByName = seenByName.get(srv.name);
      if (prevByName && prevByName.sig !== sig) {
        warnings.push({
          type: 'name_conflict',
          server: srv.name,
          files: [prevByName.file, cfgPath],
          message: `同名 MCP 服务 "${srv.name}" 在不同配置中指向不同目标 (${prevByName.file} vs ${cfgPath})`,
          fix: `统一各客户端配置中的 "${srv.name}" 命令与参数，避免跨宿主行为不一致`,
        });
      } else if (!prevByName) {
        seenByName.set(srv.name, { file: cfgPath, sig });
      }
    }
  }

  // Detect multiple distinct ReasonWeave server names across configs (multi-instance naming conflict)
  const distinctRwNames = [...new Set(rwMounts.map(m => m.name))];
  if (distinctRwNames.length > 1) {
    warnings.push({
      type: 'multi_instance_naming_conflict',
      names: distinctRwNames,
      mounts: rwMounts.map(m => `${m.name}@${m.file}`),
      message: `检测到 ReasonWeave MCP 使用了多个不同实例名称 (${distinctRwNames.join(', ')})，可能导致客户端工具重复暴露`,
      fix: `建议在所有客户端配置中统一使用单一命名 "reasonweave"`,
    });
  }

  return {
    ok: issues.length === 0,
    checked_files: pathsToCheck,
    existing_files: existingFiles,
    total_servers: totalServers,
    issues,
    warnings,
  };
}
