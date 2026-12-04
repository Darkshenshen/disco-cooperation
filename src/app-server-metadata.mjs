import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {isThreadId} from './member-chat.mjs';

const execute=promisify(execFile);
const error=message=>new Error(message);
const project=thread=>{
  const source=thread?.source?.subAgent?.thread_spawn;
  return {id:thread?.id,parentThreadId:thread?.parentThreadId,...(source?{source:{subAgent:{thread_spawn:{parent_thread_id:source.parent_thread_id,agent_path:source.agent_path??null,depth:source.depth}}}}:{})};
};

async function confirmCapabilities(executable,args,timeoutMs){
  const root=await fs.realpath(os.tmpdir()),dir=await fs.mkdtemp(path.join(root,'teammode-chat-schema-'));
  try{
    await execute(executable,[...args,'app-server','generate-json-schema','--experimental','--out',dir],{timeout:timeoutMs,maxBuffer:1024*1024,windowsHide:true});
    const schema=JSON.parse(await fs.readFile(path.join(dir,'v2/ThreadListParams.json'),'utf8'));
    for(const field of ['ancestorThreadId','useStateDbOnly','sourceKinds','archived','cursor'])if(!Object.hasOwn(schema.properties||{},field))throw error('当前 Codex 不支持所需的子聊天范围过滤，请更新后重试。');
  }catch(cause){
    if(cause.message?.includes('范围过滤'))throw cause;
    throw error(cause.code==='ENOENT'?'未找到可用的 Codex 命令，请检查安装后重试。':'无法确认 Codex 子聊天查询能力，请稍后重试。');
  }finally{
    // Only remove the exact task-owned temporary directory under the verified root.
    if(path.dirname(await fs.realpath(dir))===root)await fs.rm(dir,{recursive:true,force:true});
  }
}

function openConnection(executable,args,{timeoutMs,maxBytes}){
  const child=spawn(executable,[...args,'app-server','--stdio'],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  let sequence=0,buffer='',bytes=0,failure=null,closed=false;
  const pending=new Map(),deadline=Date.now()+timeoutMs;
  let onClosed;const closedPromise=new Promise(resolve=>{onClosed=resolve;});
  function rejectAll(cause){failure=cause;for(const entry of pending.values()){clearTimeout(entry.timer);entry.reject(cause);}pending.clear();}
  child.stderr.resume(); // Never forward host logs or unrelated implementation details.
  child.on('error',()=>rejectAll(error('无法启动 Codex 聊天查询，请检查安装后重试。')));
  child.on('close',()=>{closed=true;onClosed();rejectAll(error('Codex 聊天查询已断开，请重试。'));});
  child.stdin.on('error',()=>rejectAll(error('Codex 聊天查询连接失败，请重试。')));
  child.stdout.setEncoding('utf8');
  child.stdout.on('data',chunk=>{
    bytes+=Buffer.byteLength(chunk);if(bytes>maxBytes){rejectAll(error('子聊天元数据超出查询限制。'));child.kill();return;}
    buffer+=chunk;let at;
    while((at=buffer.indexOf('\n'))!==-1){
      const line=buffer.slice(0,at);buffer=buffer.slice(at+1);if(!line.trim())continue;
      let message;try{message=JSON.parse(line);}catch{rejectAll(error('Codex 返回了无效的聊天元数据。'));continue;}
      const entry=pending.get(message.id);if(!entry)continue;pending.delete(message.id);clearTimeout(entry.timer);
      if(message.error)entry.reject(error('Codex 未能读取该对话的子聊天元数据，请重试。'));else entry.resolve(message.result);
    }
  });
  const send=message=>child.stdin.write(JSON.stringify(message)+'\n');
  return {
    notify:(method)=>send({method}),
    request(method,params){return new Promise((resolve,reject)=>{
      if(failure)return reject(failure);const remaining=deadline-Date.now();if(remaining<=0)return reject(error('子聊天查询超时，请重试。'));
      const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(error('子聊天查询超时，请重试。'));},remaining);
      pending.set(id,{resolve,reject,timer});send({id,method,params});
    });},
    async close(){
      rejectAll(error('子聊天查询已结束。'));
      if(!closed){child.stdin.end();child.kill();let timer;await Promise.race([closedPromise,new Promise(resolve=>{timer=setTimeout(resolve,1000);})]);clearTimeout(timer);}
    },
  };
}

export function createAppServerMetadataReader({executable=process.env.TEAMMODE_CODEX_CLI||'codex',executableArgs=[],timeoutMs=10000,maxBytes=8*1024*1024,maxPages=10}={}){
  let capabilities;
  return async conversationId=>{
    if(!isThreadId(conversationId))throw error('当前父对话标识无效。');
    capabilities??=confirmCapabilities(executable,executableArgs,timeoutMs).catch(cause=>{capabilities=null;throw cause;});
    await capabilities;
    const connection=openConnection(executable,executableArgs,{timeoutMs,maxBytes});
    try{
      await connection.request('initialize',{clientInfo:{name:'teammode-member-chat',version:'1'},capabilities:{experimentalApi:true}});
      connection.notify('initialized');
      const result=await connection.request('thread/read',{threadId:conversationId,includeTurns:false});
      if(result?.thread?.id!==conversationId)throw error('无法确认当前父对话。');
      const threads=[];
      for(const archived of [false,true]){
        let cursor=null,pages=0;const seen=new Set();
        do{
          if(++pages>maxPages)throw error('子聊天分页超出查询限制。');
          const page=await connection.request('thread/list',{ancestorThreadId:conversationId,useStateDbOnly:true,sourceKinds:['subAgentThreadSpawn'],archived,limit:100,...(cursor?{cursor}:{})});
          if(!Array.isArray(page?.data)||page.data.length>100)throw error('Codex 返回了无效的子聊天列表。');
          threads.push(...page.data.map(project));cursor=page.nextCursor??null;
          if(cursor!==null&&(typeof cursor!=='string'||!cursor||seen.has(cursor)))throw error('Codex 返回了无效的子聊天分页。');
          if(cursor)seen.add(cursor);
        }while(cursor);
      }
      return {parent:{id:result.thread.id},threads};
    }finally{await connection.close();}
  };
}
