#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readToolkitVersion } from '../../../bin/version.mjs';
import { matchAdrs } from './adr-match.mjs';
import { reserveAdr, checkAdrCollisions, manageReservations } from './adr-registry.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ADR_HOME = path.resolve(SCRIPT_DIR, '..');
const ADR_VERSION = readToolkitVersion(DEFAULT_ADR_HOME);

function showHelp() {
  console.log(`
adr-init — 为新项目初始化 ADR 仓库 (units/adr v${ADR_VERSION})

用法:
  adr-init <target-dir> [tier:light|standard|frozen] [project-name]
  lab adr <target-dir> [tier:light|standard|frozen] [project-name]
  lab adr match [paths...] [--dir <repo>] [--limit <n>] [--include-accepted] [--json]
                                  按改动文件召回最相关的 Frozen ADR 及不变量 H-1..H-n 摘要
  lab adr reserve "<title>" [--scope <unit>] [--tier <tier>] [--ttl-hours <n>] [--create] [--dir <repo>] [--json]
                                  跨 worktree/分支原子占号下一个 ADR-NNNN（可选生成 Proposed 草案）
  lab adr check [--staged] [--include-remotes] [--dir <repo>] [--json]
                                  跨 worktree/未合入分支/INDEX.md 撞号与完整性预检
  lab adr reservations [--release <id>] [--prune] [--dir <repo>] [--json]
                                  查看、释放或清理并发 ADR 占号记录

参数:
  target-dir    目标仓库目录（默认为当前目录 .）
  tier          规范档位: light | standard | frozen（默认 standard）
  project-name  项目名称（默认取目标目录名）

选项:
  -v, --version 显示版本号
  -h, --help    显示帮助信息
`);
}

