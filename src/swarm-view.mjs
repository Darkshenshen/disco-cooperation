import fs from 'node:fs/promises';
import path from 'node:path';
import { bounded,fail,object,text,id } from './swarm-files.mjs';

// Read-only projection: protocol events are committed with the state itself.
// Never mirror these into ui-events, which would introduce a second write.
export async function readSwarmEvents(root,dir,teamId) {
  const file=path.join(dir,'swarm-state.json');if(!await bounded(root,file,{optional:true}))return [];
  const state=JSON.parse(await fs.readFile(file,'utf8'));
  await bounded(root,path.join(dir,'ui-conversation.json'));
  const owner=JSON.parse(await fs.readFile(path.join(dir,'ui-conversation.json'),'utf8'));
  if(!object(state)||state.schemaVersion!==1||state.teamId!==teamId||state.conversationId!==owner.conversationId||!Array.isArray(state.events))fail('Swarm 事件身份或格式损坏');
  for(const [i,e] of state.events.entries())if(!object(e)||e.id!==`swarm-${i+1}`||e.seq!==i+1||!Number.isFinite(Date.parse(e.at))||!['message','assignment','progress','verification','blocker','status'].includes(e.type)||!id(e.from)||!Array.isArray(e.to)||!e.to.every(id)||!text(e.text))fail('Swarm 公共事件损坏');
  return state.events;
}
