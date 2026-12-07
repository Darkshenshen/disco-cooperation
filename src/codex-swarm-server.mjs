import { pathToFileURL } from 'node:url';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createCodexSwarmStore } from './codex-swarm-store.mjs';
import { createPanelServer } from './panel-server.mjs';
import { createAppServerMetadataReader } from './app-server-metadata.mjs';

export const UI_URI = 'ui://codex-swarm/sidebar.html';

export async function createServer({ readMemberChatMetadata } = {}) {
  return createPanelServer({
    store: createCodexSwarmStore(), name: 'codex-swarm-ui', title: 'Disco Cooperation', version: '1.0.4', toolPrefix: 'codex_swarm',
    uiUri: UI_URI, htmlUrl: new URL('../dist/codex-swarm.html', import.meta.url),
    readMemberChatMetadata: readMemberChatMetadata ?? createAppServerMetadataReader({executable:process.env.CODEX_SWARM_CODEX_CLI||'codex'}),
    openDescription: 'Open the existing Disco Cooperation team for this conversation. Supply the leader chat’s CODEX_THREAD_ID as conversationId, the absolute workspace and initialized teamId. Validates existing state only; never initializes, rebinds or imports team history. Missing scope returns no history; the host controls final display.',
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const server = await createServer();
    await server.connect(new StdioServerTransport());
  } catch (error) {
    console.error(`Disco Cooperation server startup failed: ${error.message}`);
    process.exitCode = 1;
  }
}
