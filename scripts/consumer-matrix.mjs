import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const tmp=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'rw-matrix-')));
const prefix=path.join(tmp,'prefix'), project=path.join(tmp,'模拟 project');
let cwd=project;
const env={HOME:tmp,USERPROFILE:tmp,XDG_CONFIG_HOME:tmp,TMPDIR:tmp,
  PATH:[prefix+'/bin',path.dirname(process.execPath),'/usr/bin','/bin'].join(':'),
  npm_config_cache:tmp+'/cache',npm_config_prefix:prefix,npm_config_userconfig:tmp+'/npmrc',
  GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:tmp+'/gitconfig',CI:'true'};
const trace=[];
function run(bin,args,allow=false,input=''){
  const r=spawnSync(bin,args,{cwd,env,input,encoding:'utf8',timeout:90000});
  if(r.error)throw r.error;
  if(bin!=='git'||!['status','config'].includes(args[0])) trace.push([bin,...args,r.status]);
  if(!allow && r.status!==0)throw Error([bin,...args,r.stderr,r.stdout].join(' '));
  return r;
}
const git=(...a)=>run('git',a).stdout.trim();
const install=(pkg,p=prefix)=>run('npm',['install','-g','--prefix',p,'--registry=https://registry.npmjs.org','--no-audit','--no-fund','--allow-scripts=reasonweave',pkg]);
const hash=b=>createHash('sha256').update(b).digest('hex');
const read=f=>fs.readFileSync(path.join(cwd,f),'utf8');
function snapshot(){
  const files=fs.readdirSync(cwd,{recursive:true}).filter(f=>!f.startsWith('.git/')&&fs.lstatSync(path.join(cwd,f)).isFile()).sort();
  return hash(JSON.stringify([git('status','--porcelain','-uall'),files.map(f=>[f,hash(read(f))])]));
}
const carriers=['AGENTS.md','CLAUDE.md','README.md','CODEBUDDY.md','.cursorrules','.github/copilot-instructions.md'];
try{
  fs.mkdirSync(project);
  git('init','-b','main');
  git('init','--bare',tmp+'/remote.git');
  git('remote','add','origin',tmp+'/remote.git');
  git('config','user.name','Fixture');
  git('config','user.email','fixture@example.invalid');
  function inspectPackage(){
    const root=prefix+'/lib/node_modules/reasonweave/';
    const pkg=JSON.parse(fs.readFileSync(root+'package.json','utf8'));
    const entries=['preinstall','install','postinstall','prepare'].map(k=>[k,pkg.scripts[k]??null]);
    console.log(pkg.version,entries);
    for(const f of ['scripts/postinstall.mjs','scripts/sync-all-consumers.mjs','units/handoffs/handoff.mjs','bin/lab.mjs']){
      const source=fs.readFileSync(root+f,'utf8');
      console.log(f,hash(source),source.split('\n').filter(l=>/chmodSync|cmdInstall\(|sync-consumers|BATON_CLI, 'install'/.test(l)).map(l=>l.slice(0,90)));
    }
  }
  install('reasonweave@2.12.1');
  inspectPackage();
  const old=tmp+'/old';
  install('reasonweave@2.12.1',old);
  for(const f of carriers){
    fs.mkdirSync(path.dirname(path.join(cwd,f)),{recursive:true});
    fs.writeFileSync(path.join(cwd,f),'定制 '+f+'\r\n');
  }
  run('baton',['init','--project','fixture','--lanes','arch,audit']);
  run('baton',['install','--project','--lang','zh']);
  git('add','.');git('commit','-m','seed');
  console.log('A01',run('lab',['--version']).stdout,hash(read('AGENTS.md').match(/<!-- handoff-stub:v2.1 begin -->[\s\S]*?<!-- handoff-stub:v2.1 end -->/)[0]));
  const before=snapshot();
  install('reasonweave@2.13.0');
  inspectPackage();
  console.log('A02',run('lab',['--version']).stdout,'A03',before,snapshot());
  assert.equal(snapshot(),before);
  for(const [id,bin,...args] of [['A04','lab','doctor','--json'],['A05','baton','link','--check'],['A07','baton-worktree','delivery','--json'],['A08','rw-mcp','start','--cwd',cwd]]){
    const r=run(bin,args,true);
    console.log(id,bin,args.join(' '),r.status,(r.stdout+r.stderr).slice(0,90),snapshot()===before);
    assert.equal(snapshot(),before);
  }
  function rpc(name){
    const args={cwd,session_id:'matrix-session',...(name.endsWith('brief')?{lane:'arch'}:{})};
    const input=JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})+'\n';
    const out=run('rw-mcp',['start','--cwd',cwd],false,input);
    const r=JSON.parse(out.stdout.trim().split('\n').at(-1));
    assert.ok(r.result?.content && !r.result.isError,out.stdout.slice(0,400));
    return r.result;
  }
  rpc('reasonweave_session_brief');
  assert.equal(snapshot(),before);
  console.log('A06 PASS');
  trace.length=0;
  const batch=run('lab',['sync-consumers',tmp],true);
  console.log('A09 historical',batch.status,snapshot()!==before,batch.stdout.slice(-200));
  assert.notEqual(snapshot(),before);
  git('restore','--worktree','--',...carriers);
  assert.equal(snapshot(),before);
  run('baton',['install','--project','--lang','zh']);
  console.log('A10 historical',git('status','--porcelain'));
  const afterHistorical=snapshot();
  assert.notEqual(afterHistorical,before);
  const tar=path.resolve(process.argv[2]);
  const candidate=tmp+'/candidate';
  install(tar,candidate);
  assert.equal(snapshot(),afterHistorical);
  const bin=candidate+'/bin';
  env.PATH=bin+':'+env.PATH;
  const pkg=candidate+'/lib/node_modules/reasonweave/';
  const target=JSON.parse(fs.readFileSync(pkg+'package.json','utf8')).version;
  const twin=tmp+'/twin';
  install(tar,twin);
  for(const f of ['bin/consumer.mjs','scripts/consumer-matrix.mjs','units/mcp-server/mcp-server.mjs','units/skills/catalog/rw-start/SKILL.md','units/playbook/docs/30-consumer-upgrade.md','units/preflight/templates/preflight.sh','bin/consumer.schema.json'])
    assert.ok(fs.existsSync(pkg+f),f);
  const query=(...args)=>{
    const r=run('lab',['consumer',...args,'--json'],true);
    return JSON.parse(r.stdout);
  };
  const check=(ids,condition,detail='')=>{
    assert.ok(condition,ids+' '+JSON.stringify(detail));
    console.log(ids,'PASS',JSON.stringify(detail).slice(0,220),snapshot(),JSON.stringify(trace.splice(0)).replaceAll(tmp,'$TMP'));
  };
  const write=(f,s,mode=0o644)=>{
    fs.mkdirSync(path.dirname(path.join(cwd,f)),{recursive:true});
    fs.writeFileSync(path.join(cwd,f),s,{mode});
  };
  const del=f=>fs.unlinkSync(path.join(cwd,f));
  const inspect=()=>query('inspect');
  const blocked=k=>inspect().blockers?.includes(k);
  check('A09 F01',run('lab',['sync-consumers',tmp],true).status===0 && snapshot()===afterHistorical);
  check('A10 F04',run('baton',['install','--project'],true).status!==0 && blocked('WRITE_PROTECTED') && snapshot()===afterHistorical);
  const ci='.github/workflows/build.yml',script='scripts/check-toolchain.mjs',policy='.reasonweave/delivery.json',conf='.reasonweave/consumer.json';
  write(ci,'run: npm install -g reasonweave@2.12.1\n');
  check('B02 C08 F03',blocked('INCOMPATIBLE'));
  del(ci);
  write(script,"const REASONWEAVE_VERSION = '2.12.1';");
  check('B03',blocked('INCOMPATIBLE'));
  write(script,'throw Error("never execute")');
  check('B10',blocked('MANUAL_REVIEW_REQUIRED'));
  del(script);
  check('B04',inspect().policy==='FEATURE_NOT_ENABLED');
  write(conf,'{"deliveryRequired":true}');
  check('B05',blocked('REQUIRED_GATE_MISSING'));
  write(policy,'{"version":99}');
  check('B06',blocked('POLICY_INVALID'));
  del(policy);del(conf);
  const normal=env.PATH;
  for(const [id,p] of [['B07',old],['B08',twin]]){
    fs.symlinkSync(p+'/bin/rw-mcp',tmp+'/rw-mcp');
    env.PATH=tmp+':'+normal;
    check(id,blocked('RUNTIME_MISMATCH'));
    delByPath(tmp+'/rw-mcp');
    env.PATH=normal;
  }
  function delByPath(f){fs.unlinkSync(f);}
  const response=rpc('reasonweave_consumer_inspect');
  check('MCP',JSON.parse(response.content[0].text).plan===inspect().plan && snapshot()===afterHistorical);
  // Two independent consumers stay pinned while the process-local PATH changes.
  const pinned=[];
  for(const [version,home] of [['2.12.1',old],[target,candidate]]){
    cwd=tmp+'/consumer-'+version;
    fs.mkdirSync(cwd);
    git('init','-b','main');
    write(conf,JSON.stringify({version}));
    write('verify.cjs',`const {execFileSync}=require('node:child_process');
      const version=require('./.reasonweave/consumer.json').version;
      require('node:assert/strict').equal(execFileSync('lab',['--version'],{encoding:'utf8'}).trim(),'reasonweave v'+version);`);
    git('add','.');
    git('-c','user.email=a@example.invalid','-c','user.name=Fixture','commit','-m','pin');
    pinned.push([cwd,home,snapshot()]);
  }
  for(const [dir,home,original] of [...pinned,pinned[0]]){
    cwd=dir;
    env.PATH=home+'/bin:'+normal;
    run(process.execPath,['verify.cjs']);
    env.PATH=(home===old?candidate:old)+'/bin:'+normal;
    assert.notEqual(run(process.execPath,['verify.cjs'],true).status,0);
    assert.equal(snapshot(),original);
  }
  cwd=project;
  env.PATH=normal;
  check('B09',snapshot()===afterHistorical);
  const wt=tmp+'/任务 树';
  git('worktree','add','-b','task/upgrade',wt,'HEAD');
  cwd=wt;
  const scope=()=>run('baton-worktree',['scope','set','fixture','--path',cwd,'--owner','arch','--ttl-hours','24','--include',carriers.join(',')]);
  scope();
  const plan=()=>query('plan');
  const act=(p,op='apply')=>query(op,p.plan,'fixture','arch');
  const p=plan();
  check('B01 C03 C09 F05',p.canApply && p.changes.length===6,p);
  const orig=snapshot(),agent=read('AGENTS.md');
  write('AGENTS.md',agent.replace('generated','edited'));
  check('C04 C05 E01',blocked('MANUAL_REVIEW_REQUIRED') && act(p).state==='BLOCKED');
  write('AGENTS.md',agent);
  const outside=tmp+'/outside';
  fs.writeFileSync(outside,agent);
  del('AGENTS.md');fs.symlinkSync(outside,wt+'/AGENTS.md');
  check('C10',act(p).state==='BLOCKED' && fs.readFileSync(outside,'utf8')===agent);
  del('AGENTS.md');write('AGENTS.md',agent);
  git('remote','set-url','origin','https://example.invalid/other.git');
  check('E07',act(p).state==='BLOCKED');
  git('remote','set-url','origin',tmp+'/remote.git');
  const lock=p.workspace.common+'/rw-consumer.lock';
  fs.writeFileSync(lock,'held');
  check('E04',act(p).state==='BLOCKED');
  fs.unlinkSync(lock);
  fs.chmodSync(wt+'/AGENTS.md',0o444);
  check('E05',act(plan()).state==='BLOCKED' && read('AGENTS.md')===agent);
  fs.chmodSync(wt+'/AGENTS.md',0o644);
  const dot=read('.git');write('.git','gitdir: /nonexistent-fixture\n');
  const lost=act(p);write('.git',dot);check('E06',lost.state==='BLOCKED');
  const inject=tmp+'/fault.cjs';
  fs.writeFileSync(inject,"const fs=require('node:fs'),rename=fs.renameSync;let n=0;fs.renameSync=(a,b)=>{if(a.includes('rw-consumer-')&&++n===5)throw Error('interrupted');return rename(a,b)}");
  env.NODE_OPTIONS='--require='+inject;
  const applied=act(p);
  delete env.NODE_OPTIONS;
  check('C01 C02',applied.error==='interrupted' && carriers.slice(0,4).every(f=>read(f).includes('8f1709bd')) && carriers.every(f=>read(f).startsWith('定制 '+f+'\r\n')),applied);
  check('E03',act(p).state==='BLOCKED');
  const touched=read('README.md');
  write('README.md','user');
  check('E08',act(p,'recover').state==='BLOCKED' && read('README.md')==='user');
  write('README.md',touched);
  check('E02 E09',act(p,'recover').updated===4 && snapshot()===orig);
  const hook='.githooks/pre-commit';
  write(hook,'#!/bin/sh\nset -eu\n.githooks/pre-commit.d/20-preflight\n',0o755);
  write(hook+'.d/20-preflight','#!/bin/sh\nset -eu\nv=$(node -p "require(\\"./.reasonweave/consumer.json\\").version")\ntest "$(lab --version)" = "reasonweave v$v"\ntest "$(command -v lab)" = "$EXPECTED/bin/lab"\nbaton --version | grep -F "v$v"\n',0o755);
  write(hook+'.d/05-protect-main','#!/bin/sh\ntest "$(git branch --show-current)" != main\n',0o755);
  write(hook+'.d/30-orphan-guard','#!/bin/sh\ntest -s AGENTS.md && grep -q handoff-stub AGENTS.md\n',0o755);
  write('.githooks/pre-push','#!/bin/sh\n.githooks/pre-commit.d/30-orphan-guard\n',0o755);
  write(hook,read(hook)+'.githooks/pre-commit.d/30-orphan-guard\n');
  write(hook,read(hook).replace('set -eu','set -eu\n.githooks/pre-commit.d/05-protect-main'));
  const pin=v=>write(conf,JSON.stringify({version:v}));
  git('config','core.hooksPath','.githooks');
  const workflow=v=>write(ci,'name: CI\non: push\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm install -g reasonweave@'+v+'\n');
  workflow('2.12.1');
  pin('2.12.1');
  git('add','.');
  const commit=()=>run('git',['commit','-m','upgrade'],true);
  env.EXPECTED=candidate;
  check('D03 E10',commit().status!==0);
  env.EXPECTED=old;env.PATH=old+'/bin:'+normal;
  const seed=commit();
  check('D01 D05',seed.status===0,seed.stderr);
  env.EXPECTED=candidate;env.PATH=normal;
  const drift=inspect();
  check('F02',drift.state==='INCOMPATIBLE' && drift.enforcement.custom.includes(hook));
  const hooks=hash(read(hook)+read(hook+'.d/20-preflight'));
  pin(target);
  workflow(target);
  write(policy,JSON.stringify({version:1,repository:'fixture/demo',base:'main',checks:['test'],gates:[],maxActive:1}));
  git('add',conf,policy,ci);
  env.PATH='/usr/bin:/bin';
  check('D06',commit().status!==0);
  env.PATH=normal;
  fs.renameSync(old,old+'-unavailable');
  const upgrade=commit();
  check('D02 D04 D07 D08 D09',upgrade.status===0 && (upgrade.stdout+upgrade.stderr).includes('v'+target),upgrade);
  const pre=read('AGENTS.md');
  write('AGENTS.md','');
  assert.notEqual(run('git',['commit','--allow-empty','-m','must reject'],true).status,0);
  write('AGENTS.md',pre);
  const finalPlan=plan();
  check('F07',finalPlan.policy==='VALID' && finalPlan.canApply,finalPlan.blockers);
  check('F06',act(finalPlan).updated===6 && git('add',...carriers)==='' && commit().status===0);
  git('push','origin','HEAD');
  write('audit.md','do not delete');
  const final=inspect();
  check('F08 C06 C07',hooks===hash(read(hook)+read(hook+'.d/20-preflight')) && git('config','core.hooksPath')==='.githooks');
  check('F09 F10',read('audit.md')==='do not delete' && final.integration.every(x=>x.state==='CURRENT') && final.blockers.includes('UNSAFE_TO_APPLY'),final.state);
  check('D10',run(prefix+'/bin/lab',['--version']).stdout.includes('2.13.0'));

}finally{fs.rmSync(tmp,{recursive:true,force:true});}
