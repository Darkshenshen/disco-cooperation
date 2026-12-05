import fs from 'node:fs/promises';
import path from 'node:path';
import { fail, object, text, id, bounded, atomic, locked, digest } from './swarm-files.mjs';

const scopeKeys = ['workspace', 'conversationId', 'teamId'];
const nativeIdentity = x => text(x) && x.length <= 512 && !/[\u0000-\u001f]/u.test(x);
const taskName = x => typeof x === 'string' && /^[a-z][a-z0-9_]{0,127}$/u.test(x);

async function workspaceRoot(input, { initializing = false } = {}) {
  if (!object(input) || !text(input.workspace) || !path.isAbsolute(input.workspace)) fail('必须显式指定绝对 workspace');
  if (!id(input.conversationId) || (!initializing || input.teamId !== undefined) && !id(input.teamId)) fail('必须显式指定有效 conversationId 和 teamId');
  const root = path.resolve(input.workspace);
  if (root.split(path.sep).some(p => ['.omo', '.codex-swarm'].includes(p.toLowerCase()))) fail('工作区不能指向内部或旧状态目录');
  let cursor = path.parse(root).root;
  for (const component of path.relative(cursor, root).split(path.sep).filter(Boolean)) {
    cursor = path.join(cursor, component);
    const stat = await fs.lstat(cursor);
    if (!stat.isDirectory() || stat.isSymbolicLink()) fail('工作区必须是现有非链接目录');
  }
  // realpath also normalizes Windows 8.3 aliases, without treating those normal
  // filesystem aliases as symlinks or creating separate ownership namespaces.
  return fs.realpath(root);
}

async function directory(root, target) {
  if (!await bounded(root, target, { optional: true, directory: true })) {
    await fs.mkdir(target, { recursive: true });
  }
  await bounded(root, target, { directory: true });
}

async function read(root, file) {
  await bounded(root, file);
  return JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/u, ''));
}

function validateTeam(team, root, input) {
  if (!object(team) || team.schemaVersion !== 3 || team.transport !== 'multi_agent_v2' || team.sessionId !== input.teamId || team.conversationId !== input.conversationId || team.workspace !== root || !text(team.goal) || !text(team.teamName) || !Array.isArray(team.members) || !Array.isArray(team.log)) fail('团队名册身份或会话绑定损坏');
  const ids = new Set(), names = new Set(), identities = new Set();
  for (const m of team.members) {
    if (!object(m) || !id(m.id) || m.id === 'leader' || ids.has(m.id) || !text(m.role) || !taskName(m.taskName) || names.has(m.taskName) || !['pending', 'active'].includes(m.status) || !(m.agentPath === null || nativeIdentity(m.agentPath)) || !(m.plannedAgentPath === null || nativeIdentity(m.plannedAgentPath))) fail('成员名册格式损坏');
    if (m.agentPath !== null && identities.has(m.agentPath)) fail('名册原生身份重复');
    if (m.status === 'active' && (!m.agentPath || !object(m.binding) || !text(m.binding.evidence) || m.binding.nativeSucceeded !== true)) fail('成员缺少原生绑定声明');
    if (m.status === 'pending' && m.agentPath !== null) fail('未创建成员不能声称已绑定身份');
    ids.add(m.id); names.add(m.taskName); if (m.agentPath !== null) identities.add(m.agentPath);
  }
}

function validateIndex(index, root, conversationId) {
  if (!object(index) || index.schemaVersion !== 1 || index.workspace !== root || index.conversationId !== conversationId || !Array.isArray(index.teamIds) || !index.teamIds.length || !index.teamIds.every(id) || new Set(index.teamIds).size !== index.teamIds.length) fail('会话索引身份或格式损坏');
}

export function createStore() {
  return { async listConversation(input) {
    const root = await workspaceRoot(input), base = path.join(root, '.codex-swarm');
    const index = await read(root, path.join(base, 'conversations', `${input.conversationId}.json`));
    validateIndex(index, root, input.conversationId);
    if (!index.teamIds.includes(input.teamId)) fail('团队不属于显式指定的当前会话');
    const teams = [];
    for (const teamId of index.teamIds) {
      const team = await read(root, path.join(base, 'teams', teamId, 'team.json'));
      validateTeam(team, root, { ...input, teamId }); teams.push(team);
    }
    return { workspace: root, conversationId: input.conversationId, teams };
  } };
}

function commandInput(command, input) {
  const fields = { init: ['goal', 'teamName'], 'add-member': ['memberId', 'role', 'taskName', 'plannedAgentPath'], 'bind-agent': ['memberId', 'agentPath', 'nativeSucceeded', 'evidence'] };
  if (!object(input) || !Object.hasOwn(fields, command) || Object.keys(input).some(k => ![...scopeKeys, 'actorId', ...fields[command]].includes(k))) fail('会话命令或输入字段不正确');
  if (input.actorId !== 'leader') fail('会话名册操作仅协调者 leader 可执行');
}

