import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, writeFile, rm, readFile, readdir, cp } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const scratch = path.resolve(root, '../../work/teammode-ui-run');

for (const packaged of [false, true]) test(`${packaged ? 'isolated packaged' : 'source'} stdio server exposes a native thread panel and bounded real team snapshots`, async t => {
  const serverPath = path.join(root, 'src/server.mjs');
  assert.equal(await access(serverPath).then(() => true, () => false), true, 'native MCP server must exist');
  await mkdir(scratch, { recursive: true });
  const fixture = await mkdtemp(path.join(scratch, 'protocol-'));
  let client;
  t.after(async () => {
    await client?.close();
    await rm(fixture, { recursive: true, force: true });
  });
  const workspace = path.join(fixture, 'workspace');
  const teamId = 'team-protocol';
  const teamDir = path.join(workspace, '.omo/teams', teamId);
  await mkdir(teamDir, { recursive: true });
  await writeFile(path.join(teamDir, 'team.json'), JSON.stringify({
    schemaVersion: 3, teamId: 'protocol-uuid', teamName: 'Protocol Team',
    sessionId: teamId, status: 'active', updatedAt: '2026-12-03T06:00:00Z',
    members: [{ id: 'A', name: 'Native', agentPath: '/root/native', status: 'active', focus: 'MCP', deliverable: 'Panel' }],
    log: [{ ts: '2026-12-03T06:00:00Z', event: 'created', detail: 'team Protocol Team' }],
  }));
  const registryPath = path.join(fixture, 'registry.json');
  const { createStore } = await import('../src/store.mjs');
  const store = createStore({ registryPath });
  await store.registerWorkspace(workspace);
  // Exercise the shipped bundle outside the source tree, without node_modules.
  let launchPath = serverPath;
  if (packaged) {
    const isolated = path.join(fixture, 'isolated-plugin');
    await cp(path.join(root, 'dist/marketplace/plugins/teammode-ui'), isolated, { recursive: true });
    launchPath = path.join(isolated, 'dist/server.mjs');
  }
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [launchPath, '--registry', registryPath],
    cwd: fixture,
    stderr: 'pipe',
  });
  client = new Client({ name: 'teammode-protocol-test', version: '1.0.0' });
  await client.connect(transport);
  assert.equal(client.getServerVersion().name, 'teammode-ui');
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(tool => tool.name).sort(), ['teammode_list', 'teammode_member_chat', 'teammode_open', 'teammode_portraits', 'teammode_snapshot']);
  const open = tools.find(tool => tool.name === 'teammode_open');
  assert.deepEqual(open._meta['openai/ui'].entrypoints, [{ type: 'thread' }]);
  assert.deepEqual(open._meta.ui.visibility, ['model', 'app']);
  for (const tool of tools) {
    assert.equal(tool.annotations.readOnlyHint, tool.name!=='teammode_open');
    if (tool.name !== 'teammode_open') assert.deepEqual(tool._meta.ui.visibility, ['app']);
  }
  assert.deepEqual(open.inputSchema.required.sort(), ['conversationId','teamId','workspace']);
  const unscoped = await client.callTool({name:'teammode_open',arguments:{}});
  assert.equal(unscoped.isError,true);
  const initial = await client.callTool({ name: 'teammode_open', arguments: {workspace,teamId,conversationId:'protocol-chat'} });
  assert.equal(initial.isError, undefined);
  assert.equal(initial.structuredContent.teams[0].name, 'Protocol Team');
  const scope=initial.structuredContent.scope;
  const resources = await client.listResources();
  assert.equal(resources.resources[0].uri, open._meta.ui.resourceUri);
  const resource = await client.readResource({ uri: open._meta.ui.resourceUri });
  assert.equal(resource.contents[0].mimeType, 'text/html;profile=mcp-app');
  assert.deepEqual(resource.contents[0]._meta['openai/ui'], {
    availableDisplayModes: ['fullscreen'], preferredDisplayMode: 'fullscreen',
  }, 'model-invoked panel must advertise fullscreen instead of the legacy inline default');
  assert.match(resource.contents[0].text, /<html[\s>]/i);
  assert.doesNotMatch(resource.contents[0].text, /<(?:script|link)[^>]+(?:src|href)=["'](?:https?:|\.\/)/i);
  const scenes=JSON.parse(await readFile(path.join(root,'assets/disco/backgrounds/manifest.json'),'utf8'));
  const sceneBudget=scenes.items.reduce((total,item)=>total+4*Math.ceil(item.bytes/3)+64,0);
  assert.ok(Buffer.byteLength(resource.contents[0].text)<2*1024*1024+sceneBudget,'HTML shell plus complete scene originals must stay within the explicit asset budget');
  for(const file of (await readdir(path.join(root,'assets/disco/skills'))).filter(file=>file.endsWith('.png'))){
    const encoded=(await readFile(path.join(root,'assets/disco/skills',file))).toString('base64');
    assert.equal(resource.contents[0].text.includes(encoded),false,`${file} must remain on-demand instead of embedded in HTML`);
  }
  const portraits=await client.callTool({name:'teammode_portraits',arguments:{ids:['logic','authority']}});
  assert.equal(portraits.isError,undefined);
  assert.deepEqual(portraits.structuredContent.portraits.map(p=>p.id),['logic','authority']);
  assert.match(portraits.structuredContent.portraits[0].src,/^data:image\/png;base64,/);
  assert.deepEqual(Buffer.from(portraits.structuredContent.portraits[0].src.split(',')[1],'base64'),await readFile(path.join(root,'assets/disco/skills/logic.png')));
  assert.ok(portraits.content[0].text.length<200,'do not duplicate base64 in text content');
  const invalidPortrait=await client.callTool({name:'teammode_portraits',arguments:{ids:['../icon.svg']}});
  assert.equal(invalidPortrait.isError,true);
  const snapshot = await client.callTool({ name: 'teammode_snapshot', arguments: { scope } });
  assert.equal(snapshot.isError, undefined);
  assert.equal(snapshot.structuredContent.members[0].id, 'A');
  await rm(path.join(teamDir, 'team.json'));
  const missing = await client.callTool({ name: 'teammode_snapshot', arguments: { scope } });
  assert.equal(missing.isError, true);
  assert.ok(missing.content[0].text.length > 5);
  assert.equal(missing.structuredContent?.members, undefined, 'missing data must not become an empty snapshot');
  const outside = await client.callTool({ name: 'teammode_snapshot', arguments: { scope:{...scope,workspace:fixture} } });
  assert.equal(outside.isError, true);
});

test('portable plugin declares one bundled stdio MCP server', async () => {
  const manifestPath = path.join(root, 'plugin.json');
  assert.equal(await access(manifestPath).then(() => true, () => false), true, 'portable plugin manifest must exist');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const mcp = JSON.parse(await readFile(path.join(root, 'mcp.json'), 'utf8'));
  assert.equal(manifest.name, 'teammode-ui');
  assert.equal(mcp.mcpServers.teammode.type, 'stdio');
  assert.deepEqual(mcp.mcpServers.teammode.args, ['${PLUGIN_ROOT}/dist/server.mjs']);
});
