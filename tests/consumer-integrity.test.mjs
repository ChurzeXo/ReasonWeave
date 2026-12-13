import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const pkg=process.env.RW_TEST_PACKAGE || fileURLToPath(new URL('../',import.meta.url));
test('isolated consumer integrity',()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'rw-gates-'));
  try {
    const env={...process.env,HOME:tmp,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:path.join(tmp,'empty')};
    const {version,bin}=JSON.parse(fs.readFileSync(path.join(pkg,'package.json')));
    const commands=path.join(tmp,'bin');
    fs.mkdirSync(commands);
    for(const [name,file] of Object.entries(bin)) {
      const entry=path.join(pkg,file);
      if(process.platform==='win32') fs.writeFileSync(path.join(commands,name+'.cmd'),'@node "'+entry+'" %*\r\n');
      else fs.symlinkSync(entry,path.join(commands,name));
    }
    env.PATH=commands+path.delimiter+env.PATH;
    env.REASONWEAVE_DEV_ROOT=fs.realpathSync(pkg);
    for(const k of ['GIT_DIR','GIT_INDEX_FILE','GIT_WORK_TREE','PRECOMMIT_D']) delete env[k];
    let cwd=tmp;
    function run(cmd,args,status=0,input) {
      const r=spawnSync(cmd,args,{cwd,env,encoding:'utf8',input,maxBuffer:16*1024*1024,timeout:60000});
      assert.equal(r.status,status,cmd+' '+args.join(' ')+r.stderr+r.stdout.slice(0,200));
      return r.stdout;
    }
    const git=(...args)=>run('git',args);
    const write=(f,s)=>{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,s,{mode:0o755});};
    git('init','-q','-b','main','base');
    cwd=path.join(tmp,'base');
    git('config','user.name','Fixture');
    git('config','user.email','test@example.invalid');
    git('commit','--allow-empty','-qm','base');
    git('init','--bare','-q','../remote');
    git('remote','add','origin',path.join(tmp,'remote'));
    git('worktree','add','-qb','topic','../consumer');
    cwd=fs.realpathSync(path.join(tmp,'consumer'));
    git('config','core.hooksPath','.githooks');
    const gates=['05-protect-main','20-preflight','30-orphan-guard'];
    const policy={version:1,repository:'example/fixture',base:'main',checks:['governance'],gates,maxActive:3};
    const config=path.join(cwd,'.reasonweave');
    write(config+'/delivery.json',JSON.stringify(policy));
    write(config+'/consumer.json',JSON.stringify({version,deliveryRequired:true}));
    const hooks=path.join(cwd,'.githooks'),root=hooks+'/pre-commit',dir=root+'.d/';
    write(root,'#!/bin/sh\nset -e\nfor f in .githooks/pre-commit.d/*; do bash "$f"; done\n');
    const ok='#!/bin/sh\nexit 0\n';
    for(const g of gates) write(dir+g,ok);
    const script=path.join(cwd,'scripts/check-toolchain.mjs');
    write(script,"const reasonweave={version:'2.14.0'};\nif (reasonweave.version !== '2.12.1') throw Error('expected reasonweave@2.14.0');");
    run(process.execPath,[script],1);
    const inspect=(status=1)=>JSON.parse(run(process.execPath,[path.join(pkg,'bin/lab.mjs'),'consumer','inspect','--json'],status));
    const delivery=()=>JSON.parse(run(process.execPath,[path.join(pkg,'units/worktree/worktree.mjs'),'delivery','--json'],1));
    const target=dir+gates[2];
    for(const gate of gates.slice(0,-1)){
      fs.unlinkSync(dir+gate);
      assert.ok(inspect().blockers.includes('HOOK_MISSING:pre-commit.d/'+gate));
      write(dir+gate,ok);
    }
    fs.unlinkSync(target);
    const a=inspect(),b=delivery();
    console.log({pins:a.compatibility.pins,consumer:a.blockers,delivery:b.blockers});
    assert.ok(b.blockers.includes('HOOK_MISSING:pre-commit.d/'+gates[2]));
    assert.ok(a.blockers.includes('REQUIRED_GATE_MISSING'));
    assert.equal(a.compatibility.pins.length,1);
    assert.ok(a.compatibility.hints.some(h=>h.value==='2.12.1'));
    assert.deepEqual(a.enforcement.requiredGates,b.requiredGates);
    for(const op of ['plan','verify']){
      const result=JSON.parse(run(process.execPath,[path.join(pkg,'bin/lab.mjs'),'consumer',op,'--json'],1));
      assert.deepEqual((result.local??result).enforcement.requiredGates,a.enforcement.requiredGates);
    }
    const names=['reasonweave_consumer_inspect','reasonweave_delivery_status'];
    const requests=[{method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'fixture',version:'1'}}},
      {method:'tools/list'},...names.map(name=>({method:'tools/call',params:{name,arguments:{cwd,session_id:'integrity-test'}}}))];
    const input=requests.map((r,id)=>JSON.stringify({jsonrpc:'2.0',id:id+1,...r})).join('\n')+'\n';
    const replies=run(process.execPath,[path.join(pkg,'units/mcp-server/mcp-server.mjs'),'start'],0,input)
      .trim().split('\n').map(line=>JSON.parse(line)).sort((a,b)=>a.id-b.id);
    const list=replies[1].result;
    const discovery=list._meta['reasonweave/discovery'];
    assert.deepEqual(discovery.registered,list.tools.map(t=>t.name).sort());
    assert.equal(discovery.runtimeState,'MATCHED');
    assert.deepEqual(replies[2].result._meta['reasonweave/discovery'],discovery);
    assert.equal(discovery.hostDiscovery,'UNKNOWN');
    const [consumer,status]=replies.slice(2).map(r=>JSON.parse(r.result.content[0].text));
    assert.deepEqual(consumer.compatibility,a.compatibility);
    assert.deepEqual(consumer.enforcement.requiredGates,status.requiredGates);
    assert.deepEqual(status.requiredGates,b.requiredGates);
    assert.equal(b.hookEvidence.valid,false);
    assert.equal(b.mergeAuthorized,false);
    assert.equal(b.releaseAuthorized,false);
    assert.equal(b.hookEvidence.tree,git('rev-parse','HEAD^{tree}').trim());
    assert.equal(a.customization.reusable,false);
    assert.ok(a.blockers.includes('MANUAL_REVIEW_REQUIRED'));
    assert.equal(a.compatibility.execution,'NOT_VERIFIED');
    // Exceed both Git -> CLI and CLI -> MCP default pipe limits.
    const large=path.join(cwd,'large');
    fs.mkdirSync(large);
    const tail='zz-outside-scope';
    for(let i=0;i<12652;i++) fs.writeFileSync(path.join(large,'x'.repeat(112)+i),'');
    fs.writeFileSync(path.join(cwd,tail),'');
    const raw=git('status','--porcelain=v1','--ignore-submodules=all','-uall');
    assert.ok(Buffer.byteLength(raw)>1579486);
    const expected=raw.split('\n').filter(Boolean);
    assert.equal(expected.at(-1),'?? '+tail);
    const big=inspect();
    assert.deepEqual(big.workspace.dirty,expected);
    assert.ok(big.blockers.includes('UNSAFE_TO_APPLY'));
    assert.equal(big.canApply,false);
    const verified=JSON.parse(run(process.execPath,[path.join(pkg,'bin/lab.mjs'),'consumer','verify','--json'],1));
    assert.deepEqual(verified.local.blockers,big.blockers);
    const stream=input.replace('reasonweave_delivery_status','reasonweave_consumer_verify');
    const responses=run(process.execPath,[path.join(pkg,'units/mcp-server/mcp-server.mjs'),'start'],0,stream)
      .trim().split('\n').map(line=>JSON.parse(line)).sort((a,b)=>a.id-b.id);
    const [checked,verification]=responses.slice(2).map(({result})=>{
      assert.equal(result.isError,true);
      return JSON.parse(result.content[0].text);
    });
    assert.deepEqual(checked.workspace.dirty,expected);
    assert.deepEqual(verification.local.blockers,big.blockers);
    // Exercise the public batch route, including an inspect failure with a large report.
    const carrier=path.join(cwd,'AGENTS.md');
    write(carrier,'# Local rules');
    const batch=()=>spawnSync(process.execPath,[path.join(pkg,'bin/lab.mjs'),'sync-consumers',tmp],
      {cwd,env,encoding:'utf8',maxBuffer:16*1024*1024,timeout:60000});
    const blocked=batch();
    assert.equal(blocked.status,1);
    assert.match(blocked.stdout,/READ_ONLY 0\/1/);
    assert.ok(JSON.parse(blocked.stderr.trim()).blockers.includes('REQUIRED_GATE_MISSING'));
    write(target,ok);
    const synced=batch();
    assert.equal(synced.status,0,synced.stderr.slice(0,200));
    assert.match(synced.stdout,/READ_ONLY 1\/1/);
    const listed=JSON.parse(synced.stdout.split('\n').find(l=>l.startsWith('{')));
    const full=git('status','--porcelain=v1','--ignore-submodules=all','-uall').split('\n').filter(Boolean);
    assert.deepEqual(listed.workspace.dirty,full);
    assert.equal(listed.workspace.dirty.at(-1),'?? '+tail);
    assert.equal(listed.canApply,false);
    fs.unlinkSync(carrier);
    fs.unlinkSync(target);
    const scope=(args,status)=>run(process.execPath,[path.join(pkg,'units/worktree/worktree.mjs'),'scope',...args,'--json'],status);
    scope(['set','fixture','--path',cwd,'--include','large/**','--owner','fixture'],0);
    const report=JSON.parse(scope(['check','--require-scope'],1));
    assert.equal(report.checkedFiles.length,expected.length);
    assert.ok(report.violations.some(v=>v.file===tail && v.reason==='outside_include'));
    env.GIT_INDEX_FILE=path.join(tmp,'bad-index');
    fs.writeFileSync(env.GIT_INDEX_FILE,'broken index');
    const failure=inspect(2);
    assert.equal(failure.state,'BLOCKED');
    assert.equal(failure.canApply,false);
    const failedScope=spawnSync(process.execPath,[path.join(pkg,'units/worktree/worktree.mjs'),'scope','check','--json'],{cwd,env,encoding:'utf8'});
    assert.equal(failedScope.status,2);
    assert.equal(JSON.parse(failedScope.stdout).ok,false);
    delete env.GIT_INDEX_FILE;
    scope(['clear','fixture','--path',cwd],0);
    fs.rmSync(large,{recursive:true});
    fs.unlinkSync(path.join(cwd,tail));
    const original=fs.readFileSync(script,'utf8');
    write(script,original+"\n// reasonweave@9.1.0\nthrow Error('never run');");
    write(path.join(cwd,'README.md'),'example reasonweave@9.2.0');
    write(path.join(cwd,'.github/workflows/check.yml'),'# reasonweave@9.3.0\nrun: echo reasonweave@9.4.0\nmatrix: [2.12.1,2.14.0]\n');
    write(path.join(cwd,'scripts/install.sh'),'pip install markdown-it-py==4.0.0 mdurl==0.1.2\nnpm install other@4.1.0\n');
    const clues=inspect();
    assert.deepEqual(clues.compatibility.hints.map(h=>h.value),['2.12.1']);
    assert.notEqual(clues.customization.fingerprint,a.customization.fingerprint);
    assert.deepEqual(clues.compatibility.pins,a.compatibility.pins);
    assert.ok(clues.compatibility.hints.every(h=>h.type==='INFERRED' && h.line>0));
    const manifest=path.join(cwd,'package.json');
    write(manifest,JSON.stringify({dependencies:{reasonweave:'2.12.1'}}));
    assert.equal(inspect().compatibility.state,'INCOMPATIBLE');
    assert.equal(inspect().compatibility.conflict,true);
    const lock=path.join(cwd,'package-lock.json');
    write(lock,JSON.stringify({packages:{'node_modules/reasonweave':{version:'2.14.0'}}}));
    assert.equal(inspect().compatibility.pins.at(-1).pin,'2.14.0');
    fs.unlinkSync(lock);
    fs.unlinkSync(manifest);
    write(script,original);
    write(target,ok);
    fs.renameSync(hooks,path.join(cwd,'alternate'));
    git('config','core.hooksPath','alternate');
    const custom=inspect(0);
    assert.equal(custom.enforcement.requiredGates.dir,path.join(cwd,'alternate'));
    assert.deepEqual(custom.enforcement.requiredGates,delivery().requiredGates);
    fs.renameSync(path.join(cwd,'alternate'),hooks);
    git('config','core.hooksPath','.githooks');
    fs.chmodSync(target,0o644);
    assert.deepEqual(inspect(0).enforcement.requiredGates.blockers,[]);
    git('add','.');
    git('commit','-qm','verified fixture');
    git('push','-q','origin','topic');
    assert.equal(git('rev-parse','HEAD^{tree}'),git('write-tree'));
    const head=git('rev-parse','HEAD').trim();
    const proof=path.join(cwd,'.reasonweave/hook-evidence.json');
    write(proof,JSON.stringify({commit:head,verified:true,audit:'PASSED'}));
    assert.equal(delivery().hookEvidence.valid,false);
    fs.unlinkSync(proof);
    write(target,'exit 42\n');
    git('add','.');
    run('git',['commit','-m','reject'],1);
    assert.equal(git('rev-parse','HEAD').trim(),head);
    write(target,'');
    assert.equal(inspect().enforcement.requiredGates.items.at(-1).state,'EMPTY');
    write(target,ok);
    env.PRECOMMIT_D='other';
    assert.ok(inspect().blockers.includes('HOOK_OVERRIDE'));
    delete env.PRECOMMIT_D;
    if(process.platform!=='win32'){
      run(process.execPath,[path.join(pkg,'units/worktree/worktree.mjs'),'scope','set','fixture','--path',cwd,'--owner','arch','--ttl-hours','24','--include','**']);
      const probe=(status=0)=>JSON.parse(run(process.execPath,[path.join(pkg,'bin/lab.mjs'),'consumer','probe-hooks','fixture','arch','--json'],status));
      write(root,ok);
      assert.equal(probe(2).error,'UNMANAGED_DISPATCHER');
      write(root,'#!/bin/sh\nexec lab consumer dispatch\n');
      fs.chmodSync(target,0o755);
      assert.equal(probe(2).error,'ORIGIN_MISMATCH');
      git('remote','set-url','origin','https://github.com/'+policy.repository+'.git');
      const first=probe();
      assert.equal(first.state,'LOCAL_PROBE_PASSED');
      assert.equal(first.execution,'NOT_VERIFIED');
      assert.deepEqual(first.passed,gates.map(g=>'pre-commit.d/'+g));
      git('add','.');
      git('commit','-qm','actual dispatcher');
      const next=probe();
      for(const field of ['commit','tree','index'])assert.notEqual(first.before[field],next.before[field]);
      assert.notEqual(first.nonce,next.nonce);
      write(target,'#!/bin/sh\nexit 42\n');
      assert.equal(probe(2).error,'HOOK_RUN_UNCONFIRMED');
      run('git',['commit','--allow-empty','-m','blocked'],1);
      write(target,ok);
      git('config','core.hooksPath','alternate');
      assert.equal(probe(2).error,'HOOK_CONFIGURATION');
      git('config','core.hooksPath','.githooks');
    }
    write(config+'/delivery.json',JSON.stringify({...policy,gates:[]}));
    assert.ok(inspect().blockers.includes('REQUIRED_GATES_EMPTY'));
  } finally {fs.rmSync(tmp,{recursive:true,force:true});}
});