// This records explicit coordinator claims. Local state does not authenticate a
// native agent or intercept collaboration tools, and is not a security sandbox.
export function createSession({ now = Date.now } = {}) {
  const store = createStore();
  return { async run(command, input) {
    commandInput(command, input);
    const root = await workspaceRoot(input, { initializing: command === 'init' });
    const base = path.join(root, '.codex-swarm'), conversations = path.join(base, 'conversations');
    const current = now(); if (!Number.isFinite(current)) fail('本地时钟无效'); const at = new Date(current).toISOString();
    if (command === 'init') {
      if (!text(input.goal) || input.teamName !== undefined && !text(input.teamName)) fail('初始化需要目标和有效团队名称');
      const teamId = input.teamId ?? `team-${digest(input.conversationId).slice(0, 24)}`;
      const scope = { workspace: root, conversationId: input.conversationId, teamId };
      await directory(root, base);
      return locked(root, path.join(base, 'bootstrap.lock'), async () => {
        await directory(root, conversations); await directory(root, path.join(base, 'teams'));
        const indexFile = path.join(conversations, `${input.conversationId}.json`);
        let index = { schemaVersion: 1, workspace: root, conversationId: input.conversationId, teamIds: [] };
        if (await bounded(root, indexFile, { optional: true })) { index = await read(root, indexFile); validateIndex(index, root, input.conversationId); }
        const teamDir = path.join(base, 'teams', teamId), teamFile = path.join(teamDir, 'team.json');
        await directory(root, teamDir);
        let team;
        if (await bounded(root, teamFile, { optional: true })) {
          team = await read(root, teamFile); validateTeam(team, root, scope);
          if (team.goal !== input.goal || input.teamName !== undefined && team.teamName !== input.teamName) fail('团队已存在且初始化目标或名称冲突');
        } else {
          team = { schemaVersion: 3, transport: 'multi_agent_v2', sessionId: teamId, conversationId: input.conversationId, workspace: root, teamName: input.teamName ?? 'Codex 蜂群', goal: input.goal, status: 'active', createdAt: at, members: [], log: [] };
          await atomic(teamFile, team);
        }
        await directory(root, path.join(teamDir, 'artifacts'));
        if (!index.teamIds.includes(teamId)) { index.teamIds.push(teamId); await atomic(indexFile, index); }
        // A crash after team creation is recoverable: repeat init with the same
        // exact scope to publish the missing index, then initialize the plan.
        return { ...scope, scope, teamDir, artifactsDir: path.join(teamDir, 'artifacts') };
      });
    }
    await store.listConversation(input);
    return locked(root, path.join(conversations, `${input.conversationId}.member-lifecycle.lock`), async () => {
      const scoped = await store.listConversation(input);
      const team = scoped.teams.find(t => t.sessionId === input.teamId), teamFile = path.join(base, 'teams', input.teamId, 'team.json');
      if (!id(input.memberId) || input.memberId === 'leader') fail('memberId 必须是独立成员标识');
      let member = team.members.find(m => m.id === input.memberId);
      if (command === 'add-member') {
        if (!text(input.role) || !taskName(input.taskName) || input.plannedAgentPath !== undefined && !nativeIdentity(input.plannedAgentPath)) fail('成员需角色、有效原生 taskName 和可选计划路径');
        const definition = { id: input.memberId, role: input.role, taskName: input.taskName, plannedAgentPath: input.plannedAgentPath ?? null };
        if (member) {
          if (Object.keys(definition).some(k => member[k] !== definition[k])) fail('成员已存在且定义冲突'); return member;
        }
        if (team.members.some(m => m.taskName === input.taskName)) fail('原生 taskName 已由其他成员使用');
        member = { ...definition, agentPath: null, status: 'pending', addedAt: at };
        team.members.push(member); team.log.push({ at, event: 'add-member', detail: `member ${input.memberId} (${input.role}): ${input.taskName}` });
      } else {
        if (!member) fail('绑定前必须登记成员');
        if (input.nativeSucceeded !== true || !nativeIdentity(input.agentPath) || !text(input.evidence)) fail('只能在原生创建真实成功后登记返回身份与证据');
        if (member.agentPath !== null) {
          if (member.agentPath !== input.agentPath) fail('实际原生身份不可覆盖，换代需建立新成员'); return member;
        }
        for (const other of scoped.teams) {
          if (other.members.some(m => m.agentPath === input.agentPath)) fail('实际原生身份已被使用，禁止跨成员或跨代复用');
          const lifeFile = path.join(base, 'teams', other.sessionId, 'member-lifecycle.json');
          if (await bounded(root, lifeFile, { optional: true })) {
            const life = await read(root, lifeFile);
            if (!object(life) || life.schemaVersion !== 1 || life.teamId !== other.sessionId || life.conversationId !== input.conversationId || !Array.isArray(life.members)) fail('生命周期身份或格式损坏');
            if (life.members.some(m => m.agentPath === input.agentPath)) fail('实际原生身份已有生命周期历史，禁止复用');
          }
        }
        Object.assign(member, { agentPath: input.agentPath, status: 'active', binding: { at, nativeSucceeded: true, evidence: input.evidence } });
        team.log.push({ at, event: 'bind-agent', detail: `member ${input.memberId} -> agent ${input.agentPath}` });
      }
      validateTeam(team, root, input); await bounded(root, teamFile); await atomic(teamFile, team); return member;
    });
  } };
}
