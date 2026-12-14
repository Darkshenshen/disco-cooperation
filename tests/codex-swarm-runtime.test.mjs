import {createCodexSwarmStore} from '../src/codex-swarm-store.mjs';
import {graphEdges} from '../ui/graph.js';

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const exec = promisify(execFile);
const source = fileURLToPath(new URL('../skills/disco-cooperation/scripts/', import.meta.url));

async function fixture(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'codex-swarm-runtime-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const scripts = path.join(root, 'skill', 'scripts'), workspace = path.join(root, 'workspace');
  await fs.mkdir(workspace); await fs.cp(source, scripts, { recursive: true });
  const { createSwarmRuntime } = await import(pathToFileURL(path.join(scripts, 'runtime.mjs')));
  let now = Date.parse('2026-12-05T00:00:00Z');
  const api = createSwarmRuntime({ now: () => now });
  const initial = { workspace, conversationId: 'chat-one', actorId: 'leader', goal: '独立完成目标' };
  const session = await api.run('init', initial);
  const scope = { workspace, conversationId: initial.conversationId, teamId: session.teamId };
  const run = (cmd, input = {}) => api.run(cmd, { ...scope, ...input });
  const add = (memberId = 'A') => run('add-member', { actorId: 'leader', memberId, role: '实现', taskName: `worker_${memberId.toLowerCase()}`, plannedAgentPath: `/root/worker_${memberId}` });
  const task = (taskId = 'task-a', ownerId = 'A', writeScopes = ['output.txt'], dependencies = []) => run('add-task', { actorId: 'leader', taskId, ownerId, title: '交付', acceptance: '独立验收', writeScopes, dependencies });
  const dispatch = async (taskId = 'task-a', memberId = 'A', dispatchId = 'dispatch-a') => {
    const check = await run('life-check', { memberId, nativeNotSpawned: true });
    const reserved = await run('reserve', { actorId: 'leader', taskId, dispatchId, checkId: check.checkId });
    await run('bind-agent', { actorId: 'leader', memberId, agentPath: `/root/worker_${memberId}`, nativeSucceeded: true, evidence: '原生 spawn 返回成功身份' });
    await run('life-start', { memberId, dispatchId, checkId: check.checkId, nativeSucceeded: true });
    await run('dispatch-confirm', { actorId: 'leader', taskId, dispatchId, nativeSucceeded: true });
    return { check, reserved };
  };
  const complete = async (memberId = 'A', dispatchId = 'dispatch-a') => {
    const handoffPath = path.join(session.artifactsDir, `${memberId}.md`); await fs.writeFile(handoffPath, '已完成；验证通过；等待独立验收');
    return run('life-complete', { memberId, dispatchId, nativeFinalConfirmed: true, handoffPath });
  };
  return { root, scripts, workspace, api, initial, scope, session, run, add, task, dispatch, complete, advance: ms => now += ms };
}

test('standalone copied scripts bootstrap with explicit scope and no external registry', async t => {
  const f = await fixture(t);
  assert.equal(f.session.conversationId, 'chat-one');
  assert.ok(f.session.teamId); assert.equal(f.session.plan.goal, '独立完成目标');
  assert.equal(f.session.teamDir, path.join(f.workspace, '.codex-swarm', 'teams', f.session.teamId));
  assert.deepEqual(await fs.readdir(f.workspace), ['.codex-swarm']);
  const cliInput = path.join(f.root, 'input.json'); await fs.writeFile(cliInput, JSON.stringify(f.initial));
  const { stdout } = await exec(process.execPath, [path.join(f.scripts, 'swarm.mjs'), 'init', '--input', cliInput], { cwd: f.root, env: { ...process.env, CODEX_THREAD_ID: 'wrong', CHAT_ID: 'wrong' } });
  assert.equal(JSON.parse(stdout).teamId, f.session.teamId);
  for (const input of [{ ...f.initial, conversationId: undefined }, { ...f.initial, workspace: undefined }]) await assert.rejects(f.api.run('init', input));
  await assert.rejects(exec(process.execPath, [path.join(f.scripts, 'swarm.mjs'), 'status', '--registry', path.join(f.root, 'registry.json'), '--input', cliInput]));
});

