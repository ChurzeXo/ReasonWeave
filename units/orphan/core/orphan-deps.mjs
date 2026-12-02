/**
 * orphan-deps.mjs — 孤儿依赖与未导入第三方包求解器 (ADR-0011 / ADR-0012)
 *
 * 核心逻辑：
 * 1. 解析项目清单（requirements.txt / package.json / pyproject.toml）；
 * 2. 扫描源码中真实的 import / require 声明；
 * 3. 求解差集：标出 0 引用的孤儿依赖，从物理层面消除 90%+ 虚假 CVE 报警。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync, spawnSync } from 'node:child_process';
import { readToolkitVersion } from '../../../bin/version.mjs';

const SCRIPT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORPHAN_VERSION = readToolkitVersion(SCRIPT_ROOT);

const PYPI_TO_IMPORT_MAP = {
  'python_dotenv': 'dotenv',
  'pyyaml': 'yaml',
  'scikit_learn': 'sklearn',
  'pillow': 'pil',
  'beautifulsoup4': 'bs4',
  'opencv_python': 'cv2',
  'protobuf': 'google',
  'google_protobuf': 'google',
  'google_genai': 'google',
  'python_multipart': 'multipart',
  'pyjwt': 'jwt',
  'attrs': 'attr',
};

const SKIPPED_LOCKFILES = new Set([
  'uv.lock',
  'poetry.lock',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'pipfile.lock',
]);

const UNSUPPORTED_MANIFESTS = new Set([
  'pipfile',
  'setup.py',
  'setup.cfg',
  'cargo.toml',
  'go.mod',
  'build.gradle',
  'build.gradle.kts',
  'pom.xml',
  'gemfile',
]);

const WALK_SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  '.venv',
  'venv',
  '__pycache__',
  'dist',
  'build',
  '.worktrees',
]);

const PY_AST_SCRIPT = `
import ast, json, sys
paths = json.loads(sys.stdin.read() or "[]")
mods = set()
for p in paths:
    try:
        with open(p, "r", encoding="utf-8", errors="replace") as fh:
            tree = ast.parse(fh.read(), filename=p)
    except Exception:
        continue
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name:
                    mods.add(alias.name.split(".")[0])
        elif isinstance(node, ast.ImportFrom):
            if getattr(node, "level", 0) == 0 and node.module:
                mods.add(node.module.split(".")[0])
        elif isinstance(node, ast.Call):
            fn = node.func
            is_dyn = (isinstance(fn, ast.Name) and fn.id == "__import__") or (
                isinstance(fn, ast.Attribute) and fn.attr == "import_module"
            )
            if is_dyn and node.args and isinstance(node.args[0], ast.Constant) and isinstance(node.args[0].value, str):
                val = node.args[0].value.strip()
                if val and not val.startswith("."):
                    mods.add(val.split(".")[0])
print(json.dumps(sorted(mods)))
`.trim();

function toPosixRel(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '');
}

function stripTomlComment(line) {
  let quote = null;
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote === '"') {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        quote = null;
      }
    } else if (quote === "'") {
      if (ch === "'") quote = null;
    } else {
      if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '#') {
        return line.slice(0, i);
      }
    }
  }
  return line;
}

function bracketBalanceDelta(str) {
  let quote = null;
  let escaped = false;
  let delta = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (quote === '"') {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        quote = null;
      }
    } else if (quote === "'") {
      if (ch === "'") quote = null;
    } else {
      if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '[') {
        delta++;
      } else if (ch === ']') {
        delta--;
      }
    }
  }
  return delta;
}

function extractPep508Name(spec) {
  let s = String(spec || '').trim();
  if (!s || s.startsWith('#') || s.startsWith('-')) return null;
  s = s.split(';')[0].trim();
  s = s.split('@')[0].trim();
  s = s.replace(/\[[^\]]*\]/g, '').trim();
  const m = s.match(/^([A-Za-z0-9][A-Za-z0-9._-]*)/);
  return m ? m[1] : null;
}

function parseTomlStringArray(rawArray) {
  // 去掉内联表 { include-group = "..." } 避免误提取内联表值
  let cleaned = '';
  let quote = null;
  let escaped = false;
  let braceDepth = 0;
  for (let i = 0; i < rawArray.length; i++) {
    const ch = rawArray[i];
    if (quote === '"') {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') quote = null;
      if (braceDepth === 0) cleaned += ch;
    } else if (quote === "'") {
      if (ch === "'") quote = null;
      if (braceDepth === 0) cleaned += ch;
    } else {
      if (ch === '"' || ch === "'") {
        quote = ch;
        if (braceDepth === 0) cleaned += ch;
      } else if (ch === '{') {
        braceDepth++;
      } else if (ch === '}') {
        if (braceDepth > 0) braceDepth--;
      } else if (braceDepth === 0) {
        cleaned += ch;
      }
    }
  }

  const items = [];
  const re = /"([^"\\]*(?:\\.[^"\\]*)*)"|'([^']*)'/g;
  let m;
  while ((m = re.exec(cleaned)) !== null) {
    items.push(m[1] !== undefined ? m[1] : m[2]);
  }
  return items;
}

export class OrphanDepsSolver {
  constructor(options = {}) {
    this.repoDir = options.repoDir || process.cwd();
    this.forceRegexFallback = Boolean(options.forceRegexFallback);
    this._pythonProbe = undefined;
  }

  discoverManifests() {
    const files = this.getTrackedFiles();
    const supported = [];
    const skipped = [];
    const unsupported = [];

    for (const rawFile of files) {
      const f = toPosixRel(rawFile);
      const base = path.posix.basename(f);
      const baseLower = base.toLowerCase();
      const dir = path.posix.dirname(f);
      const scopeDir = dir === '.' ? '' : dir;

      if (base === 'pyproject.toml') {
        supported.push({ manifest: f, type: 'python', format: 'pyproject.toml', scopeDir });
      } else if (
        base === 'requirements.txt' ||
        /^requirements[-_].+\.txt$/i.test(base) ||
        /(?:^|\/)requirements\/[^/]+\.txt$/i.test(f)
      ) {
        supported.push({ manifest: f, type: 'python', format: 'requirements.txt', scopeDir });
      } else if (base === 'package.json') {
        supported.push({ manifest: f, type: 'node', format: 'package.json', scopeDir });
      } else if (SKIPPED_LOCKFILES.has(baseLower)) {
        skipped.push({ manifest: f, reason: 'lockfile (source manifest audited separately)' });
      } else if (UNSUPPORTED_MANIFESTS.has(baseLower)) {
        unsupported.push({ manifest: f, reason: 'unsupported manifest format' });
      }
    }

    supported.sort((a, b) => a.manifest.localeCompare(b.manifest));
    skipped.sort((a, b) => a.manifest.localeCompare(b.manifest));
    unsupported.sort((a, b) => a.manifest.localeCompare(b.manifest));
    return { supported, skipped, unsupported };
  }

  parsePyprojectToml(content) {
    const normalized = String(content || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const rawLines = normalized.split('\n').map(stripTomlComment);

    // 合并多行数组赋值 key = [ ... ]
    const logicalLines = [];
    let pending = '';
    let bracketDepth = 0;

    for (const raw of rawLines) {
      const trimmed = raw.trim();
      if (!trimmed && bracketDepth <= 0) continue;
      if (bracketDepth > 0) {
        pending += ' ' + trimmed;
        bracketDepth += bracketBalanceDelta(trimmed);
        if (bracketDepth <= 0) {
          logicalLines.push(pending.trim());
          pending = '';
          bracketDepth = 0;
        }
      } else {
        const delta = bracketBalanceDelta(trimmed);
        if (delta > 0) {
          pending = trimmed;
          bracketDepth = delta;
        } else {
          logicalLines.push(trimmed);
        }
      }
    }
    if (pending.trim()) logicalLines.push(pending.trim());

    const runtime = [];
    const optional = [];
    const runtimeSeen = new Set();
    const optionalSeen = new Set();
    let currentSection = '';

    const pushRuntime = (name) => {
      if (!name) return;
      const norm = this.normalizePkgName(name);
      if (!runtimeSeen.has(norm)) {
        runtimeSeen.add(norm);
        runtime.push(name);
      }
    };
    const pushOptional = (name) => {
      if (!name) return;
      const norm = this.normalizePkgName(name);
      if (!runtimeSeen.has(norm) && !optionalSeen.has(norm)) {
        optionalSeen.add(norm);
        optional.push(name);
      }
    };

    for (const line of logicalLines) {
      if (line.startsWith('[[')) {
        currentSection = '';
        continue;
      }
      const secMatch = line.match(/^\[([^\]]+)\]$/);
      if (secMatch) {
        currentSection = secMatch[1].trim().replace(/["']/g, '');
        continue;
      }

      const eqIdx = line.indexOf('=');
      if (eqIdx === -1) continue;
      const key = line.slice(0, eqIdx).trim().replace(/^["']|["']$/g, '');
      const val = line.slice(eqIdx + 1).trim();

      if (currentSection === 'project' && key === 'dependencies' && val.startsWith('[')) {
        for (const item of parseTomlStringArray(val)) {
          pushRuntime(extractPep508Name(item));
        }
      } else if (currentSection === 'project.optional-dependencies' && val.startsWith('[')) {
        for (const item of parseTomlStringArray(val)) {
          pushOptional(extractPep508Name(item));
        }
      } else if (currentSection === 'tool.poetry.dependencies') {
        if (key.toLowerCase() !== 'python') {
          pushRuntime(extractPep508Name(key));
        }
      } else if (
        currentSection === 'tool.poetry.dev-dependencies' ||
        /^tool\.poetry\.group\.[^.]+\.dependencies$/.test(currentSection)
      ) {
        if (key.toLowerCase() !== 'python') {
          pushOptional(extractPep508Name(key));
        }
      } else if (currentSection === 'dependency-groups' && val.startsWith('[')) {
        for (const item of parseTomlStringArray(val)) {
          pushOptional(extractPep508Name(item));
        }
      }
    }

    return { runtime, optional };
  }

  detectPythonBin() {
    if (this._pythonProbe !== undefined) return this._pythonProbe;
    const candidates = process.platform === 'win32'
      ? [['py', ['-3']], ['python', []], ['python3', []]]
      : [['python3', []], ['python', []]];

    for (const [cmd, prefixArgs] of candidates) {
      try {
        const res = spawnSync(cmd, [...prefixArgs, '--version'], {
          encoding: 'utf8',
          stdio: 'pipe',
          timeout: 5000,
        });
        if (res.status === 0) {
          this._pythonProbe = {
            cmd,
            prefixArgs,
            label: [cmd, ...prefixArgs].join(' '),
          };
          return this._pythonProbe;
        }
      } catch {
        // try next candidate
      }
    }
    this._pythonProbe = null;
    return null;
  }

  isPythonPkgImported(pkg, importedSet) {
    const norm = this.normalizePkgName(pkg);
    if (importedSet.has(norm)) return true;
    const alias = PYPI_TO_IMPORT_MAP[norm];
    if (alias && importedSet.has(alias)) return true;
    return false;
  }

  /**
   * 深度扫描依赖清单与实际导入，返回带覆盖率明细的结构化报告
   */
  async scanDetailed(options = {}) {
    const includeOptional = Boolean(options.includeOptional);
    const { supported, skipped, unsupported } = this.discoverManifests();
    const scanned = [];
    const importCache = new Map();
    let pyEngineUsed = null;
    let pyFallbackUsed = false;
    let pyBinUsed = null;

    const getPythonImportsForScope = (scopeDir) => {
      const key = scopeDir || '__root__';
      if (!importCache.has(key)) {
        const res = this.scanPythonImportsWithEngine(scopeDir);
        importCache.set(key, res);
        pyEngineUsed = res.engine;
        pyFallbackUsed = pyFallbackUsed || res.fallback;
        if (res.python_bin) pyBinUsed = res.python_bin;
      }
      return importCache.get(key);
    };

    for (const entry of supported) {
      const fullPath = path.join(this.repoDir, entry.manifest);
      if (!fs.existsSync(fullPath)) continue;

      if (entry.format === 'requirements.txt') {
        const declared = this.parseRequirementsTxt(fs.readFileSync(fullPath, 'utf8'));
        const { imported } = getPythonImportsForScope(entry.scopeDir);
        const orphans = declared.filter(pkg => !this.isPythonPkgImported(pkg, imported));
        scanned.push({
          manifest: entry.manifest,
          type: 'python',
          format: 'requirements.txt',
          total_declared: declared.length,
          active_imported: declared.length - orphans.length,
          orphans,
          declared,
          optional_declared: [],
          optional_orphans: [],
        });
      } else if (entry.format === 'pyproject.toml') {
        const parsed = this.parsePyprojectToml(fs.readFileSync(fullPath, 'utf8'));
        const { imported } = getPythonImportsForScope(entry.scopeDir);
        const runtimeOrphans = parsed.runtime.filter(pkg => !this.isPythonPkgImported(pkg, imported));
        const optionalOrphans = parsed.optional.filter(pkg => !this.isPythonPkgImported(pkg, imported));
        const declared = includeOptional ? [...parsed.runtime, ...parsed.optional] : parsed.runtime;
        const orphans = includeOptional ? [...runtimeOrphans, ...optionalOrphans] : runtimeOrphans;

        scanned.push({
          manifest: entry.manifest,
          type: 'python',
          format: 'pyproject.toml',
          total_declared: declared.length,
          active_imported: declared.length - orphans.length,
          orphans,
          declared,
          optional_declared: parsed.optional,
          optional_orphans: optionalOrphans,
        });
      } else if (entry.format === 'package.json') {
        try {
          const pkgJson = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
          const deps = Object.keys(pkgJson.dependencies || {});
          const imported = this.scanNodeImports(entry.scopeDir);
          const orphans = deps.filter(pkg => !imported.has(pkg));
          scanned.push({
            manifest: entry.manifest,
            type: 'node',
            format: 'package.json',
            total_declared: deps.length,
            active_imported: deps.length - orphans.length,
            orphans,
            declared: deps,
            optional_declared: [],
            optional_orphans: [],
          });
        } catch {
          unsupported.push({
            manifest: entry.manifest,
            reason: 'invalid package.json syntax',
          });
        }
      }
    }

    const totalOrphans = scanned.reduce((acc, r) => acc + r.orphans.length, 0);
    const optionalOrphansCount = scanned.reduce((acc, r) => acc + r.optional_orphans.length, 0);

    if (!pyEngineUsed) {
      const py = !this.forceRegexFallback ? this.detectPythonBin() : null;
      pyEngineUsed = py ? 'python-ast' : 'regex-fallback';
      pyFallbackUsed = !py;
      pyBinUsed = py ? py.label : null;
    }

    return {
      version: ORPHAN_VERSION,
      engine: {
        python: pyEngineUsed,
        fallback: pyFallbackUsed,
        python_bin: pyBinUsed,
      },
      summary: {
        scanned_count: scanned.length,
        skipped_count: skipped.length,
        unsupported_count: unsupported.length,
        total_orphans: totalOrphans,
        optional_orphans_count: optionalOrphansCount,
      },
      scanned,
      skipped,
      unsupported,
    };
  }

  /**
   * 自动探测并扫描依赖清单与实际导入（向后兼容接口，返回 scanned 数组）
   */
  async scan(options = {}) {
    const report = await this.scanDetailed(options);
    return report.scanned;
  }

  normalizePkgName(name) {
    return name.toLowerCase().replace(/[-_.]+/g, '_');
  }

  parseRequirementsTxt(content) {
    const pkgs = [];
    const normalized = String(content || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    for (let line of normalized.split('\n')) {
      line = line.trim();
      if (!line || line.startsWith('#') || line.startsWith('-')) continue;
      const pkg = extractPep508Name(line);
      if (pkg) pkgs.push(pkg);
    }
    return pkgs;
  }

  scanPythonImportsWithEngine(scopeDir = '') {
    const allPyFiles = this.getTrackedFiles(/\.py$/);
    const normScope = toPosixRel(scopeDir).replace(/\/+$/, '');
    let files = allPyFiles;
    if (normScope) {
      const scoped = allPyFiles.filter(f => toPosixRel(f).startsWith(`${normScope}/`));
      if (scoped.length > 0) files = scoped;
    }

    const existingAbsPaths = files
      .map(f => path.join(this.repoDir, f))
      .filter(p => fs.existsSync(p));

    const py = !this.forceRegexFallback ? this.detectPythonBin() : null;
    if (py && existingAbsPaths.length > 0) {
      try {
        const res = spawnSync(py.cmd, [...py.prefixArgs, '-c', PY_AST_SCRIPT], {
          input: JSON.stringify(existingAbsPaths),
          encoding: 'utf8',
          stdio: ['pipe', 'pipe', 'pipe'],
          maxBuffer: 10 * 1024 * 1024,
          timeout: 15000,
        });
        if (res.status === 0 && res.stdout) {
          const mods = JSON.parse(res.stdout.trim());
          if (Array.isArray(mods)) {
            const imported = new Set(mods.map(m => this.normalizePkgName(m)));
            return {
              imported,
              engine: 'python-ast',
              fallback: false,
              python_bin: py.label,
            };
          }
        }
      } catch {
        // fall through to regex fallback
      }
    }

    const imported = new Set();
    for (const fullPath of existingAbsPaths) {
      const raw = fs.readFileSync(fullPath, 'utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      const joined = raw.replace(/\\\n/g, ' ');
      const lines = joined.split('\n');
      for (const line of lines) {
        const trimmed = line.replace(/#.*$/, '').trim();
        if (!trimmed) continue;
        const mImport = trimmed.match(/^import\s+(.+)$/);
        if (mImport) {
          const items = mImport[1].split(',');
          for (const item of items) {
            const mod = item.trim().split(/\s+as\s+/)[0].split('.')[0].trim();
            if (/^[a-zA-Z0-9_]+$/.test(mod)) {
              imported.add(this.normalizePkgName(mod));
            }
          }
        }
        const mFrom = trimmed.match(/^from\s+([a-zA-Z0-9_]+)(?:\.[a-zA-Z0-9_]+)*\s+import\b/);
        if (mFrom) {
          imported.add(this.normalizePkgName(mFrom[1]));
        }
      }

      const dynRe = /(?:importlib\.import_module|__import__)\(\s*['"]([a-zA-Z0-9_]+)(?:\.[a-zA-Z0-9_]+)*['"]/g;
      let dm;
      while ((dm = dynRe.exec(joined)) !== null) {
        imported.add(this.normalizePkgName(dm[1]));
      }
    }

    return {
      imported,
      engine: py && !this.forceRegexFallback ? 'python-ast' : 'regex-fallback',
      fallback: !(py && !this.forceRegexFallback),
      python_bin: py && !this.forceRegexFallback ? py.label : null,
    };
  }

  scanPythonImports(scopeDir = '') {
    return this.scanPythonImportsWithEngine(scopeDir).imported;
  }

  scanNodeImports(scopeDir = '') {
    const imported = new Set();
    const allFiles = this.getTrackedFiles(/\.(js|mjs|cjs|ts|tsx|jsx)$/);
    const normScope = toPosixRel(scopeDir).replace(/\/+$/, '');
    let files = allFiles;
    if (normScope) {
      const scoped = allFiles.filter(f => toPosixRel(f).startsWith(`${normScope}/`));
      if (scoped.length > 0) files = scoped;
    }
    for (const f of files) {
      const fullPath = path.join(this.repoDir, f);
      if (!fs.existsSync(fullPath)) continue;
      const content = fs.readFileSync(fullPath, 'utf8');
      const matches = content.matchAll(/(?:from\s+['"]|import\s*\(?['"]|require\s*\(\s*['"])(@?[a-zA-Z0-9_\-\.\/]+)['"]/g);
      for (const m of matches) {
        let pkg = m[1];
        if (pkg.startsWith('.')) continue; // 排除相对路径
        if (pkg.startsWith('@')) {
          const parts = pkg.split('/');
          pkg = parts.slice(0, 2).join('/');
        } else {
          pkg = pkg.split('/')[0];
        }
        imported.add(pkg);
      }
    }
    return imported;
  }

  getTrackedFiles(pattern) {
    let files = [];
    try {
      const output = execSync('git ls-files', { cwd: this.repoDir, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
      files = output.split(/\r?\n/).filter(Boolean).map(toPosixRel);
    } catch {
      files = [];
    }

    if (files.length === 0) {
      const walked = [];
      const walk = (dir, relBase) => {
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
          if (WALK_SKIP_DIRS.has(ent.name)) continue;
          const rel = relBase ? `${relBase}/${ent.name}` : ent.name;
          const abs = path.join(dir, ent.name);
          if (ent.isDirectory()) {
            walk(abs, rel);
          } else if (ent.isFile()) {
            walked.push(rel);
          }
        }
      };
      if (fs.existsSync(this.repoDir)) walk(this.repoDir, '');
      files = walked;
    }

    return files.filter(f => !pattern || pattern.test(f));
  }

  /**
   * 零调用假凭证扫描探针 (Zero-Call Secret Hunter)
   */
  scanSecrets() {
    const suspiciousPatterns = [
      /(?:api[_-]?key|secret|token|auth[_-]?token|password)\s*[:=]\s*["']([a-zA-Z0-9_\-\.]{16,})["']/gi,
      /(?:ghp_[a-zA-Z0-9]{36}|sk-[a-zA-Z0-9]{32,}|xox[baprs]-[a-zA-Z0-9]{10,})/g,
    ];

    const findings = [];
    const files = this.getTrackedFiles(/\.(py|js|mjs|ts|json|yaml|yml|env|sh)$/);

    for (const f of files) {
      if (f.includes('package-lock.json') || f.includes('pnpm-lock') || f.endsWith('.min.js')) continue;
      const fullPath = path.join(this.repoDir, f);
      if (!fs.existsSync(fullPath)) continue;
      const content = fs.readFileSync(fullPath, 'utf8');
      const lines = content.split('\n');

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.includes('AUDIT-') || line.includes('sha256:')) continue;
        const lineSeen = new Set();
        for (const pattern of suspiciousPatterns) {
          pattern.lastIndex = 0;
          let m;
          while ((m = pattern.exec(line)) !== null) {
            const candidate = m[1] || m[0];
            // 过滤显式占位符或纯哈希
            if (/^(?:your[-_]?token|dummy[-_]?key|placeholder|test[-_]?secret)/i.test(candidate)) continue;
            if (lineSeen.has(candidate)) continue;
            lineSeen.add(candidate);
            findings.push({
              file: f,
              line: i + 1,
              match: m[0],
              candidate,
            });
          }
        }
      }
    }

    return findings;
  }
}
