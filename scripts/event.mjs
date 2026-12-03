#!/usr/bin/env node
import fs from 'node:fs/promises';
import { createStore, DEFAULT_REGISTRY_PATH } from '../src/store.mjs';

const usage = 'Usage: node event.mjs register|list|snapshot|record|bind --workspace ABS --team SESSION_ID [--registry ABS] [--type message|progress|status|assignment|blocker|verification --from MEMBER_ID --to ID,ID --text TEXT | --input ABS_JSON]. bind requires --input with workspace, teamId, conversationId.';
try {
  const [command,...args]=process.argv.slice(2);
  const flags={};
  for(let i=0;i<args.length;i+=2) {
    if(!args[i].startsWith('--') || args[i+1]===undefined) throw new Error(usage);
    const key=args[i].slice(2);
    if(!['registry','workspace','team','type','from','to','text','member-id','status','input'].includes(key) || key in flags) throw new Error(`Unknown or duplicate flag: ${args[i]}`);
    flags[key]=args[i+1];
  }
  const store=createStore({registryPath:flags.registry || process.env.TEAMMODE_UI_REGISTRY || DEFAULT_REGISTRY_PATH});
  let result;
  if(command==='register') result=await store.registerWorkspace(flags.workspace);
  else if(command==='list') result=await store.listTeams();
  else if(command==='snapshot') result=await store.getSnapshot({workspace:flags.workspace,teamId:flags.team});
  else if(command==='bind') {
    if(!flags.input)throw new Error('bind requires --input ABS_JSON containing workspace, teamId, conversationId');
    result=await store.bindConversation(JSON.parse(await fs.readFile(flags.input,'utf8')));
  }
  else if(command==='record') {
    const input=flags.input?JSON.parse(await fs.readFile(flags.input,'utf8')):{workspace:flags.workspace,teamId:flags.team,type:flags.type,from:flags.from,to:flags.to?flags.to.split(','):[],text:flags.text,...(flags['member-id']?{memberId:flags['member-id']}:{}),...(flags.status?{status:flags.status}:{})};
    result=await store.recordEvent(input);
  } else throw new Error(usage);
  process.stdout.write(`${JSON.stringify(result,null,2)}\n`);
} catch(error) { process.stderr.write(`Teammode UI: ${error.code?`[${error.code}] `:''}${error.message}\n`); process.exitCode=1; }
