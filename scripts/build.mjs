import { build } from 'esbuild';
import { mkdir, readFile, writeFile, copyFile, cp } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = path.join(root, 'dist');
await mkdir(dist, { recursive: true });
const [js, cssBuild, template] = await Promise.all([
  build({ absWorkingDir: root, entryPoints: ['ui/app.js'], bundle: true, format: 'iife', platform: 'browser', target: 'es2022', minify: true, write: false, legalComments: 'inline' }),
  build({ absWorkingDir: root, entryPoints: ['ui/style.css'], bundle: true, minify: true, write: false, loader: {'.svg':'dataurl','.jpg':'dataurl'}, legalComments: 'inline' }),
  readFile(path.join(root, 'ui/index.html'), 'utf8'),
]);
const css=cssBuild.outputFiles[0].text;
const scriptPattern = /<script\b[^>]*\bsrc=["'](?:\.\/)?app\.js["'][^>]*>\s*<\/script>/i;
const stylePattern = /<link\b[^>]*\bhref=["'](?:\.\/)?style\.css["'][^>]*>/i;
if (!scriptPattern.test(template) || !stylePattern.test(template)) throw new Error('UI template must reference ./app.js and ./style.css.');
const html = template.replace(stylePattern, () => `<style>${css.replace(/<\/style/gi, '<\\/style')}</style>`)
  .replace(scriptPattern, () => `<script>${js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script>`);
await writeFile(path.join(dist, 'teammode.html'), html);
await build({
  absWorkingDir: root, entryPoints: ['src/server.mjs'], outfile: 'dist/server.mjs', bundle: true,
  format: 'esm', platform: 'node', target: 'node24', minify: false,
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
});
const marketplace = path.join(dist, 'marketplace');
const packaged = path.join(marketplace, 'plugins/teammode-ui');
for (const directory of ['.agents/plugins', 'plugins/teammode-ui/dist', 'plugins/teammode-ui/assets']) {
  await mkdir(path.join(marketplace, directory), { recursive: true });
}
for (const file of ['plugin.json', 'mcp.json', 'assets/icon.svg', 'dist/server.mjs', 'dist/teammode.html']) {
  await copyFile(path.join(root, file), path.join(packaged, file));
}
await cp(path.join(root,'assets/disco'),path.join(packaged,'assets/disco'),{recursive:true});
// Ship protocol tools alongside the installed plugin. Keep the mode outside
// skills/ so Codex does not discover a competing second Teammode entry point.
for(const directory of ['scripts','src','docs','resources/teammode-swarm']) await mkdir(path.join(packaged,directory),{recursive:true});
for(const file of ['scripts/event.mjs','scripts/member-lifecycle.mjs','scripts/swarm.mjs','scripts/integrate-skill.mjs','scripts/team-language.mjs','scripts/lifecycle-guidance.mjs','scripts/swarm-guidance.mjs','src/store.mjs','src/member-lifecycle.mjs','src/swarm-state.mjs','src/swarm-files.mjs','src/swarm-view.mjs','docs/swarm-protocol.md','docs/agent-lifecycle.md']) {
  await copyFile(path.join(root,file),path.join(packaged,file));
}
await copyFile(path.join(root,'skills/teammode-swarm/SKILL.md'),path.join(packaged,'resources/teammode-swarm/SKILL.md'));
await writeFile(path.join(marketplace, '.agents/plugins/marketplace.json'), JSON.stringify({
  name: 'teammode-local', interface: { displayName: 'Teammode Local' },
  plugins: [{ name: 'teammode-ui', source: { source: 'local', path: './plugins/teammode-ui' },
    policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' }, category: 'Developer Tools' }],
}, null, 2) + '\n');
console.log(`Built self-contained MCP server, UI, and marketplace: ${marketplace}`);
await import('./build-swarm-ui.mjs');
