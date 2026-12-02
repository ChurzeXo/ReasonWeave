import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TOOLKIT_ROOT = path.resolve(__dirname, '..');

/**
 * 解析当前 ReasonWeave 工具链统一版本号（SSOT: 根 package.json）
 * 仅在极端独立拷贝场景缺少 package.json 时回退读取指定 fallbackDir/VERSION.md。
 * @param {string} [fallbackDir]
 * @returns {string}
 */
export function readToolkitVersion(fallbackDir) {
  try {
    const pkgPath = path.join(TOOLKIT_ROOT, 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (typeof pkg.version === 'string' && pkg.version.trim()) {
        return pkg.version.trim();
      }
    }
  } catch {}

  if (fallbackDir) {
    try {
      const vPath = path.join(fallbackDir, 'VERSION.md');
      if (fs.existsSync(vPath)) {
        const line = fs.readFileSync(vPath, 'utf8').trim().split('\n')[0];
        const m = line.match(/v?(\d+\.\d+\.\d+)/);
        if (m) return m[1];
      }
    } catch {}
  }

  throw new Error('[reasonweave] Unable to resolve toolkit version: neither package.json nor VERSION.md is readable. Refusing to fall back to a stale hardcoded version.');
}
