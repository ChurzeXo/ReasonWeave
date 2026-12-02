#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readToolkitVersion } from '../../../bin/version.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ADR_HOME = path.resolve(SCRIPT_DIR, '..');
const ADR_VERSION = readToolkitVersion(DEFAULT_ADR_HOME);

function showHelp() {
  console.log(`
adr-init — 为新项目初始化 ADR 仓库 (units/adr v${ADR_VERSION})

用法:
  adr-init <target-dir> [tier:light|standard|frozen] [project-name]
  lab adr <target-dir> [tier:light|standard|frozen] [project-name]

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
