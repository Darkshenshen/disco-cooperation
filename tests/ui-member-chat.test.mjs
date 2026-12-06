import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {createMemberChatOpener} from '../ui/member-chat.js';
const scope={workspace:'C:/qa',teamId:'team-a',conversationId:'chat-a',token:'token-a'};
const threadId='019a1234-1234-7123-8123-123456789abc';
const response={conversationId:'chat-a',teamId:'team-a',memberId:'B',threadId,url:`codex://threads/${threadId}`};
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
test('detail control reserves retry wording for actual errors, not accepted host requests',async()=>{
 const source=await fs.readFile(new URL('../ui/app.js',import.meta.url),'utf8');
 const render=source.slice(source.indexOf('function updateMemberChatControls()'),source.indexOf('\nfunction bindMemberChat('));
 const button={dataset:{chatMember:'B',chatLabel:'true'},setAttribute(){},textContent:''};
 let status={status:'idle',busy:false,message:''};
 const context={document:{querySelectorAll:selector=>selector==='[data-chat-member]'?[button]:[]},memberChat:{status:()=>status}};
 vm.createContext(context);vm.runInContext(render,context);
 for(const [value,busy,label] of [['idle',false,'查看详情'],['opening',true,'正在打开…'],['requested',false,'查看详情'],['error',false,'重试打开']]){
  status={status:value,busy};vm.runInContext('updateMemberChatControls()',context);assert.equal(button.textContent,label,value);
 }
});
function create(options){const opener=createMemberChatOpener(options);opener.setScope(scope);return opener;}
test('UI resolves only the clicked member in the current scope then requests the verified native URL',async()=>{
 const calls=[];const opener=create({resolve:async args=>{calls.push(args);return response;},openLink:async args=>{calls.push(args);return {};}});
 assert.deepEqual(calls,[]);assert.equal((await opener.open('B')).status,'requested');
 assert.deepEqual(calls,[{scope,memberId:'B'},{url:response.url}]);assert.match(opener.status('B').message,/已请求/);assert.doesNotMatch(opener.status('B').message,/已打开/);
});
test('UI concurrent clicks share one resolution and one navigation request',async()=>{
 const pending=deferred();let resolutions=0,links=0;const opener=create({resolve:()=>{resolutions++;return pending.promise;},openLink:async()=>{links++;return {};}});
 const first=opener.open('B'),second=opener.open('B');assert.equal(opener.status('B').busy,true);pending.resolve(response);await Promise.all([first,second]);assert.equal(resolutions,1);assert.equal(links,1);
});
test('UI scope change, token rotation and scope clear discard late resolutions before navigation',async()=>{
 for(const next of [{...scope,conversationId:'chat-b'},{...scope,token:'new'},null]){
  const pending=deferred();const opener=create({resolve:()=>pending.promise,openLink:()=>assert.fail('stale scope must not navigate')});const work=opener.open('B');opener.setScope(next);pending.resolve(response);assert.equal((await work).status,'stale');assert.equal(opener.status('B').status,'idle');
 }
});
test('UI same-scope refresh preserves pending work and late host results cannot overwrite a new scope',async()=>{
 const pending=deferred(),entered=deferred();const opener=create({resolve:async()=>response,openLink:()=>{entered.resolve();return pending.promise;}});const work=opener.open('B');await entered.promise;opener.setScope({...scope});assert.equal(opener.status('B').status,'opening');opener.setScope(null);pending.resolve({});assert.equal((await work).status,'stale');assert.equal(opener.status('B').status,'idle');
});
test('UI mismatched member/scope, malformed UUID and mismatched URL fail closed',async()=>{
 for(const patch of [{memberId:'C'},{teamId:'other'},{conversationId:'other'},{threadId:'../../other'},{url:'https://example.com'}]){
  const opener=create({resolve:async()=>({...response,...patch}),openLink:()=>assert.fail('invalid target must not navigate')});assert.equal((await opener.open('B')).status,'error');
 }
});
test('UI resolver errors, host rejection and transport failure are retryable and never claim success',async()=>{
 for(const failure of ['resolve','reject','transport']){
  let fail=true;const opener=create({resolve:async()=>{if(fail&&failure==='resolve')throw Error('未找到真实聊天');return response;},openLink:async()=>{if(fail&&failure==='transport')throw Error('超时');return fail?{isError:true}:{};}});
  assert.equal((await opener.open('B')).status,'error');assert.equal(opener.status('B').busy,false);assert.doesNotMatch(opener.status('B').message,/已请求|已打开/);fail=false;assert.equal((await opener.open('B')).status,'requested');
 }
});
test('UI without a valid scope no resolver or navigation call is made',async()=>{
 const opener=create({resolve:()=>assert.fail('missing scope'),openLink:()=>assert.fail('missing scope')});opener.setScope(null);assert.equal((await opener.open('B')).status,'error');
});
test('UI synchronous bridge failure releases the duplicate-click guard for retry',async()=>{
 let calls=0;const opener=create({resolve:()=>{calls++;throw Error('未连接');},openLink:()=>assert.fail('no resolution')});await opener.open('B');await opener.open('B');assert.equal(calls,2);
});
