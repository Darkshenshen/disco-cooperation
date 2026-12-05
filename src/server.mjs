import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createStore } from './store.mjs';
import { createPanelServer } from './panel-server.mjs';

export const UI_URI = 'ui://teammode/sidebar.html';

export async function createServer({ registryPath, readMemberChatMetadata } = {}) {
  const store = createStore({ registryPath });
  return createPanelServer({
    store, name: 'teammode-ui', title: 'Teammode', version: '1.4.0', toolPrefix: 'teammode',
    uiUri: UI_URI, htmlUrl: new URL('../dist/teammode.html', import.meta.url),
    bindConversation: args => store.bindConversation(args), readMemberChatMetadata,
    openDescription: 'Open this conversation’s team panel. Supply the leader chat’s CODEX_THREAD_ID as conversationId, current team’s registered absolute workspace and session directory teamId. Team history stays owned by that conversation across regenerated teams. Missing scope returns no history; the host controls final display.',
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values } = parseArgs({ options: { registry: { type: 'string' } } });
    const server = await createServer({ registryPath: values.registry || process.env.TEAMMODE_UI_REGISTRY });
    await server.connect(new StdioServerTransport());
  } catch (error) {
    console.error(`Teammode server startup failed: ${error.message}`);
    process.exitCode = 1;
  }
}