test('concurrent init is idempotent and cannot take over another conversation team', async t => {
  const f = await fixture(t), sessions = await Promise.all(Array.from({ length: 8 }, () => f.api.run('init', f.initial)));
  assert.ok(sessions.every(s => s.teamId === f.session.teamId));
  await assert.rejects(f.api.run('init', { ...f.initial, teamId: f.session.teamId, conversationId: 'chat-two' }));
  await assert.rejects(f.api.run('init', { ...f.initial, goal: '替换目标' }));
  const other = await f.api.run('init', { ...f.initial, conversationId: 'chat-two' });
  assert.notEqual(other.teamId, f.session.teamId);
  for (const cmd of ['status', 'board']) await assert.rejects(f.run(cmd, { actorId: 'leader', conversationId: 'chat-two' }));
  await assert.rejects(f.run('add-member', { actorId: 'leader', conversationId: 'chat-two', memberId: 'X', role: '实现', taskName: 'x' }));
});

test('planned member path is separate from actual binding and cannot start before native success', async t => {
  const f = await fixture(t), member = await f.add(); await f.task();
  assert.equal(member.agentPath, null); assert.equal(member.plannedAgentPath, '/root/worker_A');
  const check = await f.run('life-check', { memberId: 'A', nativeNotSpawned: true });
  await assert.rejects(f.run('life-start', { memberId: 'A', checkId: check.checkId, dispatchId: 'd', nativeSucceeded: true }));
  await assert.rejects(f.run('bind-agent', { actorId: 'leader', memberId: 'A', agentPath: '/root/worker_A', evidence: '没有真实成功' }));
  const bound = await f.run('bind-agent', { actorId: 'leader', memberId: 'A', agentPath: '/root/actual_A', nativeSucceeded: true, evidence: '原生返回' });
  assert.equal(bound.agentPath, '/root/actual_A'); assert.equal(bound.plannedAgentPath, '/root/worker_A');
  await assert.rejects(f.run('bind-agent', { actorId: 'leader', memberId: 'A', agentPath: '/root/replaced', nativeSucceeded: true, evidence: '不可改写' }));
  await f.run('life-start', { memberId: 'A', checkId: check.checkId, dispatchId: 'd', nativeSucceeded: true });
});

test('concurrent dispatch issues one permission and unknown native results stay reserved', async t => {
  const f = await fixture(t); await f.add(); await f.task();
  const checks = await Promise.all(Array.from({ length: 6 }, () => f.run('life-check', { memberId: 'A', nativeNotSpawned: true })));
  assert.equal(checks.filter(c => c.decision === 'reuse').length, 1);
  const check = checks.find(c => c.checkId);
  const input = { actorId: 'leader', taskId: 'task-a', dispatchId: 'dispatch-a', checkId: check.checkId };
  const reserved = await Promise.all(Array.from({ length: 6 }, () => f.run('reserve', input)));
  assert.equal(reserved.filter(r => r.dispatchAuthorized).length, 1);
  await assert.rejects(f.run('life-cancel', { memberId: 'A', checkId: check.checkId }));
  await assert.rejects(f.run('dispatch-cancel', { actorId: 'leader', taskId: 'task-a', dispatchId: 'dispatch-a' }));
  await assert.rejects(f.run('life-retire', { memberId: 'A', reason: '结果未知' }));
  assert.equal((await f.run('status', { actorId: 'leader' })).tasks[0].status, 'reserved');
});

