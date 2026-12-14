import harry from '../assets/disco/characters/harry.json' with {type:'json'};
import manifest from '../assets/disco/skills/manifest.json' with {type:'json'};
import { panelToolName } from './panel-config.js';

const catalog=manifest.items.map(({id,name_zh})=>({id,name:name_zh}));
const leader={id:harry.id,name:harry.name_zh};
const cache=new Map();
let pending=Promise.resolve();

export function portraitFor(memberId,conversationId='') {
  if(memberId==='leader')return {...leader,src:cache.get(leader.id)||''};
  // A chat's random ID seeds the choice so refreshes and reopened panels agree.
  const key=JSON.stringify([conversationId,String(memberId??'')]);let hash=2166136261;
  for(const char of key){hash^=char.codePointAt(0);hash=Math.imul(hash,16777619)>>>0;}
  const portrait=catalog[hash%catalog.length];
  return {...portrait,src:cache.get(portrait.id)||''};
}

export function ensurePortraits(bridge,memberIds,conversationId='') {
  const ids=[...new Set(memberIds.map(id=>portraitFor(id,conversationId).id))];
  // Queue batches so overlapping refreshes share cached results and never duplicate a load.
  const task=pending.catch(()=>{}).then(async()=>{
    const missing=ids.filter(id=>!cache.has(id));
    for(let start=0;start<missing.length;start+=4){
      const batch=missing.slice(start,start+4);
      const result=await bridge.callServerTool({name:panelToolName('portraits'),arguments:{ids:batch}});
      if(result?.isError)throw new Error(result.content?.find(item=>item.type==='text')?.text||'Portrait load failed');
      const portraits=result?.structuredContent?.portraits;
      if(!Array.isArray(portraits)||portraits.length!==batch.length)throw new Error('Invalid portrait response');
      const received=new Map();
      for(const portrait of portraits){
        if(!batch.includes(portrait?.id)||received.has(portrait.id)||typeof portrait.src!=='string'||portrait.src.length>4*1024*1024+32||!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(portrait.src))throw new Error('Invalid portrait data');
        received.set(portrait.id,portrait.src);
      }
      for(const [id,src] of received)cache.set(id,src);
    }
  });
  pending=task;
  return task;
}
