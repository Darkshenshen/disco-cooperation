import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { createStore } from './store.mjs';
import { portraitIds, readPortraits } from './portraits.mjs';

export const UI_URI = 'ui://teammode/sidebar.html';

export async function createServer({ registryPath } = {}) {
  const store = createStore({ registryPath });
  const icon = await readFile(new URL('../assets/icon.svg', import.meta.url), 'utf8');
  const server = new McpServer({
    name: 'teammode-ui', version: '1.2.0', title: 'Teammode',
    icons: [{ src: `data:image/svg+xml;base64,${Buffer.from(icon).toString('base64')}`, mimeType: 'image/svg+xml', sizes: ['any'] }],
  });
  const resourceMeta = {
    ui: { csp: { connectDomains: [], resourceDomains: [] }, prefersBorder: false },
    'openai/ui': { availableDisplayModes: ['fullscreen'], preferredDisplayMode: 'fullscreen' },
  };
  registerAppResource(server, 'Teammode sidebar', UI_URI, {
    description: 'Embedded Overview, Board, Members and Graph for registered local Teammode teams. Layout fills the host-provided width; fullscreen is requested without overriding host frame dimensions.',
    _meta: resourceMeta,
  }, async () => ({ contents: [{
    uri: UI_URI, mimeType: RESOURCE_MIME_TYPE,
    text: await readFile(new URL('../dist/teammode.html', import.meta.url), 'utf8'),
    _meta: resourceMeta,
  }] }));

  const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
  const call = operation => async args => {
    try {
      const structuredContent = await operation(args);
      return { content: [{ type: 'text', text: JSON.stringify(structuredContent) }], structuredContent };
    } catch (error) {
      return { isError: true, content: [{ type: 'text', text: `Teammode: ${error.message || 'Unable to read registered team data.'}` }] };
    }
  };
  registerAppTool(server, 'teammode_open', {
    title: 'Teammode', description: 'Open the local Teammode collaboration panel in this conversation. After starting a team and registering its workspace, the coordinator should call this tool once with {} to request the native panel; the host controls final display.',
    inputSchema: {}, annotations,
    _meta: {
      ui: { resourceUri: UI_URI, visibility: ['model', 'app'] },
      'openai/ui': { entrypoints: [{ type: 'thread' }] },
    },
  }, call(() => store.listTeams()));
  server.registerTool('teammode_list', {
    title: 'List registered teams', description: 'Read teams from explicitly registered local workspaces.',
    inputSchema: {}, annotations, _meta: { ui: { visibility: ['app'] } },
  }, call(() => store.listTeams()));
  server.registerTool('teammode_snapshot', {
    title: 'Read team snapshot', description: 'Read recorded team state and durable events; this is not live scheduler state.',
    inputSchema: { workspace: z.string().min(1).max(4096), teamId: z.string().min(1).max(256) },
    annotations, _meta: { ui: { visibility: ['app'] } },
  }, call(args => store.getSnapshot(args)));
  server.registerTool('teammode_portraits', {
    title: 'Load skill portraits', description: 'Read up to four original packaged skill portraits; app-only and offline.',
    inputSchema: { ids: z.array(z.enum(portraitIds)).min(1).max(4) },
    annotations, _meta: { ui: { visibility: ['app'] } },
  }, async ({ids})=>{
    try {
      const structuredContent=await readPortraits(ids);
      return {content:[{type:'text',text:`Loaded ${structuredContent.portraits.length} packaged skill portraits.`}],structuredContent};
    }catch(error){return {isError:true,content:[{type:'text',text:`Teammode portraits: ${error.message}`} ]};}
  });
  return server;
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