test('independent acceptance unlocks dependencies and changed actual files invalidate old versions', async t => {
  const f = await fixture(t); await f.add(); await f.add('B'); await f.task(); await f.task('task-b', 'B', ['next.txt'], ['task-a']);
  const b = await f.run('life-check', { memberId: 'B', nativeNotSpawned: true });
  await assert.rejects(f.run('reserve', { actorId: 'leader', taskId: 'task-b', dispatchId: 'dispatch-b', checkId: b.checkId }), /依赖/);
  await f.dispatch(); await fs.writeFile(path.join(f.workspace, 'output.txt'), '版本一');
  await f.run('post',{actorId:'A',postId:'ready',to:['leader'],text:'版本一已经通过测试，请验收。'});
  await f.run('post-result',{actorId:'A',postId:'ready',recipientId:'leader',outcome:'delivered',evidence:'测试回执'});
  await f.run('submit', { actorId: 'A', taskId: 'task-a', dispatchId: 'dispatch-a', submissionId: 'submission-a', files: ['output.txt'], evidence: '测试通过' });
  await assert.rejects(f.run('accept', { actorId: 'A', taskId: 'task-a', submissionId: 'submission-a', evidence: '自验' }));
  await f.complete(); await f.run('accept', { actorId: 'leader', taskId: 'task-a', submissionId: 'submission-a', evidence: '独立复核真实产物' });
  assert.equal((await f.run('reserve', { actorId: 'leader', taskId: 'task-b', dispatchId: 'dispatch-b', checkId: b.checkId })).dispatchAuthorized, true);
  await fs.writeFile(path.join(f.workspace, 'output.txt'), '版本二');
  const status = await f.run('status', { actorId: 'leader' });
  assert.equal(status.tasks[0].effectiveStatus, 'needs-changes'); assert.ok(status.tasks[1].invalidated);
});

test('one hour retirement begins at final and never retires a running agent', async t => {
  const f = await fixture(t); await f.add(); await f.task(); await f.dispatch(); f.advance(7200000);
  assert.equal((await f.run('life-check', { memberId: 'A', context: { source: 'host', reliable: true, used: 99, limit: 100 } })).decision, 'blocked_running');
  await f.complete(); f.advance(3599999);
  const check = await f.run('life-check', { memberId: 'A' }); assert.equal(check.decision, 'reuse'); assert.equal(check.context.status, 'unknown');
  await f.run('life-cancel', { memberId: 'A', checkId: check.checkId, nativeNotDispatched: true }); f.advance(1);
  const retired = await f.run('life-check', { memberId: 'A' }); assert.equal(retired.reason, 'idle_timeout'); assert.equal(retired.decision, 'new_identity_required');
  await assert.rejects(f.run('life-start', { memberId: 'A', dispatchId: 'new', checkId: check.checkId, nativeSucceeded: true }));
  await f.add('A2'); await assert.rejects(f.run('bind-agent', { actorId: 'leader', memberId: 'A2', agentPath: '/root/worker_A', nativeSucceeded: true, evidence: '复用旧身份' }));
});

test('context retirement uses reliable host metrics; missing data remains unknown', async t => {
  const f = await fixture(t); await f.add(); await f.task(); await f.dispatch(); await f.complete();
  const check = await f.run('life-check', { memberId: 'A', context: { reliable: false, used: 999, limit: 100 } });
  assert.equal(check.context.status, 'unknown'); assert.equal(check.decision, 'reuse');
  await f.run('life-cancel', { memberId: 'A', checkId: check.checkId, nativeNotDispatched: true });
  await assert.rejects(f.run('life-check', { memberId: 'A', context: { source: 'estimate', reliable: true, used: 80, limit: 100 } }));
  assert.equal((await f.run('life-check', { memberId: 'A', context: { source: 'host', reliable: true, used: 80, limit: 100 } })).reason, 'context_threshold');
});

