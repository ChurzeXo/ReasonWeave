// A host pin selects a single protected project. Never derive authority from checkout contents.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,createPublicKey,verify} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {githubQuery,verifyGovernance} from './verify-governance.mjs';
import {fileURLToPath} from 'node:url';
import {readToolkitVersion} from '../../bin/version.mjs';

const hash=data=>createHash('sha256').update(data).digest('hex');
const requireFact=(value,code)=>{if(!value) throw Error(code)};
const repoName=s=>typeof s==='string' && /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(s);
const positive=n=>Number.isSafeInteger(n)&&n>0;
const commit=s=>typeof s==='string' && /^[a-f0-9]{40}$/.test(s);
const version=readToolkitVersion();
function runtimeIdentity(){
  const files=['consumer.mjs','verify-governance.mjs','../../bin/consumer.mjs','../../bin/git-status.mjs','../../bin/version-facts.mjs','../../bin/hook-probe.mjs','../../units/worktree/gate-facts.mjs','../../units/worktree/delivery.mjs'];
  return hash(JSON.stringify(files.map(f=>{
    const file=fileURLToPath(new URL(f,import.meta.url));
    return [file,hash(fs.readFileSync(file))];
  })));
}

function hostPolicy(root){
  const file=process.env.RW_TRUST_POLICY;
  requireFact(file && path.isAbsolute(file),'POLICY_REQUIRED');
  const real=fs.realpathSync(file);
  const rel=path.relative(root,real);
  requireFact((rel.startsWith('..'+path.sep)||path.isAbsolute(rel)) && fs.statSync(real).isFile(),'EXTERNAL_POLICY_REQUIRED');
  const stat=fs.statSync(real);
  requireFact(stat.nlink===1 && (process.platform==='win32'||!(stat.mode&0o022)),'POLICY_PERMISSIONS');
  const bytes=fs.readFileSync(real);
  requireFact(hash(bytes)===process.env.RW_TRUST_SHA256,'POLICY_PIN');
  const p=JSON.parse(bytes);
  requireFact(p?.version===1 && repoName(p.repository) && ['public','private'].includes(p.visibility) &&
    typeof p.branch==='string' && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(p.branch) &&
    [p.repositoryId,p.ownerId,p.environmentId,p.reviewerId].every(positive) &&
    fs.realpathSync(p.root)===root && path.isAbsolute(p.root),'POLICY_INVALID');
  return p;
}

function bind(p,git,root){
  requireFact(commit(p.sha) && typeof p.run==='string' && /^[1-9]\d*$/.test(p.run),'REVISION_REQUIRED');
  requireFact(Number.isSafeInteger(p.expires) && p.expires>Date.now(),'POLICY_EXPIRED');
  requireFact(git('rev-parse','HEAD')===p.sha && git('branch','--show-current')===p.branch &&
    fs.realpathSync(git('rev-parse','--show-toplevel'))===root,'CHECKOUT_MISMATCH');
  const url=git('remote','get-url','--all','origin');
  requireFact(['https://github.com/'+p.repository,'git@github.com:'+p.repository].includes(url.replace(/\.git$/,'')),'ORIGIN_MISMATCH');
}

function render(p){
  let source=fs.readFileSync(new URL('./attest-governance.yml.in',import.meta.url),'utf8');
  const fields={REPOSITORY:p.repository,REPOSITORY_ID:p.repositoryId,OWNER_ID:p.ownerId,
    REVIEWER_ID:p.reviewerId,ENVIRONMENT_ID:p.environmentId,BRANCH:p.branch,VISIBILITY:p.visibility};
  for(const [key,value] of Object.entries(fields))source=source.replaceAll('@@'+key+'@@',String(value));
  requireFact(!source.includes('@@'),'TEMPLATE_INVALID');
  return source;
}

