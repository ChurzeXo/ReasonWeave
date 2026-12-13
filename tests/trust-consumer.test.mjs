import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {consumerTrust} from '../scripts/trust/consumer.mjs';
import {safePath} from '../bin/consumer.mjs';

const hash=s=>createHash('sha256').update(s).digest('hex');
test('external host pin, public/private witnesses and independent source review',()=>{
  const tmp=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'consumer-trust-')));
  const original={...process.env};
  try{
    const root=path.join(tmp,'project');
    fs.mkdirSync(root);
    const env={HOME:tmp,PATH:process.env.PATH,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:path.join(tmp,'none')};
    const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',env,stdio:'pipe'}).trimEnd();
    git('init','-q','-b','stable');
    git('remote','add','origin','https://github.com/example/client.git');
    fs.writeFileSync(path.join(root,'custom.js'),'// original');
    fs.writeFileSync(path.join(root,'nested.js'),'// dependency');
    git('add','.');
    git('-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','fixture');
    const sha=git('rev-parse','HEAD'),tree=git('rev-parse','HEAD^{tree}');
    const repo={id:101,owner:{id:102},private:false};
    const p={version:1,root,repository:'example/client',repositoryId:101,ownerId:102,
      reviewerId:103,environmentId:104,visibility:'public',branch:'stable',sha,run:'105',expires:Date.now()+60000};
    const config=path.join(tmp,'policy.json');
    function pin(){
      process.env.RW_TRUST_POLICY=config;
      fs.writeFileSync(config,JSON.stringify(p));
      process.env.RW_TRUST_SHA256=hash(fs.readFileSync(config));
    }
    const revision='e'.repeat(40);
    let live=revision,envelope,privateWitness=false;
    function query(args){
      const endpoint=args.at(-1);
      if(args[0]==='api'){
        if(endpoint==='repos/example/audit')return {id:107,private:true};
        if(endpoint.endsWith('/branches/main'))return {protected:true,commit:{sha:live}};
        if(endpoint.endsWith('/branches/stable'))return {protected:true,commit:{sha}};
        if(endpoint.includes('/contents/reviews/101.json?ref='+revision))return {type:'file',encoding:'base64',content:Buffer.from(JSON.stringify(envelope)).toString('base64')};
        if(endpoint.endsWith('/runs/105'))return {id:105,repository:repo,head_repository:repo,head_sha:sha,head_branch:'stable',
          path:'.github/workflows/attest-governance.yml',event:'workflow_dispatch',run_attempt:1,status:'completed',conclusion:'success'};
        if(endpoint.endsWith('/approvals'))return [{state:'approved',user:{id:103},environments:[{id:104,name:'governance-signing'}]}];
        if(endpoint.endsWith('/jobs'))return {jobs:[{name:'checks',head_sha:sha,run_attempt:1,id:106,runner_group_name:'GitHub Actions',
          status:'completed',conclusion:'success',steps:['Worktree tests','Repository tests'].map(name=>({name,conclusion:'success'}))}]};
        if(endpoint.endsWith('/git/commits/'+sha))return {tree:{sha:tree}};
        throw Error('UNEXPECTED_REQUEST');
      }
      assert.equal(args[args.indexOf('--repo')+1],'example/client');
      assert.equal(args[args.indexOf('--source-ref')+1],'refs/heads/stable');
      const bytes=fs.readFileSync(args[2]);
      const verificationMaterial=privateWitness?
        {timestampVerificationData:{rfc3161Timestamps:[{signedTimestamp:'fixture'}]}}:
        {tlogEntries:[{inclusionProof:{checkpoint:{envelope:'fixture'}}}]};
      return [{attestation:{bundle:{verificationMaterial}},verificationResult:{verifiedTimestamps:[{}],
        statement:{subject:[{digest:{sha256:hash(bytes)}}],predicateType:'https://github.com/example/client/attestations/governance/v1',predicate:JSON.parse(bytes)}}}];
    }
    const run=(op='verify')=>consumerTrust(op,git,safePath,query);
    delete process.env.RW_TRUST_POLICY;
    assert.equal(run().reason,'POLICY_REQUIRED');
    pin();
    assert.equal(run().ciReportVerified,true);
    fs.appendFileSync(config,' ');
    assert.equal(run().reason,'POLICY_PIN');
    p.visibility='private';pin();
    const workflow=run('workflow').workflow;
    assert.match(workflow,/visibility == "private"/);
    assert.doesNotMatch(workflow,/ChurzeXo|@@|1461251153/);
    assert.equal(run().reason,'REPOSITORY');
    repo.private=true;
    assert.equal(run().reason,'ATTESTATION');
    privateWitness=true;
    assert.equal(run().ciReportVerified,true);
    p.visibility='public';repo.private=false;pin();
    assert.equal(run().reason,'ATTESTATION');
    privateWitness=false;
    const pair=generateKeyPairSync('ed25519');
    p.review={authority:'example/audit',authorityId:107,sequence:1,files:['custom.js'],dependencies:['nested.js'],
      publicKey:pair.publicKey.export({type:'spki',format:'pem'})};
    pin();
    const {subject}=run('review-inputs');
    assert.equal(subject.manifest[0].sha256,hash('// original'));
    p.review.revision=revision;pin();
    function issue(revoked){
      const payload=JSON.stringify({subject,decision:'approved',revoked});
      envelope={payload,signature:sign(null,Buffer.from(payload),pair.privateKey).toString('base64')};
    }
    issue(false);
    const approved=run();
    assert.equal(approved.sourceReview.state,'REUSABLE');
    for(const k of ['customizationReusable','mergeAuthorized','releaseAuthorized','localHookVerified'])assert.equal(approved[k],false);
    fs.appendFileSync(path.join(root,'nested.js'),' changed');
    assert.equal(run('review-inputs').reason,'REVIEW_FILE_CHANGED');
    fs.writeFileSync(path.join(root,'nested.js'),'// dependency');
    if(process.platform!=='win32'){
      fs.chmodSync(config,0o666);
      assert.equal(run().reason,'POLICY_PERMISSIONS');
      fs.chmodSync(config,0o600);
    }
    live='a'.repeat(40);
    assert.equal(run().reason,'REVIEW_REVOKED');
    live=revision;
    envelope.payload+=' ';
    assert.equal(run().reason,'REVIEW_SIGNATURE');
    issue(true);
    assert.equal(run().reason,'REVIEW_REVOKED');
    issue(false);
    fs.appendFileSync(path.join(root,'custom.js'),' changed');
    assert.equal(run().reason,'REVIEW_FILE_CHANGED');
    p.expires=1;pin();
    assert.equal(run().reason,'POLICY_EXPIRED');
    p.expires=Date.now()+60000;p.repository='other/client';pin();
    assert.equal(run().reason,'ORIGIN_MISMATCH');
  } finally {
    for(const key of ['RW_TRUST_POLICY','RW_TRUST_SHA256']){
      if(original[key]===undefined)delete process.env[key];else process.env[key]=original[key];
    }
    fs.rmSync(tmp,{recursive:true,force:true});
  }
});
