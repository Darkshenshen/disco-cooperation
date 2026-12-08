import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const manifestUrl=new URL('../assets/disco/backgrounds/manifest.json',import.meta.url);
const manifest=JSON.parse(await readFile(manifestUrl,'utf8'));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const expected={
  interior:{"svg": "bf8c91388a4e501ebfae6d2c20a33a83c5b76d9fc5e54e95d13cf2f9ea1582a2", "jpeg": "4924a22ac23719199abf21956b4f7a3bf4ee1055c9362d3396dca5dbe3af3cd8", "crop": [100, 30, 1250, 900]},
  rooftops:{"svg": "8ef6e1177582dbe88f8586372fb4ec0818fd4974a95a3dd5530b74b69b74bc2e", "jpeg": "7c9ba62317bc29b8e0743ab38932bb9bbc99b237bae0703513440d4bb093d465", "crop": [100, 0, 1700, 960]},
  street:{svg:'692b5dacde1dfc538d8dca1d4acdb51fbc56d0bf05707b6bf682687ef6b7cb3b',jpeg:'1bf51e76f5405b8eb412644d326b6ce2e6b49e894dffb78f6e69ffb2cf3fdd03',crop:[180,0,1500,790]},
  coast:{svg:'e1c688ac8f3658ee71e4aa7e5220a958fc647f8045bf6cedd89aac569c35490d',jpeg:'693208122b24e8e9fc75509f2867eadc45e806dab26764dd5917afc5d8053d72',crop:[0,40,1800,1000]},
};

test('selected official backgrounds preserve original SVG, embedded JPEG and crop provenance',async()=>{
  assert.deepEqual(manifest.items.map(item=>item.id),['street','coast','rooftops','interior']);
  for(const item of manifest.items){
    const bytes=await readFile(new URL(item.file,manifestUrl)),svg=bytes.toString('utf8'),source=expected[item.id];
    assert.equal(hash(bytes),source.svg,item.id);assert.equal(item.sha256,source.svg);assert.equal(bytes.length,item.bytes);
    assert.deepEqual(item.crop_xywh,source.crop);
    assert.equal(svg.match(/viewBox="([^"]+)"/)?.[1],source.crop.join(' '));
    assert.equal(item.width,source.crop[2]);assert.equal(item.height,source.crop[3]);
    const images=[...svg.matchAll(/(?:xlink:)?href="([^"]+)"/g)].map(match=>match[1]);
    assert.equal(images.length,1);assert.match(images[0],/^data:image\/jpeg;base64,/);
    const jpeg=Buffer.from(images[0].split(',')[1],'base64');
    assert.equal(hash(jpeg),source.jpeg);assert.equal(item.source_sha256,source.jpeg);assert.equal(jpeg.length,item.source_bytes);
    assert.equal(new URL(item.source_page).hostname,'store.steampowered.com');
    assert.equal(new URL(item.source_image).hostname,'shared.akamai.steamstatic.com');
    assert.match(item.copyright,/excluded from MIT/i);assert.match(item.license,/MIT/);
    assert.doesNotMatch(svg,/<script\b|<foreignObject\b|@import|url\(/i);
  }
});

test('the SVG CSS loader embeds all four complete scene originals for offline rendering',async()=>{
  const result=await build({stdin:{contents:manifest.items.map(item=>'.'+item.id+'{background-image:url("./backgrounds/'+item.id+'.svg")}').join(''),loader:'css',resolveDir:fileURLToPath(new URL('../ui/',import.meta.url))},bundle:true,write:false,loader:{'.svg':'dataurl'}});
  const css=result.outputFiles[0].text;
  const urls=[...css.matchAll(/url\((['"])(.*?)\1\)/gs)].map(match=>match[2].replace(/\\([0-9a-f]{1,6})(?:\r\n|[ \t\r\n\f])?|\\(.)/gi,(_,hex,char)=>hex?String.fromCodePoint(parseInt(hex,16)):char));
  assert.equal(urls.length,4);assert.ok(urls.every(url=>url.startsWith('data:image/svg+xml')));
  for(let i=0;i<urls.length;i++){
    const [header,...rest]=urls[i].split(',');const body=rest.join(',');
    const svg=header.endsWith(';base64')?Buffer.from(body,'base64').toString('utf8'):decodeURIComponent(body);
    const original=await readFile(new URL(manifest.items[i].file,manifestUrl),'utf8');
    assert.equal(svg,original,'bundled SVG must retain the complete original, including JPEG pixels');
  }
});

test('active skyline is intact and bundled once without archived scenes',async()=>{
 const item=manifest.wallpaper,bytes=await readFile(new URL(item.file,manifestUrl));
 assert.equal(hash(bytes),item.sha256);assert.equal(bytes.length,item.bytes);
 assert.equal(manifest.active_background,'skyline');assert.deepEqual([item.width,item.height],[3840,2160]);
 assert.match(item.copyright,/excluded from MIT/i);
 const result=await build({entryPoints:[fileURLToPath(new URL('../ui/style.css',import.meta.url))],bundle:true,write:false,loader:{'.svg':'dataurl','.jpg':'dataurl'}});
 const css=result.outputFiles[0].text,encoded=bytes.toString('base64');
 assert.equal(css.split(encoded).length-1,1,'wallpaper must be complete and embedded once');
 assert.doesNotMatch(css,/scene-select|data-scene/);
 for(const old of manifest.items){const svg=await readFile(new URL(old.file,manifestUrl),'utf8');const jpeg=svg.match(/data:image\/jpeg;base64,([^"]+)/)[1];assert.equal(css.includes(jpeg),false,'archived scenes must not bloat the live panel');}
});
