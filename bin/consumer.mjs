import {statusEntries} from './git-status.mjs';
import {dispatch,probeHooks} from './hook-probe.mjs';
import {versionFacts} from './version-facts.mjs';
import {consumerTrust} from '../scripts/trust/consumer.mjs';
import {gateFacts} from '../units/worktree/gate-facts.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {inspectRuntime} from './runtime.mjs';
import {policy} from '../units/worktree/delivery.mjs';

const digest = data => createHash('sha256').update(data).digest('hex');
const carriers = ['AGENTS.md','CLAUDE.md','README.md','GEMINI.md','CODEBUDDY.md','.cursorrules','.github/copilot-instructions.md'];
const historicalZH = '8da2ef83ce87e10db64a86da76c874c171f68ac410f87eedd7462b358b3a03ad';
const marker = /<!-- handoff-stub:v2\.1 begin -->[\s\S]*?<!-- handoff-stub:v2\.1 end -->/g;
const gitEnv = {...process.env,GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'};
function git(...args) {
  return execFileSync('git',['-c','core.fsmonitor=false','--no-optional-locks',...args],
    {env:gitEnv,encoding:'utf8',stdio:'pipe',timeout:10000}).trimEnd();
}

export function safePath(root, file) {
  let p = root;
  const rel = path.relative(root,path.resolve(root,file));
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw Error('OUTSIDE_ROOT');
  for (const part of rel.split(path.sep)) {
    p = path.join(p,part);
    const s = fs.lstatSync(p,{throwIfNoEntry:false});
    if (s && !(s.isDirectory() || (s.isFile() && s.nlink === 1))) throw Error('UNSAFE_PATH '+rel);
  }
  return p;
}

export function bootstrapOnly(root) {
  for (let p=root;;p=path.dirname(p)) {
    const g=path.join(p,'.git');
    if (fs.lstatSync(g,{throwIfNoEntry:false})) {
      if (root!==p || !fs.lstatSync(g).isDirectory() ||
          !/^ref: refs\/heads\//.test(fs.readFileSync(path.join(g,'HEAD'),'utf8')) ||
          git('-C',root,'rev-list','--all','--max-count=1') || git('-C',root,'ls-files'))
        throw Error('WRITE_PROTECTED: use lab consumer plan');
      break;
    }
    if (p===path.dirname(p)) break;
  }
}

export function blockState(text, blocks) {
  const matches=text.match(marker) || [];
  if (!matches.length && !text.includes('handoff-stub:')) return 'MISSING';
  if (matches.length!==1 || text.split('handoff-stub:').length!==3) return 'CUSTOMIZED';
  const block=matches[0].replaceAll('\r\n','\n');
  if (blocks.includes(block)) return 'CURRENT';
  return digest(block)===historicalZH ? 'UPGRADE_AVAILABLE' : 'CUSTOMIZED';
}

function identity() {
  if (Object.keys(process.env).some(k=>/^GIT_(DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|OBJECT_DIRECTORY)$/.test(k)))
    throw Error('GIT_OVERRIDE');
  const root=fs.realpathSync(process.cwd());
  if (fs.realpathSync(git('rev-parse','--show-toplevel'))!==root) throw Error('NOT_ROOT');
  const common=fs.realpathSync(git('rev-parse','--git-common-dir'));
  const dir=fs.realpathSync(git('rev-parse','--absolute-git-dir'));
  const branch=git('branch','--show-current');
  const head=git('rev-parse','--verify','HEAD');
  const remote=digest(git('remote','-v'));
  return {root,common,dir,branch,head,remote};
}

function inspect(blocks) {
  const workspace=identity();
  const {root,common,dir,branch}=workspace;
  const runtime=inspectRuntime(root);
  const version=runtime.expected.version;
  const reasons=[], evidence={}, pins=[], changes=[], integration=[];
  const read=f=>{
    const file=safePath(root,f);
    if(!fs.existsSync(file)) return null;
    const b=fs.readFileSync(file);
    if (!Buffer.from(b.toString()).equals(b)) throw Error('INVALID_TEXT '+f);
    evidence[f]={hash:digest(b),mode:fs.statSync(file).mode & 0o777};
    return b.toString();
  };
  const list=d=>fs.existsSync(safePath(root,d)) ? fs.readdirSync(d).sort() : [];
  if (!runtime.ok) reasons.push('RUNTIME_MISMATCH');
  for(const file of carriers) {
    const text=read(file);
    if(text===null && !['AGENTS.md','CLAUDE.md'].includes(file)) continue;
    const state=blockState(text??'',blocks);
    integration.push({file,state,fingerprint:text?.match(/stub:sha256:([a-f0-9]+)/)?.[1],ownership:state==='CUSTOMIZED'?'UNKNOWN':'SHARED_CONTRACT'});
    if(state==='UPGRADE_AVAILABLE') {
      const after=text.replace(marker,b=>blocks[0].replaceAll('\n',b.includes('\r\n')?'\r\n':'\n'));
      changes.push({file,before:evidence[file].hash,after:digest(after),mode:evidence[file].mode,content:after});
    } else if(state!=='CURRENT') reasons.push('MANUAL_REVIEW_REQUIRED');
  }
  let config={};
  try {config=JSON.parse(read('.reasonweave/consumer.json')??'{}');}
  catch {reasons.push('POLICY_INVALID');}
  if(!config || Array.isArray(config)||typeof config!=='object' ||
     Object.keys(config).some(k=>!['version','deliveryRequired'].includes(k)) ||
     ('version' in config && (typeof config.version!=='string'||!/^\d+\.\d+\.\d+$/.test(config.version))) ||
     ('deliveryRequired' in config && typeof config.deliveryRequired!=='boolean')) reasons.push('POLICY_INVALID');
  if(config?.version) pins.push({file:'.reasonweave/consumer.json',pin:config.version});
  const delivery=read('.reasonweave/delivery.json');
  let base='main', status='FEATURE_NOT_ENABLED', requiredChecks=[], gates, requiredGates;
  if(delivery!==null) {
    try { const parsed=policy(JSON.parse(delivery)); gates=parsed.gates; base=parsed.base; requiredChecks=parsed.checks; status='VALID'; }
    catch { status='POLICY_INVALID'; reasons.push(status); }
  } else if(config?.deliveryRequired) { status='REQUIRED_GATE_MISSING'; reasons.push(status); }
  if(gates) {
    requiredGates=gateFacts(root,gates,git);
    if(requiredGates.blockers.length) reasons.push('REQUIRED_GATE_MISSING',...requiredGates.blockers);
  }
  const ciHints=[], hints=[];
  const pkg=JSON.parse(read('package.json')??'{}');
  for(const section of ['dependencies','devDependencies','optionalDependencies','peerDependencies']){
    const pin=pkg?.[section]?.reasonweave;
    if(pin!==undefined) pins.push({file:'package.json',section,pin:typeof pin==='string'?pin:'UNKNOWN'});
  }
  for(const file of ['package-lock.json','npm-shrinkwrap.json']){
    const lock=JSON.parse(read(file)??'{}');
    const pin=lock?.packages?.['node_modules/reasonweave']?.version??lock?.dependencies?.reasonweave?.version;
    if(pin!==undefined)pins.push({file,pin:typeof pin==='string'?pin:'UNKNOWN'});
  }
  const scripts=list('scripts').filter(x=>/\.(?:[cm]?js|sh|bash)$/.test(x)).map(x=>'scripts/'+x);
  for(const f of [...scripts,...list('.github/workflows').filter(x=>/\.ya?ml$/.test(x)).map(x=>'.github/workflows/'+x)]) {
    const text=read(f);
    if(text===null) continue;
    if(f.startsWith('.github/')) ciHints.push({file:f,mentions:requiredChecks.filter(x=>text.includes(x))});
    const inferred=versionFacts(f,text);
    hints.push(...inferred);
    if(f==='scripts/check-toolchain.mjs'||inferred.length||/reasonweave/i.test(text)) reasons.push('MANUAL_REVIEW_REQUIRED');
  }
  for(const {pin} of pins) if(pin!==version)
    reasons.push(/^\d+\.\d+\.\d+$/.test(pin)?'INCOMPATIBLE':'MANUAL_REVIEW_REQUIRED');
  const hookSetting=git('config','--null','--list').split('\0').filter(x=>/^core\.hookspath\n/i.test(x)).at(-1);
  const hooks=hookSetting && 'core.hookspath='+hookSetting.slice('core.hookspath\n'.length);
  let custom=[];
  try { custom=[...list('.githooks').filter(x=>x!=='pre-commit.d').map(x=>'.githooks/'+x),
    ...list('.githooks/pre-commit.d').map(x=>'.githooks/pre-commit.d/'+x)];
  for(const f of custom) if(fs.statSync(safePath(root,f)).isFile()) read(f);
  } catch(e) {
    if(!/^(UNSAFE_PATH|INVALID_TEXT)/.test(e.message) && !['EACCES','EPERM','ENOTDIR'].includes(e.code)) throw e;
    reasons.push('MANUAL_REVIEW_REQUIRED');
  }
  const hookFiles=custom.filter(f=>evidence[f]).map(file=>({file,executable:Boolean(evidence[file].mode&0o111),nonempty:fs.statSync(safePath(root,file)).size>0}));
  if(hooks && !/^core.hookspath=(?:\.\/)?\.githooks\/?$/i.test(hooks)) reasons.push('MANUAL_REVIEW_REQUIRED');
  else if(!requiredGates && hooks && !hookFiles.some(h=>h.file==='.githooks/pre-commit' && h.nonempty && (process.platform==='win32'||h.executable))) reasons.push('REQUIRED_GATE_MISSING');
  workspace.worktrees=git('worktree','list','--porcelain').split('\n').filter(x=>x.startsWith('worktree '));
  if(!branch || dir===common || ['main','master',base].includes(branch) ||
      path.dirname(dir)!==path.join(common,'worktrees') ||
      fs.realpathSync(path.join(root,'.git'))!==path.join(root,'.git') ||
      path.resolve(fs.readFileSync(path.join(dir,'gitdir'),'utf8').trim())!==path.join(root,'.git'))
    reasons.push('WRITE_PROTECTED');
  // Git status can execute consumer-defined clean filters. Never run them during inspection.
  if(/^filter\..*\.(clean|process)=/im.test(git('config','--list'))) {
    reasons.push('FILTER_REVIEW_REQUIRED');
    workspace.dirty=null;
  } else workspace.dirty=statusEntries(root);
  if(workspace.dirty?.length) reasons.push('UNSAFE_TO_APPLY');
  const key=process.platform==='win32'?root.replaceAll('\\','/').toLowerCase():root;
  const scopeFile=safePath(common,'reasonweave-worktree-scopes/'+digest(key).slice(0,16)+'.json');
  const scope=fs.existsSync(scopeFile)?JSON.parse(fs.readFileSync(scopeFile,'utf8')):null;
  workspace.scope=scope;
  if(!scope?.ticketId || !scope.owner || scope.branch!==branch || scope.paused ||
      !(Date.parse(scope.updatedAt)+scope.ttlHours*3600000>Date.now())) reasons.push('SCOPE_REQUIRED');
  else if(changes.length && workspace.dirty!==null) {
    const wt=fileURLToPath(new URL('../units/worktree/worktree.mjs',import.meta.url));
    try { execFileSync(process.execPath,[wt,'scope','check','--protect-main','--require-scope','--files',changes.map(x=>x.file).join(','),'--json'],{env:gitEnv,stdio:'pipe'}); }
    catch { reasons.push('SCOPE_DENIED'); }
  }
  if(changes.some(c=>!(c.mode&0o200))) reasons.push('READ_ONLY_FILE');
  if(changes.length){
    const tracked=new Set(git('ls-files','-z','--',...changes.map(c=>c.file)).split('\0').filter(Boolean));
    if(changes.some(c=>!tracked.has(c.file))) reasons.push('UNTRACKED_TARGET');
  }
  const blockers=[...new Set(reasons)];
  const report={engine:'consumer',version,fallback:false,runtime:{node:process.execPath,nodeVersion:process.version,...runtime.expected,ok:runtime.ok,issues:runtime.issues,
    commands:runtime.commands.map(({name,hit,severity})=>({name,file:hit?.file,root:hit?.root,severity})),liveMcp:'NOT_VERIFIED'},
    integration,policy:status,querySucceeded:true,compatibility:{pins,hints,staticResolution:pins.length && pins.every(p=>p.pin===version)?version:'UNKNOWN',conflict:new Set(pins.map(p=>p.pin).filter(v=>/^\d+\.\d+\.\d+$/.test(v))).size>1,declared:pins.map(p=>({...p,type:'DECLARED'})),
      resolved:{type:'RESOLVED',version,root:runtime.expected.root},execution:'NOT_VERIFIED',state:reasons.includes('INCOMPATIBLE')?'INCOMPATIBLE':'NOT_VERIFIED',
      ...(reasons.includes('INCOMPATIBLE')?{guidance:`当前运行 reasonweave@${version} 与仓库锁定版本不一致；运行 rw use 安装并切换到 .reasonweave/consumer.json 锁定版本，或按 Playbook §30 评审升级。`}:{})},
    enforcement:{requiredGates,hooks,custom,hookFiles,requiredChecks,ciHints,execution:'NOT_VERIFIED'},workspace,evidence,blockers,
    state:reasons.includes('INCOMPATIBLE')?'INCOMPATIBLE':changes.length?'PARTIALLY_ADOPTED':blockers[0]??'VERIFICATION_REQUIRED',
    changes:changes.map(({content,...rest})=>rest),canApply:!blockers.length&&changes.length>0,
    verify:'lab consumer inspect + project hooks + CI',recover:'lab consumer recover <plan> <ticket> <owner>'};
  // A comparison aid for independent review, never an approval token.
  report.customization={
    review:'NOT_VERIFIED',dependencies:'UNKNOWN',reusable:false,
    fingerprint:digest(JSON.stringify({root,common,remote:workspace.remote,evidence,
      hooks,requiredGates,runtime:report.runtime,policy:status})),
  };
  report.plan=digest(JSON.stringify(report));
  return {report,changes};
}

function transaction(op,id,ticket,owner,blocks) {
  if(!/^[a-f0-9]{64}$/.test(id) || !ticket || !owner) throw Error('AUTH_REQUIRED');
  const here=identity();
  const dir=safePath(here.common,'rw-consumer-'+id);
  if(op==='recover' && !fs.existsSync(dir)) throw Error('NO_JOURNAL');
  const lock=safePath(here.common,'rw-consumer.lock');
  let fd;
  try {fd=fs.openSync(lock,'wx',0o600);}
  catch(e){
    if(e.code!=='EEXIST') throw e;
    const holder=JSON.parse(fs.readFileSync(lock,'utf8'));
    throw Error('LOCK_HELD pid='+holder.pid+' plan='+holder.id+' path='+lock);
  }
  try {
    fs.writeFileSync(fd,JSON.stringify({pid:process.pid,id}));
    const {report,changes}=inspect(blocks);
    const scope=report.workspace.scope;
    if(scope?.ticketId!==ticket || scope.owner!==owner ||
       report.blockers.some(x=>x.startsWith('SCOPE')||x==='WRITE_PROTECTED')) throw Error('AUTH_REQUIRED');
    if(op==='apply') {
      if(!report.canApply || report.plan!==id) throw Error('STALE_OR_BLOCKED');
      fs.mkdirSync(dir,{mode:0o700});
      for(const c of changes){
        const original=fs.readFileSync(safePath(here.root,c.file));
        if(digest(original)!==c.before || !(c.mode&0o200)) throw Error('STALE_OR_READONLY');
        fs.writeFileSync(path.join(dir,c.before),original,{flag:'w',mode:0o600});
      }
      fs.writeFileSync(path.join(dir,'plan'),JSON.stringify(report),{flag:'wx',mode:0o600});
      if(inspect(blocks).report.plan!==id) throw Error('STALE_PLAN');
    }
    const saved=JSON.parse(fs.readFileSync(safePath(dir,'plan'),'utf8'));
    const {plan,...body}=saved;
    if(plan!==id || digest(JSON.stringify(body))!==id ||
       Object.keys(here).some(k=>here[k]!==saved.workspace[k]) ||
       JSON.stringify(scope)!==JSON.stringify(saved.workspace.scope)) throw Error('WRONG_WORKTREE');
    const undo=op==='recover';
    if(undo && fs.existsSync(path.join(dir,'recovered'))) throw Error('ALREADY_RECOVERED');
    const pending=[];
    for(const c of saved.changes){
      const file=safePath(here.root,c.file);
      const current=digest(fs.readFileSync(file));
      if(undo && current===c.before) continue;
      if(current!==(undo?c.after:c.before) || (fs.statSync(file).mode&0o777)!==c.mode) throw Error('USER_CHANGE '+c.file);
      const content=undo?fs.readFileSync(safePath(dir,c.before)):changes.find(x=>x.file===c.file).content;
      const expected=undo?c.before:c.after;
      if(digest(content)!==expected) throw Error('INVALID_BACKUP');
      pending.push({file,current,content,expected,mode:c.mode});
    }
    for(const [i,c] of pending.entries()){
      const temp=path.join(dir,op+'-'+i+'-'+process.pid);
      fs.writeFileSync(temp,c.content,{flag:'wx',mode:c.mode});
      if(process.platform!=='win32') fs.chmodSync(temp,c.mode);
      if(digest(fs.readFileSync(safePath(here.root,c.file)))!==c.current) throw Error('USER_CHANGE');
      fs.renameSync(temp,c.file);
      if(digest(fs.readFileSync(c.file))!==c.expected) throw Error('VERIFY_FAILED');
    }
    fs.writeFileSync(path.join(dir,undo?'recovered':'applied'),id,{flag:'wx'});
    return {op,id,updated:pending.length,state:'VERIFICATION_REQUIRED'};
  } finally {fs.closeSync(fd); fs.unlinkSync(lock);}
}

export function consumer(args,blocks) {
  const [op='inspect',id,ticket,owner,...extra]=args.filter(a=>a!=='--json');
  if(args.includes('--help') || args.includes('-h')){
    console.log('lab consumer inspect|plan|dispatch|probe-hooks <ticket> <owner>|workflow|review-inputs|verify [--json] | apply|recover <plan> <ticket> <owner> [--json]');
    return;
  }
  try{
    if(op==='dispatch' && id===undefined)return dispatch(git,safePath);
    if(op==='probe-hooks' && owner===undefined && !extra.length){
      console.log(JSON.stringify(probeHooks(git,safePath,identity,id,ticket)));
      return;
    }
    if(['workflow','review-inputs','verify'].includes(op)){
      if(id!==undefined) throw Error('INVALID_ARGUMENTS');
      identity();
      const report=consumerTrust(op,(...args)=>git('--no-replace-objects',...args),safePath);
      if(op==='verify'){
        const {enforcement,compatibility,blockers}=inspect(blocks).report;
        report.local={enforcement,compatibility,blockers};
        if(blockers.some(b=>['REQUIRED_GATE_MISSING','INCOMPATIBLE','POLICY_INVALID','RUNTIME_MISMATCH'].includes(b)))process.exitCode=1;
      }
      if(report.state==='BLOCKED') process.exitCode=1;
      console.log(report.workflow && !args.includes('--json')?report.workflow:JSON.stringify(report));
      return;
    }
    const query=['inspect','plan'].includes(op);
    if(extra.length || (query?id!==undefined:!['apply','recover'].includes(op))) throw Error('INVALID_ARGUMENTS');
    const result=query?inspect(blocks).report:transaction(op,id,ticket,owner,blocks);
    console.log(JSON.stringify(result,null,args.includes('--json')?0:2));
    if(query && result.blockers.some(x=>['RUNTIME_MISMATCH','POLICY_INVALID','REQUIRED_GATE_MISSING','INCOMPATIBLE'].includes(x))) process.exitCode=1;
  }catch(e){
    console.log(JSON.stringify({engine:'consumer',fallback:false,state:'BLOCKED',canApply:false,error:e.message}));
    process.exitCode=2;
  }
}
