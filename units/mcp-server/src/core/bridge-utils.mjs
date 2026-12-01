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
  if (typeof args?.session_id === 'string' && args.session_id.trim()) {
    env.BATON_SESSION_ID = args.session_id.trim();
  }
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