import {versionFacts} from '../bin/version-facts.mjs';
test('version clues ignore prose and unrelated tools',()=>{
  assert.deepEqual(versionFacts('install.sh',[
    '# npm i reasonweave@2.1.0','pip install markdown-it-py==4.0.0 mdurl==0.1.2',
    'echo reasonweave@2.1.0','npm install unrelated@3.1.0'].join('\n')),[]);
  assert.deepEqual(versionFacts('ci.yml','- run: npm install -g reasonweave@^2.17.0\nrun: npm i reasonweave@$PIN').map(x=>x.value),['^2.17.0','UNKNOWN']);
  assert.deepEqual(versionFacts('check.mjs',"// reasonweave@2.0.0\nthrow Error('reasonweave@3.0.0')\nconst RW_VERSION = env.x;").map(x=>x.value),['UNKNOWN']);
});

test('multiline examples never become pins',()=>{
  for(const [file,text] of [
    ['s.js','const a=1; /*\nconst RW_VERSION="1.2.3";\n*/'],
    ['s.js','const a=String.raw'+String.fromCharCode(96)+'\nconst RW_VERSION="1.2.3";\n'+String.fromCharCode(96)],
    ['s.sh',"echo 'historical example\nnpm i reasonweave@1.2.3\n'"],
    ['s.sh',"cat <<'DOC'\nnpm i reasonweave@1.2.3\nDOC"],
    ['w.yml','description: |\n  npm i reasonweave@1.2.3']
  ])assert.deepEqual(versionFacts(file,text),[]);
});

test('MCP rejects truncated CLI JSON even if the prefix looks valid',async()=>{
  const {execUnitCli}=await import(new URL('../units/mcp-server/src/core/bridge-utils.mjs',import.meta.url));
  const result=execUnitCli(process.execPath,['-e',`process.stdout.write('{"ok":true}'+ ' '.repeat(65536))`],{maxBuffer:128});
  assert.equal(result.exitCode,2);
  assert.deepEqual(JSON.parse(result.stdout),{state:'BLOCKED',canApply:false,error:'CLI_OUTPUT_TOO_LARGE'});
});
