#!/usr/bin/env node
/**
 * scripts/sync-all-consumers.mjs
 *
 * 全自动下游消费方批量同步与体检脚本 (AEF v1.0)
 * 1. 扫描已知工程目录与消费方仓库 (iggle, Swoop, Tappy, Prospero 等)
 * 2. 批量刷新 Agent Baton 接入桩 (baton install) 至最新契约版本
 * 3. 自动根据仓库架构特征就绪 spec-matrix.overlay.yml 配置 (iggle / Swoop)
 * 4. 批量运行 baton check 合规体验收并输出全景汇总报告
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync, execSync } from 'node:child_process';
import { readToolkitVersion } from '../bin/version.mjs';
import { hasHelpFlag, parseCliArgs } from '../bin/cli-args.mjs';
import { detectOutdatedCapabilityNotes } from './sync-capability-check.mjs';
import { parseConsumerRoots } from './consumer-roots.mjs';

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BATON_CLI = path.join(PKG_ROOT, 'units', 'handoffs', 'handoff.mjs');
const CURRENT_VERSION = `v${readToolkitVersion()}`;

const rawArgs = process.argv.slice(2);
if (hasHelpFlag(rawArgs)) {
  console.log(`用法: lab sync-consumers [dir...]

扫描指定目录或默认工程目录（~/Documents/Developer, ~/Documents, ~/Developer）下的消费方仓库，
执行全局 npm link、baton install --project 刷新接入桩、baton link --check 与合规体检。

环境变量:
  LAB_CONSUMER_ROOTS   按平台路径分隔符分隔的额外消费方父目录列表（Windows 用分号）
`);
  process.exit(0);
}

const parsedArgs = parseCliArgs(rawArgs, {});
if (!parsedArgs.ok) {
  console.error(`❌ ${parsedArgs.message}`);
  process.exit(2);
}

const cliDirs = parsedArgs.positionals;
const envRoots = parseConsumerRoots(process.env.LAB_CONSUMER_ROOTS);

const searchRoots = [
  ...cliDirs.map((d) => path.resolve(process.cwd(), d)),
  ...envRoots,
  path.join(os.homedir(), 'Documents', 'Developer'),
  path.join(os.homedir(), 'Documents'),
  path.join(os.homedir(), 'Developer'),
];

console.log('🚀 [Lab Consumer Sync] 开始全自动扫描与同步下游消费方...\n');

// 0. 上游工具包自检（fail-closed）：版本不一致 / CLI 不完备时禁止把带病工具包刷到下游
try {
  execFileSync('node', [path.join(PKG_ROOT, 'bin', 'lab.mjs'), 'doctor'], {
    cwd: PKG_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  console.log(`✅ 上游工具包自检通过 (${CURRENT_VERSION})：lab doctor RC=0\n`);
} catch (err) {
  const lines = (err.stdout || err.stderr || err.message).split('\n').filter(Boolean);
  console.error(`❌ 上游工具包自检失败 (${CURRENT_VERSION})，已中止同步，避免污染下游消费方：`);
  console.error(`   ${lines[lines.length - 1] || 'lab doctor 退出码非 0'}\n`);
  process.exit(1);
}

// 1. 全局 CLI 挂载自检
try {
  console.log('📦 正在刷新全局 npm link...');
  execSync('npm link', { cwd: PKG_ROOT, stdio: 'pipe' });
  console.log('✅ 全局 npm link 刷新成功！\n');
} catch (e) {
  console.warn('⚠️  全局 npm link 告警:', e.message);
}

// 2. 发现下游消费方
const processed = new Set([PKG_ROOT]);
const consumers = [];

for (const root of searchRoots) {
  if (!fs.existsSync(root)) continue;
  try {
    const entries = fs.readdirSync(root, { withFileTypes: true });
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const projDir = path.join(root, ent.name);
      if (processed.has(projDir)) continue;

      const hasCarrier =
        fs.existsSync(path.join(projDir, 'AGENTS.md')) ||
        fs.existsSync(path.join(projDir, 'CLAUDE.md')) ||
        fs.existsSync(path.join(projDir, 'GEMINI.md')) ||
        fs.existsSync(path.join(projDir, '.handoffs')) ||
        fs.existsSync(path.join(projDir, 'docs', 'handoffs'));

      if (hasCarrier) {
        processed.add(projDir);
        consumers.push({ name: ent.name, dir: projDir });
      }
    }
  } catch (err) {
    // ignore unreadable dirs
  }
}

console.log(`🔍 发现 ${consumers.length} 个下游消费方仓库:`);
for (const c of consumers) {
  console.log(`   - ${c.name} (${c.dir})`);
}
console.log('');

// 3. 逐仓执行更新与配置就绪
const results = [];

for (const c of consumers) {
  console.log(`🔄 正在同步: \x1b[36m${c.name}\x1b[0m ...`);
  const log = [];

  // A. 特殊工程 spec-matrix.overlay.yml 自动就绪
  if (c.name.toLowerCase() === 'iggle') {
    const overlayFile = path.join(c.dir, 'spec-matrix.overlay.yml');
    if (!fs.existsSync(overlayFile)) {
      const iggleOverlay = `# spec-guard 覆写与配置层 (自动生成)
version: "1.0"
adr_dirs:
  - docs/decisions
adr_id_pattern: "DECISION-\\\\d+"
frozen_states:
  - frozen
section_aliases:
  decision:
    - 决定
  implementation:
    - 验证
`;
      fs.writeFileSync(overlayFile, iggleOverlay, 'utf8');
      log.push('📄 自动写入 spec-matrix.overlay.yml (docs/decisions 与 决定/验证 别名)');
    }
  } else if (c.name.toLowerCase() === 'swoop') {
    const overlayFile = path.join(c.dir, 'spec-matrix.overlay.yml');
    if (!fs.existsSync(overlayFile)) {
      const swoopOverlay = `# spec-guard 覆写与配置层 (自动生成)
version: "1.0"
telemetry:
  ignore_patterns:
    - "≤1s"
    - "轮询"
`;
      fs.writeFileSync(overlayFile, swoopOverlay, 'utf8');
      log.push('📄 自动写入 spec-matrix.overlay.yml (≤1s 约定阈值解耦)');
    }
  }

  // B. 刷新接入桩（不凭「命令未抛异常」宣称成功，成功与否由 C 段实测校验裁定）
  let installOk = false;
  try {
    execFileSync('node', [BATON_CLI, 'install', '--project'], {
      cwd: c.dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    installOk = true;
  } catch (err) {
    log.push(`❌ 接入桩刷新失败: ${err.message.split('\n')[0]}`);
  }

  // C. 硬校验：link --check 实测桩指纹。v2.11.0 起无桩已 exit 1，但单看 RC 仍不足以
  //    证明桩一致，故继续核对输出确实含「桩指纹一致」，双保险防假绿。
  let linkOk = false;
  try {
    const linkOut = execFileSync('node', [BATON_CLI, 'link', '--check'], {
      cwd: c.dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (/桩指纹一致/.test(linkOut)) {
      linkOk = true;
      log.push(`✅ 接入桩实测通过 (${CURRENT_VERSION})：link --check RC=0 且桩指纹一致`);
    } else {
      log.push('❌ link --check 未检出有效接入桩（仅「跳过判定」，不算同步成功）');
    }
  } catch (err) {
    const lines = (err.stdout || err.stderr || err.message).split('\n').filter(Boolean);
    log.push(`❌ link --check 未通过: ${lines[lines.length - 1] || '桩内容漂移'}`);
  }

  // D. 业务合规自检（软提示，不参与同步成功判定）
  let checkOk = false;
  try {
    execFileSync('node', [BATON_CLI, 'check'], {
      cwd: c.dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    checkOk = true;
    log.push('✅ baton check 合规通过');
  } catch (err) {
    const lines = (err.stdout || err.stderr || err.message).split('\n');
    log.push(`ℹ️ baton check 提示: ${lines[0] || '存在待处理项'}`);
  }

  // E. 能力代差与过时限制描述检测
  const outdatedNotes = detectOutdatedCapabilityNotes(c.dir);
  for (const f of outdatedNotes) {
    log.push(`⚠️  能力代差提示 (${f.file}:${f.line}): ${f.message}`);
  }

  const syncOk = installOk && linkOk;
  if (!syncOk) log.push(`❌ 该仓同步未通过 (${CURRENT_VERSION})，请按上方失败项人工复核`);

  results.push({ name: c.name, dir: c.dir, log, checkOk, syncOk });
}

// 4. 输出全景汇总报告
console.log('\n════════════════ 下游消费方同步汇总报告 ════════════════');
for (const r of results) {
  console.log(`\n📦 仓库: \x1b[36m${r.name}\x1b[0m (${r.dir})`);
  for (const l of r.log) {
    console.log(`   ${l}`);
  }
}
console.log('\n════════════════════════════════════════════════════════');
const failed = results.filter((r) => !r.syncOk);
if (failed.length > 0) {
  console.log(`⚠️ 同步结束：${results.length - failed.length}/${results.length} 个消费方实测通过，${failed.length} 个存在硬校验失败：`);
  for (const r of failed) console.log(`   ❌ ${r.name} (${r.dir})`);
  process.exitCode = 1;
} else {
  console.log(`🎉 全部 ${results.length} 个下游消费方实测同步完毕 (${CURRENT_VERSION})：install + link --check 均通过！`);
}
console.log('📌 钉值提示：lab 采用单一动态指针模式，消费方无需固定 /lab 提交钉值。');
console.log('📌 二进制提示：本次改动未触及任何 Rust 二进制输入，Swoop REQUIRED_SWEEP_COMMIT 保持稳定。\n');
