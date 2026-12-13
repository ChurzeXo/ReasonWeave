import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, policy } from '../delivery.mjs';

const cfg = {version:1,repository:'acme/app',base:'main',checks:['test'],gates:[],maxActive:3};
const head = 'a'.repeat(40);
const pr = {number:1,base:{ref:'main'},head:{repo:{full_name:'acme/app'},ref:'ticket/a',sha:head},state:'open'};
const ok = {completed_at:new Date().toISOString(),name:'test',head_sha:head,status:'completed',conclusion:'success',app:{slug:'github-actions'}};
const state = (prs, runs=[ok]) => evaluate(cfg,'ticket/a',head,prs,runs).state;

test('F05 strict policy', () => {
  assert.deepEqual(policy(cfg),cfg);
  for (const change of [{version:2},{merge:true},{checks:[]},{maxActive:0},{gates:['../skip']},{repository:'x'}])
    assert.throws(()=>policy({...cfg,...change}), /POLICY/);
});
test('B05 B08 B10 B11 C01-C06 exact PR and checks', () => {
  assert.equal(state([]),'NO_PR');
  assert.equal(state([pr]),'CI_PASSED');
  for(const completed_at of [undefined,'2000-01-01T00:00:00Z','invalid','2999-01-01T00:00:00Z']) assert.equal(state([pr],[{...ok,completed_at}]),'CI_STALE');
  assert.equal(state([pr,pr]),'AMBIGUOUS');
  assert.equal(state([{...pr,state:'closed'}]),'CLOSED');
  assert.equal(state([{...pr,head:{...pr.head,sha:'old'}}]),'HEAD_CHANGED');
  assert.equal(state([pr],[]),'CI_MISSING');
  assert.equal(state([pr],[{...ok,head_sha:'old'}]),'CI_MISSING');
  assert.equal(state([pr],[{...ok,status:'queued'}]),'CI_PENDING');
  for (const conclusion of ['cancelled','skipped','failure','neutral'])
    assert.equal(state([pr],[{...ok,conclusion}]),'CI_FAILED');
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {gateFacts} from '../gate-facts.mjs';

test('gate facts distinguish absence, mode, file type and effective hook directory',()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'rw-facts-'));
  try {
    const dir=path.join(tmp,'custom','pre-commit.d');
    const root=path.join(tmp,'custom','pre-commit');
    const target=path.join(dir,'two');
    const states=()=>gateFacts(tmp,['one','two'],()=> 'custom').items.map(x=>x.state);
    assert.deepEqual(states(),['MISSING','MISSING','MISSING']);
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(root,'#!/bin/sh\n',{mode:0o755});
    assert.deepEqual(states(),['PRESENT','MISSING','MISSING']);
    fs.writeFileSync(path.join(dir,'one'),'exit 0',{mode:0o644});
    fs.mkdirSync(target);
    assert.deepEqual(states(),['PRESENT','PRESENT','INVALID_TYPE']);
    fs.rmdirSync(target);
    if(process.platform!=='win32') {
      fs.symlinkSync('absent',target);
      assert.equal(states()[2],'INVALID_TYPE');
      fs.unlinkSync(target);
      fs.chmodSync(root,0o644);
      fs.writeFileSync(target,'exit 0',{mode:0});
      assert.deepEqual(states(),['NOT_EXECUTABLE','PRESENT','UNREADABLE']);
    }
  } finally {fs.rmSync(tmp,{recursive:true,force:true});}
});
