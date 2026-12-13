import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {gateFacts} from '../units/worktree/gate-facts.mjs';
import {policy} from '../units/worktree/delivery.mjs';
import {readToolkitVersion} from './version.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const dispatcher='#!/bin/sh\nexec lab consumer dispatch\n';
function snapshot(git,safePath){
  const root=fs.realpathSync(process.cwd());
  if(fs.realpathSync(git('rev-parse','--show-toplevel'))!==root) throw Error('ROOT_REQUIRED');
  const bytes=fs.readFileSync(safePath(root,'.reasonweave/delivery.json'));
  const p=policy(JSON.parse(bytes));
  const facts=gateFacts(root,p.gates,git);
  if(facts.blockers.length || facts.dir!==path.join(root,'.githooks'))throw Error('HOOK_CONFIGURATION');
  for(const item of facts.items) {
    const full=safePath(root,path.join(facts.dir,item.file));
    fs.accessSync(full,fs.constants.X_OK);
    if(item.file==='pre-commit' && item.sha256!==hash(dispatcher))throw Error('UNMANAGED_DISPATCHER');
  }
  return {root,repository:p.repository,policy:hash(bytes),facts,branch:git('branch','--show-current'),
    commit:git('rev-parse','HEAD'),tree:git('rev-parse','HEAD^{tree}'),
    index:hash(execFileSync('git',['-c','core.fsmonitor=false','ls-files','--stage','-z'],{timeout:10000,maxBuffer:64*1024*1024})),node:process.execPath,nodeVersion:process.version,
    version:readToolkitVersion(),platform:process.platform,arch:process.arch,pathHash:hash(process.env.PATH||''),
    gitVersion:git('--version'),engine:hash(fs.readFileSync(new URL(import.meta.url)))};
}

// Production dispatcher. A failed gate must fail the actual commit too.
export function dispatch(git,safePath) {
  const before=snapshot(git,safePath);
  const passed=[];
  for(const item of before.facts.items.slice(1)){
    const child=spawnSync(path.join(before.facts.dir,item.file),[],{stdio:'inherit',timeout:120000});
    if(child.error || child.status!==0)throw Error('GATE_FAILED '+item.file);
    passed.push(item.file);
  }
  if(JSON.stringify(snapshot(git,safePath))!==JSON.stringify(before))throw Error('GATE_INPUT_CHANGED');
  if(process.env.RW_GATE_CHALLENGE)
    console.error('RW_GATE '+JSON.stringify({nonce:process.env.RW_GATE_CHALLENGE,before,passed}));
}

// One invocation, no persisted bearer receipt. This says nothing about earlier commits.
export function probeHooks(git,safePath,identity,ticket,owner){
  const context=()=>{
    const workspace=identity();
    const key=process.platform==='win32'?workspace.root.replaceAll('\\','/').toLowerCase():workspace.root;
    const scope=JSON.parse(fs.readFileSync(safePath(workspace.common,'reasonweave-worktree-scopes/'+hash(key).slice(0,16)+'.json')));
    if(!ticket||!owner||scope.ticketId!==ticket||scope.owner!==owner||scope.paused||
      scope.branch!==workspace.branch||scope.path!==workspace.root||
      !(Date.parse(scope.updatedAt)+scope.ttlHours*3600000>Date.now()))throw Error('SCOPE_REQUIRED');
    const before=snapshot(git,safePath);
    for(const args of [[],['--push']]){
      const origin=git('remote','get-url',...args,'--all','origin').replace(/\.git$/,'');
      if(!['https://github.com/'+before.repository,'git@github.com:'+before.repository].includes(origin))
        throw Error('ORIGIN_MISMATCH');
    }
    return {workspace,scope,before};
  };
  const initial=context();
  const nonce=randomUUID();
  const r=spawnSync('git',['hook','run','pre-commit'],{encoding:'utf8',timeout:150000,
    env:{...process.env,RW_GATE_CHALLENGE:nonce}});
  const passed=initial.before.facts.items.slice(1).map(i=>i.file);
  const paths=[process.env.PATH,git('--exec-path')+path.delimiter+process.env.PATH];
  const observed=paths.map(value=>({...initial.before,pathHash:hash(value)}))
    .find(before=>r.stderr?.split(/\r?\n/).includes('RW_GATE '+JSON.stringify({nonce,before,passed})));
  if(r.error || r.status!==0 || !observed)throw Error('HOOK_RUN_UNCONFIRMED');
  if(JSON.stringify(initial)!==JSON.stringify(context()))throw Error('INPUT_CHANGED');
  return {...initial,hookPathHash:observed.pathHash,nonce,passed,state:'LOCAL_PROBE_PASSED',execution:'NOT_VERIFIED',
    historicalCommitVerified:false,mergeAuthorized:false,releaseAuthorized:false};
}
