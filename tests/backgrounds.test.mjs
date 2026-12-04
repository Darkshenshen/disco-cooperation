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
  street:{svg:'692b5dacde1dfc538d8dca1d4acdb51fbc56d0bf05707b6bf682687ef6b7cb3b',jpeg:'1bf51e76f5405b8eb412644d326b6ce2e6b49e894dffb78f6e69ffb2cf3fdd03',crop:[180,0,1500,790]},
  coast:{svg:'e1c688ac8f3658ee71e4aa7e5220a958fc647f8045bf6cedd89aac569c35490d',jpeg:'693208122b24e8e9fc75509f2867eadc45e806dab26764dd5917afc5d8053d72',crop:[0,40,1800,1000]},
};

test('selected official backgrounds preserve original SVG, embedded JPEG and crop provenance',async()=>{
  assert.deepEqual(manifest.items.map(item=>item.id),['street','coast']);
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

test('the SVG CSS loader embeds both complete scene originals for offline rendering',async()=>{
  const result=await build({stdin:{contents:'.light{background-image:url("./backgrounds/street.svg")}.dark{background-image:url("./backgrounds/coast.svg")}',loader:'css',resolveDir:fileURLToPath(new URL('../ui/',import.meta.url))},bundle:true,write:false,loader:{'.svg':'dataurl'}});
  const css=result.outputFiles[0].text;
  const urls=[...css.matchAll(/url\((['"])(.*?)\1\)/gs)].map(match=>match[2].replace(/\\([0-9a-f]{1,6})(?:\r\n|[ \t\r\n\f])?|\\(.)/gi,(_,hex,char)=>hex?String.fromCodePoint(parseInt(hex,16)):char));
  assert.equal(urls.length,2);assert.ok(urls.every(url=>url.startsWith('data:image/svg+xml')));
  for(let i=0;i<urls.length;i++){
    const [header,...rest]=urls[i].split(',');const body=rest.join(',');
    const svg=header.endsWith(';base64')?Buffer.from(body,'base64').toString('utf8'):decodeURIComponent(body);
    const original=await readFile(new URL(manifest.items[i].file,manifestUrl),'utf8');
    assert.equal(svg,original,'bundled SVG must retain the complete original, including JPEG pixels');
  }
});