// This covers only explicitly named source files, never execution or an implicit dependency closure.
function sourceReview(p,root,git,safePath){
  const r=p.review;
  requireFact(typeof r?.publicKey==='string' && r.publicKey.startsWith('-----BEGIN PUBLIC KEY-----') && repoName(r?.authority) && r.authority.toLowerCase()!==p.repository.toLowerCase() &&
    positive(r.authorityId) && r.authorityId!==p.repositoryId &&
    positive(r.sequence) && Array.isArray(r.files) && r.files.length>0 &&
    new Set(r.files).size===r.files.length,'REVIEW_POLICY');
  const dependencies=r.dependencies??[];
  requireFact(Array.isArray(dependencies) && new Set([...r.files,...dependencies]).size===r.files.length+dependencies.length,'REVIEW_DEPENDENCIES');
  const manifest=[...r.files,...dependencies].map(file=>{
    requireFact(typeof file==='string' && file.split('/').every(s=>/^[A-Za-z0-9_.-]+$/.test(s) &&
      !['.','..','.git'].includes(s.toLowerCase())),'REVIEW_PATH');
    const absolute=safePath(root,file);
    const stat=fs.lstatSync(absolute);
    requireFact(stat.isFile() && stat.nlink===1,'REVIEW_FILE');
    const bytes=fs.readFileSync(absolute);
    const entry=git('ls-tree',p.sha,'--',file);
    requireFact(/^100(644|755) blob /.test(entry) && entry.endsWith('\t'+file) &&
      entry.split(' ')[2].split('\t')[0]===createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),
      'REVIEW_FILE_CHANGED');
    return {file,mode:stat.mode&0o777,sha256:hash(bytes)};
  });
  return {scope:'source-review-only/v1',repository:p.repository,repositoryId:p.repositoryId,
    authorityId:r.authorityId,sequence:r.sequence,commit:p.sha,run:p.run,expires:p.expires,
    version,tree:git('rev-parse','HEAD^{tree}'),platform:process.platform,arch:process.arch,
    path:hash(process.env.PATH||''),root:hash(root),node:hash(process.execPath+'@'+process.version),tool:runtimeIdentity(),
    policy:hash(JSON.stringify({...p,review:{...r,revision:null}})),manifest};
}

function verifyReview(p,expected,query){
  const r=p.review;
  requireFact(commit(r.revision),'REVIEW_REVISION');
  const api=suffix=>query(['api','--hostname','github.com','repos/'+r.authority+suffix]);
  const owner=api('');
  requireFact(owner.id===r.authorityId && (p.visibility==='public'||owner.private===true),'REVIEW_AUTHORITY');
  const current=()=>{
    const b=api('/branches/main');
    requireFact(b.protected===true && b.commit.sha===r.revision,'REVIEW_REVOKED');
  };
  current();
  const file=api('/contents/reviews/'+p.repositoryId+'.json?ref='+r.revision);
  requireFact(file.type==='file' && file.encoding==='base64','REVIEW_FORMAT');
  const envelope=JSON.parse(Buffer.from(file.content,'base64'));
  const key=createPublicKey(r.publicKey);
  requireFact(key.asymmetricKeyType==='ed25519' && typeof envelope.payload==='string' &&
    verify(null,Buffer.from(envelope.payload),key,Buffer.from(envelope.signature,'base64')),'REVIEW_SIGNATURE');
  const record=JSON.parse(envelope.payload);
  requireFact(record.revoked!==true,'REVIEW_REVOKED');
  requireFact(record.revoked===false && record.decision==='approved' &&
    isDeepStrictEqual(record.subject,expected),'REVIEW_MISMATCH');
  current();
}

export function consumerTrust(op,git,safePath,query=githubQuery){
  const out={engine:'consumer-trust',version,fallback:false,ciReportVerified:false,
    customizationReusable:false,localHookVerified:false,mergeAuthorized:false,releaseAuthorized:false};
  try{
    const root=fs.realpathSync(git('rev-parse','--show-toplevel'));
    const p=hostPolicy(root);
    requireFact(git('rev-parse','--show-prefix')==='', 'ROOT_REQUIRED');
    if(op==='workflow')return {...out,state:'TEMPLATE',workflow:render(p)};
    bind(p,git,root);
    if(op==='review-inputs')return {...out,state:'UNVERIFIED',subject:sourceReview(p,root,git,safePath)};
    requireFact(op==='verify','INVALID_ARGUMENTS');
    const result=verifyGovernance(p.sha,p.run,query,p);
    requireFact(result.report.tree===git('rev-parse','HEAD^{tree}'),'TREE_MISMATCH');
    const subject=p.review ? sourceReview(p,root,git,safePath) : null;
    if(subject){
      verifyReview(p,subject,query);
      requireFact(isDeepStrictEqual(sourceReview(p,root,git,safePath),subject),'INPUT_CHANGED');
    }
    requireFact(isDeepStrictEqual(p,hostPolicy(root)),'POLICY_CHANGED');
    bind(p,git,root);
    return {...out,...result,state:'CI_VERIFIED',customizationReusable:false,
      sourceReview:subject?{state:'REUSABLE',files:p.review.files,scope:subject.scope}:{state:'NOT_REQUESTED'}};
  }catch(e){
    return {...out,state:'BLOCKED',reason:/^[A-Z_]+$/.test(e.message)?e.message:'VERIFICATION_FAILED'};
  }
}
