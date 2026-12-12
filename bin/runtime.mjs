import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { binCandidates, resolvesToEngine, shimTarget } from '../units/handoffs/shim-resolver.mjs';

const root = fs.realpathSync(fileURLToPath(new URL('../', import.meta.url)));

function owner(dir) {
  const { name, version, bin } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const git = fs.lstatSync(path.join(dir, '.git'), { throwIfNoEntry: false });
  const mode = git?.isFile() ? 'worktree' : git ? 'source' :
    path.basename(path.dirname(dir)) === 'node_modules' ? 'npm' : 'source';
  return { root: dir, name, version, mode, bin };
}

function describe(file) {
  const target = shimTarget(file);
  let dir = path.dirname(target);
  while (path.dirname(dir) !== dir) {
    if (fs.existsSync(path.join(dir, 'package.json'))) {
      const { bin, ...pkg } = owner(dir);
      if (pkg.name === 'reasonweave') return { target, ...pkg };
    }
    dir = path.dirname(dir);
  }
  return { target };
}

export function inspectRuntime(cwd = process.cwd()) {
  const { bin, ...expected } = owner(root);
  const dev = process.env.REASONWEAVE_DEV_ROOT;
  const explicit = dev && path.isAbsolute(dev) && fs.existsSync(dev) && fs.realpathSync(dev) === root;
  const issues = [];
  if (expected.name !== 'reasonweave' || !expected.version) issues.push('invalid-package');
  if (dev ? !explicit : expected.mode !== 'npm') issues.push('unconfirmed-source');
  const commands = Object.entries(bin).map(([name, rel]) => {
    const engine = path.resolve(root, rel);
    const candidates = binCandidates(name, { cwd }).map(candidate => {
      if (candidate.error) return candidate;
      try {
        const actual = describe(candidate.file);
        const matches = actual.root === root && actual.version === expected.version &&
          actual.name === expected.name && resolvesToEngine(candidate.file, engine);
        return { ...candidate, ...actual, matches };
      } catch (err) {
        return { ...candidate, error: err.code || err.message, matches: false };
      }
    });
    const hit = candidates.find(c => 'matches' in c);
    const siblings = process.platform === 'win32' && hit
      ? candidates.filter(c => path.dirname(c.file) === path.dirname(hit.file)) : [];
    const conflict = siblings.find(c => !c.matches) ||
      candidates.slice(0, candidates.indexOf(hit)).find(c => c.error && !['ENOENT', 'EACCES', 'ENOTDIR'].includes(c.error));
    const ok = hit?.matches === true && !conflict;
    const severity = !ok ? 'error' : candidates.some(c => !c.matches) ? 'warning' : 'ok';
    return { name, engine, hit: hit ?? null, candidates, severity };
  });
  const ok = !issues.length && commands.every(c => c.severity !== 'error');
  const fix = '将已核实的 npm 安装 bin 目录置于 PATH 首位，再运行 lab doctor。临时开发仅在子进程设置 REASONWEAVE_DEV_ROOT 和配套 PATH。';
  return { ok, expected, explicit: Boolean(explicit), issues, commands, fix };
}
