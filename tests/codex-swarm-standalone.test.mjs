import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const source = fileURLToPath(new URL('../skills/disco-cooperation/', import.meta.url));

async function fixture(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'codex-swarm-alone-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const skill = path.join(root, 'installed-skill');
  const workspace = path.join(root, 'workspace');
  const home = path.join(root, 'empty-home');
  await Promise.all([fs.mkdir(workspace), fs.mkdir(home)]);
  await fs.cp(source, skill, { recursive: true });
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(CODEX|TEAMMODE|OMO|NODE_PATH|NODE_OPTIONS)/i.test(key)));
  Object.assign(env, { HOME: home, USERPROFILE: home, CODEX_HOME: home });
  let sequence = 0;
  const call = async (command, input) => {
    const file = path.join(root, `input-${++sequence}.json`);
    await fs.writeFile(file, JSON.stringify(input));
    const { stdout } = await exec(process.execPath, [path.join(skill, 'scripts', 'swarm.mjs'), command, '--input', file], { cwd: home, env });
    return JSON.parse(stdout);
  };
  const boot = await call('init', { workspace, conversationId: 'chat-a', actorId: 'leader', goal: '完成隔离的中文协作任务' });
  const scope = boot.scope;
  const run = (command, extra = {}) => call(command, { ...scope, actorId: 'leader', ...extra });
  const life = (command, memberId, extra = {}) => call(`life-${command}`, { ...scope, memberId, ...extra });
  const add = memberId => run('add-member', { memberId, role: '实施者', taskName: `worker_${memberId.toLowerCase()}` });
  const task = (taskId, ownerId, writeScopes, dependencies = []) => run('add-task', { taskId, ownerId, title: '完成明确交付', acceptance: '产物内容正确且独立复核通过', writeScopes, dependencies });
  // These fixtures simulate native receipts to exercise the local protocol;
  // they do not claim to create a real host agent.
  const dispatch = async (taskId, memberId, dispatchId = `d-${taskId}`) => {
    const check = await life('check', memberId, { nativeNotSpawned: true });
    const reserved = await run('reserve', { taskId, dispatchId, checkId: check.checkId });
    assert.equal(reserved.dispatchAuthorized, true);
    await run('bind-agent', { memberId, agentPath: `/root/worker_${memberId.toLowerCase()}`, nativeSucceeded: true, evidence: '测试夹具：模拟原生创建成功回执' });
    await life('start', memberId, { dispatchId, checkId: check.checkId, nativeSucceeded: true });
    await run('dispatch-confirm', { taskId, dispatchId, nativeSucceeded: true });
    return { dispatchId, checkId: check.checkId };
  };
  const complete = async (memberId, dispatchId) => {
    const handoffPath = path.join(boot.artifactsDir, `${memberId}.md`);
    await fs.writeFile(handoffPath, '结果：完成指定任务。验证：测试夹具已检查文件。未决：等待独立验收。');
    return life('complete', memberId, { dispatchId, nativeFinalConfirmed: true, handoffPath });
  };
  const blocked = async (memberId, extra = {}) => {
    try { await life('check', memberId, extra); assert.fail('expected lifecycle block or retirement'); }
    catch (error) { assert.equal(error.code, 2); return JSON.parse(error.stdout); }
  };
  return { root, skill, workspace, home, boot, scope, call, run, life, add, task, dispatch, complete, blocked };
}

test('copied skill bootstraps outside the repository with empty HOME and no registry', async t => {
  const f = await fixture(t);
  assert.equal(f.scope.conversationId, 'chat-a');
  assert.equal(f.scope.workspace, f.workspace);
  assert.equal(f.boot.teamDir, path.join(f.workspace, '.codex-swarm', 'teams', f.scope.teamId));
  assert.equal(f.boot.artifactsDir, path.join(f.boot.teamDir, 'artifacts'));
  assert.equal((await f.run('status')).goal, '完成隔离的中文协作任务');
  const again = await f.call('init', { workspace: f.workspace, conversationId: 'chat-a', actorId: 'leader', goal: '完成隔离的中文协作任务' });
  assert.deepEqual(again.scope, f.scope);
  assert.deepEqual(await fs.readdir(f.home), []);
  assert.deepEqual(await fs.readdir(f.workspace), ['.codex-swarm']);
});

