import {build} from 'esbuild';
import {mkdir,readFile,writeFile,copyFile,cp,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root=fileURLToPath(new URL('../',import.meta.url)),dist=path.join(root,'dist');
await mkdir(dist,{recursive:true});
const [js,css,template]=await Promise.all([
 build({absWorkingDir:root,entryPoints:['ui/app.js'],bundle:true,format:'iife',platform:'browser',target:'es2022',minify:true,write:false,legalComments:'inline'}),
 build({absWorkingDir:root,entryPoints:['ui/style.css'],bundle:true,minify:true,write:false,loader:{'.svg':'dataurl','.jpg':'dataurl'},legalComments:'inline'}),
 readFile(path.join(root,'ui/index.html'),'utf8')
]);
const config={name:'Disco Cooperation',toolPrefix:'codex_swarm',version:'1.0.5'};
const scriptPattern=/<script\b[^>]*\bsrc=["'](?:\.\/)?app\.js["'][^>]*>\s*<\/script>/i;
const stylePattern=/<link\b[^>]*\bhref=["'](?:\.\/)?style\.css["'][^>]*>/i;
if(!scriptPattern.test(template)||!stylePattern.test(template))throw new Error('UI template entrypoints not found');
const html=template.replace(/<title>.*?<\/title>/,'<title>Disco Cooperation · 协作视图</title>')
 .replace('<h1>Teammode</h1>','<h1>Disco Cooperation</h1>').replace('aria-hidden="true">T</span>','aria-hidden="true">D</span>')
 .replace(stylePattern,()=>`<style>${css.outputFiles[0].text.replace(/<\/style/gi,'<\\/style')}</style>`)
 .replace(scriptPattern,()=>`<script>globalThis.__PANEL_CONFIG__=${JSON.stringify(config)};${js.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')}</script>`);
await writeFile(path.join(dist,'codex-swarm.html'),html);
const server=await build({absWorkingDir:root,entryPoints:['src/codex-swarm-server.mjs'],outfile:'dist/codex-swarm-server.mjs',bundle:true,format:'esm',platform:'node',target:'node24',metafile:true,
 banner:{js:"import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);"}});
if(Object.keys(server.metafile.inputs).some(file=>/^(src\/(store|swarm-view|swarm-state|member-lifecycle)\.mjs|skills\/teammode-swarm\/)/.test(file)))throw Error('Independent panel unexpectedly imports legacy Teammode storage');
await writeFile(path.join(dist,'codex-swarm-server-meta.json'),JSON.stringify(server.metafile,null,2));
const marketplace=path.join(dist,'swarm-marketplace'),plugin=path.join(marketplace,'plugins/codex-swarm-ui');
for(const folder of [path.join(marketplace,'.agents/plugins'),path.join(plugin,'dist'),path.join(plugin,'assets'),path.join(plugin,'resources')])await mkdir(folder,{recursive:true});
for(const file of ['plugin.json','mcp.json'])await copyFile(path.join(root,'plugins/codex-swarm-ui',file),path.join(plugin,file));
await copyFile(path.join(root,'plugins/codex-swarm-ui/icon.svg'),path.join(plugin,'assets/icon.svg'));
await copyFile(path.join(dist,'codex-swarm-server.mjs'),path.join(plugin,'dist/server.mjs'));
await copyFile(path.join(dist,'codex-swarm.html'),path.join(plugin,'dist/codex-swarm.html'));
await cp(path.join(root,'assets/disco'),path.join(plugin,'assets/disco'),{recursive:true});
for(const name of ['disco-cooperation','codex-swarm']){
 const target=path.resolve(plugin,'resources',name);
 if(path.dirname(target)!==path.resolve(dist,'swarm-marketplace/plugins/codex-swarm-ui/resources'))throw Error('Unexpected generated skill path');
 await rm(target,{recursive:true,force:true});
 await cp(path.join(root,'skills',name),target,{recursive:true});
}
await copyFile(path.join(root,'scripts/install-cooperation-skills.mjs'),path.join(marketplace,'install-cooperation-skills.mjs'));
await copyFile(path.join(root,'scripts/install-swarm-ui.ps1'),path.join(marketplace,'install-swarm-ui.ps1'));
await writeFile(path.join(marketplace,'.agents/plugins/marketplace.json'),JSON.stringify({name:'codex-swarm-local',interface:{displayName:'Disco Cooperation Local'},plugins:[{name:'codex-swarm-ui',source:{source:'local',path:'./plugins/codex-swarm-ui'},policy:{installation:'AVAILABLE',authentication:'ON_INSTALL'},category:'Developer Tools'}]},null,2)+'\n');
console.log(`Built independent Disco Cooperation UI: ${marketplace}`);
