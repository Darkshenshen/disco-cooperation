import fs from 'node:fs/promises';
import path from 'node:path';
import { createStore as createSessionStore } from '../skills/disco-cooperation/scripts/session.mjs';
import { bounded, fail, object, text, id, inside, relative } from '../skills/disco-cooperation/scripts/swarm-files.mjs';

const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const unique = values => Array.isArray(values) && new Set(values).size === values.length;
const sameFile = (a, b) => a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs && a.nlink === b.nlink;
const statusFor = { ready: 'pending', untracked: 'unknown', running: 'active', completed: 'completed', retired: 'archived' };

// Open an individual atomic file once, and verify its identity before and after
// reading. Never acquire a writer lock or call runtime status (which refreshes
// mutable protocol state). A racing writer yields a retryable read error.
async function readFile(root, file, versions, { optional = false } = {}) {
  if (!await bounded(root, file, { optional })) { versions.push({ file, stat: null }); return undefined; }
  const before = await fs.lstat(file, { bigint: true });
  const handle = await fs.open(file, 'r');
  let raw;
  try {
    const opened = await handle.stat({ bigint: true });
    if (!opened.isFile() || opened.nlink !== 1n || !sameFile(before, opened)) fail('状态文件读取期间发生变化，请重试');
    raw = await handle.readFile('utf8');
    if (!sameFile(opened, await handle.stat({ bigint: true }))) fail('状态文件读取期间发生变化，请重试');
  } finally { await handle.close(); }
  await bounded(root, file);
  if (!sameFile(before, await fs.lstat(file, { bigint: true }))) fail('状态文件读取期间发生变化，请重试');
  versions.push({ file, stat: before });
  try { return JSON.parse(raw.replace(/^\uFEFF/u, '')); }
  catch { fail(`状态 JSON 损坏：${path.basename(file)}`); }
}

function validatePlan(state, team, scope) {
  if (!object(state) || state.schemaVersion !== 1 || state.teamId !== team.sessionId || state.conversationId !== scope.conversationId || state.goal !== team.goal || !timestamp(state.updatedAt) || !Array.isArray(state.tasks) || !Array.isArray(state.posts) || !Array.isArray(state.events)) fail('Swarm 状态身份或格式损坏');
  const roster = new Set(['leader', ...team.members.map(m => m.id)]), taskIds = new Set();
  for (const task of state.tasks) {
    if (!object(task) || !id(task.taskId) || taskIds.has(task.taskId) || !roster.has(task.ownerId) || task.ownerId === 'leader' || !text(task.title) || !text(task.acceptance) || !['pending', 'reserved', 'running', 'submitted', 'needs-changes', 'accepted', 'cancelled'].includes(task.status) || !unique(task.dependencies) || !task.dependencies.every(id) || !unique(task.writeScopes) || !task.writeScopes.every(p => relative(p) === p) || !Array.isArray(task.dispatches) || !Array.isArray(task.submissions) || !Array.isArray(task.reviews)) fail('任务状态损坏');
    taskIds.add(task.taskId);
  }
  const visiting = new Set(), visited = new Set();
  function visit(task) {
    if (visiting.has(task.taskId)) fail('循环任务依赖损坏');
    if (visited.has(task.taskId)) return;
    visiting.add(task.taskId);
    for (const dep of task.dependencies) { const next = state.tasks.find(t => t.taskId === dep); if (!next) fail('任务依赖不存在'); visit(next); }
    visiting.delete(task.taskId); visited.add(task.taskId);
  }
  state.tasks.forEach(visit);
  const postIds = new Set();
  for (const post of state.posts) {
    if (!object(post) || !id(post.postId) || postIds.has(post.postId) || !roster.has(post.actorId) || !text(post.text) || !timestamp(post.at) || !unique(post.to) || !post.to.length || !post.to.every(p => roster.has(p)) || !object(post.deliveries) || Object.keys(post.deliveries).some(p => !post.to.includes(p))) fail('公共帖子状态损坏');
    postIds.add(post.postId);
    for (const recipient of post.to) {
      const delivery = post.deliveries[recipient];
      if (!object(delivery) || !['pending', 'delivered', 'failed', 'unknown'].includes(delivery.outcome) || !Array.isArray(delivery.history) || !delivery.history.every(h => object(h) && timestamp(h.at) && ['delivered', 'failed', 'unknown'].includes(h.outcome) && text(h.evidence)) || (delivery.outcome === 'pending' ? delivery.history.length !== 0 : delivery.history.at(-1)?.outcome !== delivery.outcome) || delivery.history.slice(0, -1).some(h => h.outcome === 'delivered')) fail('公共帖子投递凭据损坏');
    }
  }
  for (const [i, event] of state.events.entries()) {
    if (!object(event) || event.id !== `swarm-${i + 1}` || event.seq !== i + 1 || !timestamp(event.at) || !['message', 'assignment', 'progress', 'verification', 'blocker', 'status'].includes(event.type) || !roster.has(event.from) || !Array.isArray(event.to) || !event.to.every(p => roster.has(p)) || !text(event.text)) fail('公共事件状态损坏');
  }
}

