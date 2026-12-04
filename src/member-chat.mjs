const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isThreadId=value=>typeof value==='string'&&uuid.test(value);
const fail=message=>{throw new Error(message);};

function target({scope,snapshot,memberId}){
  if(!isThreadId(scope?.conversationId)||snapshot?.conversationId!==scope.conversationId||snapshot?.team?.id!==scope.teamId||!Array.isArray(snapshot.members))fail('当前对话范围无效，请重新打开团队面板。');
  if(memberId==='leader')return {id:'leader',agentPath:'/root',sourceTeamId:scope.teamId};
  const matches=snapshot.members.filter(member=>member.id===memberId);
  if(matches.length!==1)fail('当前对话中没有可唯一确认的成员。');
  const member=matches[0];
  if(member.threadId!=null&&!isThreadId(member.threadId))fail('成员保存的聊天标识无效，请重新登记成员。');
  if(!member.threadId&&!(typeof member.agentPath==='string'&&member.agentPath.startsWith('/root/')))fail('该成员尚未登记可验证的聊天身份。');
  return member;
}

export function resolveMemberChat({scope,snapshot,memberId,metadata}){
  const member=target({scope,snapshot,memberId}),parent=scope.conversationId;
  if(metadata?.parent?.id!==parent||!Array.isArray(metadata.threads))fail('无法确认当前父对话的聊天元数据。');
  const threads=new Map();
  for(const thread of metadata.threads){
    const source=thread?.source?.subAgent?.thread_spawn;
    if(!isThreadId(thread?.id)||thread.id===parent||!isThreadId(thread.parentThreadId)||source?.parent_thread_id!==thread.parentThreadId||threads.has(thread.id))fail('子聊天元数据的父关系无效或重复。');
    threads.set(thread.id,thread);
  }
  for(const thread of threads.values()){
    let current=thread;const seen=new Set();
    while(current.parentThreadId!==parent){
      if(seen.has(current.id))fail('子聊天父关系存在循环。');
      seen.add(current.id);current=threads.get(current.parentThreadId);
      if(!current)fail('子聊天不属于当前对话的完整父链。');
    }
  }
  let threadId=parent,agentPath='/root';
  if(memberId!=='leader'){
    const matches=[...threads.values()].filter(thread=>member.threadId?thread.id===member.threadId:thread.source.subAgent.thread_spawn.agent_path===member.agentPath);
    if(matches.length!==1)fail(matches.length?'找到多个同路径聊天，无法唯一确认该成员。':'尚未找到该成员的原生聊天，请稍后重试。');
    const thread=matches[0],resolvedPath=thread.source.subAgent.thread_spawn.agent_path;
    if(member.agentPath&&resolvedPath!==member.agentPath)fail('成员保存的聊天与当前成员路径不一致。');
    threadId=thread.id;agentPath=resolvedPath??null;
  }
  return {conversationId:parent,teamId:scope.teamId,memberId,sourceTeamId:member.sourceTeamId||scope.teamId,agentPath,threadId,url:`codex://threads/${threadId}`};
}

export function createMemberChatResolver({readMetadata,ttlMs=30000,maxEntries=8,now=Date.now}={}){
  const cache=new Map(),pending=new Map();let providerPromise;
  const read=async id=>{
    if(readMetadata)return readMetadata(id);
    providerPromise??=import('./app-server-metadata.mjs').then(module=>module.createAppServerMetadataReader());
    const provider=await providerPromise;return provider(id);
  };
  return async args=>{
    target(args); // Reject bad scope/member before starting any process.
    const key=JSON.stringify([args.scope.workspace,args.scope.conversationId]);
    const existing=cache.get(key);let metadata;
    try{
      if(existing&&existing.until>now()){cache.delete(key);cache.set(key,existing);metadata=existing.data;}
      else{
        cache.delete(key);
        if(!pending.has(key)){
          if(pending.size>=maxEntries)fail('聊天身份查询繁忙，请稍后重试。');
          const task=read(args.scope.conversationId).finally(()=>pending.delete(key));pending.set(key,task);
        }
        metadata=await pending.get(key);
      }
      const result=resolveMemberChat({...args,metadata});
      cache.set(key,{data:metadata,until:existing&&existing.until>now()?existing.until:now()+ttlMs});
      while(cache.size>maxEntries)cache.delete(cache.keys().next().value);
      return result;
    }catch(error){cache.delete(key);throw error;}
  };
}
