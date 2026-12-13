import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

// Resolve in the invoking worktree, including git's default common hooks directory.
export function gateFacts(root,gates,git) {
  const dir=path.resolve(root,git('rev-parse','--git-path','hooks'));
  const overridden=process.env.PRECOMMIT_D!==undefined;
  const items=['pre-commit',...gates.map(g=>'pre-commit.d/'+g)].map(file=>{
    const full=path.join(dir,file);
    const fact={file,state:'PRESENT',execution:'NOT_VERIFIED'};
    try {
      const stat=fs.lstatSync(full);
      fact.mode=stat.mode&0o777;
      if(!stat.isFile()) fact.state='INVALID_TYPE';
      else if(!stat.size) fact.state='EMPTY';
      else if(process.platform!=='win32' && !(stat.mode&0o444)) fact.state='UNREADABLE';
      else {
        const data=fs.readFileSync(full);
        fact.sha256=createHash('sha256').update(data).digest('hex');
        if(!data.toString().trim()) fact.state='EMPTY';
        else if(file==='pre-commit' && process.platform!=='win32') {
          try {fs.accessSync(full,fs.constants.X_OK);}
          catch {fact.state='NOT_EXECUTABLE';}
        }
      }
    } catch(e) {
      fact.state=e.code==='ENOENT'?'MISSING':e.code==='ENOTDIR'?'INVALID_TYPE':'UNREADABLE';
    }
    return fact;
  });
  const blockers=overridden?['HOOK_OVERRIDE']:[];
  if(!gates.length) blockers.push('REQUIRED_GATES_EMPTY');
  for(const item of items) if(item.state!=='PRESENT') blockers.push('HOOK_MISSING:'+item.file);
  return {dir,overridden,items,blockers,execution:'NOT_VERIFIED'};
}
