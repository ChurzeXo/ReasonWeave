import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const packageRoot=new URL('../../../../',import.meta.url);
const instance=randomUUID();
const sha256=x=>createHash('sha256').update(x).digest('hex');
function implementation(){
  try {
    return sha256(JSON.stringify(['units/mcp-server/src/core/server.mjs',
      'units/mcp-server/src/bridges/session-brief-bridge.mjs','bin/consumer.mjs',
      'bin/lab.mjs','bin/runtime.mjs','bin/version.mjs','units/mcp-server/mcp-server.mjs',
      'units/mcp-server/src/core/bridge-utils.mjs','units/handoffs/handoff.mjs',
      'units/handoffs/shim-resolver.mjs','units/worktree/worktree.mjs',
      'bin/version-facts.mjs','bin/hook-probe.mjs','units/worktree/gate-facts.mjs',
      'units/worktree/delivery.mjs','scripts/trust/consumer.mjs','scripts/trust/verify-governance.mjs']
      .map(file=>[file,sha256(readFileSync(new URL(file,packageRoot)))])));
  } catch {return 'UNKNOWN';}
}
const startup=implementation();
// server.mjs — 轻量级原生 MCP Server 内核 (零重度第三方依赖)
import readline from 'node:readline';
import {
  JSONRPC_VERSION,
  MCP_PROTOCOL_VERSION,
  ErrorCodes,
  createResponse,
  createError,
  createNotification,
} from './protocol.mjs';

function pathExtensionMimeType(uri) {
  return uri.toLowerCase().endsWith('.md') ? 'text/markdown' : 'application/octet-stream';
}

export class McpServer {
  constructor(options = {}) {
    this.name = options.name || 'reasonweave-mcp-server';
    this.version = options.version || '0.1.0';
    this.tools = new Map();
    this.tasks = new Map(); // task_id -> task_meta
    this.skills = new Map(); // skill_name -> skill_meta
    this.skillsProtocol = { skills: new Map(), resources: new Map() };
    this.elicitations = new Map(); // elicitation_id -> state
    this.initialized = false;
  }

