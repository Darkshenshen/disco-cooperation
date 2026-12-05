#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { DEFAULT_REGISTRY_PATH } from '../src/store.mjs';
import { localizeTeamSkill } from './team-language.mjs';
import { lifecycleGuidance, memberLifecycleGuidance } from './lifecycle-guidance.mjs';
import { swarmGuidance, memberSwarmGuidance, swarmResources } from './swarm-guidance.mjs';

const hash=text=>createHash('sha256').update(text).digest('hex');
const marker='<!-- teammode-ui:begin -->';
const psQuote=value=>`'${String(value).replaceAll("'","''")}'`;
const psCommand=args=>`& ${args.map(psQuote).join(' ')}`;
async function write(file,text) {
  const temporary=`${file}.${randomUUID()}.tmp`;
  await fs.writeFile(temporary,text,{flag:'wx',mode:0o600});
  await fs.rename(temporary,file);
}
async function regular(file) {
  const stat=await fs.lstat(file);
  if(!stat.isFile() || stat.isSymbolicLink() || stat.nlink>1) throw new Error(`Expected regular unlinked file: ${file}`);
}
const resourceFiles=['references/teammode-swarm.md','references/swarm-protocol.md'];
async function resourcePath(root,relative) {
  let cursor=root;
  for(const component of relative.split('/')) {
    cursor=path.join(cursor,component);
    const stat=await fs.lstat(cursor).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
    if(stat?.isSymbolicLink() || stat && !stat.isDirectory() && (!stat.isFile() || stat.nlink>1)) throw new Error(`Unsafe integration path: ${relative}`);
    if(stat && path.relative(root,await fs.realpath(cursor)).startsWith('..')) throw new Error(`Unsafe integration path: ${relative}`);
  }
  return cursor;
}
async function optionalText(file) {try{return await fs.readFile(file,'utf8');}catch(error){if(error.code==='ENOENT')return null;throw error;}}
async function saveOriginal(file,text) {
  const current=await optionalText(file);
  if(current!==null) {await regular(file);if(current!==text)throw new Error(`Untracked backup differs; inspect before applying: ${file}`);return;}
  await fs.writeFile(file,text,{flag:'wx',mode:0o600});
}
try {
  const [command,...args]=process.argv.slice(2); const flags={};
  for(let i=0;i<args.length;i+=2) {
    if(!['--skill-root','--registry','--cli'].includes(args[i]) || !args[i+1]) throw new Error('Expected --skill-root ABS [--registry ABS] [--cli ABS]');
    flags[args[i].slice(2)]=args[i+1];
  }
  if(!['apply','restore','status'].includes(command) || !path.isAbsolute(flags['skill-root']??'')) throw new Error('Usage: node integrate-skill.mjs apply|restore|status --skill-root ABS [--registry ABS] [--cli ABS]');
  const root=await fs.realpath(flags['skill-root']);
  const cli=flags.cli??fileURLToPath(new URL('./event.mjs',import.meta.url));
  const registry=flags.registry??DEFAULT_REGISTRY_PATH;
  if(!path.isAbsolute(cli)||!path.isAbsolute(registry)) throw new Error('CLI and registry paths must be absolute');
  await regular(cli);
  const backup=path.join(root,'.teammode-ui-backup');
  await resourcePath(root,'.teammode-ui-backup');
  const manifestPath=path.join(backup,'manifest.json');
  const files=['SKILL.md','scripts/team-guide.mjs'];
  for(const file of files) {
    await regular(path.join(root,file));
    if(path.relative(root,await fs.realpath(path.join(root,file)))!==file.split('/').join(path.sep)) throw new Error(`Symlinked skill path refused: ${file}`);
  }
  const lock=path.join(root,'.teammode-ui-integration.lock');
  await fs.mkdir(lock).catch(error=>{throw new Error(`Integration lock unavailable: ${lock}: ${error.message}`);});
  try {
    let manifest;
    try { await regular(manifestPath); manifest=JSON.parse(await fs.readFile(manifestPath,'utf8')); }
    catch(error) { if(error.code!=='ENOENT') throw error; }
    if(manifest && (![1,2].includes(manifest.version) || !Array.isArray(manifest.files) || manifest.files.length!==2 || manifest.files.some((f,i)=>f.path!==files[i] || typeof f.originalHash!=='string' || typeof f.patchedHash!=='string'))) throw new Error('Invalid integration backup manifest');
    if(manifest?.version===2 && !manifest.resources) throw new Error('Missing resource backup manifest');
    if(manifest?.resources && (!Array.isArray(manifest.resources) || manifest.resources.length!==resourceFiles.length || manifest.resources.some((f,i)=>f.path!==resourceFiles[i] || !(f.originalHash===null || typeof f.originalHash==='string') || typeof f.patchedHash!=='string'))) throw new Error('Invalid resource backup manifest');
    for(const f of manifest?.resources??[]) {
      const current=await optionalText(await resourcePath(root,f.path));
      const currentHash=current===null?null:hash(current);
      if(command!=='status' && ![f.originalHash,f.patchedHash,f.pendingPatchedHash].includes(currentHash)) throw new Error(`File changed after integration; refusing to overwrite: ${f.path}`);
      if(f.originalHash!==null) {
        const saved=path.join(backup,`${path.basename(f.path)}.original`);await regular(saved);
        if(hash(await fs.readFile(saved,'utf8'))!==f.originalHash) throw new Error(`Backup integrity check failed: ${f.path}`);
      }
    }
    if(command==='status') { process.stdout.write(`${JSON.stringify({installed:!!manifest && !manifest.restored,backup,cli:manifest?.cli,registry:manifest?.registry})}\n`); }
    else if(command==='restore') {
      if(!manifest) throw new Error('No integration backup to restore');
      for(const f of manifest.files) {
        const current=hash(await fs.readFile(path.join(root,f.path),'utf8'));
        if(![f.patchedHash,f.originalHash,f.pendingPatchedHash].includes(current)) throw new Error(`File changed after integration; refusing to overwrite: ${f.path}`);
        const saved=path.join(backup,`${path.basename(f.path)}.original`); await regular(saved);
        if(hash(await fs.readFile(saved,'utf8'))!==f.originalHash) throw new Error(`Backup integrity check failed: ${f.path}`);
      }
      for(const f of manifest.files) await write(path.join(root,f.path),await fs.readFile(path.join(backup,`${path.basename(f.path)}.original`),'utf8'));
      for(const f of manifest.resources??[]) {
        const target=await resourcePath(root,f.path);
        if(f.originalHash===null) await fs.unlink(target).catch(error=>{if(error.code!=='ENOENT')throw error;});
        else await write(target,await fs.readFile(path.join(backup,`${path.basename(f.path)}.original`),'utf8'));
      }
      // Preserve backups as evidence; status now reports restored and apply can reuse them.
      manifest.restored=true; await write(manifestPath,JSON.stringify(manifest,null,2));
      process.stdout.write(`Restored original skill and bootstrap; backups retained at ${backup}\n`);
    } else {
      const original=manifest?await Promise.all(files.map(f=>fs.readFile(path.join(backup,`${path.basename(f)}.original`),'utf8'))):await Promise.all(files.map(f=>fs.readFile(path.join(root,f),'utf8')));
      const common=`Native collaboration remains the actual transport. After each successful native send_message or followup_task, record exactly one type:message mirror with the actual sender/recipient roster IDs (leader for the coordinator) and delivered text. Never log a message before sending, fabricate a delivery, or replay a native send merely because mirroring failed. Report recording errors to the leader. Use progress, assignment, blocker, verification, or status only for actual observed work. Recorded status is not live scheduler state. Write event fields and exact delivered text to a UTF-8 JSON file using a file-writing tool; always use --input ABS_JSON, never interpolate delivered text or participant IDs into a shell command. The commands below use PowerShell single-quoted arguments: double embedded apostrophes when replacing a placeholder. Event files are local and may contain the full message: mirror only task-relevant communication; do not include credentials.\nCLI: ${cli}\nRegistry: ${registry}`;
      const registerCommand=psCommand(['node',cli,'register','--registry',registry,'--workspace','<absolute workspace>']);
      const recordCommand=psCommand(['node',cli,'record','--registry',registry,'--input','<absolute payload.json>']);
      const bindCommand=psCommand(['node',cli,'bind','--registry',registry,'--input','<absolute conversation-binding.json>']);
      const coordinatorPayload={workspace:'<absolute workspace>',teamId:'<session_id>',type:'message',from:'leader',to:['<member_id>'],text:'<exact successfully delivered text>'};
      const startup=`### Coordinator-only native sidebar startup\n\nAfter the team has been successfully initialized or resumed and current workspace registration has succeeded, automatically request the native Teammode sidebar without asking the user for a separate "open sidebar" instruction. This is the coordinator's job; members continue their assigned work and do not open panels.\n\n1. Inspect the current session's live tool list for the Teammode plugin tool exposing teammode_open. Use ALL_TOOLS discovery when tools are deferred. Resolve its actual fully qualified tool name and actual input schema; do not guess a namespace or reuse a tool name from a previous session.\n2. If this chat has not already opened or attempted to open the sidebar, invoke that discovered host tool once, using its live schema with explicit {conversationId, workspace, teamId}. Read CODEX_THREAD_ID from the leader chat environment as conversationId; never use child-agent IDs, infer it from a team name, or reuse a different chat identity. workspace is this team’s registered absolute workspace and teamId is its session directory (team.sessionId). If the leader host does not expose a conversation ID, use a stable UUID created once for this chat and retained in this chat’s context; never retrieve another chat’s ID from the global registry. A new chat starts empty. Regenerating a team within this same chat must keep conversationId and pass the new teamId so its earlier history remains attached to this conversation. If the loaded tool only accepts {}, report that the plugin must be refreshed; never invoke the old unscoped tool. Record in the coordinator's chat context that the attempt was made. The initial startup action is once per chat, not once per member, message, status update, poll, or repeated init/resume. Exception: for a regenerated team in the same chat, invoke once with the same conversationId and new teamId even if the panel is already open, so its new members and events join this conversation history. If the panel is already open for this same team, skip the call. If the user has closed it, do not reopen it automatically or steal focus; an explicit user request to reopen permits another call.\n3. If the tool is absent, explain once that the native sidebar tool is not loaded in this session and that the user can refresh or restart Codex to load the installed plugin. If the call fails, report that failure once. Continue the team's work in either case; do not poll for the tool or repeatedly retry the open action.\n4. Do not use a shell, direct stdio/MCP client, standalone browser page, or private API as a substitute for this host tool call. A protocol response from those routes is not evidence of a visible native sidebar. Do not claim that the panel is displayed unless the host/tool evidence confirms it; otherwise report only that opening was requested or that it was unavailable.\n`;
      const section=`\n\n${marker}\n## Teammode native sidebar event mirror\n\n${common}\n\nCoordinator: after successful team initialization or resumption, explicitly register only the current team workspace. Do not scan or register unrelated directories.\nPowerShell register command:\n${registerCommand}\n\nAfter EVERY team initialization or resumption, bind this team to the leader conversation before deciding whether to open a panel. This also applies to regenerated teams while the user has closed the panel. Read the leader CODEX_THREAD_ID and write a UTF-8 JSON file containing {"conversationId":"<leader CODEX_THREAD_ID>","workspace":"<registered absolute workspace>","teamId":"<team.sessionId>"}. Keep the same conversationId throughout this chat; never use a child-agent ID or another chat’s stored identity. Persist the binding with this command (it does not open a panel):\n${bindCommand}\nIf binding fails, report the failure and do not claim that this team’s conversation history was attached. Never delete its records.\n\n${startup}\nAfter a successful native delivery, write the following payload to a task-owned scratch JSON file, replacing the placeholders, and execute the mirror command with that absolute file path. Record actual assignments, verification results and progress likewise.\nPayload JSON:\n\`\`\`json\n${JSON.stringify(coordinatorPayload,null,2)}\n\`\`\`\nPowerShell mirror command:\n${recordCommand}\n\nFor conversation-bound teams, archive completed members and teams but retain their team directories and ui-events forever unless the user explicitly requests deletion; never automatically delete a bound team. This overrides the upstream archive/delete cleanup instruction because retained records are this conversation’s durable history. Never migrate unrelated historical teams into a new chat.\n\nBootstrap prompts generated by team-guide.mjs include the member's identity and paths. Missing historical messages remain missing; never infer them from activity or team lifecycle logs.\n<!-- teammode-ui:end -->\n`;
      if(original[0].includes(marker)) throw new Error('Existing untracked integration marker; inspect before applying');
      const signature='export function buildMemberPrompt(team, id) {';
      if(original[1].split(signature).length!==2) throw new Error('Unsupported team-guide.mjs: unique buildMemberPrompt signature not found');
      const languageSource=await fs.readFile(new URL('./team-language.mjs',import.meta.url),'utf8');
      const chineseCommon=`原生协作工具仍是真正的通信方式。每次原生消息成功送达后，恰好记录一次 type:message 镜像，使用实际成员 ID、收件人及原文。不得提前记录、伪造送达，或因为镜像失败而重发原生消息。记录失败时向主协调者报告。进展、分派、阻塞和验证也只记录实际观察到的工作；已记录状态不是实时调度状态。使用文件写入工具创建 UTF-8 JSON，再通过 --input ABS_JSON 记录；不要把消息正文或身份插入 shell 命令。镜像只包含任务相关内容，不记录凭据。\nCLI: ${cli}\nRegistry: ${registry}`;
      const wrapper=`\n\n// Teammode UI mirror integration; original source preserved in .teammode-ui-backup.\nimport { dirname as teammodeUiDirname, join as teammodeUiJoin } from 'node:path';\nexport function buildMemberPrompt(team, id) {\n  buildMemberPromptWithoutUi(team, id);\n  const original = buildChineseMemberPrompt(team, id);\n  const workspace = team.paths?.dir ? teammodeUiDirname(teammodeUiDirname(teammodeUiDirname(team.paths.dir))) : '<registered absolute workspace>';\n  const payloadPath = teammodeUiJoin(workspace, 'work', 'teammode-ui-event-' + encodeURIComponent(id) + '.json');\n  const quote = value => "'" + String(value).replaceAll("'", "''") + "'";\n  const command = '& ' + ['node', ${JSON.stringify(cli)}, 'record', '--registry', ${JSON.stringify(registry)}, '--input', payloadPath].map(quote).join(' ');\n  const payload = { workspace, teamId: team.sessionId, type: 'message', from: id, to: ['<recipient_id>'], text: '<exact successfully delivered text>' };\n  return original + '\\n\\n' + ${JSON.stringify(chineseCommon)} + '\\n原生消息成功送达后，将实际收件人与原文写入以下文件：' + payloadPath + '\\nPayload JSON:\\n\`\`\`json\\n' + JSON.stringify(payload, null, 2) + '\\n\`\`\`\\nPowerShell mirror command:\\n' + command + '\\n先阅读以下技能中的 Standalone Codex host compatibility 部分：' + ${JSON.stringify(path.join(root,'SKILL.md'))} + '。它适用于本手册。只执行自己的成员任务，不接管主协调者流程；未经用户明确授权，不创建下级成员。';\n}\n`;
      const mirrorException='Swarm exception: for a Swarm post, record post-result delivered only after native success; the snapshot derives exactly one public message from that post. Do not additionally call event.mjs record for the same text. The legacy one-message mirror rule applies only to non-Swarm messages.';
      const lifecycleSection=section.replace(common,common+'\n'+mirrorException).replace('<!-- teammode-ui:end -->',`${lifecycleGuidance(registry)}\n${swarmGuidance(registry)}\n<!-- teammode-ui:end -->`);
      const lifecycleWrapper=wrapper.replace(JSON.stringify(chineseCommon),JSON.stringify(chineseCommon+'\nSwarm 例外：Swarm post 在 native 成功后仅 post-result delivered，快照从帖子派生一次公共消息；同文不得再 event.mjs record。非 Swarm 消息仍按前述单次镜像流程。\n\n'+memberLifecycleGuidance+'\n\n'+memberSwarmGuidance(root)));
      const patched=[localizeTeamSkill(original[0])+lifecycleSection,original[1].replace(signature,'function buildMemberPromptWithoutUi(team, id) {').replace('export function buildGuide(team) {','function buildGuideWithoutUi(team) {')+'\n'+languageSource+'\nexport function buildGuide(team) { return buildChineseGuide(team); }\n'+lifecycleWrapper];
      const resources=await swarmResources();
      // Validate every resource before creating any backup or writing a target.
      const resourceOriginals=await Promise.all(resourceFiles.map(async file=>optionalText(await resourcePath(root,file))));
      if(manifest) {
        if(manifest.cli!==cli || manifest.registry!==registry) throw new Error('Integration paths changed; restore and inspect backup before changing configuration');
        for(let i=0;i<files.length;i++) {
          if(hash(original[i])!==manifest.files[i].originalHash) throw new Error('Backup integrity check failed');
          const current=hash(await fs.readFile(path.join(root,files[i]),'utf8'));
          if(![manifest.files[i].originalHash,manifest.files[i].patchedHash,manifest.files[i].pendingPatchedHash].includes(current)) throw new Error(`File changed after integration; refusing to overwrite: ${files[i]}`);
        }
      } else {
        await fs.mkdir(backup,{recursive:true});
        for(let i=0;i<files.length;i++) await saveOriginal(path.join(backup,`${path.basename(files[i])}.original`),original[i]);
        manifest={version:1,cli,registry,createdAt:new Date().toISOString(),files:files.map((file,i)=>({path:file,originalHash:hash(original[i]),patchedHash:hash(patched[i])}))};
        await write(manifestPath,JSON.stringify(manifest,null,2));
      }
      if(!manifest.resources) {
        manifest.resources=[];
        for(const [index,file] of resourceFiles.entries()) {
          const content=resourceOriginals[index];
          if(content!==null) await saveOriginal(path.join(backup,`${path.basename(file)}.original`),content);
          manifest.resources.push({path:file,originalHash:content===null?null:hash(content),patchedHash:hash(resources[file])});
        }
      }
      manifest.version=2;
      manifest.files.forEach((file,i)=>{file.pendingPatchedHash=hash(patched[i]);});
      manifest.resources.forEach(file=>{file.pendingPatchedHash=hash(resources[file.path]);});
      await write(manifestPath,JSON.stringify(manifest,null,2));
      for(let i=0;i<files.length;i++) await write(path.join(root,files[i]),patched[i]);
      for(const file of manifest.resources) {
        const target=await resourcePath(root,file.path);await fs.mkdir(path.dirname(target),{recursive:true});await write(target,resources[file.path]);
        file.patchedHash=file.pendingPatchedHash;delete file.pendingPatchedHash;
      }
      manifest.files.forEach((file,i)=>{file.patchedHash=hash(patched[i]);delete file.pendingPatchedHash;});
      manifest.restored=false; await write(manifestPath,JSON.stringify(manifest,null,2));
      process.stdout.write(`Integrated skill and member bootstrap; verified backups at ${backup}\n`);
    }
  } finally { await fs.rmdir(lock); }
} catch(error) { process.stderr.write(`Teammode UI integration: ${error.message}\n`); process.exitCode=1; }