async function validateLifecycle(state, team, scope, root, dir) {
  if (state === undefined) return;
  if (!object(state) || state.schemaVersion !== 1 || state.teamId !== team.sessionId || state.conversationId !== scope.conversationId || !Array.isArray(state.members)) fail('生命周期状态身份或格式损坏');
  const seen = new Set();
  for (const member of state.members) {
    const roster = team.members.find(m => m.id === member?.memberId);
    if (!object(member) || !roster || seen.has(member.memberId) || !Object.hasOwn(statusFor, member.status) || !(member.agentPath === null || text(member.agentPath)) || member.agentPath !== roster.agentPath && !(member.agentPath === null && member.status === 'ready') || !timestamp(member.lastObservedAt) || !unique(member.usedDispatchIds) || !member.usedDispatchIds.every(text)) fail('生命周期成员身份或状态损坏');
    seen.add(member.memberId);
    if (member.pending && (!object(member.pending) || !text(member.pending.checkId) || !timestamp(member.pending.at) || !['ready', 'completed'].includes(member.status))) fail('生命周期派工状态损坏');
    if (['running', 'completed', 'retired'].includes(member.status) && (!text(member.dispatchId) || !member.usedDispatchIds.includes(member.dispatchId) || !text(member.agentPath))) fail('生命周期派工身份损坏');
    if (['completed', 'retired'].includes(member.status)) {
      if (!timestamp(member.completedAt) || !text(member.handoffPath) || !path.isAbsolute(member.handoffPath) || !inside(path.join(dir, 'artifacts'), member.handoffPath)) fail('生命周期交接路径或完成状态损坏');
      await bounded(root, member.handoffPath);
    }
    if (member.status === 'retired' && (!timestamp(member.retiredAt) || !text(member.reason))) fail('生命周期退役状态损坏');
  }
}