test('current conversation scope rejects another conversation and corrupted state without overwriting it', async t => {
  const f = await fixture(t);
  await assert.rejects(f.run('status', { conversationId: 'chat-b' }));
  await assert.rejects(f.run('status', { teamId: '../escape' }));
  const other = await f.call('init', { workspace: f.workspace, conversationId: 'chat-b', actorId: 'leader', goal: '另一个会话' });
  assert.notEqual(other.scope.teamId, f.scope.teamId);
  await assert.rejects(f.call('status', { ...other.scope, teamId: f.scope.teamId, actorId: 'leader' }));
  assert.equal((await f.run('status')).goal, '完成隔离的中文协作任务');
  const file = path.join(f.boot.teamDir, 'swarm-state.json');
  const bad = JSON.parse(await fs.readFile(file, 'utf8'));
  bad.conversationId = 'chat-b';
  await fs.writeFile(file, JSON.stringify(bad));
  await assert.rejects(f.run('status'));
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).conversationId, 'chat-b');
});

test('CLI enforces real-binding order, unique reservations and durable unknown outcomes', async t => {
  const f = await fixture(t);
  assert.equal((await f.add('A')).agentPath, null);
  await f.task('one', 'A', ['one.txt']);
  const check = await f.life('check', 'A', { nativeNotSpawned: true });
  const request = { taskId: 'one', checkId: check.checkId, dispatchId: 'd-one' };
  assert.equal((await f.run('reserve', request)).dispatchAuthorized, true);
  assert.equal((await f.run('reserve', request)).dispatchAuthorized, false);
  await assert.rejects(f.life('start', 'A', { checkId: check.checkId, dispatchId: 'd-one', nativeSucceeded: true }));
  await assert.rejects(f.run('bind-agent', { memberId: 'A', agentPath: '/root/a', evidence: '缺少原生成功' }));
  await assert.rejects(f.run('dispatch-cancel', { taskId: 'one', dispatchId: 'd-one' }));
  await assert.rejects(f.life('retire', 'A', { reason: '结果尚未知' }));
  assert.equal((await f.blocked('A')).decision, 'blocked_dispatch');
  assert.equal((await f.run('status')).tasks[0].status, 'reserved');
  await f.run('bind-agent', { memberId: 'A', agentPath: '/root/a', nativeSucceeded: true, evidence: '测试夹具：核实已有成功回执' });
  await f.life('start', 'A', { checkId: check.checkId, dispatchId: 'd-one', nativeSucceeded: true });
  assert.equal((await f.run('dispatch-confirm', { taskId: 'one', dispatchId: 'd-one', nativeSucceeded: true })).status, 'running');
  await assert.rejects(f.run('bind-agent', { memberId: 'A', agentPath: '/root/other', nativeSucceeded: true, evidence: '试图覆盖' }));
});

async function report(f,actorId){
  const postId='report-'+actorId;
  await f.run('post',{actorId,postId,to:['leader'],text:'请核对已生成的版本和依赖。'});
  await f.run('post-result',{actorId,postId,recipientId:'leader',outcome:'delivered',evidence:'测试夹具回执'});
}

test('CLI independent acceptance unlocks dependencies and invalidates changed upstream and downstream files', async t => {
  const f = await fixture(t);
  await f.add('A'); await f.add('B');
  await f.task('one', 'A', ['one.txt']); await f.task('two', 'B', ['two.txt'], ['one']);
  const early = await f.life('check', 'B', { nativeNotSpawned: true });
  await assert.rejects(f.run('reserve', { taskId: 'two', checkId: early.checkId, dispatchId: 'too-early' }), /依赖/);
  await f.life('cancel', 'B', { checkId: early.checkId, nativeNotDispatched: true });
  await f.dispatch('one', 'A');
  await fs.writeFile(path.join(f.workspace, 'one.txt'), '已验证的上游版本');
  await report(f,'A');
  await f.run('submit', { actorId: 'A', taskId: 'one', dispatchId: 'd-one', submissionId: 's-one', files: ['one.txt'], evidence: '实际文件已写入' });
  await assert.rejects(f.run('accept', { actorId: 'A', taskId: 'one', submissionId: 's-one', evidence: '自验收' }), /独立|负责人/);
  await assert.rejects(f.run('accept', { taskId: 'one', submissionId: 's-one', evidence: 'final 前不得验收' }), /final|生命周期/);
  await f.complete('A', 'd-one');
  assert.equal((await f.run('accept', { taskId: 'one', submissionId: 's-one', evidence: '测试夹具：独立读取实际产物确认' })).status, 'accepted');
  await f.dispatch('two', 'B');
  await fs.writeFile(path.join(f.workspace, 'two.txt'), '依赖已验收上游');
  await report(f,'B');
  await f.run('submit', { actorId: 'B', taskId: 'two', dispatchId: 'd-two', submissionId: 's-two', files: ['two.txt'], evidence: '下游完成' });
  await f.complete('B', 'd-two');
  await f.run('accept', { taskId: 'two', submissionId: 's-two', evidence: '下游实际产物已复核' });
  await fs.writeFile(path.join(f.workspace, 'one.txt'), '验收后的改动');
  const state = await f.run('status');
  assert.equal(state.tasks[0].effectiveStatus, 'needs-changes');
  assert.equal(state.tasks[1].effectiveStatus, 'needs-changes');
  await assert.rejects(f.run('accept', { taskId: 'one', submissionId: 's-one', evidence: '旧验收' }), /摘要|失效/);
});