test('context threshold cannot retire a planned member before real final and handoff', async t => {
  const f = await fixture(t); await f.add();
  const ready = await f.run('life-check', { memberId: 'A', nativeNotSpawned: true, context: { source: 'host', reliable: true, used: 80, limit: 100 } });
  assert.equal(ready.decision, 'reuse'); assert.equal(ready.status, 'ready'); assert.equal(ready.agentPath, null);
  assert.equal(ready.context.status, 'known'); assert.equal(ready.context.ratio, 0.8);
  await f.run('life-cancel', { memberId: 'A', checkId: ready.checkId, nativeNotDispatched: true });
  await f.task(); await f.dispatch();
  assert.equal((await f.run('life-check', { memberId: 'A', context: { source: 'host', reliable: true, used: 80, limit: 100 } })).decision, 'blocked_running');
  await f.complete();
  const completed = await f.run('life-check', { memberId: 'A', context: { source: 'host', reliable: true, used: 80, limit: 100 } });
  assert.equal(completed.reason, 'context_threshold'); assert.equal(completed.decision, 'new_identity_required');
});

test('old state and internal paths cannot be used as output or bootstrap state', async t => {
  const f = await fixture(t); await fs.mkdir(path.join(f.workspace, '.omo')); await fs.writeFile(path.join(f.workspace, '.omo', 'sentinel'), 'untouched'); await f.add();
  for (const writeScopes of [['.omo/old'], ['.codex-swarm/teams'], ['.git/config'], ['../escape']]) await assert.rejects(f.task('forbidden', 'A', writeScopes));
  await assert.rejects(f.api.run('init', { ...f.initial, workspace: path.join(f.workspace, '.omo') }));
  assert.equal(await fs.readFile(path.join(f.workspace, '.omo', 'sentinel'), 'utf8'), 'untouched');
  const teamFile = path.join(f.session.teamDir, 'team.json'), linked = path.join(f.root, 'linked.json'); await fs.link(teamFile, linked);
  await assert.rejects(f.run('status', { actorId: 'leader' }));
});

test('public posts record real delivery receipts; pending and unknown do not count as delivered', async t => {
  const f = await fixture(t); await f.add();
  const post = await f.run('post', { actorId: 'leader', postId: 'post-a', to: ['A'], text: '请核对交付' });
  assert.equal(post.deliveries.A.outcome, 'pending');
  await f.run('post-result', { actorId: 'leader', postId: 'post-a', recipientId: 'A', outcome: 'unknown', evidence: '工具未返回' });
  const state = await f.run('status', { actorId: 'leader' }); assert.equal(state.events.filter(e => e.type === 'message').length, 0);
  await f.run('post-result', { actorId: 'leader', postId: 'post-a', recipientId: 'A', outcome: 'delivered', evidence: '原生 send_message 成功' });
  assert.equal((await f.run('status', { actorId: 'leader' })).events.filter(e => e.type === 'message').length, 1);
});

test('initialization recovers an interrupted team/index/plan sequence without changing team identity', async t => {
  const f = await fixture(t);
  const { createSession } = await import(pathToFileURL(path.join(f.scripts, 'session.mjs')));
  const input = { ...f.initial, conversationId: 'interrupted-chat', teamId: 'partial-team' };
  const partial = await createSession().run('init', input);
  const teamFile = path.join(partial.teamDir, 'team.json'), before = await fs.readFile(teamFile, 'utf8');
  await fs.unlink(path.join(f.workspace, '.codex-swarm', 'conversations', 'interrupted-chat.json'));
  const recovered = await f.api.run('init', input);
  assert.equal(recovered.teamId, 'partial-team'); assert.equal(recovered.plan.goal, input.goal);
  assert.equal(await fs.readFile(teamFile, 'utf8'), before);
  assert.equal((await f.run('status', { actorId: 'leader' })).goal, f.initial.goal);
});

