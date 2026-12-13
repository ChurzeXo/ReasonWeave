#!/usr/bin/env node
import { inspectRuntime } from '../bin/runtime.mjs';
import fs from 'node:fs';
import path from 'node:path';

import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { readToolkitVersion } from '../bin/version.mjs';
import { hasHelpFlag, parseCliArgs } from '../bin/cli-args.mjs';
import { detectOutdatedCapabilityNotes } from './sync-capability-check.mjs';


const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BATON_CLI = path.join(PKG_ROOT, 'units', 'handoffs', 'handoff.mjs');
const CURRENT_VERSION = `v${readToolkitVersion()}`;

const rawArgs = process.argv.slice(2);
if (hasHelpFlag(rawArgs)) {
  console.log(`用法: lab sync-consumers [dir...]

READ_ONLY 仅清点明确指定父目录下的直接子项目。不会更新文件、Hook 或链接。
`);
  process.exit(0);
}

const parsedArgs = parseCliArgs(rawArgs, {});
if (!parsedArgs.ok) {
  console.error(`❌ ${parsedArgs.message}`);
  process.exit(2);
}

const cliDirs = parsedArgs.positionals;
if (!cliDirs.length) {
  console.log('READ_ONLY: lab sync-consumers <parent...> 未指定目录，未扫描');
  process.exit(0);
}
const searchRoots=cliDirs.map(d=>fs.realpathSync(d));
// 0. 上游工具包自检（fail-closed）：版本不一致 / CLI 不完备时禁止把带病工具包刷到下游
try {
  execFileSync(process.execPath, [path.join(PKG_ROOT, 'bin', 'lab.mjs'), 'doctor'], {
    cwd: process.cwd(),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  console.log(`✅ 上游工具包自检通过 (${CURRENT_VERSION})：lab doctor RC=0\n`);
} catch (err) {
  console.error(`❌ 上游工具包自检失败 (${CURRENT_VERSION})，已中止同步，未写入消费仓：`);
  console.error(diagnostics(err));
  process.exit(1);
}

// 保留两个输出流，避免丢失 stderr 中的故障路径与修复命令。
function diagnostics(err) {
  return [err.stdout, err.stderr].filter(Boolean).join('\n').trim() || err.message;
}

// 2. 发现下游消费方
const processed = new Set([PKG_ROOT]);
const consumers = [];

for (const root of searchRoots) {
  if (!fs.existsSync(root) && !cliDirs.length) continue;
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
    console.error(`❌ 无法扫描 ${root}: ${err.message}`);
    process.exitCode = 1;
  }
}

console.log(`🔍 发现 ${consumers.length} 个下游消费方仓库:`);
for (const c of consumers) {
  console.log(`   - ${c.name} (${c.dir})`);
}
console.log('');

let passed=0;
for(const {name,dir} of consumers){
  const runtime=inspectRuntime(dir);
  if(!runtime.ok){
    console.error("%s",name,'CLI 可达性失败，裸 baton 与 handoff 请按 doctor 提示人工自愈',runtime.fix);
    continue;
  }
  for(const f of detectOutdatedCapabilityNotes(dir)) console.log('能力代差提示 %s:%d %s',f.file,f.line,f.message);
  if(fs.existsSync(path.join(dir,'.git'))){
    // Never relay a partial JSON prefix, even when the child exits nonzero.
    const child=spawnSync(process.execPath,[BATON_CLI,'consumer','inspect','--json'],
      {cwd:dir,encoding:'utf8',maxBuffer:64*1024*1024,timeout:150000});
    if(child.error || child.signal || child.status===null){
      const reason=child.error?.code==='ENOBUFS'?'CLI_OUTPUT_TOO_LARGE':'CLI_EXECUTION_FAILED';
      console.error('%s %s',name,reason);
      continue;
    }
    let report;
    try { report=JSON.parse(child.stdout); }
    catch { console.error('%s INVALID_CONSUMER_REPORT',name); continue; }
    if(child.stderr) process.stderr.write(child.stderr);
    if(child.status!==0){
      process.stderr.write(child.stdout);
      continue;
    }
    if(report?.engine!=='consumer' || report.querySucceeded!==true || report.version!==CURRENT_VERSION.slice(1)){
      console.error('%s INVALID_CONSUMER_REPORT',name);
      continue;
    }
    process.stdout.write(child.stdout);
  } else console.log("%s",name,'NOT_VERIFIED');
  passed++;
}
console.log('READ_ONLY',passed+'/'+consumers.length,'个消费方实测通过 CLI 清点，未写入');
if(passed!==consumers.length) process.exitCode=1;