function main() {
  const args = process.argv.slice(2);
  const first = args[0];

  if (first === '--version' || first === '-v' || first === 'version') {
    console.log(`adr-init CLI · v${ADR_VERSION} (units/adr)`);
    process.exit(0);
  }

  if (first === '--help' || first === '-h' || first === 'help') {
    showHelp();
    process.exit(0);
  }

  if (first === 'reserve') {
    const isJson = args.includes('--json');
    const create = args.includes('--create');
    const includeRemotes = args.includes('--include-remotes');
    const getVal = (flag) => {
      const idx = args.indexOf(flag);
      return idx !== -1 && idx + 1 < args.length ? args[idx + 1] : undefined;
    };
    const dirArg = getVal('--dir') || process.cwd();
    const scope = getVal('--scope') || 'global';
    const tier = getVal('--tier') || 'standard';
    const ttlRaw = getVal('--ttl-hours');
    const ttlHours = ttlRaw !== undefined ? Number(ttlRaw) : 24;
    const valFlags = new Set(['--dir', '--scope', '--tier', '--ttl-hours']);
    const titleParts = [];
    for (let i = 1; i < args.length; i++) {
      if (valFlags.has(args[i])) { i++; continue; }
      if (args[i].startsWith('-')) continue;
      titleParts.push(args[i]);
    }
    const title = titleParts.join(' ').trim();
    const adrHome = process.env.ADR_HOME ? path.resolve(process.env.ADR_HOME) : DEFAULT_ADR_HOME;
    const res = reserveAdr({
      cwd: dirArg,
      title,
      scope,
      tier,
      ttlHours,
      create,
      includeRemotes,
      adrHome,
    });
    if (isJson) {
      console.log(JSON.stringify({ version: ADR_VERSION, engine: 'adr-reserve', fallback: false, ...res }, null, 2));
      process.exit(res.ok ? 0 : 1);
    }
    if (!res.ok) {
      console.error(`❌ ${res.message}`);
      process.exit(1);
    }
    console.log(`\n🔖 已原子占号 ADR-${res.id} (扫描跨分支/工作树来源 ${res.scannedSources} 条):`);
    console.log(`   建议文件: ${res.suggestedPath}`);
    if (res.createdPath) {
      console.log(`   已生成草案: ${res.createdPath}`);
    }
    console.log(`   INDEX 行: ${res.indexRow}`);
    console.log(`   有效期至: ${res.reservation.expiresAt}\n`);
    process.exit(0);
  }

  if (first === 'check') {
    const isJson = args.includes('--json');
    const staged = args.includes('--staged');
    const includeRemotes = args.includes('--include-remotes');
    const idx = args.indexOf('--dir');
    const dirArg = idx !== -1 && idx + 1 < args.length ? args[idx + 1] : process.cwd();
    const res = checkAdrCollisions({ cwd: dirArg, staged, includeRemotes });
    if (isJson) {
      console.log(JSON.stringify({ version: ADR_VERSION, engine: 'adr-check', fallback: false, ...res }, null, 2));
      process.exit(res.ok ? 0 : 1);
    }
    if (res.ok) {
      console.log(`✅ ADR 编号与索引预检通过 (检查 ${res.checkedIds ?? 0} 个编号, 分支=${res.branch || 'N/A'})`);
      process.exit(0);
    }
    console.error(`❌ 检测到 ${res.collisions.length} 处 ADR 撞号或索引异常:`);
    for (const c of res.collisions) {
      console.error(`  - [${c.type}] ${c.message}`);
    }
    process.exit(1);
  }

  if (first === 'reservations') {
    const isJson = args.includes('--json');
    const prune = args.includes('--prune');
    const getVal = (flag) => {
      const idx = args.indexOf(flag);
      return idx !== -1 && idx + 1 < args.length ? args[idx + 1] : undefined;
    };
    const dirArg = getVal('--dir') || process.cwd();
    const releaseId = getVal('--release') || null;
    const res = manageReservations({ cwd: dirArg, releaseId, prune });
    if (isJson) {
      console.log(JSON.stringify({ version: ADR_VERSION, engine: 'adr-reservations', fallback: false, ...res }, null, 2));
      process.exit(0);
    }
    console.log(`\n📋 ADR 占号账本 (活跃 ${res.reservations.length} 条${res.removed ? `, 本次清理 ${res.removed} 条` : ''}):`);
    for (const r of res.reservations) {
      console.log(`  • ADR-${r.id} | ${r.title} | ${r.branch} (${r.worktree}) | 过期: ${r.expiresAt}`);
    }
    console.log('');
    process.exit(0);
  }

  if (first === 'match') {
    const isJson = args.includes('--json');
    const includeAccepted = args.includes('--include-accepted');
    const getVal = (flag) => {
      const idx = args.indexOf(flag);
      return idx !== -1 && idx + 1 < args.length ? args[idx + 1] : undefined;
    };
    const dirArg = getVal('--dir') || process.cwd();
    const limitRaw = getVal('--limit');
    const limit = limitRaw ? Math.max(1, parseInt(limitRaw, 10) || 5) : 5;
    const paths = [];
    for (let i = 1; i < args.length; i++) {
      const a = args[i];
      if (a === '--dir' || a === '--limit') { i++; continue; }
      if (a.startsWith('-')) continue;
      paths.push(a);
    }
    const result = matchAdrs({ cwd: dirArg, paths, includeAccepted, limit });
    if (isJson) {
      console.log(JSON.stringify({ version: ADR_VERSION, ...result }, null, 2));
      process.exit(0);
    }
    if (result.note && result.matched.length === 0) {
      console.log(`ℹ️  ${result.note}`);
      process.exit(0);
    }
    console.log(`\n📚 ADR 召回结果 (基于 ${result.paths.length} 个改动路径, ADR 目录: ${result.adr_dir}):`);
    if (result.matched.length === 0) {
      console.log('  (未命中相关 Frozen ADR)\n');
      process.exit(0);
    }
    for (const m of result.matched) {
      console.log(`\n  🔒 ADR-${m.id}: ${m.title} [score=${m.score}, ${m.status}]`);
      console.log(`     文件: ${m.file} | 命中: ${m.reasons.join(', ')}`);
      if (m.invariants.length > 0) {
        console.log('     不变量摘要:');
        for (const inv of m.invariants) {
          console.log(`       • ${inv}`);
        }
      }
    }
    console.log('');
    process.exit(0);
  }

  const positional = args.filter(a => !a.startsWith('-'));
  const targetArg = positional[0] || '.';
  const tier = positional[1] || 'standard';
  const targetDir = path.resolve(targetArg);
  const projectName = positional[2] || path.basename(targetDir);

  if (!['light', 'standard', 'frozen'].includes(tier)) {
    console.error(`❌ 未知档位: ${tier}（须 light|standard|frozen）`);
    process.exit(2);
  }

  const adrHome = process.env.ADR_HOME ? path.resolve(process.env.ADR_HOME) : DEFAULT_ADR_HOME;
  const srcTpl = path.join(adrHome, 'templates', `adr-${tier}.md`);
  if (!fs.existsSync(srcTpl)) {
    console.error(`❌ 找不到模板: ${srcTpl}`);
    process.exit(2);
  }

  const tplContent = fs.readFileSync(srcTpl, 'utf8').replace(/\r\n/g, '\n');
  const verMatch = tplContent.match(/adr-template\s+(v[\d.]+)/);
  const tplVer = verMatch ? verMatch[1] : 'v1.0';

  const adrDir = path.join(targetDir, 'adr');
  const tplOutDir = path.join(adrDir, 'templates');
  fs.mkdirSync(tplOutDir, { recursive: true });

  const today = new Date().toISOString().slice(0, 10);
  const indexContent = `<!-- adr-index v1.0 · source: reasonweave/units/adr -->
# ADR INDEX

> Adopted: adr-template ${tplVer} (tier: ${tier})
> 唯一索引表。只有 Accepted / 🔒 Frozen 的条目才应注入 Agent 上下文（最近 3–5 条最佳）。
> 会话启动注入本表全量；具体任务只带该范围 Decision 段。

| ADR | 标题 | 状态 | 日期 | 范围/Unit | 文件 |
|-----|------|------|------|-----------|------|
| 0001 | ${projectName} bootstrap 决策 | Proposed | ${today} | group | \`0001-${projectName}-bootstrap.md\` |
| 0002 | | | | | |
| 0003 | | | | | |

## 状态说明
- **Proposed** — 已起草，等人 review。不入 Agent 上下文。
- **Accepted / 🔒 Frozen** — 生效。Frozen 不可改，变更走 Supersedes。
- **Rejected** — 留档（含否掉理由），不入索引。
- **Superseded by NNNN** — 被新决策取代，保留历史并链接继任者。
`;

  fs.writeFileSync(path.join(adrDir, 'INDEX.md'), indexContent, 'utf8');
  fs.writeFileSync(path.join(tplOutDir, 'adr-template.md'), tplContent, 'utf8');

  const bootstrapContent = tplContent
    .replace(/^# ADR-NNNN: <决策标题>/m, `# ADR-0001: ${projectName} bootstrap 决策`)
    .replace(/^# ADR-XXX: <标题>/m, `# ADR-0001: ${projectName} bootstrap 决策`);
  fs.writeFileSync(path.join(adrDir, `0001-${projectName}-bootstrap.md`), bootstrapContent, 'utf8');

  console.log(`✅ ADR 仓库已初始化: ${adrDir}`);
  console.log(`   档位: ${tier} | 模板版本: ${tplVer}`);
  console.log(`   下一步: 填写 ${path.join(adrDir, `0001-${projectName}-bootstrap.md`)}，状态转 Accepted/Frozen 后入 INDEX。`);
}

main();
