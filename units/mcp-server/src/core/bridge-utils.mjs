// bridge-utils.mjs — 内部 MCP Bridge 共享工作区定位、会话环境与 CLI 调度辅助函数
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// units/mcp-server/src/core -> units/
const PACKAGE_UNITS_DIR = path.resolve(__dirname, '..', '..', '..');

/**
 * 标准 MCP 2025 ToolAnnotations 预设，声明工具的只读/破坏/幂等/外网边界特性
 */
export const TOOL_ANNOTATIONS = Object.freeze({
  READ_ONLY: Object.freeze({
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  }),
  WRITE_LOCAL: Object.freeze({
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  }),
  IDEMPOTENT_WRITE_LOCAL: Object.freeze({
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  }),
  DESTRUCTIVE_LOCAL: Object.freeze({
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  }),
});

/**
 * 会话 ID 属性 —— Baton MCP 工具集的单一事实源 (v2.1.6，v2.5.0 收口宿主映射)。
 * task-bridge (12 个) 与 gate-bridge (3 个) 共 15 个会话亲和工具统一引用本定义，
 * 一处修改即可让全部工具的 schema 声明同时生效。
 *
 * 注意：MCP Server 的 tools/call 不执行 JSON Schema 校验（见 core/server.mjs），
 * 因此真正的硬拦截由 assertSessionId() / buildBatonEnv() 在运行时统一完成，
 * 杜绝「传了空值被静默忽略」与「缺失时静默回退到 CLI 的 ppid-* 会话」这两类假绿。
 */
export const SESSION_PROP = Object.freeze({
  type: 'string',
  description: '当前 Agent 自身的会话 ID（会话身份门禁核心依据）。显式传参优先级最高：传你自己的会话 ID，严禁复用工单 ID——它绑定发起方 origin_session，会把你锁进错误的 lane。未显式传入时，运行时按受信任宿主会话变量链归一化（BATON_SESSION_ID → ANTIGRAVITY_CONVERSATION_ID → CURSOR_CONVERSATION_ID → CLAUDE_CONVERSATION_ID → CLAUDE_SESSION_ID → CODEX_SESSION_ID → CODEX_THREAD_ID → WORKBUDDY_CONVERSATION_ID → WORKBUDDY_SESSION_ID → CODEBUDDY_CONVERSATION_ID → CODEBUDDY_SESSION_ID → CODEBUDDY_SANDBOX_BROKER_SESSION_ID → WORKBUDDY_SANDBOX_BROKER_SESSION_ID → WINDSURF_CONVERSATION_ID → TERM_SESSION_ID → SESSION_ID → BAGGAGE）。显式参数缺失且宿主未注入任何受支持变量、或注入多个互不一致的宿主身份时，一律 fail-closed 返回 InvalidParams，绝不静默降级到 ppid-*。传入空串/全空白会被拒绝。',
  minLength: 1,
  pattern: '^\\S',
});

/** 会话 ID 校验失败的专用错误，供 tools/call 统一转成干净的 InvalidParams 文本 */
export class SessionIdError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SessionIdError';
    this.code = 'INVALID_SESSION_ID';
  }
}

/**
 * 受信任的宿主会话身份环境变量链（单一事实源，v2.5.0）。
 * 顺序即优先级：靠前者优先。与 units/handoffs 的 KNOWN_SESSION_ENV_KEYS 对齐，
 * 并显式收录 Codex 宿主注入的 CODEX_THREAD_ID / CODEX_SESSION_ID（Codex 当前不注入 BATON_SESSION_ID）。
 *
 * 严禁把 Ticket ID、PPID/PID 或不明来源 ID 当作会话 ID——本白名单即信任边界，
 * 白名单之外的 *_SESSION_ID / *_CONVERSATION_ID 一律不采信，并 fail-closed。
 */
