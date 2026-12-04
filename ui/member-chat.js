import { validPanelScope } from './scope.js';

const idle=Object.freeze({status:'idle',busy:false,message:''});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function createMemberChatOpener({resolve,openLink,onChange=()=>{}}){
  let scope=null,key=null,generation=0;const entries=new Map(),pending=new Map();
  const update=(memberId,status,message)=>{const value={status,message,busy:status==='resolving'||status==='opening'};entries.set(memberId,value);onChange(memberId,value);return value;};
  return {
    setScope(value){
      const next=validPanelScope(value)?Object.fromEntries(['workspace','teamId','conversationId','token'].map(field=>[field,value[field]])):null;
      const nextKey=JSON.stringify(next);if(nextKey===key)return;
      scope=next;key=nextKey;generation++;entries.clear();pending.clear();
    },
    status(memberId){return entries.get(memberId)||idle;},
    open(memberId){
      if(pending.has(memberId))return pending.get(memberId);
      if(!scope||typeof memberId!=='string'||!memberId)return Promise.resolve(update(memberId,'error','无法打开真实聊天：当前对话未绑定有效团队。'));
      const capturedScope={...scope},capturedGeneration=generation;
      const current=()=>generation===capturedGeneration;
      update(memberId,'resolving','正在查找真实聊天…');
      const attempt=(async()=>{
        try{
          const target=await Promise.resolve().then(()=>resolve({scope:capturedScope,memberId}));
          if(!current())return {status:'stale'};
          if(target?.conversationId!==capturedScope.conversationId||target?.teamId!==capturedScope.teamId||target?.memberId!==memberId||!uuid.test(target?.threadId||'')||target.url!==`codex://threads/${target.threadId}`)
            throw new Error('返回的聊天目标未通过当前对话校验');
          update(memberId,'opening','正在请求宿主打开聊天…');
          const result=await openLink({url:target.url});
          if(!current())return {status:'stale'};
          if(result?.isError)throw new Error('宿主未接受聊天链接，请重试或查看本会话记录');
          return update(memberId,'requested','已请求宿主打开聊天；若未跳转，可重试或查看本会话记录。');
        }catch(error){
          if(!current())return {status:'stale'};
          return update(memberId,'error',`无法打开真实聊天：${error?.message||'请求失败，请重试。'}`);
        }finally{if(current())pending.delete(memberId);}
      })();
      pending.set(memberId,attempt);return attempt;
    },
  };
}
