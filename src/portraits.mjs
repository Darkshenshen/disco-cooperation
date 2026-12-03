import { readFile, stat } from 'node:fs/promises';
import manifest from '../assets/disco/skills/manifest.json' with { type: 'json' };

const catalog=new Map(manifest.items.map(item=>[item.id,item]));
export const portraitIds=Object.freeze([...catalog.keys()]);
export async function readPortraits(ids) {
  if(!Array.isArray(ids)||ids.length<1||ids.length>4||ids.some(id=>typeof id!=='string'||!catalog.has(id))) throw new Error('Request 1–4 allowlisted skill portrait IDs');
  const portraits=await Promise.all([...new Set(ids)].map(async id=>{
    const item=catalog.get(id);
    if(!/^[a-z-]+\.png$/.test(item.file)) throw new Error('Invalid packaged portrait filename');
    const file=new URL(`../assets/disco/skills/${item.file}`,import.meta.url);
    const size=await stat(file);
    if(!size.isFile()||size.size>3*1024*1024) throw new Error(`Invalid packaged portrait: ${id}`);
    const bytes=await readFile(file);
    return {id,name:item.name_zh,src:`data:image/png;base64,${bytes.toString('base64')}`};
  }));
  return {portraits};
}
