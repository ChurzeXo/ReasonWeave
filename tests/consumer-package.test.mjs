import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const source=fileURLToPath(new URL('../',import.meta.url));
test('npm artifact preserves consumer behavior and entry points',{skip:process.platform==='win32'},()=>{
  const tmp=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'rw-packed-')));
  try {
    const env={HOME:tmp,USERPROFILE:tmp,PATH:process.env.PATH,CI:'true',npm_config_cache:tmp+'/cache',
      npm_config_userconfig:tmp+'/npmrc',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:tmp+'/none'};
    const npm=(...args)=>execFileSync('npm',args,{cwd:tmp,env,encoding:'utf8',timeout:120000,stdio:'pipe'});
    const file=npm('pack',source,'--offline','--silent','--ignore-scripts').trim();
    const prefix=tmp+'/prefix';
    npm('install','-g','--offline','--prefix',prefix,'--no-fund','--no-audit','--allow-scripts=reasonweave',path.join(tmp,file));
    const pkg=prefix+'/lib/node_modules/reasonweave';
    for(const rel of ['package.json','bin/consumer.mjs','bin/hook-probe.mjs','bin/version-facts.mjs',
      'units/worktree/delivery.mjs','units/mcp-server/src/core/server.mjs','scripts/trust/consumer.mjs']){
      assert.deepEqual(fs.readFileSync(path.join(pkg,rel)),fs.readFileSync(path.join(source,rel)),rel);
    }
    execFileSync(process.execPath,['--test',path.join(source,'tests/consumer-integrity.test.mjs')],{
      cwd:tmp,env:{...env,RW_TEST_PACKAGE:pkg},timeout:300000,stdio:'inherit'});
  } finally {fs.rmSync(tmp,{recursive:true,force:true,maxRetries:4});}
});
