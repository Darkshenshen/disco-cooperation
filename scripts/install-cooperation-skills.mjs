import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';

const names=['disco-cooperation','codex-swarm'];
const exists=async file=>{try{await fs.lstat(file);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}};
try{
 const args=process.argv.slice(2),options={};
 for(let i=0;i<args.length;i+=2){
  if(!['--source','--codex-home'].includes(args[i])||!args[i+1]||options[args[i]])throw Error('Use --source SKILL_PARENT --codex-home CODEX_HOME');
  options[args[i]]=args[i+1];
 }
 const source=path.resolve(options['--source']||fileURLToPath(new URL('../skills/',import.meta.url)));
 const home=path.resolve(options['--codex-home']||process.env.CODEX_HOME||path.join(os.homedir(),'.codex'));
 const targetRoot=path.join(home,'skills');
 for(const name of names){
  if(path.resolve(source,name)===path.join(targetRoot,name))throw Error('Source must differ from installed skill');
  const text=await fs.readFile(path.join(source,name,'SKILL.md'),'utf8');
  if(!new RegExp('^name: '+name+'\\r?$', 'm').test(text))throw Error('Invalid skill package: '+name);
  await fs.access(path.join(source,name,'scripts/swarm.mjs'));
 }
 const backupRoot=path.join(home,'backups/disco-cooperation');await fs.mkdir(backupRoot,{recursive:true});
 const backup=await fs.mkdtemp(path.join(backupRoot,'install-'));
 // Prepare both complete copies before moving any installed skill.
 for(const name of names)await fs.cp(path.join(source,name),path.join(backup,'prepared',name),{recursive:true});
 await fs.mkdir(targetRoot,{recursive:true});
 const moved=[],installed=[];
 try{
  for(const name of names){
   const target=path.join(targetRoot,name);
   if(await exists(target)){await fs.rename(target,path.join(backup,name));moved.push(name);}
   await fs.rename(path.join(backup,'prepared',name),target);installed.push(name);
  }
 }catch(error){
  for(const name of installed.reverse())await fs.rename(path.join(targetRoot,name),path.join(backup,'prepared',name));
  for(const name of moved.reverse())await fs.rename(path.join(backup,name),path.join(targetRoot,name));
  throw error;
 }
 console.log(JSON.stringify({installed:names.map(name=>path.join(targetRoot,name)),backup}));
}catch(error){console.error('Disco Cooperation install: '+error.message);process.exitCode=1;}
