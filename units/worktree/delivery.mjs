import {gateFacts} from './gate-facts.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {inspectRuntime} from '../../bin/runtime.mjs';

export function policy(p) {
  const list = xs => Array.isArray(xs) && new Set(xs).size === xs.length &&
    xs.every(x => typeof x === 'string' && /^[a-zA-Z0-9_][a-zA-Z0-9_. -]*$/.test(x));
  if (p?.version !== 1 || Object.keys(p).length !== 6 ||
      typeof p.repository !== 'string' || !/^[\w-]+\/[\w-][\w.-]*$/.test(p.repository) ||
      typeof p.base !== 'string' || !/^[\w-][\w./-]*$/.test(p.base) || p.base.includes('..') ||
      !list(p.checks) || !p.checks.length || !list(p.gates) ||
      !Number.isSafeInteger(p.maxActive) || p.maxActive < 1) throw Error('INVALID_POLICY');
  return p;
}

export function evaluate(p, branch, sha, prs, runs, checkedSha = sha) {
  if (!prs.length) return {state:'NO_PR'};
  if (prs.length !== 1) return {state:'AMBIGUOUS'};
  const pr = prs[0];
  if (pr.head.repo?.full_name !== p.repository || pr.head.ref !== branch ||
      pr.base.ref !== p.base) return {state:'TARGET_MISMATCH'};
  if (pr.head.sha !== sha) return {state:'HEAD_CHANGED'};
  if (pr.state !== 'open' && !pr.merged_at) return {state:'CLOSED'};
  const checks = p.checks.map(name => {
    const matches = runs.filter(r => r.name === name && r.head_sha === checkedSha && r.app?.slug === 'github-actions');
    const [r] = matches;
    const age=Date.now()-Date.parse(r?.completed_at);
    const result = !matches.length ? 'MISSING' : matches.length > 1 ? 'AMBIGUOUS' :
      r.status !== 'completed' ? 'PENDING' : r.conclusion !== 'success' ? 'FAILED' :
      age>=0 && age<=86400000 ? 'PASSED' : 'STALE';
    return {name,result,url:r?.html_url};
  });
  const failure = ['FAILED','AMBIGUOUS','MISSING','PENDING','STALE'].find(x => checks.some(c => c.result === x));
  return {number:pr.number,checks,state:'CI_' + (failure || 'PASSED')};
}

