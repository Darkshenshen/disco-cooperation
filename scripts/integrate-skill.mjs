#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { DEFAULT_REGISTRY_PATH } from '../src/store.mjs';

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
    if(manifest && (manifest.version!==1 || !Array.isArray(manifest.files) || manifest.files.length!==2 || manifest.files.some((f,i)=>f.path!==files[i] || typeof f.originalHash!=='string' || typeof f.patchedHash!=='string'))) throw new Error('Invalid integration backup manifest');
    if(command==='status') { process.stdout.write(`${JSON.stringify({installed:!!manifest && !manifest.restored,backup,cli:manifest?.cli,registry:manifest?.registry})}\n`); }
    else if(command==='restore') {
      if(!manifest) throw new Error('No integration backup to restore');
      for(const f of manifest.files) {
        const current=hash(await fs.readFile(path.join(root,f.path),'utf8'));
        if(current!==f.patchedHash && current!==f.originalHash) throw new Error(`File changed after integration; refusing to overwrite: ${f.path}`);
        const saved=path.join(backup,`${path.basename(f.path)}.original`); await regular(saved);
        if(hash(await fs.readFile(saved,'utf8'))!==f.originalHash) throw new Error(`Backup integrity check failed: ${f.path}`);
      }
      for(const f of manifest.files) await write(path.join(root,f.path),await fs.readFile(path.join(backup,`${path.basename(f.path)}.original`),'utf8'));
      // Preserve backups as evidence; status now reports restored and apply can reuse them.
      manifest.restored=true; await write(manifestPath,JSON.stringify(manifest,null,2));
      process.stdout.write(`Restored original skill and bootstrap; backups retained at ${backup}\n`);
    } else {
      const original=manifest?await Promise.all(files.map(f=>fs.readFile(path.join(backup,`${path.basename(f)}.original`),'utf8'))):await Promise.all(files.map(f=>fs.readFile(path.join(root,f),'utf8')));
      const common=`Native collaboration remains the actual transport. After each successful native send_message or followup_task, record exactly one type:message mirror with the actual sender/recipient roster IDs (leader for the coordinator) and delivered text. Never log a message before sending, fabricate a delivery, or replay a native send merely because mirroring failed. Report recording errors to the leader. Use progress, assignment, blocker, verification, or status only for actual observed work. Recorded status is not live scheduler state. Write event fields and exact delivered text to a UTF-8 JSON file using a file-writing tool; always use --input ABS_JSON, never interpolate delivered text or participant IDs into a shell command. The commands below use PowerShell single-quoted arguments: double embedded apostrophes when replacing a placeholder. Event files are local and may contain the full message: mirror only task-relevant communication; do not include credentials.\nCLI: ${cli}\nRegistry: ${registry}`;
      const registerCommand=psCommand(['node',cli,'register','--registry',registry,'--workspace','<absolute workspace>']);
      const recordCommand=psCommand(['node',cli,'record','--registry',registry,'--input','<absolute payload.json>']);
      const coordinatorPayload={workspace:'<absolute workspace>',teamId:'<session_id>',type:'message',from:'leader',to:['<member_id>'],text:'<exact successfully delivered text>'};
      const startup=`### Coordinator-only native sidebar startup\n\nAfter the team has been successfully initialized or resumed and current workspace registration has succeeded, automatically request the native Teammode sidebar without asking the user for a separate "open sidebar" instruction. This is the coordinator's job; members continue their assigned work and do not open panels.\n\n1. Inspect the current session's live tool list for the Teammode plugin tool exposing teammode_open. Use ALL_TOOLS discovery when tools are deferred. Resolve its actual fully qualified tool name and actual input schema; do not guess a namespace or reuse a tool name from a previous session.\n2. If this chat has not already opened or attempted to open the sidebar, invoke that discovered host tool once, using its live schema (the current teammode_open input is {}). Record in the coordinator's chat context that the attempt was made. The startup action is once per chat, not once per member, message, status update, poll, or repeated init/resume. If the panel is already open, skip the call. If the user has closed it, do not reopen it automatically or steal focus; an explicit user request to reopen permits another call.\n3. If the tool is absent, explain once that the native sidebar tool is not loaded in this session and that the user can refresh or restart Codex to load the installed plugin. If the call fails, report that failure once. Continue the team's work in either case; do not poll for the tool or repeatedly retry the open action.\n4. Do not use a shell, direct stdio/MCP client, standalone browser page, or private API as a substitute for this host tool call. A protocol response from those routes is not evidence of a visible native sidebar. Do not claim that the panel is displayed unless the host/tool evidence confirms it; otherwise report only that opening was requested or that it was unavailable.\n`;
      const section=`\n\n${marker}\n## Teammode native sidebar event mirror\n\n${common}\n\nCoordinator: after successful team initialization or resumption, explicitly register only the current team workspace. Do not scan or register unrelated directories.\nPowerShell register command:\n${registerCommand}\n\n${startup}\nAfter a successful native delivery, write the following payload to a task-owned scratch JSON file, replacing the placeholders, and execute the mirror command with that absolute file path. Record actual assignments, verification results and progress likewise.\nPayload JSON:\n\`\`\`json\n${JSON.stringify(coordinatorPayload,null,2)}\n\`\`\`\nPowerShell mirror command:\n${recordCommand}\n\nBootstrap prompts generated by team-guide.mjs include the member's identity and paths. Missing historical messages remain missing; never infer them from activity or team lifecycle logs.\n<!-- teammode-ui:end -->\n`;
      if(original[0].includes(marker)) throw new Error('Existing untracked integration marker; inspect before applying');
      const signature='export function buildMemberPrompt(team, id) {';
      if(original[1].split(signature).length!==2) throw new Error('Unsupported team-guide.mjs: unique buildMemberPrompt signature not found');
      const wrapper=`\n\n// Teammode UI mirror integration; original source preserved in .teammode-ui-backup.\nimport { dirname as teammodeUiDirname, join as teammodeUiJoin } from 'node:path';\nexport function buildMemberPrompt(team, id) {\n  const original = buildMemberPromptWithoutUi(team, id);\n  const workspace = team.paths?.dir ? teammodeUiDirname(teammodeUiDirname(teammodeUiDirname(team.paths.dir))) : '<registered absolute workspace>';\n  const payloadPath = teammodeUiJoin(workspace, 'work', 'teammode-ui-event-' + encodeURIComponent(id) + '.json');\n  const quote = value => "'" + String(value).replaceAll("'", "''") + "'";\n  const command = '& ' + ['node', ${JSON.stringify(cli)}, 'record', '--registry', ${JSON.stringify(registry)}, '--input', payloadPath].map(quote).join(' ');\n  const payload = { workspace, teamId: team.sessionId, type: 'message', from: id, to: ['<recipient_id>'], text: '<exact successfully delivered text>' };\n  return original + '\\n\\n' + ${JSON.stringify(common)} + '\\nAfter a successful native delivery, write the payload below with actual recipient IDs and delivered text to: ' + payloadPath + '\\nPayload JSON:\\n\`\`\`json\\n' + JSON.stringify(payload, null, 2) + '\\n\`\`\`\\nPowerShell mirror command:\\n' + command + '\\nRead the Standalone Codex host compatibility section of ' + ${JSON.stringify(path.join(root,'SKILL.md'))} + ' before acting; it applies to the generated guide. Perform only your assigned member slice, not the leader workflow. Do not spawn additional agents unless the user explicitly authorizes nested delegation.';\n}\n`;
      const patched=[original[0]+section,original[1].replace(signature,'function buildMemberPromptWithoutUi(team, id) {')+wrapper];
      if(manifest) {
        if(manifest.cli!==cli || manifest.registry!==registry) throw new Error('Integration paths changed; restore and inspect backup before changing configuration');
        for(let i=0;i<files.length;i++) {
          if(hash(original[i])!==manifest.files[i].originalHash) throw new Error('Backup integrity check failed');
          const current=hash(await fs.readFile(path.join(root,files[i]),'utf8'));
          if(current!==manifest.files[i].originalHash && current!==manifest.files[i].patchedHash) throw new Error(`File changed after integration; refusing to overwrite: ${files[i]}`);
        }
      } else {
        await fs.mkdir(backup);
        for(let i=0;i<files.length;i++) await fs.writeFile(path.join(backup,`${path.basename(files[i])}.original`),original[i],{flag:'wx',mode:0o600});
        manifest={version:1,cli,registry,createdAt:new Date().toISOString(),files:files.map((file,i)=>({path:file,originalHash:hash(original[i]),patchedHash:hash(patched[i])}))};
        await write(manifestPath,JSON.stringify(manifest,null,2));
      }
      for(let i=0;i<files.length;i++) await write(path.join(root,files[i]),patched[i]);
      manifest.files.forEach((file,i)=>{file.patchedHash=hash(patched[i]);});
      manifest.restored=false; await write(manifestPath,JSON.stringify(manifest,null,2));
      process.stdout.write(`Integrated skill and member bootstrap; verified backups at ${backup}\n`);
    }
  } finally { await fs.rmdir(lock); }
} catch(error) { process.stderr.write(`Teammode UI integration: ${error.message}\n`); process.exitCode=1; }
