import fs from 'node:fs/promises';
import { readSwarmEvents } from './swarm-view.mjs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';

export const DEFAULT_REGISTRY_PATH = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'teammode-ui', 'workspaces.json');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const fail = (code, message) => { const error = new Error(message); error.code = code; throw error; };
const inside = (root, target) => { const rel=path.relative(root,target); return rel==='' || (!rel.startsWith(`..${path.sep}`) && rel!=='..' && !path.isAbsolute(rel)); };
const same = (a,b) => path.relative(a,b)==='';
const validId = id => typeof id==='string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id);
const time = value => typeof value==='string' && Number.isFinite(Date.parse(value));

// Resolve and check every component, including ancestor junctions. Symlinks are
// intentionally refused even when they point back inside a registered workspace.
async function bounded(root, target, { optional=false, directory=false }={}) {
  if(!inside(root,target)) fail('BOUNDARY','Path is outside the registered workspace boundary');
  const parts=path.relative(root,target).split(path.sep).filter(Boolean);
  let cursor=root;
  for(let i=0;i<parts.length;i++) {
    cursor=path.join(cursor,parts[i]);
    let stat;
    try { stat=await fs.lstat(cursor); } catch(error) {
      if(optional && error.code==='ENOENT' && i===parts.length-1) return null;
      throw error;
    }
    if(stat.isSymbolicLink()) fail('BOUNDARY',`Symbolic link or junction refused: ${cursor}`);
    const real=await fs.realpath(cursor);
    if(!inside(root,real)) fail('BOUNDARY',`Real path is outside workspace boundary: ${cursor}`);
    if(i<parts.length-1 && !stat.isDirectory()) fail('INVALID_PATH',`Not a directory: ${cursor}`);
    if(i===parts.length-1 && (directory ? !stat.isDirectory() : !stat.isFile())) fail('INVALID_PATH',`Expected ${directory?'directory':'regular file'}: ${cursor}`);
    if(stat.isFile() && stat.nlink>1) fail('BOUNDARY',`Hard-linked file refused: ${cursor}`);
  }
  return target;
}
async function json(file) {
  let raw;
  try { raw=await fs.readFile(file,'utf8'); } catch(error) { throw new Error(`Cannot read ${file}: ${error.message}`,{cause:error}); }
  try { return JSON.parse(raw.replace(/^\uFEFF/,'')); } catch { fail('CORRUPT',`Invalid JSON in ${file}`); }
}
async function atomic(file, value) {
  const temporary=path.join(path.dirname(file),`.${path.basename(file)}.${randomUUID()}.tmp`);
  let handle;
  try {
    handle=await fs.open(temporary,'wx',0o600);
    await handle.writeFile(`${JSON.stringify(value,null,2)}\n`);
    await handle.sync(); await handle.close(); handle=null;
    await fs.rename(temporary,file);
    // Windows does not support opening directories for fsync. File data is synced
    // before commit; directory metadata is synced on platforms that allow it.
    if(process.platform!=='win32') { const dir=await fs.open(path.dirname(file),'r'); try { await dir.sync(); } finally { await dir.close(); } }
  } catch(error) { if(handle) await handle.close(); await fs.rm(temporary,{force:true}).catch(()=>{}); throw error; }
}
async function lock(lockPath, fn, validate=async()=>{}) {
  const deadline=Date.now()+10000;
  for(;;) {
    await validate();
    try { await fs.mkdir(lockPath); break; } catch(error) {
      // Windows can return EPERM while another process's removed directory is
      // pending deletion. Never treat it as lock ownership; retry boundedly.
      if(!['EEXIST','EPERM','EACCES'].includes(error.code)) throw error;
      let stat;
      try { stat=await fs.lstat(lockPath); } catch(inspectError) { if(!['ENOENT','EPERM','EACCES'].includes(inspectError.code)) throw inspectError; }
      if(stat?.isSymbolicLink()) fail('BOUNDARY',`Lock is a symbolic link: ${lockPath}`);
      if(stat && !stat.isDirectory()) fail('INVALID_PATH',`Lock path is not a directory: ${lockPath}`);
      if(Date.now()>deadline) fail('LOCKED',`Store locked: ${lockPath}. Inspect owner.json; recover only after verifying the owner process has stopped.`);
      await delay(15+Math.floor(Math.random()*25));
    }
  }
  try { await fs.writeFile(path.join(lockPath,'owner.json'),JSON.stringify({pid:process.pid,at:new Date().toISOString()}),{flag:'wx'}); return await fn(); }
  finally { await fs.rm(lockPath,{recursive:true,force:true,maxRetries:10,retryDelay:10}); }
}
function validateTeam(team, teamId) {
  if(!team || typeof team!=='object' || typeof team.teamName!=='string' || !Array.isArray(team.members) || !Array.isArray(team.log ?? []) || (team.sessionId && team.sessionId!==teamId)) fail('CORRUPT',`Invalid team state for ${teamId}`);
  const seen=new Set(['leader']);
  for(const member of team.members) {
    if(!member || typeof member.id!=='string' || !member.id.trim() || seen.has(member.id)) fail('CORRUPT',`Invalid or duplicate team member in ${teamId}`);
    seen.add(member.id);
  }
  return team;
}
async function eventsAt(root,dir) {
  const eventDir=path.join(dir,'ui-events');
  if(!await bounded(root,eventDir,{optional:true,directory:true})) return {events:[],warnings:[]};
  const events=[], warnings=[];
  for(const name of (await fs.readdir(eventDir)).sort()) {
    if(name==='.write.lock') continue;
    if(name.endsWith('.tmp')) { warnings.push(`Ignored unfinished event write: ${name}`); continue; }
    if(!/^\d{12}\.json$/.test(name)) fail('CORRUPT',`Unexpected event file: ${name}`);
    const file=await bounded(root,path.join(eventDir,name));
    const e=await json(file);
    const seq=Number(name.slice(0,12));
    if(!e || e.seq!==seq || seq!==events.length+1 || e.id!==`event-${String(seq).padStart(12,'0')}` || !time(e.at) || typeof e.type!=='string' || typeof e.from!=='string' || !Array.isArray(e.to) || !e.to.every(x=>typeof x==='string') || typeof e.text!=='string') fail('CORRUPT',`Invalid or noncontiguous event record: ${name}`);
    events.push(e);
  }
  return {events,warnings};
}

