import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { portraitIds, readPortraits } from './portraits.mjs';
import { createMemberChatResolver } from './member-chat.mjs';

export async function createPanelServer({ store, name, title, version, toolPrefix, uiUri, htmlUrl, bindConversation, openDescription, readMemberChatMetadata }) {
  const memberChat=createMemberChatResolver({readMetadata:readMemberChatMetadata});
  // Capabilities are per opening, never a process-wide active-team pointer.
  const scopes = new Map();
  const contextSchema = {workspace:z.string().min(1).max(4096),teamId:z.string().min(1).max(128),conversationId:z.string().min(1).max(128)};
  const scopeSchema = z.object({...contextSchema,token:z.string().min(1).max(128)}).strict();
  function resolveScope({scope}) {
    const issued=scopes.get(scope.token);
    if(!issued || issued.workspace!==scope.workspace || issued.teamId!==scope.teamId || issued.conversationId!==scope.conversationId) throw new Error(`Panel scope is missing or expired. Reopen ${title} for the current conversation, workspace and team.`);
    return issued;
  }
  const icon = await readFile(new URL('../assets/icon.svg', import.meta.url), 'utf8');
  const server = new McpServer({
    name, version, title,
    icons: [{ src: `data:image/svg+xml;base64,${Buffer.from(icon).toString('base64')}`, mimeType: 'image/svg+xml', sizes: ['any'] }],
  });
  const resourceMeta = {
    ui: { csp: { connectDomains: [], resourceDomains: [] }, prefersBorder: false },
    'openai/ui': { availableDisplayModes: ['fullscreen'], preferredDisplayMode: 'fullscreen' },
  };
  registerAppResource(server, `${title} sidebar`, uiUri, {
    description: `Embedded Overview, Board, Members and Graph for registered local ${title} teams. Layout fills the host-provided width; fullscreen is requested without overriding host frame dimensions.`,
    _meta: resourceMeta,
  }, async () => ({ contents: [{
    uri: uiUri, mimeType: RESOURCE_MIME_TYPE,
    text: await readFile(htmlUrl, 'utf8'),
    _meta: resourceMeta,
  }] }));

  const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
  const call = operation => async args => {
    try {
      const structuredContent = await operation(args);
      return { content: [{ type: 'text', text: JSON.stringify(structuredContent) }], structuredContent };
    } catch (error) {
      return { isError: true, content: [{ type: 'text', text: `${title}: ${error.message || 'Unable to read registered team data.'}` }] };
    }
  };
  registerAppTool(server, `${toolPrefix}_open`, {
    title, description: openDescription,
    inputSchema: contextSchema, annotations: {...annotations,readOnlyHint:!bindConversation},
    _meta: {
      ui: { resourceUri: uiUri, visibility: ['model', 'app'] },
      'openai/ui': { entrypoints: [{ type: 'thread' }] },
    },
  }, call(async args => {
    if(bindConversation) await bindConversation(args);
    const listing=await store.listConversation(args);
    const scope={workspace:listing.teams[0].workspace,teamId:args.teamId,conversationId:args.conversationId,token:randomUUID()};
    scopes.set(scope.token,scope);
    return {scope,...listing};
  }));
  server.registerTool(`${toolPrefix}_list`, {
    title: 'List panel team', description: `Read only the team bound to this panel by ${toolPrefix}_open.`,
    inputSchema: {scope:scopeSchema}, annotations, _meta: { ui: { visibility: ['app'] } },
  }, call(args => store.listConversation(resolveScope(args))));
  server.registerTool(`${toolPrefix}_snapshot`, {
    title: 'Read team snapshot', description: 'Read recorded team state and durable events; this is not live scheduler state.',
    inputSchema: {scope:scopeSchema},
    annotations, _meta: { ui: { visibility: ['app'] } },
  }, call(args => store.getConversationSnapshot(resolveScope(args))));
  server.registerTool(`${toolPrefix}_member_chat`, {
    title: 'Open member chat', description: 'Resolve one roster member to a verified native child chat using metadata only. Call on explicit click, never during snapshot polling. Does not read conversation turns.',
    inputSchema: z.object({scope:scopeSchema,memberId:z.string().min(1).max(1024)}).strict(),
    annotations, _meta: {ui:{visibility:['app']}},
  }, call(async args=>{
    const scope=resolveScope(args),snapshot=await store.getConversationSnapshot(scope);
    return memberChat({scope,snapshot,memberId:args.memberId});
  }));
  server.registerTool(`${toolPrefix}_portraits`, {
    title: 'Load skill portraits', description: 'Read up to four original packaged skill portraits; app-only and offline.',
    inputSchema: { ids: z.array(z.enum(portraitIds)).min(1).max(4) },
    annotations, _meta: { ui: { visibility: ['app'] } },
  }, async ({ids})=>{
    try {
      const structuredContent=await readPortraits(ids);
      return {content:[{type:'text',text:`Loaded ${structuredContent.portraits.length} packaged skill portraits.`}],structuredContent};
    }catch(error){return {isError:true,content:[{type:'text',text:`${title} portraits: ${error.message}`} ]};}
  });
  return server;
}
