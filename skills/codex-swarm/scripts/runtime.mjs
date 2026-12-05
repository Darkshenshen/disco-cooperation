import { createSession } from './session.mjs';
import { createSwarmState } from './swarm-state.mjs';
import { createMemberLifecycle } from './member-lifecycle.mjs';

export function createSwarmRuntime({ now = Date.now } = {}) {
  const session = createSession({ now }), plan = createSwarmState({ now }), lifecycle = createMemberLifecycle({ now });
  return { async run(command, input) {
    if (command === 'init') {
      const initialized = await session.run(command, input);
      const state = await plan.run('init', { workspace: initialized.workspace, teamId: initialized.teamId, conversationId: initialized.conversationId, actorId: 'leader', goal: input.goal });
      return { ...initialized, plan: state };
    }
    if (['add-member', 'bind-agent'].includes(command)) return session.run(command, input);
    if (typeof command === 'string' && command.startsWith('life-')) return lifecycle.run(command.slice(5), input);
    return plan.run(command, input);
  } };
}