test('parallel generations and separate conversations keep every exact index binding', async t => {
  const f = await fixture(t);
  const inputs = Array.from({ length: 6 }, (_, i) => ({ ...f.initial, conversationId: i < 3 ? 'chat-one' : 'chat-two', teamId: `generation-${i}` }));
  const booted = await Promise.all(inputs.map(input => f.api.run('init', input)));
  assert.equal(new Set(booted.map(x => x.teamId)).size, 6);
  const one = JSON.parse(await fs.readFile(path.join(f.workspace, '.codex-swarm', 'conversations', 'chat-one.json'), 'utf8'));
  const two = JSON.parse(await fs.readFile(path.join(f.workspace, '.codex-swarm', 'conversations', 'chat-two.json'), 'utf8'));
  assert.deepEqual(new Set(one.teamIds), new Set([f.scope.teamId, 'generation-0', 'generation-1', 'generation-2']));
  assert.deepEqual(new Set(two.teamIds), new Set(['generation-3', 'generation-4', 'generation-5']));
  await fs.writeFile(path.join(booted[3].teamDir, 'team.json'), 'corrupted other conversation');
  assert.equal((await f.run('status', { actorId: 'leader' })).goal, f.initial.goal);
  await assert.rejects(f.run('life-check', { memberId: 'A', conversationId: 'chat-two' }));
});

