import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
export const fail=message=>{throw new Error(message);};
export const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
export const text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=16384&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(x);
export const id=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/u.test(x);
export const inside=(root,target)=>{const rel=path.relative(root,target);return !rel||rel!=='..'&&!rel.startsWith(`..${path.sep}`)&&!path.isAbsolute(rel);};
export async function bounded(root,target,{optional=false,directory=false}={}) {
  if(!inside(root,target))fail('路径超出工作区');
  let current=root;
  for(const component of path.relative(root,target).split(path.sep).filter(Boolean)){
    current=path.join(current,component);let stat;
    try{stat=await fs.lstat(current);}catch(e){if(optional&&e.code==='ENOENT')return false;throw e;}
    if(stat.isSymbolicLink()||!stat.isDirectory()&&stat.nlink>1)fail('拒绝链接路径');
    if(!inside(root,await fs.realpath(current)))fail('实际路径超出工作区');
    if(current!==target&&!stat.isDirectory())fail('父路径不是目录');
    if(current===target&&!(directory?stat.isDirectory():stat.isFile()))fail('路径类型不正确');
  }
  return true;
}
export function relative(value) {
  if(!text(value)||path.isAbsolute(value)||/[:*?<>|]/u.test(value))fail('范围必须是工作区相对路径，无 glob');
  const parts=value.replaceAll('\\','/').replace(/\/$/u,'').split('/');
  if(parts.some(p=>!p||p==='.'||p==='..'||/[. ]$/u.test(p)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(p))||['.omo','.codex-swarm','.git'].includes(parts[0].toLowerCase()))fail('拒绝路径穿越或内部状态范围');
  return parts.join('/');
}
export const overlaps=(a,b)=>{a=a.toLowerCase();b=b.toLowerCase();return a===b||a.startsWith(`${b}/`)||b.startsWith(`${a}/`);};
export async function digestFile(root,name) {
  const file=path.join(root,relative(name));await bounded(root,file);
  const before=await fs.stat(file),data=await fs.readFile(file),after=await fs.stat(file);
  if(before.ino!==after.ino||before.size!==after.size||before.mtimeMs!==after.mtimeMs)fail('文件读取期间发生变化，请重试');
  return {path:relative(name),sha256:createHash('sha256').update(data).digest('hex'),size:data.length};
}
export const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
async function replaceAtomically(from,to) {
  // Windows readers can briefly deny replacing an open destination. Retry the
  // same rename while holding the writer lock; never remove the old state.
  for(let attempt=0;;attempt++){
    try{return await fs.rename(from,to);}catch(error){
      if(!['EPERM','EACCES','EBUSY'].includes(error.code)||attempt>=5)throw error;
      await new Promise(resolve=>setTimeout(resolve,20*(attempt+1)));
    }
  }
}
export async function atomic(file,value) {
  const temp=`${file}.${randomUUID()}.tmp`;let handle;
  try{handle=await fs.open(temp,'wx',0o600);await handle.writeFile(`${JSON.stringify(value,null,2)}\n`);await handle.sync();await handle.close();handle=null;await replaceAtomically(temp,file);}
  finally{if(handle)await handle.close();await fs.rm(temp,{force:true});}
}
export async function locked(root,lock,fn) {
  const deadline=Date.now()+10000;
  for(;;){await bounded(root,path.dirname(lock),{directory:true});
    try{await fs.mkdir(lock);break;}catch(e){if(!['EEXIST','EPERM','EACCES'].includes(e.code))throw e;
      let stat;try{stat=await fs.lstat(lock);}catch(inspect){if(!['ENOENT','EPERM','EACCES'].includes(inspect.code))throw inspect;}
      if(stat&&(stat.isSymbolicLink()||!stat.isDirectory()))fail('拒绝链接或非目录锁');
      if(Date.now()>=deadline)fail('状态锁忙；核对 owner.json 并确认原进程结束后才人工恢复');await new Promise(resolve=>setTimeout(resolve,25));}
  }
  try{await fs.writeFile(path.join(lock,'owner.json'),JSON.stringify({pid:process.pid,at:new Date().toISOString()}),{flag:'wx'});return await fn();}
  finally{await bounded(root,lock,{directory:true});await fs.unlink(path.join(lock,'owner.json')).catch(e=>{if(e.code!=='ENOENT')throw e;});await fs.rmdir(lock);}
}
