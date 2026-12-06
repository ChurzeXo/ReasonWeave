/**
 * 严格 CLI 参数解析与通用 --help / --version 检测工具（零外部依赖）。
 * 防止缺失值参数吞并后续 --flag、静音忽略未知选项或 --help 触发写盘副作用。
 */

export function hasHelpFlag(argv = []) {
  return argv.includes('--help') || argv.includes('-h');
}

export function hasVersionFlag(argv = []) {
  return argv.includes('--version') || argv.includes('-v');
}

/**
 * 解析命令行参数。
 * @param {string[]} argv
 * @param {object} [spec]
 * @param {Set<string>|string[]} [spec.booleanFlags]
 * @param {Set<string>|string[]} [spec.valueFlags]
 * @param {Set<string>|string[]} [spec.allowNegativeValueFlags] 允许取值以 '-' 开头的值参数（如 --body、--cmd）
 * @param {boolean} [spec.allowUnknownFlags] 是否透传未知选项（用于包装外部脚本的 run/throttle 等命令）
 */
export function parseCliArgs(argv = [], {
  booleanFlags = [],
  valueFlags = [],
  allowNegativeValueFlags = [],
  allowUnknownFlags = false,
} = {}) {
  const boolSet = booleanFlags instanceof Set ? booleanFlags : new Set(booleanFlags);
  const valSet = valueFlags instanceof Set ? valueFlags : new Set(valueFlags);
  const allowNegSet = allowNegativeValueFlags instanceof Set
    ? allowNegativeValueFlags
    : new Set(allowNegativeValueFlags);

  const flags = new Set();
  const values = Object.create(null);
  const multiValues = Object.create(null);
  const positionals = [];
  const passthrough = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = String(argv[i]);
    if (arg === '--') {
      passthrough.push(...argv.slice(i + 1));
      break;
    }

    const eqIdx = arg.indexOf('=');
    if (eqIdx > 0 && arg.startsWith('--')) {
      const flagName = arg.slice(0, eqIdx);
      const inlineVal = arg.slice(eqIdx + 1);
      if (valSet.has(flagName)) {
        if (!inlineVal) {
          return {
            ok: false,
            error: 'MISSING_FLAG_VALUE',
            flag: flagName,
            message: `参数 ${flagName} 缺少取值`,
          };
        }
        values[flagName] = inlineVal;
        if (!multiValues[flagName]) multiValues[flagName] = [];
        multiValues[flagName].push(inlineVal);
        continue;
      }
      if (boolSet.has(flagName)) {
        return {
          ok: false,
          error: 'INVALID_FLAG_SYNTAX',
          flag: flagName,
          message: `布尔选项 ${flagName} 不接受等号赋值`,
        };
      }
    }

    if (valSet.has(arg)) {
      if (i + 1 >= argv.length) {
        return {
          ok: false,
          error: 'MISSING_FLAG_VALUE',
          flag: arg,
          message: `参数 ${arg} 缺少取值`,
        };
      }
      const next = String(argv[i + 1]);
      if (!allowNegSet.has(arg) && next.startsWith('-') && next !== '-') {
        return {
          ok: false,
          error: 'MISSING_FLAG_VALUE',
          flag: arg,
          message: `参数 ${arg} 缺少有效取值（收到选项 ${next}）`,
        };
      }
      values[arg] = next;
      if (!multiValues[arg]) multiValues[arg] = [];
      multiValues[arg].push(next);
      i++;
      continue;
    }

    if (boolSet.has(arg)) {
      flags.add(arg);
      continue;
    }

    if (arg.startsWith('-') && arg !== '-') {
      if (allowUnknownFlags) {
        passthrough.push(arg);
        continue;
      }
      return {
        ok: false,
        error: 'UNKNOWN_FLAG',
        flag: arg,
        message: `未知选项: ${arg}`,
      };
    }

    positionals.push(arg);
  }

  return { ok: true, flags, values, multiValues, positionals, passthrough };
}