test('CLI blocks overlapping active files while allowing disjoint task work', async t => {
  const f = await fixture(t);
  await f.add('A'); await f.add('B'); await f.add('C');
  await fs.mkdir(path.join(f.workspace, 'src'));
  await f.task('one', 'A', ['src']);
  await f.task('overlap', 'B', ['src/file.txt']);
  await f.task('independent', 'C', ['other.txt']);
  await f.dispatch('one', 'A');
  const check = await f.life('check', 'B', { nativeNotSpawned: true });
  await assert.rejects(f.run('reserve', { taskId: 'overlap', checkId: check.checkId, dispatchId: 'd-overlap' }), /范围|冲突/);
  await f.life('cancel', 'B', { checkId: check.checkId, nativeNotDispatched: true });
  await f.dispatch('independent', 'C');
  const status = await f.run('status');
  assert.deepEqual(status.tasks.map(x => x.status), ['running', 'pending', 'running']);
});

test('CLI preserves unknown context, retires completed members at reliable 80 percent and replaces identity', async t => {
  const f = await fixture(t);
  await f.add('A'); await f.task('one', 'A', ['one.txt']); await f.dispatch('one', 'A');
  const context = { source: 'host', reliable: true, used: 80, limit: 100 };
  assert.equal((await f.blocked('A', { context })).decision, 'blocked_running');
  await fs.writeFile(path.join(f.workspace, 'one.txt'), '需改进版本');
  await report(f,'A');
  await f.run('submit', { actorId: 'A', taskId: 'one', dispatchId: 'd-one', submissionId: 's-one', files: ['one.txt'], evidence: '初版' });
  await f.complete('A', 'd-one');
  await f.run('reject', { taskId: 'one', submissionId: 's-one', evidence: '独立验收发现问题' });
  const unknown = await f.life('check', 'A');
  assert.equal(unknown.context.status, 'unknown');
  await f.life('cancel', 'A', { checkId: unknown.checkId, nativeNotDispatched: true });
  await assert.rejects(f.life('check', 'A', { context: { ...context, source: 'estimate' } }));
  const retired = await f.blocked('A', { context });
  assert.equal(retired.decision, 'new_identity_required'); assert.equal(retired.reason, 'context_threshold');
  await f.add('A2');
  await assert.rejects(f.run('bind-agent', { memberId: 'A2', agentPath: '/root/worker_a', nativeSucceeded: true, evidence: '旧身份不能成为新成员' }));
  const reassigned = await f.run('reassign', { taskId: 'one', ownerId: 'A2', reason: '可靠上下文到阈值，精简交接后换代' });
  assert.equal(reassigned.reviews[0].evidence, '独立验收发现问题');
  assert.equal(reassigned.submissions[0].ownerId, 'A');
  await f.dispatch('one', 'A2', 'd-replacement');
  assert.equal((await f.run('status')).tasks[0].ownerId, 'A2');
  assert.equal((await f.blocked('A')).status, 'retired');
});

test('CLI public board distinguishes pending, unknown and confirmed native delivery', async t => {
  const f = await fixture(t); await f.add('A');
  await f.run('post', { postId: 'p-one', to: ['A'], text: '任务 one：请检查约定接口' });
  assert.equal((await f.run('board')).posts[0].deliveries.A.outcome, 'pending');
  await f.run('post-result', { postId: 'p-one', recipientId: 'A', outcome: 'unknown', evidence: '测试夹具：未收到工具回执' });
  assert.equal((await f.run('status')).events.filter(x => x.type === 'message').length, 0);
  const delivered = { postId: 'p-one', recipientId: 'A', outcome: 'delivered', evidence: '测试夹具：核实原生成功回执' };
  await f.run('post-result', delivered); await f.run('post-result', delivered);
  assert.equal((await f.run('board')).posts[0].deliveries.A.outcome, 'delivered');
  assert.equal((await f.run('status')).events.filter(x => x.type === 'message').length, 1);
});
