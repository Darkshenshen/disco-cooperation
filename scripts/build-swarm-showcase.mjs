import fs from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const product=new URL('../',import.meta.url).pathname.replace(/^\/(.:)/,'$1');
const output=process.argv[2];
if(!output)throw new Error('Provide an absolute output HTML path');
const {portraitFor}=await import(pathToFileURL(product+'/ui/portraits.js'));
const html=await fs.readFile(product+'/dist/codex-swarm.html','utf8');
const scope={workspace:'DEMO_CURRENT_CHAT',teamId:'demo-team',conversationId:'demo-conversation',token:'demo-token'};
const {readPortraits}=await import('../src/portraits.mjs');
const ids=['leader','B','C','D'].map(member=>portraitFor(member,scope.conversationId).id);
const portraits=Object.fromEntries((await readPortraits(ids)).portraits.map(({id,src})=>[id,src]));
const members=[{id:'B',name:'界面设计',focus:'头像、场景与对话阅读',deliverable:'可展开的紧凑侧边栏',status:'reported'},{id:'C',name:'功能实现',focus:'成员详情与会话隔离',deliverable:'只显示本会话记录',status:'reported'},{id:'D',name:'验证审查',focus:'可读性、键盘与布局检查',deliverable:'验证记录',status:'active'}];
const entries=[
 ['lifecycle','','','团队已建立 · 展示样例'],
 ['message','leader','B','【展示样例】请把左侧头像放大，并让场景在头像后方露出来。列表中的长消息只保留三行摘要，点击头像或正文以后再展开全文，这样可以同时看清人物和团队的最新进展。工具栏继续保持紧凑，重点放在成员之间的对话。'],
 ['message','B','leader','【展示样例】头像已经有了独立的空间。边框位于内容下方，不再穿过人物；场景与阅读窗固定，头像和文字独立滚动。统一采用主菜单天际线作为背景，没有额外场景选择控件。消息默认三行，点击后用短暂过渡展开，再点击可以收起。展开的完整文字可以选择复制，不需要重复打开单条记录弹窗。'],
 ['message','C','B','【展示样例】正式面板的“查看详情”会解析当前会话下的真实成员身份，再请求宿主打开对应子对话。“本会话记录”仍可查看面板中已记录的往来。本页为离线展示，没有真实子对话，因此会明确提示无法跳转。'],
 ['lifecycle','','','— 成员详情已接入 —'],
 ['message','B','C','【展示样例】收到，详情入口和原位展开已分开。'],
 ['progress','D','leader','【展示样例】正在核对窄栏头像、键盘展开和浅深主题。'],
 ['message','D','leader','【展示样例】检查时会分别验证默认摘要、展开全文、收起以及成员历史四种状态。长消息不会强迫列表占据大段高度；小屏能看清放大的头像与正文；在减少动态效果设置下，展开将直接切换。所有展示数据均为说明交互而构造，不是实际成员发言。']
];
const snapshot={schemaVersion:1,conversationId:scope.conversationId,team:{id:scope.teamId,workspace:scope.workspace,name:'侧边栏交互展示',status:'active'},members,events:entries.map(([type,from,to,text],i)=>({id:'demo-'+i,seq:i+1,at:new Date(Date.UTC(2026,11,4,6,30,i*20)).toISOString(),type,from,to:to?[to]:[],text})),warnings:[],source:{kind:'codex-swarm',demonstration:true}};
const payload={html,portraits,scope,snapshot};
const serialized=JSON.stringify(payload).replaceAll('<','\\u003c');
const doc=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Disco Cooperation 1.0.8 · 最终效果展示</title><style>
*{box-sizing:border-box}body{margin:0;background:#e7e2d7;color:#292d28;font:14px/1.7 system-ui}header{max-width:1080px;margin:22px auto 12px;padding:0 20px}h1{font:600 25px Georgia,serif;margin:0}p{margin:5px 0}small{color:#5d6259}.tools{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}button,select{font:inherit;padding:5px 12px;border:1px solid #858b7d;background:#f3efe5;color:#252b22;cursor:pointer}button:focus-visible,select:focus-visible{outline:2px solid #a44e25;outline-offset:2px}.stage{max-width:1100px;margin:16px auto;padding:0 16px;overflow:auto}#wrap{width:720px;max-width:100%;margin:auto;box-shadow:0 8px 26px #0002}iframe{display:block;width:100%;height:900px;border:0;background:#eee}.notes{max-width:1000px;margin:20px auto;padding:0 20px}code{font-family:ui-monospace,monospace}a{color:#8e3f1c}@media(max-width:480px){h1{font-size:21px}header{margin-top:16px}.stage{padding:0 6px}iframe{height:900px}}
</style><header><h1>Disco Cooperation · 场景里的团队对话</h1><p>独立 disco-cooperation · 固定场景、独立滚动对话、主菜单天际线与原生子对话入口。</p><small>1.0.8 实际构建界面 · 此页使用明确标记的展示样例，无真实聊天数据。可离线打开。</small><div class="tools"><button data-width="360">窄栏 360</button><button data-width="720">宽栏 720</button><button data-width="320">小屏 320</button><select id="theme" aria-label="展示主题"><option value="light">浅色界面</option><option value="dark">深色界面</option></select><button id="board">看板</button><button id="clear">清空范围</button><button id="restore">恢复展示</button><button id="reset">重置展示</button></div></header><main class="stage"><div id="wrap"><iframe title="Disco Cooperation最终交互效果"></iframe></div></main><section class="notes"><p>操作：点击头像、三行摘要或“展开全文”；再点一次收起。正式宿主中的“查看详情”进入成员原生子对话；离线展示无法跳转，请使用“本会话记录”查看样例往来。</p><p>跳转通过宿主公开元数据接口验证真实线程身份；展示页不会伪造真实聊天。生命周期规则：工作完成并交接后空闲一小时，下次派工使用新身份；上下文阈值仅依据宿主可验证的实际用量。逻辑退役不代表宿主运行时已关闭。</p><small>背景由用户提供的主菜单天际线壁纸转换为网页 JPEG，主协调者使用哈利的游戏默认头像，子智能体使用技能原画。游戏素材版权归原权利人，不属于原创代码的 MIT 许可。</small></section><script>
const data=${serialized},frame=document.querySelector('iframe'),wrap=document.getElementById('wrap');let active=data.scope,ready=false;
const list={teams:[{workspace:data.scope.workspace,teamId:data.scope.teamId,name:data.snapshot.team.name,status:'active'}],warnings:[]};
const result=value=>({content:[{type:'text',text:JSON.stringify(value)}],structuredContent:value});
const send=message=>frame.contentWindow.postMessage({jsonrpc:'2.0',...message},'*');
const notify=()=>send({method:'ui/notifications/tool-result',params:result(active?{scope:active,...list}:{})});
window.addEventListener('message',event=>{if(event.source!==frame.contentWindow)return;const m=event.data;if(m?.jsonrpc!=='2.0')return;
if(m.method==='ui/initialize')send({id:m.id,result:{protocolVersion:m.params.protocolVersion,hostInfo:{name:'Disco Cooperation离线展示',version:'1.0.8'},hostCapabilities:{serverTools:{},logging:{},openLinks:{}},hostContext:{theme:document.getElementById('theme').value,displayMode:'fullscreen',availableDisplayModes:['fullscreen'],locale:'zh-CN',platform:'web'}}});
else if(m.method==='ui/notifications/initialized'){ready=true;notify();}
else if(m.method==='tools/call'){let response;if(m.params.name==='codex_swarm_portraits')response=result({portraits:m.params.arguments.ids.map(id=>({id,src:data.portraits[id]}))});else if(!active||JSON.stringify(m.params.arguments.scope)!==JSON.stringify(active))response={isError:true,content:[{type:'text',text:'展示范围无效'}]};else if(m.params.name==='codex_swarm_list')response=result(list);else if(m.params.name==='codex_swarm_snapshot')response=result(data.snapshot);else response={isError:true,content:[{type:'text',text:'离线展示没有原生子聊天。请在已安装的 Disco Cooperation 插件中打开真实团队后使用查看详情。'}]};send({id:m.id,result:response});}
else if(m.method==='ui/request-display-mode')send({id:m.id,result:{mode:'fullscreen'}});
else if(m.method==='ui/open-link')send({id:m.id,result:{isError:true}});
else if(m.id!==undefined)send({id:m.id,result:{}});});
function selectBoard(){frame.contentDocument?.getElementById('tab-board')?.click();}
frame.onload=()=>{const timer=setInterval(()=>{if(frame.contentDocument?.getElementById('board-count')?.textContent!=='0'){selectBoard();clearInterval(timer)}},80);setTimeout(()=>clearInterval(timer),5000);};
document.querySelectorAll('[data-width]').forEach(button=>button.onclick=()=>wrap.style.width=button.dataset.width+'px');
document.getElementById('theme').onchange=event=>send({method:'ui/notifications/host-context-changed',params:{theme:event.target.value}});
document.getElementById('board').onclick=selectBoard;
document.getElementById('clear').onclick=()=>{active=null;notify()};document.getElementById('restore').onclick=()=>{active=data.scope;notify()};
document.getElementById('reset').onclick=()=>{active=data.scope;ready=false;frame.srcdoc=data.html;};frame.srcdoc=data.html;
</script></html>`;
await fs.writeFile(output,doc);console.log(JSON.stringify({output,bytes:Buffer.byteLength(doc),source:'Actual dist/codex-swarm.html',syntheticEvents:snapshot.events.length}));
