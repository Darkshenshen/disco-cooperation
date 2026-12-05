#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { createSwarmState } from '../src/swarm-state.mjs';
import { DEFAULT_REGISTRY_PATH } from '../src/store.mjs';
try {
  const [command,...args]=process.argv.slice(2),flags={};
  for(let i=0;i<args.length;i+=2){if(!['--registry','--input'].includes(args[i])||args[i+1]===undefined||Object.hasOwn(flags,args[i]))throw new Error('未知、缺失或重复参数；仅接受 --registry ABS --input ABS_JSON');flags[args[i]]=args[i+1];}
  if(!path.isAbsolute(flags['--input']??''))throw new Error('必须通过 --input 提供 UTF-8 JSON 绝对路径');
  const file=flags['--input'],stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink>1||stat.size>65536)throw new Error('输入必须是小于64KiB的普通非链接 JSON 文件');
  const input=JSON.parse((await fs.readFile(file,'utf8')).replace(/^\uFEFF/,''));
  const result=await createSwarmState({registryPath:flags['--registry']??DEFAULT_REGISTRY_PATH}).run(command,input);process.stdout.write(`${JSON.stringify(result,null,2)}\n`);
}catch(error){process.stderr.write(`Swarm：${error.message}\n`);process.exitCode=1;}
