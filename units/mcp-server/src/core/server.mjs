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

export class McpServer {
  constructor(options = {}) {
    this.name = options.name || 'reasonweave-mcp-server';
    this.version = options.version || '0.1.0';
    this.tools = new Map();
    this.tasks = new Map(); // task_id -> task_meta
    this.skills = new Map(); // skill_name -> skill_meta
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

    try {
      switch (method) {
        case 'initialize': {
          this.initialized = true;
          const supportedVersions = ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'];
          const clientVer = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '';
          const negotiatedVersion = supportedVersions.includes(clientVer) ? clientVer : MCP_PROTOCOL_VERSION;
          const result = {
            protocolVersion: negotiatedVersion,
            capabilities: {
              tools: { listChanged: false },
              tasks: { list: {}, cancel: {} },
              experimental: {
                skills: { list: true },
                elicitation: { form: true },
              },
            },
            serverInfo: {
              name: this.name,
              version: this.version,
            },
          };
          return createResponse(id, result);
        }

        case 'notifications/initialized': {
          // 客户端握手确认通知
          return null;
        }

        case 'ping': {
          return createResponse(id, {});
        }

        case 'resources/list': {
          return createResponse(id, { resources: [] });
        }

        case 'resources/templates/list': {
          return createResponse(id, { resourceTemplates: [] });
        }

        case 'prompts/list': {
          return createResponse(id, { prompts: [] });
        }

        case 'tools/list': {
          const list = Array.from(this.tools.values()).map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema,
            ...(t.annotations ? { annotations: t.annotations } : {}),
          }));
          return createResponse(id, { tools: list });
        }

        case 'tools/call': {
          const toolName = params?.name;
          const toolArgs = params?.arguments || {};
          const tool = this.tools.get(toolName);

          if (!tool) {
            return createError(id, ErrorCodes.MethodNotFound, `Tool not found: ${toolName}`);
          }

          try {
            const output = await tool.handler(toolArgs, { ...context, server: this });
            // 标准化 content 格式
            let content;
            if (Array.isArray(output?.content)) {
              content = output.content;
            } else if (typeof output === 'string') {
              content = [{ type: 'text', text: output }];
            } else {
              content = [{ type: 'text', text: JSON.stringify(output, null, 2) }];
            }

            return createResponse(id, {
              content,
              isError: Boolean(output?.isError),
            });
          } catch (handlerErr) {
            // v2.1.6：session_id 校验失败（SessionIdError）返回干净的 InvalidParams 指引，不带堆栈噪音
            if (handlerErr?.code === 'INVALID_SESSION_ID') {
              return createResponse(id, {
                content: [{ type: 'text', text: handlerErr.message }],
                isError: true,
              });
            }
            return createResponse(id, {
              content: [
                {
                  type: 'text',
                  text: `Tool execution error: ${handlerErr.message}\n${handlerErr.stack || ''}`,
                },
              ],
              isError: true,
            });
          }
        }

        case 'tasks/list': {
          return createResponse(id, { tasks: this.listTasks() });
        }

        case 'tasks/get': {
          const taskId = params?.taskId || params?.id;
          const task = this.getTask(taskId);
          if (!task) {
            return createError(id, ErrorCodes.InvalidParams, `Task not found: ${taskId}`);
          }
          return createResponse(id, { task });
        }

        case 'tasks/cancel': {
          const taskId = params?.taskId || params?.id;
          const task = this.getTask(taskId);
          if (!task) {
            return createError(id, ErrorCodes.InvalidParams, `Task not found: ${taskId}`);
          }
          task.status = 'cancelled';
          task.updatedAt = new Date().toISOString();
          return createResponse(id, { task });
        }

        case 'skills/list': {
          return createResponse(id, { skills: this.listSkills() });
        }

        case 'skills/get': {
          const skillName = params?.name || params?.skill;
          const skill = this.getSkill(skillName);
          if (!skill) {
            return createError(id, ErrorCodes.InvalidParams, `Skill not found: ${skillName}`);
          }
          return createResponse(id, { skill });
        }

        case 'elicitation/get': {
          const elicitId = params?.id || params?.elicitationId;
          const item = this.getElicitation(elicitId);
          if (!item) {
            return createError(id, ErrorCodes.InvalidParams, `Elicitation not found: ${elicitId}`);
          }
          return createResponse(id, { elicitation: item });
        }

        case 'elicitation/respond': {
          const elicitId = params?.id || params?.elicitationId;
          const status = params?.status || 'confirmed'; // confirmed, rejected, cancelled
          const data = params?.data || {};
          const ok = this.resolveElicitation(elicitId, status, data);
          if (!ok) {
            return createError(id, ErrorCodes.InvalidParams, `Elicitation not found: ${elicitId}`);
          }
          return createResponse(id, { success: true, elicitation: this.getElicitation(elicitId) });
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
