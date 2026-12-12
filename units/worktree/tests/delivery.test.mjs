import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, policy } from '../delivery.mjs';

const cfg = {version:1,repository:'acme/app',base:'main',checks:['test'],gates:[],maxActive:3};
const head = 'a'.repeat(40);
const pr = {number:1,base:{ref:'main'},head:{repo:{full_name:'acme/app'},ref:'ticket/a',sha:head},state:'open'};
const ok = {name:'test',head_sha:head,status:'completed',conclusion:'success',app:{slug:'github-actions'}};
const state = (prs, runs=[ok]) => evaluate(cfg,'ticket/a',head,prs,runs).state;

test('F05 strict policy', () => {
  assert.deepEqual(policy(cfg),cfg);
  for (const change of [{version:2},{merge:true},{checks:[]},{maxActive:0},{gates:['../skip']},{repository:'x'}])
    assert.throws(()=>policy({...cfg,...change}), /POLICY/);
});
test('B05 B08 B10 B11 C01-C06 exact PR and checks', () => {
  assert.equal(state([]),'NO_PR');
  assert.equal(state([pr]),'CI_PASSED');
  assert.equal(state([pr,pr]),'AMBIGUOUS');
  assert.equal(state([{...pr,state:'closed'}]),'CLOSED');
  assert.equal(state([{...pr,head:{...pr.head,sha:'old'}}]),'HEAD_CHANGED');
  assert.equal(state([pr],[]),'CI_MISSING');
  assert.equal(state([pr],[{...ok,head_sha:'old'}]),'CI_MISSING');
  assert.equal(state([pr],[{...ok,status:'queued'}]),'CI_PENDING');
  for (const conclusion of ['cancelled','skipped','failure','neutral'])
    assert.equal(state([pr],[{...ok,conclusion}]),'CI_FAILED');
});