export const HOST_SESSION_ENV_KEYS = Object.freeze([
  'BATON_SESSION_ID',
  'ANTIGRAVITY_CONVERSATION_ID',
  'CURSOR_CONVERSATION_ID',
  'CLAUDE_CONVERSATION_ID',
  'CLAUDE_SESSION_ID',
  'CODEX_SESSION_ID',
  'CODEX_THREAD_ID',
  'WORKBUDDY_CONVERSATION_ID',
  'WORKBUDDY_SESSION_ID',
  'CODEBUDDY_CONVERSATION_ID',
  'CODEBUDDY_SESSION_ID',
  'CODEBUDDY_SANDBOX_BROKER_SESSION_ID',
  'WORKBUDDY_SANDBOX_BROKER_SESSION_ID',
  'WINDSURF_CONVERSATION_ID',
]);

/** 通用兜底变量（低信任，非宿主专属）：仅当 HOST_SESSION_ENV_KEYS 全部为空时按序取第一个非空值；不参与冲突检测。 */
export const GENERIC_SESSION_ENV_KEYS = Object.freeze(['TERM_SESSION_ID', 'SESSION_ID']);

/** 与 units/handoffs getSessionId() 保持一致的会话 ID 规范化（剥离非法字符，防路径/ID 注入） */
function sanitizeSessionId(value) {
  return String(value).trim().replace(/[^a-zA-Z0-9_-]/g, '_');
}

/** 从 W3C BAGGAGE 提取兜底会话 ID（如 codebuddy.session_id=... / workbuddy.session_id=... / session_id=...） */
function extractBaggageSessionId(baggage) {
  if (!baggage || typeof baggage !== 'string') return '';
  for (const part of baggage.split(',')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const k = part.slice(0, eqIdx).trim().toLowerCase();
    if (k === 'codebuddy.session_id' || k === 'workbuddy.session_id' || k === 'session_id') {
      let v = part.slice(eqIdx + 1).split(';')[0].trim();
      try { v = decodeURIComponent(v); } catch {}
      if (v) return v;
    }
  }
  return '';
}

/**
 * 从受信任宿主会话变量解析出唯一会话 ID（优先级 + 冲突 fail-closed）。
 * - 宿主专属变量（HOST_SESSION_ENV_KEYS）全部为空 → 回退通用变量（TERM_SESSION_ID / SESSION_ID）→ 再回退 BAGGAGE → 空串。
 * - 宿主专属变量中若出现多个互不一致（规范化后不同）的值 → 视为身份冲突，抛 SessionIdError（fail-closed）。
 * - 通用变量与 BAGGAGE 属低信任兜底，不参与冲突检测；宿主专属变量与通用变量同时存在时，宿主专属优先且不与通用变量冲突。
 * @param {NodeJS.ProcessEnv} env
 * @returns {string} 规范化后的会话 ID（空串表示未解析到）
 */
export function resolveHostSessionId(env = process.env) {
  const distinct = new Map(); // sanitized value -> first key
  for (const k of HOST_SESSION_ENV_KEYS) {
    const v = env?.[k];
    if (typeof v === 'string' && v.trim()) {
      const s = sanitizeSessionId(v);
      if (s && !distinct.has(s)) distinct.set(s, k);
    }
  }
  if (distinct.size > 1) {
    const pairs = [...distinct.entries()].map(([val, key]) => `${key}=${val}`).join(', ');
    throw new SessionIdError(
      `InvalidParams: conflicting host session identities detected (${pairs}). 宿主注入了多个互不一致的会话身份，请归一化到单一 BATON_SESSION_ID 或显式传入 session_id。`
    );
  }
  if (distinct.size === 1) return [...distinct.keys()][0];
  for (const k of GENERIC_SESSION_ENV_KEYS) {
    const v = env?.[k];
    if (typeof v === 'string' && v.trim()) return sanitizeSessionId(v);
  }
  const baggageId = extractBaggageSessionId(env?.BAGGAGE);
  return baggageId ? sanitizeSessionId(baggageId) : '';
}