test('same-conversation generations serialize conflicting file ownership', async t => {
  const f = await fixture(t); await f.add(); await f.task();
  const next = await f.api.run('init', { ...f.initial, teamId: 'generation-two' });
  const nextRun = (cmd, input) => f.api.run(cmd, { ...next.scope, ...input });
  await nextRun('add-member', { actorId: 'leader', memberId: 'B', taskName: 'worker_b', role: '实现' });
  await nextRun('add-task', { actorId: 'leader', taskId: 'task-b', ownerId: 'B', title: '冲突文件', acceptance: '复核', writeScopes: ['output.txt'], dependencies: [] });
  const a = await f.run('life-check', { memberId: 'A', nativeNotSpawned: true });
  const b = await nextRun('life-check', { memberId: 'B', nativeNotSpawned: true });
  const results = await Promise.allSettled([
    f.run('reserve', { actorId: 'leader', taskId: 'task-a', dispatchId: 'dispatch-a', checkId: a.checkId }),
    nextRun('reserve', { actorId: 'leader', taskId: 'task-b', dispatchId: 'dispatch-b', checkId: b.checkId })
  ]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.match(results.find(r => r.status === 'rejected').reason.message, /范围冲突/);
});

test('recovery after actual binding resumes local confirmations without authorizing another spawn', async t => {
  const f = await fixture(t); await f.add(); await f.task();
  const check = await f.run('life-check', { memberId: 'A', nativeNotSpawned: true });
  const reservation = { actorId: 'leader', taskId: 'task-a', dispatchId: 'dispatch-a', checkId: check.checkId };
  await f.run('reserve', reservation);
  await f.run('bind-agent', { actorId: 'leader', memberId: 'A', agentPath: '/root/worker_A', nativeSucceeded: true, evidence: '恢复已返回成功的创建' });
  await assert.rejects(f.run('reserve', reservation));
  await f.run('life-start', { memberId: 'A', checkId: check.checkId, dispatchId: 'dispatch-a', nativeSucceeded: true });
  assert.equal((await f.run('dispatch-confirm', { actorId: 'leader', taskId: 'task-a', dispatchId: 'dispatch-a', nativeSucceeded: true })).status, 'running');
});

test('every copied runtime import resolves inside the skill or Node built-ins', async t => {
  const f = await fixture(t), files = (await fs.readdir(f.scripts)).filter(name => name.endsWith('.mjs'));
  assert.equal(files.length, 6);
  for (const file of files) {
    const sourceText = await fs.readFile(path.join(f.scripts, file), 'utf8');
    for (const match of sourceText.matchAll(/from\s+['"]([^'"]+)['"]/gu)) {
      const imported = match[1];
      assert.ok(imported.startsWith('node:') || /^\.\/[a-z-]+\.mjs$/u.test(imported), `${file}: ${imported}`);
      if (imported.startsWith('./')) assert.ok((await fs.stat(path.join(f.scripts, imported))).isFile());
    }
    assert.doesNotMatch(sourceText, /process\.env|DEFAULT_REGISTRY_PATH|\.\.\/src|mcp__teammode/u);
  }
});


test('任务进度不能替代本轮成员互发，有同伴时发给主协调者也不算，实际双向回执才形成两条消息',async t=>{
  const f=await fixture(t);await f.add();await f.add('B');await f.task();await f.task('task-b','B',['b.txt']);
  const store=createCodexSwarmStore();
  const messages=async()=> (await store.getConversationSnapshot(f.scope)).events.filter(e=>e.type==='message');
  const post=(actorId,to,postId,text)=>f.run('post',{actorId,to:[to],postId,text});
  const receipt=(actorId,recipientId,postId,outcome='delivered')=>f.run('post-result',{actorId,recipientId,postId,outcome,evidence:'测试回执'});
  await f.dispatch();await f.dispatch('task-b','B','dispatch-b');
  const board=await f.run('board',{actorId:'A'});
  assert.equal(board.contacts.find(c=>c.id==='B').agentPath,'/root/worker_B');
  await fs.writeFile(path.join(f.workspace,'output.txt'),'成果');
  await fs.writeFile(path.join(f.workspace,'b.txt'),'报告');
  const a={actorId:'A',taskId:'task-a',dispatchId:'dispatch-a',submissionId:'s1',files:['output.txt'],evidence:'已核对输出'};
  const b={actorId:'B',taskId:'task-b',dispatchId:'dispatch-b',submissionId:'s2',files:['b.txt'],evidence:'已核对读取'};
  assert.deepEqual(await messages(),[]);
  await assert.rejects(f.run('submit',a),/成员直发/);
  await post('A','leader','report','目前已完成输出。');await receipt('A','leader','report');
  await post('A','B','question','空结果保留表头，读取能兼容吗？');
  await assert.rejects(f.run('submit',a),/成员直发/);
  await receipt('A','B','question','unknown');
  await assert.rejects(f.run('submit',a),/成员直发/);
  await receipt('A','B','question');
  await f.run('submit',a);await f.run('submit',a);
  await assert.rejects(f.run('submit',b),/成员直发/);
  await post('B','A','reply','可以，已测试只有表头时输出零行。');await receipt('B','A','reply');
  await f.run('submit',b);await f.complete();await f.complete('B','dispatch-b');
  await f.run('accept',{actorId:'leader',taskId:'task-a',submissionId:'s1',evidence:'复核通过'});
  const peer=(await messages()).filter(e=>!e.to.includes('leader'));
  assert.deepEqual(peer.map(e=>[e.from,e.to,e.deliveryStatus]),[['A',['B'],'delivered'],['B',['A'],'delivered']]);
  assert.deepEqual(graphEdges(peer).map(e=>e.count),[1,1]);
});

test('上轮发言和发给自己不能满足本次提交，原生不可用须明确记录原因',async t=>{
  const f=await fixture(t);await f.add();await f.task();
  const send=async (to,postId)=>{
    await f.run('post',{actorId:'A',to:[to],postId,text:'核对结果'});
    await f.run('post-result',{actorId:'A',recipientId:to,postId,outcome:'delivered',evidence:'测试回执'});
  };
  await send('leader','previous');await f.dispatch();await fs.writeFile(path.join(f.workspace,'output.txt'),'成果');
  await send('A','self');
  const submission={actorId:'A',taskId:'task-a',dispatchId:'dispatch-a',submissionId:'s',files:['output.txt'],evidence:'测试完成'};
  await assert.rejects(f.run('submit',submission),/成员直发/);
  await f.run('submit',{...submission,communicationException:'原生工具不可用'});
  const status=await f.run('status',{actorId:'leader'});
  assert.ok(status.events.some(e=>e.type==='blocker'&&e.text.includes('原生工具不可用')));
});