export function createStore({registryPath=DEFAULT_REGISTRY_PATH}={}) {
  if(!path.isAbsolute(registryPath)) fail('INVALID_PATH','Registry path must be absolute');
  async function registry() {
    try { const stat=await fs.lstat(registryPath); if(!stat.isFile() || stat.isSymbolicLink() || stat.nlink>1) fail('INVALID_REGISTRY','Registry must be a regular unlinked file'); }
    catch(error) { if(error.code==='ENOENT') return {schemaVersion:1,workspaces:[]}; throw error; }
    const value=await json(registryPath);
    if(value?.schemaVersion!==1 || !Array.isArray(value.workspaces) || !value.workspaces.every(x=>typeof x==='string' && path.isAbsolute(x))) fail('INVALID_REGISTRY',`Invalid workspace registry: ${registryPath}`);
    return value;
  }
  async function rootFor(workspace) {
    if(typeof workspace!=='string' || !path.isAbsolute(workspace)) fail('UNREGISTERED','Workspace must be an explicitly registered absolute path');
    const registered=(await registry()).workspaces.find(root=>same(root,path.resolve(workspace)));
    if(!registered) fail('UNREGISTERED',`Workspace is not registered: ${workspace}`);
    const real=await fs.realpath(registered);
    if(!same(real,registered) || (await fs.lstat(registered)).isSymbolicLink()) fail('BOUNDARY',`Registered workspace changed real path: ${registered}`);
    return registered;
  }
  async function load(workspace,teamId) {
    if(!validId(teamId)) fail('INVALID_TEAM','Invalid team ID; use a single session directory name');
    const root=await rootFor(workspace);
    const dir=path.join(root,'.omo','teams',teamId);
    await bounded(root,dir,{directory:true});
    const file=await bounded(root,path.join(dir,'team.json'));
    return {root,dir,team:validateTeam(await json(file),teamId)};
  }
  async function conversationFile(workspace,conversationId,{create=false}={}) {
    if(!validId(conversationId))fail('INVALID_CONVERSATION','An explicit conversation ID is required');
    const root=await rootFor(workspace),dir=path.join(root,'.omo','ui-conversations');
    await bounded(root,path.join(root,'.omo'),{directory:true});
    if(create && !await bounded(root,dir,{directory:true,optional:true})) {
      try{await fs.mkdir(dir);}catch(error){if(error.code!=='EEXIST')throw error;}
    }
    await bounded(root,dir,{directory:true});
    return {root,dir,file:path.join(dir,`${conversationId}.json`)};
  }
  async function conversationIndex(workspace,conversationId) {
    const {root,file}=await conversationFile(workspace,conversationId);
    await bounded(root,file);
    const value=await json(file);
    if(value?.schemaVersion!==1 || value.conversationId!==conversationId || !Array.isArray(value.teamIds) || !value.teamIds.every(validId) || new Set(value.teamIds).size!==value.teamIds.length)fail('CORRUPT','Invalid conversation history index');
    for(const teamId of value.teamIds) {
      const {dir}=await load(workspace,teamId),ownerFile=await bounded(root,path.join(dir,'ui-conversation.json'));
      if((await json(ownerFile)).conversationId!==conversationId)fail('CONVERSATION_MISMATCH','Team belongs to another conversation');
    }
    return value;
  }
  return {
    async bindConversation({workspace,teamId,conversationId}) {
      const loaded=await load(workspace,teamId);
      const {root,dir,file}=await conversationFile(workspace,conversationId,{create:true});
      return lock(path.join(dir,`${conversationId}.lock`),async()=>{
        let index={schemaVersion:1,conversationId,teamIds:[]};
        if(await bounded(root,file,{optional:true}))index=await conversationIndex(workspace,conversationId);
        await lock(path.join(loaded.dir,'.conversation.lock'),async()=>{
          const ownerFile=path.join(loaded.dir,'ui-conversation.json');
          if(await bounded(root,ownerFile,{optional:true})) {
            if((await json(ownerFile)).conversationId!==conversationId)fail('CONVERSATION_MISMATCH','Team belongs to another conversation; create a new team for this chat');
          }else await atomic(ownerFile,{schemaVersion:1,conversationId});
        },()=>bounded(root,loaded.dir,{directory:true}));
        if(!index.teamIds.includes(teamId)){index.teamIds.push(teamId);await atomic(file,index);}
        return index;
      },()=>bounded(root,dir,{directory:true}));
    },
    async listConversation({workspace,teamId,conversationId}) {
      const index=await conversationIndex(workspace,conversationId);
      if(!index.teamIds.includes(teamId))fail('CONVERSATION_MISMATCH','Team is not bound to this conversation');
      // Only the current title is exposed; history is read through the conversation snapshot.
      return this.listTeam({workspace,teamId});
    },
    async getConversationSnapshot({workspace,teamId,conversationId}) {
      const index=await conversationIndex(workspace,conversationId);
      if(!index.teamIds.includes(teamId))fail('CONVERSATION_MISMATCH','Team is not bound to this conversation');
      const snapshots=await Promise.all(index.teamIds.map(id=>this.getSnapshot({workspace,teamId:id})));
      const current=snapshots.find(snapshot=>snapshot.team.id===teamId),events=[],members=[],warnings=[];
      for(const snapshot of snapshots) {
        const sourceTeamId=snapshot.team.id,isCurrent=sourceTeamId===teamId;
        const participant=id=>!id || id==='leader' || isCurrent?id:`${sourceTeamId}:${id}`;
        for(const member of snapshot.members)members.push({...member,id:participant(member.id),sourceTeamId,...(isCurrent?{}:{name:`${member.name} · ${snapshot.team.name}`,status:'archived'})});
        for(const event of snapshot.events)events.push({...event,id:`${sourceTeamId}/${event.id}`,sourceTeamId,from:participant(event.from),to:event.to.map(participant),...(event.memberId?{memberId:participant(event.memberId)}:{})});
        warnings.push(...snapshot.warnings);
      }
      events.sort((a,b)=>a.at.localeCompare(b.at)||a.seq-b.seq);
      return {...current,conversationId,members,events,warnings};
    },
    async registerWorkspace(workspace) {
      if(typeof workspace!=='string' || !path.isAbsolute(workspace)) fail('INVALID_PATH','Registration requires an explicit absolute workspace path');
      const root=await fs.realpath(workspace);
      if(!(await fs.stat(root)).isDirectory()) fail('INVALID_PATH','Workspace must be a directory');
      await fs.mkdir(path.dirname(registryPath),{recursive:true});
      return lock(`${registryPath}.lock`,async()=>{
        const value=await registry();
        if(!value.workspaces.some(x=>same(x,root))) { value.workspaces.push(root); value.workspaces.sort(); await atomic(registryPath,value); }
        return {workspace:root,registryPath};
      });
    },
    async listTeam({workspace,teamId}) {
      const {root,team}=await load(workspace,teamId);
      return {teams:[{workspace:root,teamId,name:team.teamName,status:team.status??'unknown',updatedAt:team.updatedAt??null,memberCount:team.members.length}],warnings:[]};
    },
    // Local administration only. Panel tools must use listTeam with a verified scope.
    async listTeams() {
      const teams=[],warnings=[];
      for(const workspace of (await registry()).workspaces) {
        try {
          const root=await rootFor(workspace);
          const omo=await bounded(root,path.join(root,'.omo'),{directory:true,optional:true});
          if(!omo) continue;
          const parent=await bounded(root,path.join(root,'.omo','teams'),{directory:true,optional:true});
          if(!parent) continue;
          for(const entry of (await fs.readdir(parent,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))) {
            if(!entry.isDirectory() && !entry.isSymbolicLink()) continue;
            try { const {team}=await load(workspace,entry.name); teams.push({workspace,teamId:entry.name,name:team.teamName,status:team.status??'unknown',updatedAt:team.updatedAt??null,memberCount:team.members.length}); }
            catch(error) { warnings.push(`${workspace} / ${entry.name}: ${error.message}`); }
          }
        } catch(error) { warnings.push(`${workspace}: ${error.message}`); }
      }
      return {teams,warnings};
    },
    async getSnapshot({workspace,teamId}) {
      const {root,dir,team}=await load(workspace,teamId);
      const {events,warnings}=await eventsAt(root,dir);
      events.push(...await readSwarmEvents(root,dir,teamId));
      const lifecycle=(team.log??[]).map((entry,index)=>{
        if(!entry || !time(entry.ts) || typeof entry.event!=='string') fail('CORRUPT',`Invalid lifecycle log in ${teamId}`);
        return {id:`lifecycle-${index+1}`,seq:-(team.log.length-index),at:new Date(entry.ts).toISOString(),type:'lifecycle',from:'',to:[],text:[entry.event,entry.detail].filter(Boolean).join(': ')};
      });
      const updatedAt=[team.updatedAt,...events.map(x=>x.at)].filter(time).sort().at(-1)??null;
      return {schemaVersion:1,team:{id:teamId,name:team.teamName,status:team.status??'unknown',workspace:root,updatedAt},members:team.members.map(m=>({id:m.id,name:m.name??m.id,agentPath:m.agentPath??null,...(m.threadId?{threadId:m.threadId}:{}),focus:m.focus??'',deliverable:m.deliverable??'',status:m.status??'unknown',cwd:m.cwd??null,...(m.model?{model:m.model}:{}),...(m.updatedAt?{updatedAt:m.updatedAt}:{})})),events:[...lifecycle,...events].sort((a,b)=>a.at.localeCompare(b.at)||a.seq-b.seq),source:{kind:'teammode',updatedAt},warnings};
    },
    async recordEvent({workspace,teamId,type,from,to=[],text,memberId,status}) {
      const loaded=await load(workspace,teamId);
      const {root,dir}=loaded;
      const eventDir=path.join(dir,'ui-events');
      if(!await bounded(root,eventDir,{directory:true,optional:true})) {
        try { await fs.mkdir(eventDir); } catch(error) { if(error.code!=='EEXIST') throw error; }
      }
      const validate=()=>bounded(root,eventDir,{directory:true});
      return lock(path.join(eventDir,'.write.lock'),async()=>{
        await validate();
        const {team}=await load(workspace,teamId);
        const participants=new Set(['leader',...team.members.map(m=>m.id)]);
        if(!['message','assignment','progress','status','blocker','verification'].includes(type)) fail('INVALID_EVENT','Invalid event type');
        if(!participants.has(from) || !Array.isArray(to) || !to.every(x=>participants.has(x)) || (memberId!==undefined && !participants.has(memberId))) fail('INVALID_EVENT','Event participant must be a roster member ID or leader');
        if(type==='message' && to.length===0) fail('INVALID_EVENT','Message needs at least one recipient');
        if(typeof text!=='string' || !text.trim() || text.length>65536) fail('INVALID_EVENT','Event text must contain 1–65536 characters');
        if(status!==undefined && (typeof status!=='string' || status.length>128)) fail('INVALID_EVENT','Invalid status');
        const {events}=await eventsAt(root,dir);
        const seq=events.length+1;
        const at=new Date(Math.max(Date.now(),events.length?Date.parse(events.at(-1).at)+1:0)).toISOString();
        const e={id:`event-${String(seq).padStart(12,'0')}`,seq,at,type,from,to:[...new Set(to)],text,...(memberId!==undefined?{memberId}:{}),...(status!==undefined?{status}:{})};
        await validate();
        await atomic(path.join(eventDir,`${String(seq).padStart(12,'0')}.json`),e);
        return e;
      },validate);
    },
  };
}