/**
 * 统一解析并校验会话 ID（一处定义，15 个 Baton 工具经 buildBatonEnv 同时生效）。
 * 优先级：显式参数 session_id > 受信任宿主变量链（含 CODEX_THREAD_ID 等）> 通用兜底 > BAGGAGE。
 * - 显式传入但无效（非字符串 / 空串 / 全空白）→ 拒绝，不再静默忽略
 * - 未传入且宿主注入受支持会话变量 → 沿用（归一化回退）
 * - 宿主注入多个互不一致身份 → 拒绝（冲突 fail-closed）
 * - 三者皆无 → 拒绝，不再让 CLI 静默兜底为 ppid-*
 * @returns {string} 规范化后的会话 ID
 */
export function assertSessionId(args = {}, env = process.env) {
  const raw = args?.session_id;
  if (raw !== undefined) {
    if (typeof raw !== 'string' || !raw.trim()) {
      throw new SessionIdError(
        'InvalidParams: session_id must be a non-empty string (your own agent session ID; never reuse the ticket ID). 空串、全空白或非字符串一律不接受。'
      );
    }
    return raw.trim();
  }
  const fromHost = resolveHostSessionId(env);
  if (fromHost) return fromHost;
  throw new SessionIdError(
    'InvalidParams: session_id is required (your own agent session ID; never reuse the ticket ID). The host did not inject any supported session variable either; refusing to silently fall back to a ppid-* session. 请显式传入 session_id，或由宿主注入受支持的会话变量（如 BATON_SESSION_ID / CODEX_THREAD_ID / CODEX_SESSION_ID）。'
  );
}

/**
 * 解析目标工作区目录：优先调用参数 args.cwd，其次服务端启动选项 bridgeOptions.cwd，最后回退 process.cwd()
 * @param {object} args
 * @param {object} bridgeOptions
 * @returns {string}
 */
export function resolveBridgeCwd(args = {}, bridgeOptions = {}) {
  if (typeof args?.cwd === 'string' && args.cwd.trim()) {
    return path.resolve(args.cwd.trim());
  }
  return bridgeOptions?.cwd ? path.resolve(bridgeOptions.cwd) : process.cwd();
}

/**
 * 构建带会话 ID 透传与本地包根环境变量的 CLI 执行环境
 * @param {object} args
 * @param {object} extraEnv
 * @returns {NodeJS.ProcessEnv}
 */
export function buildBatonEnv(args = {}, extraEnv = {}) {
  const env = {
    ...process.env,
    ...extraEnv,
  };
  // 集中式运行时硬拦截（一处覆盖全部 Baton 工具）。
  // 传入空串/全空白/非字符串，或既无显式参数又无任何受支持宿主会话变量注入时，
  // 直接抛 SessionIdError（由 tools/call 统一转成 isError 响应），
  // 不再把无效值静默忽略、也不让 CLI 兜底成 ppid-* 假会话。
  const sessionId = assertSessionId(args, env);
  env.BATON_SESSION_ID = sessionId;
  if (typeof args?.id_format === 'string' && args.id_format.trim()) {
    env.BATON_ID_FORMAT = args.id_format.trim();
  }
  return env;
}

/**
 * 从 baton new 输出中提取完整工单 ID（保留 v2.47.0+ -R1..-RN 后缀）
 * @param {string} stdout
 * @returns {string|null}
 */
export function extractTicketIdFromOutput(stdout = '') {
  if (!stdout) return null;
  const createdMatch = stdout.match(/(?:Created Intra-Repo Baton|已创建仓内交接)\s+([A-Za-z0-9_.-]+)/);
  if (createdMatch) return createdMatch[1];
  const patternMatch = stdout.match(
    /([A-Za-z0-9_-]+-\d{8}-(?:(?:\d{2}-(?:task|bug|feature|question|continuation|review))|(?:\d{4,6}(?:-\d{2})?))(?:-R\d+)?|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:-\d{2})?(?:-R\d+)?|session-[A-Za-z0-9_-]+(?:-R\d+)?)/i
  );
  return patternMatch ? patternMatch[1] : null;
}

