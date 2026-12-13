// Online, read-only verification of one public CI observation. Never authorize local operations.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {pathToFileURL} from 'node:url';

const pilot={repository:'ChurzeXo/ReasonWeave',repositoryId:1461251153,ownerId:2622255,
  reviewerId:2622255,environmentId:30570218854,visibility:'public',branch:'main'};
const workflow='.github/workflows/attest-governance.yml';

const checks=['Worktree tests','Repository tests'];
const requireFact=(value,reason)=>{if(!value)throw Error(reason)};
export function githubQuery(args){
  return JSON.parse(execFileSync('gh',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:45000,
    env:{...process.env,GH_HOST:'github.com',GH_PROMPT_DISABLED:'1'}}));
}

export function verifyGovernance(sha,id,query=githubQuery,policy=pilot){
  const {repository:repo,repositoryId,ownerId,reviewerId,environmentId,visibility,branch:ref}=policy;
  const type='https://github.com/'+repo+'/attestations/governance/v1';
  requireFact(/^[a-f0-9]{40}$/.test(sha)&&/^[1-9]\d*$/.test(id),'EXPECTED_SHA_AND_RUN_REQUIRED');
  const api=suffix=>query(['api','--hostname','github.com','repos/'+repo+'/'+suffix]);
  const base='actions/runs/'+id;
  function live(){
    const branch=api('branches/'+ref);
    requireFact(branch.protected===true && branch.commit.sha===sha,'MAIN_CHANGED');
    const r=api(base);
    requireFact(r.repository.id===repositoryId && r.head_repository.id===repositoryId &&
      r.repository.owner.id===ownerId && r.repository.private===(visibility==='private'),'REPOSITORY');
    requireFact(String(r.id)===id && r.head_sha===sha && r.head_branch===ref &&
      r.path===workflow && r.event==='workflow_dispatch' && r.run_attempt===1 &&
      r.status==='completed' && r.conclusion==='success','RUN_MISMATCH');
  }
  live();
  const approvals=api(base+'/approvals');
  requireFact(approvals.some(a=>a.state==='approved' && a.user.id===reviewerId &&
    a.environments.some(e=>e.id===environmentId && e.name==='governance-signing')),'APPROVAL');
  const {jobs}=api(base+'/attempts/1/jobs');
  const selected=jobs.filter(j=>j.name==='checks');
  requireFact(selected.length===1,'AMBIGUOUS_JOB');
  const [job]=selected;
  requireFact(job.head_sha===sha && job.run_attempt===1 && job.runner_group_name==='GitHub Actions' &&
    job.status==='completed' && job.conclusion==='success' &&
    isDeepStrictEqual(job.steps.filter(s=>checks.includes(s.name)&&s.conclusion==='success').map(s=>s.name),checks),'CHECKS');
  const tree=api('git/commits/'+sha).tree.sha;
  requireFact(/^[a-f0-9]{40}$/.test(tree) && Number.isSafeInteger(job.id),'OBJECT');
  const report={attempt:1,checks,commit:sha,conclusion:'success',job:String(job.id),repositoryId:String(repositoryId),
    run:id,scope:'github-actions-only',tree};
  const bytes=JSON.stringify(report)+'\n';
  const digest=createHash('sha256').update(bytes).digest('hex');
  const temp=mkdtempSync(join(tmpdir(),'rw-verify-'));
  try {
    const file=join(temp,'governance.json');
    writeFileSync(file,bytes,{flag:'wx'});
    const verified=query(['attestation','verify',file,'--hostname','github.com','--repo',repo,
      '--predicate-type',type,'--signer-workflow',repo+'/'+workflow,'--signer-digest',sha,
      '--source-digest',sha,'--source-ref','refs/heads/'+ref,'--deny-self-hosted-runners',
      '--cert-oidc-issuer','https://token.actions.githubusercontent.com','--format','json']);
    requireFact(verified.some(({verificationResult:v,attestation:a})=>{
      const s=v?.statement;
      const material=a?.bundle?.verificationMaterial;
      const witness=visibility==='public'
        ? material?.tlogEntries?.some(t=>t.inclusionProof?.checkpoint?.envelope)
        : !material?.tlogEntries?.length && material?.timestampVerificationData?.rfc3161Timestamps?.some(t=>t.signedTimestamp);
      return s?.predicateType===type && isDeepStrictEqual(s.predicate,report) &&
        s.subject?.length===1 && s.subject[0].digest.sha256===digest &&
        v.verifiedTimestamps?.length>0 && witness;
    }),'ATTESTATION');
    live();
    return {ciReportVerified:true,report,digest,customizationReusable:false,localHookVerified:false,
      mergeAuthorized:false,releaseAuthorized:false};
  } finally {rmSync(temp,{recursive:true,force:true})}
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify(verifyGovernance(process.argv[2],process.argv[3])))}
  catch(e){
    console.error(JSON.stringify({ciReportVerified:false,reason:/^[A-Z_]+$/.test(e.message)?e.message:'VERIFICATION_FAILED'}));
    process.exitCode=1;
  }
}