// Only observes. No PR response, check or local flag grants merge or cleanup authority.
export function inspectDelivery({root, scope, entries, matches, version}) {
  const out = {engine:'baton-worktree-delivery',version,fallback:false,ok:false,
    ciPassed:false,deliveryReady:false,mergeAuthorized:false,retireAuthorized:false,audit:'UNVERIFIED',blockers:[]};
  const run = (exe,...args) => execFileSync(exe,args,{cwd:root,timeout:20000,
    stdio:['ignore','pipe','pipe'],encoding:'utf8'}).trim();
  const git = (...args) => run('git','--no-optional-locks','-c','core.fsmonitor=false',...args);
  const block = code => out.blockers.push(code);
  let stage = 'POLICY';
  try {
    if(Object.keys(process.env).some(k=>/^GIT_(DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|OBJECT_DIRECTORY)$/.test(k))) throw Error('GIT_OVERRIDE');
    const p = policy(JSON.parse(fs.readFileSync(path.join(root,'.reasonweave/delivery.json'),'utf8')));
    out.policy = p;
    stage = 'HOOKS';
    out.requiredGates=gateFacts(root,p.gates,git);
    out.requiredGates.blockers.forEach(block);
    out.hookExecution='UNVERIFIED';
    stage = 'GIT';
    const branch = git('branch','--show-current');
    const sha = git('rev-parse','HEAD');
    const entry = entries.find(e => e.path === root);
    out.branch = branch;
    out.sha = sha;
    // Committed objects only. Never run write-tree or infer execution from a clean checkout.
    const [tree,...parents]=git('show','-s','--format=%T %P',sha).split(' ');
    out.hookEvidence={commit:sha,tree,parents,worktree:root,repository:p.repository,
      ticket:scope?.ticketId,owner:scope?.owner,valid:false,execution:'NOT_VERIFIED'};
    out.releaseAuthorized=false;
    out.root = root;
    out.scope = scope;
    if (!entry || entry.locked || entry.fullHead !== sha || entry === entries[0]) block('WORKSPACE');
    if (!branch || [p.base,'main','master'].includes(branch)) block('PROTECTED');
    if (!scope?.owner || !scope.include?.length || scope.branch !== branch ||
        scope.path !== root || !scope.ticketId) block('SCOPE');
    if (scope?.paused) block('LEASE_PAUSED');
    if (!(scope?.ttlHours > 0 && Date.parse(scope.updatedAt)+scope.ttlHours*3600000 > Date.now())) block('LEASE');
    if (entries.length-1 > p.maxActive) block('QUOTA');
    if (/^filter\..*\.(clean|process)=/im.test(git('config','--list'))) block('FILTER_REVIEW_REQUIRED');
    else if (git('status','--ignore-submodules=all','--porcelain','--untracked-files=all')) block('DIRTY');
    const urls = ['https://github.com/'+p.repository,'git@github.com:'+p.repository];
    for (const args of [[],['--push']]) {
      if (!urls.includes(git('remote','get-url',...args,'--all','origin').replace(/\.git$/,''))) block('REMOTE');
    }
    stage = 'RUNTIME';
    const rt = inspectRuntime(root);
    out.runtime = {root:rt.expected.root,node:process.execPath,ok:rt.ok,
      errors:rt.commands.filter(c=>c.severity==='error').map(c=>c.name)};
    if (!rt.ok) block('RUNTIME');
    if (out.blockers.includes('REMOTE') || !branch) return {...out,state:'BLOCKED'};
    stage = 'GITHUB';
    const api = suffix => JSON.parse(run('gh','api','--hostname','github.com','repos/'+p.repository+'/'+suffix));
    const base = api('commits/'+encodeURIComponent(p.base)).sha;
    if (!/^[a-f0-9]{40}$/.test(base)) throw Error('BASE');
    out.base = base;
    stage = 'BASE_FETCH_REQUIRED';
    out.fork = git('merge-base',base,sha);
    const files = git('diff','--no-renames','--name-only','-z',out.fork,sha).split('\0').filter(Boolean);
    if (files.some(f=> !matches(f,scope?.include||[]) || matches(f,scope?.exclude||[]))) block('SCOPE_DRIFT');
    stage = 'GITHUB';
    const prs = api('pulls?state=all&per_page=100&head='+encodeURIComponent(p.repository.split('/')[0]+':'+branch));
    const pr = prs.length === 1 ? prs[0] : null;
    let target = sha;
    if (pr?.merged_at && pr.head.sha === sha && pr.head.ref === branch &&
        pr.head.repo?.full_name === p.repository && pr.base.ref === p.base) {
      out.merged = true;
      const result = pr.merge_commit_sha;
      if (!/^[a-f0-9]{40}$/.test(result) || !['ahead','identical'].includes(api('compare/'+result+'...'+base).status))
        block('MERGE_UNCONFIRMED');
      else out.integrated = result;
      target = base;
    }
    out.checkedSha = target;
    const data = pr ? api('commits/'+target+'/check-runs?per_page=100') : {total_count:0,check_runs:[]};
    if (data.total_count !== data.check_runs.length) block('INCOMPLETE_CHECKS');
    const verdict = evaluate(p,branch,sha,prs,data.check_runs,target);
    out.state = verdict.state;
    out.number = verdict.number;
    out.checks = verdict.checks;
    if (pr) {
      const fresh = api('pulls/'+pr.number);
      if (fresh.head.sha !== sha || fresh.base.ref !== p.base || fresh.state !== pr.state ||
          fresh.merged_at !== pr.merged_at || git('rev-parse','HEAD') !== sha ||
          git('branch','--show-current') !== branch ||
          api('commits/'+encodeURIComponent(p.base)).sha !== base) block('HEAD_CHANGED');
    }
    out.ciPassed = out.state === 'CI_PASSED' && !out.blockers.includes('HEAD_CHANGED') &&
      !out.blockers.includes('INCOMPLETE_CHECKS');
    if (out.hookExecution === 'UNVERIFIED') block('HOOK_EXECUTION_UNVERIFIED');
    out.ok = out.ciPassed && !out.blockers.length;
  } catch (e) {
    block(stage);
    out.state = 'BLOCKED';
    out.error = e.code || e.status || stage;
  }
  return out;
}
