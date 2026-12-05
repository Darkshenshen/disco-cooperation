import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const exec=promisify(execFile);
const root=fileURLToPath(new URL('../',import.meta.url));
const cli=path.join(root,'scripts/integrate-skill.mjs');
async function fixture(t) {
  const base=path.join(root,'work');await fs.mkdir(base,{recursive:true});
  const dir=await fs.mkdtemp(path.join(base,'swarm-install-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  await fs.mkdir(path.join(dir,'scripts'));await fs.mkdir(path.join(dir,'references'));
  await fs.writeFile(path.join(dir,'SKILL.md'),'# User skill\n');
  await fs.writeFile(path.join(dir,'scripts/team-guide.mjs'),'export function buildMemberPrompt(team, id) { return id; }\n');
  return {dir,run:command=>exec(process.execPath,[cli,command,'--skill-root',dir])};
}
test('Swarm installs as one existing entry with reversible resources and executable bootstrap',async t=>{
  const {dir,run}=await fixture(t);const reference=path.join(dir,'references/teammode-swarm.md');
  await fs.writeFile(reference,'Existing local reference\n');
  await run('apply');
  const first=await fs.readFile(reference,'utf8');assert.notEqual(first,'Existing local reference\n');
  assert.ok(await fs.stat(path.join(dir,'references/swarm-protocol.md')));
  const prompt=(await import(pathToFileURL(path.join(dir,'scripts/team-guide.mjs')))).buildMemberPrompt({sessionId:'test',paths:{dir:path.join(dir,'.omo/teams/test')},members:[]},'B');
  assert.ok(prompt.includes(reference),'bootstrap must resolve installed mode reference');
  assert.match(await fs.readFile(path.join(dir,'SKILL.md'),'utf8'),/references\/teammode-swarm\.md/);
  await run('apply');assert.equal(await fs.readFile(reference,'utf8'),first);
  await run('restore');assert.equal(await fs.readFile(reference,'utf8'),'Existing local reference\n');
  assert.equal(await fs.stat(path.join(dir,'references/swarm-protocol.md')).catch(()=>null),null);
  await run('apply');assert.equal(await fs.readFile(reference,'utf8'),first);
});
test('Swarm resource local edits block both upgrade and restore before altering other files',async t=>{
  const {dir,run}=await fixture(t);await run('apply');
  const skill=await fs.readFile(path.join(dir,'SKILL.md'),'utf8');
  const resource=path.join(dir,'references/teammode-swarm.md');await fs.appendFile(resource,'\nUser changes\n');
  await assert.rejects(run('apply'),/changed after integration/i);await assert.rejects(run('restore'),/changed after integration/i);
  assert.equal(await fs.readFile(path.join(dir,'SKILL.md'),'utf8'),skill);
  assert.match(await fs.readFile(resource,'utf8'),/User changes/);
});
test('resource preflight failure and interrupted backup creation are recoverable',async t=>{
  const {dir,run}=await fixture(t);const reference=path.join(dir,'references/teammode-swarm.md');
  await fs.writeFile(reference,'Existing reference\n');
  const invalid=path.join(dir,'references/swarm-protocol.md');await fs.mkdir(invalid);
  await assert.rejects(run('apply'));
  assert.equal(await fs.readFile(path.join(dir,'SKILL.md'),'utf8'),'# User skill\n');
  await fs.rmdir(invalid);
  // A crash after writing this matching backup must permit a safe retry.
  const backup=path.join(dir,'.teammode-ui-backup');await fs.mkdir(backup,{recursive:true});
  await fs.writeFile(path.join(backup,'teammode-swarm.md.original'),'Existing reference\n');
  await run('apply');await run('restore');
  assert.equal(await fs.readFile(reference,'utf8'),'Existing reference\n');
});
test('relocated install package runs Swarm and integration without source checkout dependencies',async t=>{
  const {dir}=await fixture(t);const packaged=path.join(dir,'relocated-plugin');
  await fs.cp(path.join(root,'dist/marketplace/plugins/teammode-ui'),packaged,{recursive:true});
  const packagedCli=path.join(packaged,'scripts/integrate-skill.mjs');
  assert.ok(await fs.stat(packagedCli).catch(()=>null),'release package must include integration CLI');
  await exec(process.execPath,[packagedCli,'apply','--skill-root',dir]);
  const skill=await fs.readFile(path.join(dir,'SKILL.md'),'utf8');
  assert.ok(skill.includes(path.join(packaged,'scripts/swarm.mjs')));
  assert.equal(await fs.stat(path.join(packaged,'skills/teammode-swarm/SKILL.md')).catch(()=>null),null,'no competing discoverable entry');
  const workspace=path.join(dir,'workspace'),teamId='release-test',conversationId='release-chat';
  const teamDir=path.join(workspace,'.omo/teams',teamId);await fs.mkdir(teamDir,{recursive:true});
  await fs.writeFile(path.join(teamDir,'team.json'),JSON.stringify({sessionId:teamId,teamName:'安装包验证',status:'active',transport:'multi_agent_v2',members:[],log:[]}));
  const registry=path.join(dir,'registry.json');
  const {createStore}=await import(pathToFileURL(path.join(packaged,'src/store.mjs')));
  const store=createStore({registryPath:registry});await store.registerWorkspace(workspace);await store.bindConversation({workspace,teamId,conversationId});
  const input=path.join(dir,'input.json');await fs.writeFile(input,JSON.stringify({workspace,teamId,conversationId,actorId:'leader',goal:'安装包独立执行验证'}));
  const result=await exec(process.execPath,[path.join(packaged,'scripts/swarm.mjs'),'init','--registry',registry,'--input',input]);
  assert.doesNotThrow(()=>JSON.parse(result.stdout));
  await exec(process.execPath,[packagedCli,'restore','--skill-root',dir]);
});
