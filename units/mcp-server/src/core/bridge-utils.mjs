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
 * 会话 ID 属性 —— Baton MCP 工具集的单一事实源 (v2.1.6)。
 * task-bridge (11 个) 与 gate-bridge (3 个) 共 14 个工具统一引用本定义，
 * 一处修改即可让全部工具的 schema 声明同时生效。
 *
 * 注意：MCP Server 的 tools/call 不执行 JSON Schema 校验（见 core/server.mjs），
 * 因此真正的硬拦截由 assertSessionId() / buildBatonEnv() 在运行时统一完成，
 * 杜绝「传了空值被静默忽略」与「缺失时静默回退到 CLI 的 ppid-* 会话」这两类假绿。
 */
export const SESSION_PROP = Object.freeze({
  type: 'string',
  description: '当前 Agent 自身的会话 ID（必填；透传 BATON_SESSION_ID 满足 T5/T6 会话亲和与隔离门禁）。严禁复用工单 ID——它绑定发起方 origin_session，会把你锁进错误的 lane。传入空串/全空白会被拒绝；未提供时仅当宿主显式注入 BATON_SESSION_ID 才允许回退，否则返回 InvalidParams，绝不静默降级。',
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
 * 统一解析并校验会话 ID（一处定义，14 个 Baton 工具经 buildBatonEnv 同时生效）。
 * - 显式传入但无效（非字符串 / 空串 / 全空白）→ 拒绝，不再静默忽略
 * - 未传入且宿主已注入 BATON_SESSION_ID → 沿用（合法回退）
 * - 两者皆无 → 拒绝，不再让 CLI 静默兜底为 ppid-*
 * @returns {string} 规范化后的会话 ID
 */
export function assertSessionId(args = {}, env = process.env) {
  const raw = args?.session_id;
  if (raw !== undefined && raw !== null) {
    if (typeof raw !== 'string' || !raw.trim()) {
      throw new SessionIdError(
        'InvalidParams: session_id must be a non-empty string (your own agent session ID; never reuse the ticket ID). 空串、全空白或非字符串一律不接受。'
      );
    }
    return raw.trim();
  }
  const fromEnv = env?.BATON_SESSION_ID;
  if (typeof fromEnv === 'string' && fromEnv.trim()) return fromEnv.trim();
  throw new SessionIdError(
    'InvalidParams: session_id is required (your own agent session ID; never reuse the ticket ID). The host did not inject BATON_SESSION_ID either; refusing to silently fall back to a ppid-* session. 请显式传入你自己的会话 ID（MCP session_id / CLI BATON_SESSION_ID）。'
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
  // v2.1.6：集中式运行时硬拦截（一处覆盖全部 Baton 工具）。
  // 传入空串/全空白/非字符串，或既无参数又无宿主 BATON_SESSION_ID 注入时，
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
    });
    return { stdout, exitCode: 0 };
  } catch (err) {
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
