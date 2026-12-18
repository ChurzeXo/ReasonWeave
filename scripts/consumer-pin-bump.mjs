#!/usr/bin/env node
/**
 * consumer-pin-bump.mjs — ADR-0041 发版自动升锁
 *
 * 发现带 .reasonweave/consumer.json version pin 的消费仓，经 ADR-0039 一等命令
 * lab use <v> 钉装独立 prefix 并更新 pin，跑各仓工具链校验（pinned bin 置 PATH 首位），
 * 每仓独立分支 + commit + push + 建 Draft PR；失败自动回滚原分支与 pin。
 *
 * 用法：
 *   node scripts/consumer-pin-bump.mjs <version> [--repos <dir1,dir2,...>]
 *                                                [--dry-run] [--json]
 *
 * 不变量（ADR-0041 §5）：
 *   - 只改 consumer.json 的 version 字段与钉装目录，不动消费仓其他文件；
 *   - PR 默认 Draft，合流归消费仓；
 *   - 钉装目录只增不删；
 *   - 幂等：重复执行不产生重复分支/PR（已存在则复用并报告 SKIPPED/REUSED）。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const json = args.includes('--json');
const dryRun = args.includes('--dry-run');
const reposIdx = args.indexOf('--repos');
const version = args.find((a, i) => !(reposIdx >= 0 && i === reposIdx + 1) && !a.startsWith('--'));

function fail(msg) {
  const out = { ok: false, error: msg };
  process.stdout.write(json ? JSON.stringify(out, null, 2) + '\n' : `❌ ${msg}\n`);
  process.exit(2);
}

if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
  fail('需要精确版本参数，如：consumer-pin-bump.mjs 2.24.0');
}

const explicitRepos = reposIdx >= 0 && args[reposIdx + 1]
  ? args[reposIdx + 1].split(',').map((p) => path.resolve(p.trim()))
  : null;

function isGitRepo(dir) {
  try {
    execFileSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

function readPin(repo) {
  const f = path.join(repo, '.reasonweave', 'consumer.json');
  if (!fs.existsSync(f)) return null;
  try {
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    return typeof j.version === 'string' ? j.version : null;
  } catch {
    return null;
  }
}

/** 发现候选仓：显式 --repos，否则 ~/Documents 直接子目录 + Developer/ 子目录 */
function discoverRepos() {
  if (explicitRepos) return explicitRepos;
  const roots = [];
  const docs = path.join(os.homedir(), 'Documents');
  for (const base of [docs, path.join(docs, 'Developer')]) {
    if (!fs.existsSync(base)) continue;
    for (const ent of fs.readdirSync(base, { withFileTypes: true })) {
      if (ent.isDirectory() && !ent.name.startsWith('.')) roots.push(path.join(base, ent.name));
    }
  }
  return roots;
}

function sh(cmd, argv, opts = {}) {
  return execFileSync(cmd, argv, { stdio: 'pipe', encoding: 'utf8', ...opts });
}

const results = [];
for (const repo of discoverRepos()) {
  const name = path.basename(repo);
  const r = { repo, name, action: 'SKIPPED', reason: null, branch: null, pr: null };
  results.push(r);
  try {
    if (!isGitRepo(repo)) { r.reason = 'not-a-git-repo'; continue; }
    const pin = readPin(repo);
    if (!pin) { r.reason = 'no-pin (follows latest)'; continue; }
    if (pin === version) { r.reason = `already pinned ${version}`; continue; }

    const branch = `chore/governance/pin-reasonweave-${version}`;

    if (dryRun) {
      r.action = 'DRY_RUN';
      r.reason = `would bump ${pin} -> ${version} via 'lab use ${version}', branch ${branch}`;
      continue;
    }

    // 1. 分支（已存在则复用）
    const branches = sh('git', ['-C', repo, 'branch', '--list', branch]);
    if (!branches.trim()) {
      sh('git', ['-C', repo, 'checkout', '-b', branch]);
    } else {
      sh('git', ['-C', repo, 'checkout', branch]);
    }

    try {
      // 2. 钉装 + 改 pin（ADR-0039 一等命令：安装独立 prefix、校验、写 version 字段并保留其他字段）
      sh('lab', ['use', version], { cwd: repo });

      // 3. pinned bin 置 PATH 首位（ADR-0039 --print-bin）：消费仓 hook/校验多为静态 PATH 解析，
      //    后续 checker 与 git commit（触发消费仓 pre-commit 门禁）都必须继承此环境
      const pinnedBin = sh('lab', ['use', '--print-bin'], { cwd: repo }).trim();
      const pinnedEnv = { ...process.env, PATH: `${pinnedBin}${path.delimiter}${process.env.PATH}` };

      const checker = path.join(repo, 'scripts', 'check-toolchain.mjs');
      if (fs.existsSync(checker)) {
        sh(process.execPath, [checker], { cwd: repo, env: pinnedEnv });
      }

      // 4. commit + push + Draft PR（幂等：无改动则跳过提交；commit 需带 pinnedEnv 过消费仓门禁）
      sh('git', ['-C', repo, 'add', '.reasonweave/consumer.json']);
      const dirty = sh('git', ['-C', repo, 'status', '--porcelain', '--', '.reasonweave/consumer.json']);
      if (dirty.trim()) {
        sh('git', ['-C', repo, 'commit', '-m', `chore(governance): pin ReasonWeave to ${version}`], { env: pinnedEnv });
      }
      sh('git', ['-C', repo, 'push', '-u', 'origin', branch]);
      try {
        const existing = sh('gh', ['pr', 'list', '--head', branch, '--json', 'url', '--jq', '.[0].url'], { cwd: repo }).trim();
        r.pr = existing || null;
      } catch { /* ignore */ }
      if (!r.pr) {
        r.pr = sh('gh', ['pr', 'create', '--draft', '--head', branch,
          '--title', `chore(governance): pin ReasonWeave to ${version}`,
          '--body', `发版自动升锁（ADR-0041）：reasonweave ${pin} → ${version}。\n钉装已就绪，工具链校验通过。合流由本仓决定。`],
          { cwd: repo }).trim();
      }
      // 回到原分支，避免把消费仓留在升锁分支上
      sh('git', ['-C', repo, 'checkout', '-']);
      r.action = 'BUMPED';
      r.branch = branch;
      r.reason = `${pin} -> ${version}`;
    } catch (e) {
      // 失败回滚：回到原分支并还原 pin（钉装目录只增不删，无需卸载）
      try { sh('git', ['-C', repo, 'checkout', '-']); } catch { /* ignore */ }
      try { sh('git', ['-C', repo, 'checkout', '--', '.reasonweave/consumer.json']); } catch { /* ignore */ }
      r.action = 'FAILED';
      r.reason = String(e.message || e).slice(0, 300);
    }
  } catch (e) {
    r.action = 'FAILED';
    r.reason = String(e.message || e).slice(0, 300);
  }
}

const ok = results.every((r) => r.action !== 'FAILED');
if (json) {
  process.stdout.write(JSON.stringify({ ok, version, dryRun, results }, null, 2) + '\n');
} else {
  console.log(`consumer-pin-bump ${version}${dryRun ? ' (dry-run)' : ''}`);
  for (const r of results) {
    const mark = { BUMPED: '✅', DRY_RUN: '🔍', FAILED: '❌', SKIPPED: '⏭️' }[r.action] || '?';
    console.log(`${mark} ${r.name}: ${r.action}${r.reason ? ' — ' + r.reason : ''}${r.pr ? ' · PR: ' + r.pr : ''}`);
  }
}
process.exit(ok ? 0 : 1);
