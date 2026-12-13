// Recognize only direct operands. Never execute expressions or treat prose as a pin.
export function versionFacts(file,text) {
  const facts=[];
  const js=/\.[cm]?js$/.test(file);
  let block='',runIndent=-1,quote='';
  const yaml=/\.ya?ml$/.test(file);
  for(const [i,raw] of text.split(/\r?\n/).entries()){
    let line=raw.trim();
    if(block){
      if(js ? line.includes(block) : line===block)block='';
      continue;
    }
    if(!line || (!quote && /^(#|\/\/)/.test(line))) continue;
    if(js){
      if(line.includes('/*')){
        if(!line.split('/*').at(-1).includes('*/'))block='*/';
        continue;
      }
      if(line.includes(String.fromCharCode(96))){
        if(line.split(String.fromCharCode(96)).length%2===0)block=String.fromCharCode(96);
        continue;
      }
    }else{
      if(yaml){
        const indent=raw.length-raw.trimStart().length;
        if(indent<=runIndent)runIndent=-1;
        if(/^(?:-\s*)?run:\s*[|>]/.test(line)){runIndent=indent;continue;}
        if(runIndent<0 && !/^(?:-\s*)?run:|^(?:RW_VERSION|REASONWEAVE_VERSION):/.test(line))continue;
      }
      const here=line.match(/<<-?\s*['"]?([a-zA-Z_]\w*)/);
      if(!quote && here){block=here[1];continue;}
      const continued=Boolean(quote);
      for(let j=0;j<line.length;j++){
        const c=line[j];
        if(c==='\\' && quote!=="'"){j++;continue;}
        if(quote){if(c===quote)quote='';continue;}
        if(c==='#' && (!j||/\s/.test(line[j-1])))break;
        if(c==="'"||c==='"'||c===String.fromCharCode(96))quote=c;
      }
      if(continued||quote)continue;
    }
    const add=(value,kind)=>{
      const known=/^(?:[~^]|[<>]=?)?\d+\.\d+\.\d+$/.test(value);
      facts.push({file,line:i+1,kind,value:known?value:'UNKNOWN',
        type:'INFERRED',confidence:known?'MEDIUM':'LOW'});
    };
    if(js){
      const m=line.match(/^(?:const|let|var)\s+(?:RW_VERSION|REASONWEAVE_VERSION|reasonweaveVersion)\s*=\s*([^;]+)/)
        || line.match(/^(?:if\s*\(\s*)?(?:reasonweave\.version|rwVersion|reasonweaveVersion)\s*[!=]==?\s*([^\s;)]+)/);
      if(m)add(m[1].trim().replace(/^(['"])(.*)\1$/,'$2'),'javascript');
    }else{
      line=line.replace(/^(?:-\s*)?run:\s*/,'').replace(/\s+#.*$/,'');
      const m=line.match(/^(?:export\s+)?(?:RW_VERSION|REASONWEAVE_VERSION)\s*[:=]\s*(\S+)$/)
        || line.match(/^npm\s+(?:i|install|add)\s+(?:-[\w-]+\s+)*['"]?reasonweave@([^\s'";]+)['"]?(?:\s|$)/);
      if(m)add(m[1].replace(/^(['"])(.*)\1$/,'$2'),'command');
    }
  }
  return facts;
}