async function assertNoWriter(root, conversationId) {
  for (const lock of [path.join(root, '.codex-swarm', 'bootstrap.lock'), path.join(root, '.codex-swarm', 'conversations', `${conversationId}.member-lifecycle.lock`)]) {
    // The writer can remove the lock between lstat and realpath on Windows.
    // Validate its parent, then refuse any existing entry without following it.
    await bounded(root, path.dirname(lock), { directory: true });
    try { await fs.lstat(lock); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    fail('Swarm 状态正在写入，请重试');
  }
}

function project({ team, plan, lifecycle }, root) {
  const life = new Map((lifecycle?.members ?? []).map(m => [m.memberId, m]));
  const members = team.members.map(member => {
    const record = life.get(member.id), tasks = plan.tasks.filter(t => t.ownerId === member.id);
    return {
      id: member.id, name: member.name ?? member.id, agentPath: member.agentPath,
      focus: member.role, deliverable: tasks.map(t => `${t.title}（${t.acceptance}）`).join('\n'),
      status: record ? statusFor[record.status] : member.status === 'pending' ? 'pending' : 'unknown',
      lifecycleStatus: record?.status ?? 'untracked', cwd: root, tasks,
      ...(record ? { updatedAt: record.lastObservedAt } : {}),
      ...(record?.handoffPath ? { handoffPath: record.handoffPath, completedAt: record.completedAt } : {}),
      ...(record?.retiredAt ? { retiredAt: record.retiredAt, retirementReason: record.reason } : {}),
    };
  });
  const events = plan.events.filter(e => e.type !== 'message').map(e => ({ ...e })), warnings = [];
  // Keep the first receipt's sequence when several events share a millisecond.
  // Older receipts have no postId, so retain the original fallback for them.
  const receiptSeq=new Map();
  for(const event of plan.events)if(event.type==='message'&&event.postId&&!receiptSeq.has(event.postId))receiptSeq.set(event.postId,event.seq);
  for (const [index, post] of plan.posts.entries()) {
    const delivered = post.to.filter(recipient => post.deliveries[recipient].outcome === 'delivered');
    if (delivered.length) events.push({ id: `post-${post.postId}`, seq: receiptSeq.get(post.postId) ?? index + 1, at: delivered.map(p => post.deliveries[p].history.at(-1).at).sort()[0], type: 'message', from: post.actorId, to: delivered, text: post.text, postId: post.postId, channel: 'native', deliveryStatus: 'delivered' });
    for (const outcome of ['pending','failed','unknown']) {
      const recipients=post.to.filter(p=>post.deliveries[p].outcome===outcome);
      if(recipients.length)events.push({id:`outbox-${post.postId}-${outcome}`,seq:index+1,at:post.at,
        type:'outbox',from:post.actorId,to:recipients,text:post.text,postId:post.postId,deliveryStatus:outcome});
    }
    for (const recipient of post.to.filter(p => !delivered.includes(p))) warnings.push(`${team.sessionId}/${post.postId} → ${recipient}：${post.deliveries[recipient].outcome}，未确认送达`);
  }
  for (const [index, entry] of team.log.entries()) {
    if (!object(entry) || !timestamp(entry.at) || !text(entry.event) || typeof entry.detail !== 'string') fail('团队生命周期日志损坏');
    events.push({ id: `lifecycle-${index + 1}`, seq: -(team.log.length - index), at: entry.at, type: 'lifecycle', from: '', to: [], text: `${entry.event}: ${entry.detail}` });
  }
  const updatedAt = [team.createdAt, plan.updatedAt, ...events.map(e => e.at), ...members.map(m => m.updatedAt)].filter(timestamp).sort().at(-1) ?? null;
  return { schemaVersion: 1, team: { id: team.sessionId, name: team.teamName, goal: team.goal, status: team.status ?? 'unknown', workspace: root, updatedAt }, members, events, source: { kind: 'codex-swarm', updatedAt }, warnings };
}

export function createCodexSwarmStore() {
  const session = createSessionStore();
  async function load(scope) {
    // The skill owns workspace, index, roster and conversation validation.
    // No directory enumeration, global registry, or legacy fallback is used.
    const scoped = await session.listConversation(scope), root = scoped.workspace;
    await assertNoWriter(root, scope.conversationId);
    const versions = [], records = [];
    const indexFile = path.join(root, '.codex-swarm', 'conversations', `${scope.conversationId}.json`);
    const index = await readFile(root, indexFile, versions);
    if (JSON.stringify(index.teamIds) !== JSON.stringify(scoped.teams.map(t => t.sessionId))) fail('会话索引读取期间发生变化，请重试');
    for (const team of scoped.teams) {
      const dir = path.join(root, '.codex-swarm', 'teams', team.sessionId);
      const reread = await readFile(root, path.join(dir, 'team.json'), versions);
      if (JSON.stringify(reread) !== JSON.stringify(team)) fail('团队名册读取期间发生变化，请重试');
      const plan = await readFile(root, path.join(dir, 'swarm-state.json'), versions, { optional: true });
      if (!plan) fail(`团队 ${team.sessionId} 缺少 Swarm runtime 状态；请先完成 init 初始化`);
      validatePlan(plan, team, scope);
      const lifecycle = await readFile(root, path.join(dir, 'member-lifecycle.json'), versions, { optional: true });
      await validateLifecycle(lifecycle, team, scope, root, dir);
      records.push({ team, plan, lifecycle });
    }
    const finalScope = await session.listConversation(scope);
    if (JSON.stringify(scoped) !== JSON.stringify(finalScope)) fail('会话状态读取期间发生变化，请重试');
    for (const { file, stat } of versions) {
      if (stat === null) {
        if (await bounded(root, file, { optional: true })) fail('状态文件读取期间发生变化，请重试');
        continue;
      }
      await bounded(root, file);
      if (!sameFile(stat, await fs.lstat(file, { bigint: true }))) fail('状态文件读取期间发生变化，请重试');
    }
    await assertNoWriter(root, scope.conversationId);
    return records.map(record => project(record, root));
  }
  return {
    async listConversation(scope) {
      const snapshots = await load(scope), current = snapshots.find(s => s.team.id === scope.teamId);
      return { teams: [{ workspace: current.team.workspace, teamId: current.team.id, name: current.team.name, status: current.team.status, updatedAt: current.team.updatedAt, memberCount: current.members.length }], warnings: current.warnings };
    },
    async getConversationSnapshot(scope) {
      const snapshots = await load(scope), current = snapshots.find(s => s.team.id === scope.teamId), members = [], events = [], warnings = [];
      for (const snapshot of snapshots) {
        const sourceTeamId = snapshot.team.id, historical = sourceTeamId !== scope.teamId;
        const participant = value => !value || value === 'leader' || !historical ? value : `${sourceTeamId}:${value}`;
        for (const member of snapshot.members) members.push({ ...member, id: participant(member.id), sourceTeamId, ...(historical ? { name: `${member.name} · ${snapshot.team.name}`, historical: true } : {}) });
        for (const event of snapshot.events) events.push({ ...event, id: `${sourceTeamId}/${event.id}`, sourceTeamId, from: participant(event.from), to: event.to.map(participant), ...(event.memberId ? { memberId: participant(event.memberId) } : {}) });
        warnings.push(...snapshot.warnings);
      }
      events.sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq || a.id.localeCompare(b.id));
      return { ...current, conversationId: scope.conversationId, members, events, warnings };
    },
  };
}