  /**
   * 创建一个交互式确认请求 (Elicitation)
   * @param {string} title
   * @param {string} message
   * @param {object} formSchema
   * @returns {string} elicitationId
   */
  createElicitation(title, message, formSchema = {}) {
    const id = `elicit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    this.elicitations.set(id, {
      id,
      title,
      message,
      formSchema,
      status: 'pending', // pending, confirmed, rejected, cancelled
      response: null,
      createdAt: new Date().toISOString(),
    });
    return id;
  }

  getElicitation(id) {
    return this.elicitations.get(id) || null;
  }

  resolveElicitation(id, status, responseData = {}) {
    const item = this.elicitations.get(id);
    if (!item) return false;
    item.status = status;
    item.response = responseData;
    item.resolvedAt = new Date().toISOString();
    return true;
  }

  /**
   * 注册一个 MCP 动态技能 (Skills over MCP)
   * @param {string} name
   * @param {string} description
   * @param {string} content
   * @param {object} metadata
   */
  registerSkill(name, description, content, metadata = {}) {
    this.skills.set(name, {
      name,
      description,
      content,
      metadata,
    });
  }

  getSkill(name) {
    return this.skills.get(name) || null;
  }

  listSkills() {
    return Array.from(this.skills.values()).map(({ name, description, metadata }) => ({
      name,
      description,
      metadata,
    }));
  }

  registerSkillsProtocol(catalog) {
    this.skillsProtocol = catalog || { skills: new Map(), resources: new Map() };
  }

  hasModernProtocolMeta(params) {
    const meta = params?._meta;
    return meta?.['io.modelcontextprotocol/protocolVersion'] === '2026-07-28'
      && meta?.['io.modelcontextprotocol/clientCapabilities'] !== undefined;
  }

  createProtocolResponse(id, result, modern = false) {
    if (modern) {
      result = {
        resultType: 'complete',
        ...result,
        _meta: {
          ...result?._meta,
          'io.modelcontextprotocol/serverInfo': { name: this.name, version: this.version },
        },
      };
    }
    return createResponse(id, result);
  }

  skillsPage(params = {}) {
    const all = Array.from(this.skillsProtocol.skills.values());
    const pageSize = 50;
    const offset = this.pageOffset(params.cursor);
    const skills = all.slice(offset, offset + pageSize);
    const result = { resultType: 'complete', skills, ttlMs: 0, cacheScope: 'private' };
    if (offset + pageSize < all.length) result.nextCursor = String(offset + pageSize);
    return result;
  }

  pageOffset(cursor) {
    if (cursor === undefined) return 0;
    if (typeof cursor !== 'string' || !/^(0|[1-9][0-9]*)$/.test(cursor)) return 0;
    const offset = Number(cursor);
    return Number.isSafeInteger(offset) ? offset : 0;
  }

  inventory() {
    const list = Array.from(this.tools.values()).map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
      ...(t.annotations ? { annotations: t.annotations } : {}),
    }));
    let diskVersion;
    try {
      diskVersion=JSON.parse(readFileSync(new URL('package.json',packageRoot),'utf8')).version;
    } catch { diskVersion='UNKNOWN'; }
    const disk=implementation();
    const discovery={
      startup,disk,node:process.execPath,nodeVersion:process.version,
      runtimeState:disk==='UNKNOWN'||startup==='UNKNOWN'||diskVersion==='UNKNOWN'?'UNKNOWN':
        disk!==startup||diskVersion!==this.version?'RESTART_REQUIRED':'MATCHED',
      instance,serverVersion:this.version,diskVersion,root:fileURLToPath(packageRoot),
      registered:[...this.tools.keys()].sort(),
      listSha256:createHash('sha256').update(JSON.stringify(list)).digest('hex'),
      hostDiscovery:'UNKNOWN',sessionCallable:'NOT_VERIFIED',
    };
    return {list,discovery};
  }

  /**
   * 注册一个 MCP 工具
   * @param {string} name
   * @param {string} description
   * @param {object} inputSchema
   * @param {function} handler - async (args, context) => { content: [...], isError?: boolean }
   * @param {object} [options] - 可选扩展元数据 (如 annotations)
   */
  registerTool(name, description, inputSchema, handler, options = {}) {
    this.tools.set(name, {
      name,
      description,
      inputSchema: inputSchema || { type: 'object', properties: {} },
      handler,
      annotations: options?.annotations || undefined,
    });
  }

  /**
   * 注册或更新一个后台 Task
   * @param {string} taskId
   * @param {object} taskInfo
   */
  setTask(taskId, taskInfo) {
    this.tasks.set(taskId, {
      id: taskId,
      status: taskInfo.status || 'running', // running, completed, failed, cancelled
      progress: taskInfo.progress ?? 0,
      metadata: taskInfo.metadata || {},
      result: taskInfo.result || null,
      updatedAt: new Date().toISOString(),
    });
  }

  getTask(taskId) {
    return this.tasks.get(taskId) || null;
  }

  listTasks() {
    return Array.from(this.tasks.values());
  }

  /**
   * 处理单条 JSON-RPC 请求并返回响应对象（若无需响应则返回 null）
   * @param {object} request
   * @param {object} context
   * @returns {Promise<object|null>}
   */
  async handleMessage(request, context = {}) {
    if (!request || typeof request !== 'object') {
      return createError(null, ErrorCodes.InvalidRequest, 'Invalid Request object');
    }

    const { id, method, params } = request;

    // 通知类请求（无 id）
    const isNotification = id === undefined || id === null;

    const requestProtocolVersion = params?._meta?.['io.modelcontextprotocol/protocolVersion'];
    const isModern = requestProtocolVersion === '2026-07-28';
    if (method !== 'initialize' && method !== 'notifications/initialized'
      && requestProtocolVersion !== undefined && requestProtocolVersion !== '2026-07-28') {
      return createError(id, -32022, `Unsupported protocol version: ${requestProtocolVersion}`, { supported: ['2026-07-28'] });
    }
    if (method !== 'initialize' && method !== 'notifications/initialized' && isModern && !this.hasModernProtocolMeta(params)) {
      return createError(id, ErrorCodes.InvalidParams, 'MCP 2026 request metadata is required');
    }

    try {
      switch (method) {
        case 'initialize': {
          this.initialized = true;
          const supportedVersions = ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'];
          const clientVer = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '';
          const negotiatedVersion = supportedVersions.includes(clientVer) ? clientVer : '2025-11-25';
          const capabilities = {
            tools: { listChanged: false },
            experimental: {
              elicitation: { form: true },
            },
          };
          capabilities.tasks = { list: {}, cancel: {} };
          capabilities.experimental.skills = { list: true };
          const result = {
            protocolVersion: negotiatedVersion,
            capabilities,
            serverInfo: {
              name: this.name,
              version: this.version,
            },
          };
          return createResponse(id, result);
        }

        case 'server/discover': {
          if (!isModern || !this.hasModernProtocolMeta(params)) {
            return createError(id, ErrorCodes.InvalidParams, 'server/discover requires MCP 2026-07-28 request metadata');
          }
          return this.createProtocolResponse(id, {
            supportedVersions: ['2026-07-28'],
            capabilities: {
              tools: { listChanged: false },
              resources: {},
              extensions: { 'io.modelcontextprotocol/skills': {} },
            },
            ttlMs: 0,
            cacheScope: 'public',
          }, true);
        }

        case 'notifications/initialized': {
          // 客户端握手确认通知
          return null;
        }

        case 'ping': {
          return this.createProtocolResponse(id, {}, isModern);
        }

        case 'resources/list': {
          if (isModern) {
            const allResources = Array.from(this.skillsProtocol.resources.values()).map(({ uri, name, description }) => ({
              uri,
              name,
              description: uri.endsWith('/SKILL.md')
                ? description
                : `ReasonWeave skill resource: ${name}`,
              mimeType: pathExtensionMimeType(uri),
            }));
            const pageSize = 50;
            const offset = this.pageOffset(params?.cursor);
            const resources = allResources.slice(offset, offset + pageSize);
            const result = { resources, ttlMs: 0, cacheScope: 'private' };
            if (offset + pageSize < allResources.length) result.nextCursor = String(offset + pageSize);
            return this.createProtocolResponse(id, result, true);
          }
          return this.createProtocolResponse(id, { resources: [] }, false);
        }

        case 'resources/read': {
          if (!isModern) {
            return createError(id, ErrorCodes.MethodNotFound, 'Method not supported: resources/read');
          }
          const resource = this.skillsProtocol.resources.get(params?.uri);
          if (!resource) return createError(id, ErrorCodes.InvalidParams, `Resource not found: ${params?.uri}`);
          const bytes = resource.read();
          const content = bytes.toString('utf8');
          const contentItem = Buffer.from(content, 'utf8').equals(bytes)
            ? { uri: params.uri, mimeType: pathExtensionMimeType(params.uri), text: content }
            : { uri: params.uri, mimeType: 'application/octet-stream', blob: bytes.toString('base64') };
          return this.createProtocolResponse(id, { contents: [contentItem], ttlMs: 0, cacheScope: 'private' }, true);
        }

        case 'resources/templates/list': {
          return this.createProtocolResponse(id, isModern
            ? { resourceTemplates: [], ttlMs: 0, cacheScope: 'private' }
            : { resourceTemplates: [] }, isModern);
        }

        case 'prompts/list': {
          return this.createProtocolResponse(id, isModern
            ? { prompts: [], ttlMs: 0, cacheScope: 'private' }
            : { prompts: [] }, isModern);
        }

        case 'tools/list': {
          const {list,discovery}=this.inventory();
          return this.createProtocolResponse(id,{
            tools:list,...(isModern?{ttlMs:0,cacheScope:'private'}:{}),
            _meta:{'reasonweave/discovery':discovery},
          },isModern);
        }

        case 'tools/call': {
          const toolName = params?.name;
          const toolArgs = params?.arguments || {};
          const tool = this.tools.get(toolName);

          if (!tool) {
            return createError(id, ErrorCodes.MethodNotFound, `Tool not found: ${toolName}`);
          }

          try {
            const consumerTool=/^reasonweave_(consumer_|delivery_)/.test(params.name);
            const snapshot=consumerTool?this.inventory().discovery:null;
            if(snapshot && snapshot.runtimeState!=='MATCHED')
              return this.createProtocolResponse(id,{isError:true,content:[{type:'text',text:JSON.stringify({
                state:'BLOCKED',reason:'RESTART_REQUIRED',discovery:snapshot})}]},isModern);
            const output = await tool.handler(toolArgs, { ...context, server: this });
            if(snapshot && this.inventory().discovery.runtimeState!=='MATCHED')
              return this.createProtocolResponse(id,{isError:true,content:[{type:'text',text:JSON.stringify({
                state:'BLOCKED',reason:'RESTART_REQUIRED'})}]},isModern);
            // 标准化 content 格式
            let content;
            if (Array.isArray(output?.content)) {
              content = output.content;
            } else if (typeof output === 'string') {
              content = [{ type: 'text', text: output }];
            } else {
              content = [{ type: 'text', text: JSON.stringify(output, null, 2) }];
            }

            return this.createProtocolResponse(id, {
              content,
              ...(snapshot?{_meta:{'reasonweave/discovery':snapshot}}:{}),
              isError: Boolean(output?.isError),
            }, isModern);
          } catch (handlerErr) {
            // v2.1.6：session_id 校验失败（SessionIdError）返回干净的 InvalidParams 指引，不带堆栈噪音
            if (handlerErr?.code === 'INVALID_SESSION_ID') {
              return this.createProtocolResponse(id, {
                content: [{ type: 'text', text: handlerErr.message }],
                isError: true,
              }, isModern);
            }
            return this.createProtocolResponse(id, {
              content: [
                {
                  type: 'text',
                  text: `Tool execution error: ${handlerErr.message}\n${handlerErr.stack || ''}`,
                },
              ],
              isError: true,
            }, isModern);
          }
        }

        case 'tasks/list': {
          return this.createProtocolResponse(id, { tasks: this.listTasks() }, isModern);
        }

        case 'tasks/get': {
          const taskId = params?.taskId || params?.id;
          const task = this.getTask(taskId);
          if (!task) {
            return createError(id, ErrorCodes.InvalidParams, `Task not found: ${taskId}`);
          }
          return this.createProtocolResponse(id, { task }, isModern);
        }

        case 'tasks/cancel': {
          const taskId = params?.taskId || params?.id;
          const task = this.getTask(taskId);
          if (!task) {
            return createError(id, ErrorCodes.InvalidParams, `Task not found: ${taskId}`);
          }
          task.status = 'cancelled';
          task.updatedAt = new Date().toISOString();
          return this.createProtocolResponse(id, { task }, isModern);
        }

        case 'skills/list': {
          if (isModern) {
            return this.createProtocolResponse(id, this.skillsPage(params), true);
          }
          return this.createProtocolResponse(id, { skills: this.listSkills() }, false);
        }

        case 'skills/get': {
          if (isModern) {
            const skill = this.skillsProtocol.skills.get(params?.uri);
            if (!skill) return createError(id, ErrorCodes.InvalidParams, `Skill not found: ${params?.uri}`);
            return this.createProtocolResponse(id, { skill, ttlMs: 0, cacheScope: 'private' }, true);
          }
          const skillName = params?.name || params?.skill;
          const skill = this.getSkill(skillName);
          if (!skill) {
            return createError(id, ErrorCodes.InvalidParams, `Skill not found: ${skillName}`);
          }
          return this.createProtocolResponse(id, { skill }, false);
        }

        case 'elicitation/get': {
          const elicitId = params?.id || params?.elicitationId;
          const item = this.getElicitation(elicitId);
          if (!item) {
            return createError(id, ErrorCodes.InvalidParams, `Elicitation not found: ${elicitId}`);
          }
          return this.createProtocolResponse(id, { elicitation: item }, isModern);
        }

        case 'elicitation/respond': {
          const elicitId = params?.id || params?.elicitationId;
          const status = params?.status || 'confirmed'; // confirmed, rejected, cancelled
          const data = params?.data || {};
          const ok = this.resolveElicitation(elicitId, status, data);
          if (!ok) {
            return createError(id, ErrorCodes.InvalidParams, `Elicitation not found: ${elicitId}`);
          }
          return this.createProtocolResponse(id, { success: true, elicitation: this.getElicitation(elicitId) }, isModern);
        }

        default: {
          if (isNotification) return null;
          return createError(id, ErrorCodes.MethodNotFound, `Method not supported: ${method}`);
        }
      }
    } catch (err) {
      if (isNotification) return null;
      return createError(id, ErrorCodes.InternalError, err.message);
    }
  }

  /**
   * 启动 stdio 监听服务
   * @param {NodeJS.ReadableStream} stdin
   * @param {NodeJS.WritableStream} stdout
   */
  listen(stdin = process.stdin, stdout = process.stdout) {
    const rl = readline.createInterface({
      input: stdin,
      output: null,
      terminal: false,
    });

    rl.on('line', async (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;

      try {
        const json = JSON.parse(trimmed);
        const resp = await this.handleMessage(json);
        if (resp !== null) {
          stdout.write(JSON.stringify(resp) + '\n');
        }
      } catch (e) {
        const parseErr = createError(null, ErrorCodes.ParseError, 'Failed to parse JSON body');
        stdout.write(JSON.stringify(parseErr) + '\n');
      }
    });

    return () => rl.close();
  }
}
