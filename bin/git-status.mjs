import {execFileSync} from 'node:child_process';

// Bound memory, never return a partial list on timeout, overflow or Git failure.
// Scope uses NUL records and both sides of renames. Keep CLI display porcelain.
export function statusEntries(cwd,{scope=false}={}) {
  const separator=scope?'\0':'\n';
  const args=['-c','core.fsmonitor=false','--no-optional-locks','status',
    '--porcelain=v1','-uall',...(scope?['-z','--no-renames']:['--ignore-submodules=all'])];
  let raw;
  try {
    raw=execFileSync('git',args,{cwd,encoding:'utf8',stdio:'pipe',timeout:10000,
      env:{...process.env,GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'},
      maxBuffer:32*1024*1024});
  } catch(error) {
    throw Error(error.code==='ENOBUFS'?'GIT_STATUS_TOO_LARGE':'GIT_STATUS_FAILED',{cause:error});
  }
  if(!raw) return [];
  if(!raw.endsWith(separator)) throw Error('GIT_STATUS_INCOMPLETE');
  const entries=raw.slice(0,-1).split(separator);
  if(entries.some(line=>line.length<4 || line[2]!==' ')) throw Error('GIT_STATUS_INVALID');
  return entries;
}