/**
 * 定位内部 Unit 执行脚本：cwd 向上嗅探 -> 环境变量覆写 -> 当前包内 units/ 绝对路径 -> 全局命令回退
 * @param {string} cwd
 * @param {string[]} relativeSegments - e.g. ['units', 'handoffs', 'handoff.mjs']
 * @param {string} fallbackBin
 * @returns {string}
 */
export function resolveUnitBinary(cwd, relativeSegments, fallbackBin) {
  if (fallbackBin === 'baton' && process.env.BATON_BIN && fs.existsSync(process.env.BATON_BIN)) {
    return process.env.BATON_BIN;
  }

  let dir = cwd;
  for (let i = 0; i < 6; i++) {
    const candidate = path.join(dir, ...relativeSegments);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  // 直接回退至当前 ReasonWeave 安装包内的对应 Unit 脚本，摆脱 GUI PATH 丢失依赖
  if (relativeSegments[0] === 'units' && relativeSegments.length > 1) {
    const packagedCandidate = path.join(PACKAGE_UNITS_DIR, ...relativeSegments.slice(1));
    if (fs.existsSync(packagedCandidate)) {
      return packagedCandidate;
    }
  }

  return fallbackBin;
}

/**
 * 安全执行内部 CLI（跨 Bridge 统一调度器）
 * @param {string} binPath
 * @param {string[]} cliArgs
 * @param {object} options
 * @returns {{ stdout: string, exitCode: number, error?: string }}
 */
export function execUnitCli(binPath, cliArgs, options = {}) {
  const cwd = options.cwd || process.cwd();
  if (!fs.existsSync(cwd)) {
    return {
      stdout: `❌ 工作区目录不存在: ${cwd}`,
      exitCode: 1,
      error: `ENOENT: ${cwd}`,
    };
  }

  const isDirectJs = binPath.endsWith('.mjs') || binPath.endsWith('.js');
  const execCmd = isDirectJs ? process.execPath : binPath;
  const execArgs = isDirectJs ? [binPath, ...cliArgs] : cliArgs;

  try {
    const stdout = execFileSync(execCmd, execArgs, {
      cwd,
      env: options.env || process.env,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: options.timeout || 15000,
      ...(options.maxBuffer ? {maxBuffer:options.maxBuffer} : {}),
    });
    return { stdout, exitCode: 0 };
  } catch (err) {
    // A killed/overflowing child can leave a partial JSON prefix in stdout.
    if (options.maxBuffer && (err.code || err.signal || err.status == null)) {
      const error=err.code==='ENOBUFS'?'CLI_OUTPUT_TOO_LARGE':'CLI_EXECUTION_FAILED';
      return {stdout:JSON.stringify({state:'BLOCKED',canApply:false,error}),exitCode:2,error};
    }
    const out = (err.stdout ? String(err.stdout) : '') + (err.stderr ? String(err.stderr) : '');
    return {
      stdout: out || err.message,
      exitCode: typeof err.status === 'number' ? err.status : 1,
      error: err.message,
    };
  }
}

/**
 * 跨平台判定两个可执行脚本路径是否指向同一入口文件（兼容 npm link 符号链接及 Windows 盘符/路径大小写与斜杠差异）
 * @param {string} argv1
 * @param {string} targetFile
 * @param {string} [platform]
 * @returns {boolean}
 */
export function isSameExecutablePath(argv1, targetFile, platform = process.platform) {
  if (!argv1 || !targetFile) return false;
  const isWin = platform === 'win32' || /^[a-z]:[\\/]/i.test(argv1) || /^[a-z]:[\\/]/i.test(targetFile);
  const normalize = (p) => {
    let resolved = String(p);
    if (!isWin || platform === process.platform) {
      try {
        resolved = fs.realpathSync(resolved);
      } catch {
        resolved = path.resolve(resolved);
      }
    }
    let out = resolved.replace(/\\/g, '/').replace(/\/+$/, '');
    if (isWin) out = out.toLowerCase();
    return out;
  };
  return normalize(argv1) === normalize(targetFile);
}
