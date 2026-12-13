import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {verifyGovernance} from '../scripts/trust/verify-governance.mjs';

const sha='a'.repeat(40), id='12345';
function fixture(change){
  const repo={id:1461251153,owner:{id:2622255},private:false};
  const data={
    branch:{protected:true,commit:{sha}},
    run:{id:12345,repository:repo,head_repository:repo,head_sha:sha,head_branch:'main',
      path:'.github/workflows/attest-governance.yml',event:'workflow_dispatch',run_attempt:1,status:'completed',conclusion:'success'},
    approvals:[{state:'approved',user:{id:2622255},environments:[{id:30570218854,name:'governance-signing'}]}],
    job:{name:'checks',id:900,head_sha:sha,run_attempt:1,runner_group_name:'GitHub Actions',status:'completed',conclusion:'success',
      steps:['Worktree tests','Repository tests'].map(name=>({name,conclusion:'success'}))},
    tree:{tree:{sha:'b'.repeat(40)}},
  };
  change?.(data);
  let file;
  try{
    return verifyGovernance(sha,id,args=>{
      const url=args.at(-1);
      if(args[0]==='api'){
        if(url.endsWith('/branches/main'))return data.branch;
        if(url.endsWith('/approvals'))return data.approvals;
        if(url.endsWith('/jobs'))return {jobs:[data.job]};
        if(url.endsWith('/'+sha))return data.tree;
        if(url.endsWith('/runs/'+id))return data.run;
        throw Error('unexpected URL');
      }
      assert.deepEqual(args.slice(0,2),['attestation','verify']);
      assert.ok(args.includes('--deny-self-hosted-runners'));
      for(const flag of ['--source-digest','--signer-digest'])assert.equal(args[args.indexOf(flag)+1],sha);
      file=args[2];
      const bytes=readFileSync(file);
      const statement={subject:[{digest:{sha256:createHash('sha256').update(bytes).digest('hex')}}],
        predicateType:args[args.indexOf('--predicate-type')+1],predicate:JSON.parse(bytes)};
      if(data.offline)throw Error('OFFLINE');
      if(data.tamper)statement.predicate.job='901';
      if(data.race)data.branch.commit.sha='c'.repeat(40);
      return [{verificationResult:{statement,verifiedTimestamps:[{}]},attestation:{bundle:{verificationMaterial:{
        tlogEntries:data.noLog?[]:[{inclusionProof:{checkpoint:{envelope:'fixture'}}}]}}}}];
    });
  }finally{if(file)assert.equal(existsSync(file),false)}
}
test('trusted gh output fixture only verifies CI and grants no other permissions',()=>{
  const result=fixture();
  assert.equal(result.ciReportVerified,true);
  for(const flag of ['mergeAuthorized','releaseAuthorized','localHookVerified','customizationReusable'])
    assert.equal(result[flag],false);
});
for(const [name,mutate,reason] of [
  ['unprotected',d=>d.branch.protected=false,'MAIN_CHANGED'],
  ['head moves during verification',d=>d.race=true,'MAIN_CHANGED'],
  ['wrong repository',d=>d.run.repository.id=1,'REPOSITORY'],
  ['private',d=>d.run.repository.private=true,'REPOSITORY'],
  ['different workflow',d=>d.run.path='other','RUN_MISMATCH'],
  ['retry',d=>d.run.run_attempt=2,'RUN_MISMATCH'],
  ['wrong commit',d=>d.run.head_sha='fake','RUN_MISMATCH'],
  ['approval absent',d=>d.approvals=[],'APPROVAL'],
  ['wrong reviewer',d=>d.approvals[0].user.id=1,'APPROVAL'],
  ['recreated environment',d=>d.approvals[0].environments[0].id=1,'APPROVAL'],
  ['skipped check',d=>d.job.steps[1].conclusion='skipped','CHECKS'],
  ['self hosted',d=>d.job.runner_group_name='other','CHECKS'],
  ['report changed',d=>d.tamper=true,'ATTESTATION'],
  ['no log',d=>d.noLog=true,'ATTESTATION'],
  ['network failure',d=>d.offline=true,'OFFLINE'],
])test(name,()=>assert.throws(()=>fixture(mutate),{message:reason}));
