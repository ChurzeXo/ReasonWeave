#!/usr/bin/env node
/**
 * 从根 CHANGELOG.md 提取指定版本段的发布说明（跨项目参考实现）。
 * 供工作流「创建 GitHub Release」步骤使用：Release 说明必须来自仓库唯一事实源 CHANGELOG，
 * 而非手写，避免「版本一致但 Release 说明为空 / 与事实源脱节」。
 *
 * 用法: extract-release-notes.mjs <版本号> [--file <path>]
 *   版本号可带 v 前缀；缺失或空段时非零退出并给出明确报错。
 * 退出码: 0 成功；1 段缺失或为空；2 参数错误。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

function normalize(raw) {
  return String(raw ?? '').trim().replace(/^v/, '');
}

function findSection(changelog, version) {
  const marker = `## [${version}]`;
  const start = changelog.indexOf(marker);
  if (start < 0) return null;
  const next = changelog.indexOf('\n## [', start + marker.length);
  const end = next < 0 ? changelog.length : next;
  return changelog.slice(start, end);
}

/**
 * 提取并可注入测试。返回 { ok, body } 或 { ok: false, error }。
 * 逻辑只依赖传入的 changelog 文本与版本号，不读磁盘，便于单测。
 */
export function extractReleaseNotes(version, changelog) {
  const ver = normalize(version);
  if (!ver) return { ok: false, error: '版本号缺失或非法' };

  const section = findSection(changelog, ver);
  if (!section) {
    return { ok: false, error: `CHANGELOG 缺少 [${ver}] 段` };
  }
  const body = section.replace(/^## \[[^\]]+\][^\n]*\n/, '').trim();
  if (!body) {
    return { ok: false, error: `CHANGELOG [${ver}] 段为空` };
  }
  return { ok: true, body };
}

function usage() {
  return `用法: extract-release-notes.mjs <版本号> [--file <path>]

  <版本号>      形如 2.11.1（可带 v 前缀）；必填。
  --file <path> CHANGELOG 文件路径（默认 ./CHANGELOG.md）
  --help        打印本帮助
  --version     打印工具版本

退出码: 0 成功；1 段缺失或为空；2 参数错误`;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(usage());
    process.exit(0);
  }
  if (argv.includes('--version') || argv.includes('-V')) {
    console.log('extract-release-notes v1.0.0');
    process.exit(0);
  }

  const fileIdx = argv.indexOf('--file');
  const file = fileIdx >= 0 && argv[fileIdx + 1] ? argv[fileIdx + 1] : path.join(process.cwd(), 'CHANGELOG.md');

  // 第一个非标志、非文件路径值的参数即版本号。
  const raw = argv.find((a) => !a.startsWith('-') && a !== file);
  if (!raw) {
    console.error('错误：缺少版本号参数。\n\n' + usage());
    process.exit(2);
  }

  let changelog;
  try {
    changelog = fs.readFileSync(file, 'utf8');
  } catch (err) {
    console.error(`错误：无法读取 ${file}：${err.message}`);
    process.exit(2);
  }

  const result = extractReleaseNotes(raw, changelog);
  if (!result.ok) {
    console.error(`错误：${result.error}`);
    process.exit(1);
  }
  process.stdout.write(result.body + '\n');
  process.exit(0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
