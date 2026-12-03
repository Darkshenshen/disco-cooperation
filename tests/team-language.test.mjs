import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL,fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { localizeTeamSkill,buildChineseGuide,buildChineseMemberPrompt } from '../scripts/team-language.mjs';
test('Chinese guidance replaces old English mandates even in Windows line endings',()=>{
  const old="All member-to-member and member-to-leader traffic is in English; when the END user addresses a\r\nmember, that member replies in the user's own language.\r\n- Member communication stays English unless the user explicitly requests otherwise; user-facing\r\n  replies follow the user's language.";
  const result=localizeTeamSkill(old);assert.doesNotMatch(result,/traffic is in English|stays English/);assert.match(result,/默认使用中文/);
  const team={teamName:'中文团队',sessionId:'test',transport:'multi_agent_v2',members:[{id:'A',focus:'测试',agentPath:'/root/test'}],paths:{guide:'guide.md',team:'team.json'}};
  assert.match(buildChineseGuide(team),/成员手册/);assert.match(buildChineseMemberPrompt(team,'A'),/默认使用中文/);
});
const skillRoot=process.env.TEAMMODE_SKILL_ROOT||path.join(os.homedir(),'.codex','skills','teammode');
test('installed team defaults and controlled language migration preserve historical text',async t=>{
  const statePath=path.join(skillRoot,'scripts/team-state.mjs');
  if(!await fs.stat(statePath).catch(()=>null)){t.skip('installed teammode skill is unavailable');return;}
  const model=await import(pathToFileURL(statePath));
  const initial=model.buildTeam({teamName:'中文团队',sessionName:'中文协作',sessionId:'language-test',transport:'multi_agent_v2'});
  assert.equal(initial.communication.memberLanguage,'chinese');
  const base=fileURLToPath(new URL('../../../work/teammode-ui-run/',import.meta.url));await fs.mkdir(base,{recursive:true});
  const cwd=await fs.mkdtemp(path.join(base,'language-'));t.after(()=>fs.rm(cwd,{recursive:true,force:true}));
  const dir=path.join(cwd,'.omo/teams/language-test');await fs.mkdir(dir,{recursive:true});
  const historical={ts:'2026-01-01T00:00:00.000Z',event:'created',detail:'Original English history stays original'};
  initial.communication.memberLanguage='english';initial.log=[historical];initial.paths={dir,team:path.join(dir,'team.json'),guide:path.join(dir,'guide.md'),artifacts:path.join(dir,'artifacts')};
  await fs.writeFile(initial.paths.team,JSON.stringify(initial));
  await promisify(execFile)(process.execPath,[path.join(skillRoot,'scripts/team.mjs'),'set-language','--team','language-test','--language','chinese'],{cwd});
  const migrated=JSON.parse(await fs.readFile(initial.paths.team,'utf8'));
  assert.equal(migrated.communication.memberLanguage,'chinese');assert.deepEqual(migrated.log[0],historical);
  assert.equal(migrated.log.at(-1).event,'set-language');
  assert.match(await fs.readFile(initial.paths.guide,'utf8'),/成员手册/);
});
