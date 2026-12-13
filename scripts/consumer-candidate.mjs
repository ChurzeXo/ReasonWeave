// POSIX acceptance of an actual npm tarball. No network or ambient Git credentials.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createInterface} from 'node:readline';
import {once} from 'node:events';

const tar=path.resolve(process.argv[2]);
const tmp=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'rw-upgrade-')));
const prefix=path.join(tmp,'prefix');
const pkg=prefix+'/lib/node_modules/reasonweave';
const env={HOME:tmp,USERPROFILE:tmp,GIT_CONFIG_GLOBAL:tmp+'/none',GIT_CONFIG_NOSYSTEM:'1',
  PATH:[prefix+'/bin',path.dirname(process.execPath),'/usr/bin','/bin'].join(':'),
  npm_config_cache:tmp+'/cache',npm_config_userconfig:tmp+'/npmrc',CI:'true'};
let cwd=tmp;
const run=(cmd,...args)=>execFileSync(cmd,args,{cwd,env,encoding:'utf8',timeout:90000,stdio:'pipe'}).trim();
const git=(...args)=>run('git',...args);
const install=file=>run('npm','install','--offline','-g','--prefix',prefix,'--no-audit','--no-fund','--allow-scripts=reasonweave',file);
const hash=f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const carriers=['AGENTS.md','CLAUDE.md','README.md','CODEBUDDY.md','.cursorrules','.github/copilot-instructions.md'];
function write(file,content){
  const full=path.join(cwd,file);
  fs.mkdirSync(path.dirname(full),{recursive:true});
  fs.writeFileSync(full,content,{mode:0o755});
}
function recovery(main){
  const base=tmp+'/transaction';
  cwd=base;
  fs.mkdirSync(cwd);
  git('init','-qb','main');
  for(const f of carriers)write(f,fs.readFileSync(path.join(main,f)));
  git('add','.');
  git('-c','user.name=Fixture','-c','user.email=test@example.invalid','commit','-qm','seed');
  git('worktree','add','-qb','upgrade',base+' task');
  cwd=base+' task';
  run('baton-worktree','scope','set','upgrade','--path',cwd,'--owner','impl','--include',carriers.join(','),'--ttl-hours','24');
  const plan=JSON.parse(run('lab','consumer','plan','--json'));
  assert.equal(plan.canApply,true,JSON.stringify(plan.blockers));
  assert.equal(plan.changes.length,6);
  const act=op=>run('lab','consumer',op,plan.plan,'upgrade','impl','--json');
  const fault=tmp+'/interrupt.cjs';
  fs.writeFileSync(fault,"const fs=require('node:fs'),rename=fs.renameSync;let n=0;fs.renameSync=(a,b)=>{if(a.includes('rw-consumer-')&&++n===3)process.kill(process.pid,'SIGKILL');return rename(a,b)}");
  env.NODE_OPTIONS='--require='+fault;
  try {assert.throws(()=>act('apply'));} finally {delete env.NODE_OPTIONS;}
  const lock=path.join(plan.workspace.common,'rw-consumer.lock');
  assert.equal(JSON.parse(fs.readFileSync(lock)).id,plan.plan);
  assert.throws(()=>act('recover'),e=>e.stdout.includes('LOCK_HELD'));
  // The fixture owns every process. Simulate operator quarantine after confirmed death.
  fs.renameSync(lock,lock+'.quarantine');
  assert.equal(JSON.parse(act('recover')).updated,2);
  assert.equal(git('status','--porcelain'),'');
  assert.throws(()=>act('recover'),e=>e.stdout.includes('ALREADY_RECOVERED'));
  console.log('SIGKILL after two writes, lock refusal, operator quarantine, recovery PASS');
  cwd=main;
}
async function stale(){
  const server=spawn(prefix+'/bin/rw-mcp',['start'],{cwd,env,stdio:['pipe','pipe','inherit']});
  const timer=setTimeout(()=>server.kill(),30000);
  const lines=createInterface({input:server.stdout})[Symbol.asyncIterator]();
  let id=0;
  async function request(method,params={}){
    server.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++id,method,params})+'\n');
    return JSON.parse((await lines.next()).value).result;
  }
  try{
    await request('initialize',{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'acceptance',version:'1'}});
    const meta=async()=> (await request('tools/list'))._meta['reasonweave/discovery'];
    const before=await meta();
    assert.equal(before.runtimeState,'MATCHED');
    const file=pkg+'/bin/consumer.mjs';
    const original=fs.readFileSync(file);
    try{
      fs.appendFileSync(file,'\n// simulate hot replacement\n');
      const after=await meta();
      assert.equal(after.instance,before.instance);
      assert.equal(after.runtimeState,'RESTART_REQUIRED');
      const reply=await request('tools/call',{name:'reasonweave_consumer_inspect',arguments:{cwd,session_id:'test'}});
      assert.equal(reply.isError,true);
      assert.equal(JSON.parse(reply.content[0].text).reason,'RESTART_REQUIRED');
      console.log('resident process blocked',before.serverVersion,before.listSha256);
    } finally {fs.writeFileSync(file,original);}
  } finally {clearTimeout(timer);server.kill();}
}
try{
  install(tar);
  const target=JSON.parse(fs.readFileSync(pkg+'/package.json')).version;
  console.log('fresh',target,hash(tar));
  for(const old of ['2.12.1','2.14.0','2.16.1']){
    cwd=tmp+'/中文 project '+old;
    fs.mkdirSync(cwd);
    git('init','-qb','main');
    git('config','user.name','Fixture');git('config','user.email','test@example.invalid');
    git('remote','add','origin',tmp+'/remote');
    install(path.join(path.dirname(tar),'reasonweave-'+old+'.tgz'));
    assert.equal(run('lab','--version'),'reasonweave v'+old);
    for(const f of carriers)write(f,'手写规则 '+f+'\n');
    run('baton','init','--project','fixture');
    run('baton','install','--project','--lang','zh');
    const gates=['05-protect-main','20-preflight','30-orphan-guard'];
    write('.reasonweave/consumer.json',JSON.stringify({version:old,deliveryRequired:true}));
    write('.reasonweave/delivery.json',JSON.stringify({version:1,repository:'fixture/test',base:'main',checks:['governance'],gates,maxActive:3}));
    write('scripts/check-toolchain.mjs',"import {execFileSync} from 'node:child_process';import fs from 'node:fs';if(execFileSync('lab',['--version'],{encoding:'utf8'}).trim()!=='reasonweave v'+JSON.parse(fs.readFileSync('.reasonweave/consumer.json')).version)process.exit(1);");
    write('.github/workflows/governance.yml','name: governance\non: push\njobs:\n  governance:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm install -g reasonweave@'+old+'\n');
    write('.githooks/pre-commit','#!/bin/sh\nset -e\nfor f in .githooks/pre-commit.d/*; do "$f"; done\n');
    for(const [i,g] of gates.entries())write('.githooks/pre-commit.d/'+g,'#!/bin/sh\n'+['test "$(git branch --show-current)" != main','node scripts/check-toolchain.mjs','test -s AGENTS.md'][i]+'\n');
    git('add','.');git('commit','-qm','base');git('config','core.hooksPath','.githooks');
    const main=cwd;
    for(const b of ['alpha','beta'])git('worktree','add','-qb',b,main+' '+b);
    fs.appendFileSync(main+'/AGENTS.md','user change\n');write('未跟踪.txt','keep');
    const snapshot=()=>[git('status','--porcelain'),...carriers.concat('未跟踪.txt').map(f=>hash(main+'/'+f))];
    const before=snapshot();
    install(tar);install(tar);
    assert.deepEqual(snapshot(),before);
    if(old==='2.12.1')recovery(main);
    assert.equal(run('lab','--version'),'reasonweave v'+target);
    const jobs=[];
    for(const b of ['alpha','beta']){
      cwd=main+' '+b;
      run('baton-worktree','scope','set',b,'--path',cwd,'--owner',b,'--include','**','--ttl-hours','24');
      assert.throws(()=>git('commit','--allow-empty','-m','wrong version'));
      write('.reasonweave/consumer.json',JSON.stringify({version:target,deliveryRequired:true}));
      const ci='.github/workflows/governance.yml';
      write(ci,fs.readFileSync(path.join(cwd,ci),'utf8').replace(old,target));
      git('add','.');
    }
    for(const b of ['alpha','beta']){
      const child=spawn('git',['commit','-qm','migrate'],{env,cwd:main+' '+b,stdio:'inherit'});
      jobs.push(once(child,'exit'));
    }
    for(const [code] of await Promise.all(jobs))assert.equal(code,0);
    for(const b of ['alpha','beta']){
      cwd=main+' '+b;
      const report=JSON.parse(run('lab','consumer','inspect','--json'));
      assert.equal(report.workspace.scope.owner,b);
      assert.equal(report.compatibility.staticResolution,target);
      assert.equal(report.runtime.ok,true);
      for(const f of carriers)assert.match(fs.readFileSync(path.join(cwd,f),'utf8'),/手写规则/);
    }
    cwd=main;assert.deepEqual(snapshot(),before);
    console.log(old,'->',target,'repeat, strict pin, dirty main, two worktrees PASS');
  }
  await stale();
} catch(e){console.error(e.stderr?.toString());throw e;}
finally{fs.rmSync(tmp,{recursive:true,force:true,maxRetries:4});}
