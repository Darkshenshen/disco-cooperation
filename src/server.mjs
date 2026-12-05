import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { randomUUID } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { createStore } from './store.mjs';
import { portraitIds, readPortraits } from './portraits.mjs';
import { createMemberChatResolver } from './member-chat.mjs';

export const UI_URI = 'ui://teammode/sidebar.html';

export async function createServer({ registryPath, readMemberChatMetadata } = {}) {
  const store = createStore({ registryPath });
  const memberChat=createMemberChatResolver({readMetadata:readMemberChatMetadata});
  // Capabilities are per opening, never a process-wide active-team pointer.
  const scopes = new Map();
  const contextSchema = {workspace:z.string().min(1).max(4096),teamId:z.string().min(1).max(128),conversationId:z.string().min(1).max(128)};
  const scopeSchema = z.object({...contextSchema,token:z.string().min(1).max(128)}).strict();
  function resolveScope({scope}) {
    const issued=scopes.get(scope.token);
    if(!issued || issued.workspace!==scope.workspace || issued.teamId!==scope.teamId || issued.conversationId!==scope.conversationId) throw new Error('Panel scope is missing or expired. Reopen Teammode for the current conversation, workspace and team.');
    return issued;
  }
  const icon = await readFile(new URL('../assets/icon.svg', import.meta.url), 'utf8');
  const server = new McpServer({
    name: 'teammode-ui', version: '1.4.0', title: 'Teammode',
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
    title: 'Teammode', description: 'Open this conversation’s team panel. Supply the leader chat’s CODEX_THREAD_ID as conversationId, current team’s registered absolute workspace and session directory teamId. Team history stays owned by that conversation across regenerated teams. Missing scope returns no history; the host controls final display.',
    inputSchema: contextSchema, annotations: {...annotations,readOnlyHint:false},
    _meta: {
      ui: { resourceUri: UI_URI, visibility: ['model', 'app'] },
      'openai/ui': { entrypoints: [{ type: 'thread' }] },
    },
  }, call(async args => {
    await store.bindConversation(args);
    const listing=await store.listConversation(args);
    const scope={workspace:listing.teams[0].workspace,teamId:args.teamId,conversationId:args.conversationId,token:randomUUID()};
    scopes.set(scope.token,scope);
    return {scope,...listing};
  }));
  server.registerTool('teammode_list', {
    title: 'List panel team', description: 'Read only the team bound to this panel by teammode_open.',
    inputSchema: {scope:scopeSchema}, annotations, _meta: { ui: { visibility: ['app'] } },
  }, call(args => store.listConversation(resolveScope(args))));
  server.registerTool('teammode_snapshot', {
    title: 'Read team snapshot', description: 'Read recorded team state and durable events; this is not live scheduler state.',
    inputSchema: {scope:scopeSchema},
    annotations, _meta: { ui: { visibility: ['app'] } },
  }, call(args => store.getConversationSnapshot(resolveScope(args))));
  server.registerTool('teammode_member_chat', {
    title: 'Open member chat', description: 'Resolve one roster member to a verified native child chat using metadata only. Call on explicit click, never during snapshot polling. Does not read conversation turns.',
    inputSchema: z.object({scope:scopeSchema,memberId:z.string().min(1).max(1024)}).strict(),
    annotations, _meta: {ui:{visibility:['app']}},
  }, call(async args=>{
    const scope=resolveScope(args),snapshot=await store.getConversationSnapshot(scope);
    return memberChat({scope,snapshot,memberId:args.memberId});
  }));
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
