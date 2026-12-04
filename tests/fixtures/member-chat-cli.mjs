import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
const args=process.argv.slice(2),flag=name=>args[args.indexOf(name)+1],mode=flag('--test-mode'),log=flag('--test-log');
const record=value=>fs.appendFile(log,JSON.stringify(value)+'\n');
if(args.includes('generate-json-schema')){
  await record({kind:'schema',pid:process.pid});
  const dir=path.join(flag('--out'),'v2');await fs.mkdir(dir,{recursive:true});
  const properties=Object.fromEntries(['ancestorThreadId','useStateDbOnly','sourceKinds','archived','cursor'].map(name=>[name,{}]));
  if(mode==='unsupported')delete properties.ancestorThreadId;
  await fs.writeFile(path.join(dir,'ThreadListParams.json'),JSON.stringify({properties}));
}else{
  await record({kind:'start',pid:process.pid});
  for await(const line of readline.createInterface({input:process.stdin})){
    const request=JSON.parse(line);await record(request);if(mode==='hang')continue;
    let result;
    if(request.method==='initialize')result={userAgent:'test'};
    else if(request.method==='initialized')continue;
    else if(request.method==='thread/read'){
      if(request.params.includeTurns!==false)throw new Error('history reads forbidden');
      result={thread:{id:request.params.threadId,preview:'must not escape',turns:[]}};
    }else if(request.method==='thread/list'){
      if(!request.params.ancestorThreadId||request.params.useStateDbOnly!==true)throw new Error('unbounded list forbidden');
      result={data:[],nextCursor:null};
      if(!request.params.archived&&!request.params.cursor){
        result={data:[{id:'22222222-2222-4222-8222-222222222222',parentThreadId:request.params.ancestorThreadId,source:{subAgent:{thread_spawn:{agent_path:'/root/ui',parent_thread_id:request.params.ancestorThreadId,depth:1}}},preview:'must not escape',turns:[{type:'not requested'}]}],nextCursor:'second-page'};
      }
    }else throw new Error(`method forbidden ${request.method}`);
    process.stdout.write(JSON.stringify({id:request.id,result})+'\n');
  }
}
