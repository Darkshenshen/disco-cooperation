import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const css = await readFile(new URL('../ui/style.css', import.meta.url), 'utf8');
const luminance = hex => {
  const rgb = hex.slice(1).match(/../g).map(value => parseInt(value, 16) / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
};
const contrast = (a, b) => {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + .05) / (values[1] + .05);
};
// Source skill 1.0.2 measured these per-channel minima at the 640px tile size.
// They form a conservative RGB bound (not necessarily one actual pixel).
// Hash checks below tie the bound to the exact structural texture bytes.
const lightTextureMin = [180, 171, 156];
const multiplyMinimum = hex => '#' + hex.slice(1).match(/../g)
  .map((channel, index) => Math.floor(parseInt(channel, 16) * lightTextureMin[index] / 255).toString(16).padStart(2, '0')).join('');

for (const [theme, selector] of [['light', /:root\s*\{([^}]+)\}/], ['dark', /:root\[data-theme="dark"\]\s*\{([^}]+)\}/]]) {
  test(`nocturne ${theme} text and control boundaries preserve readable contrast`, () => {
    const block = css.match(selector)?.[1];
    assert.ok(block, `Missing ${theme} palette`);
    const palette = Object.fromEntries([...block.matchAll(/--([a-z-]+)\s*:\s*(#[0-9A-F]{6})/gi)].map(match => [match[1], match[2]]));
    for (const foreground of ['text', 'muted', 'accent']) {
      for (const background of ['bg', 'surface']) {
        const value = contrast(palette[foreground], palette[background]);
        assert.ok(value >= 4.5, `${theme} ${foreground}/${background}: ${value.toFixed(2)} < 4.5`);
      }
    }
    assert.ok(contrast(palette['on-accent'], palette.accent) >= 4.5, 'Primary button text must remain readable');
    for (const background of ['bg', 'surface']) {
      assert.ok(contrast(palette.line, palette[background]) >= 3, `${theme} boundary/${background} must be at least 3:1`);
    }
    // Light multiply can darken the background materially. The dark source
    // texture stays below neutral gray; soft-light only darkens its base, so
    // plain-background ratios above are conservative for the light foregrounds.
    if (theme === 'light') for (const background of ['bg', 'surface']) {
      const worst = multiplyMinimum(palette[background]);
      for (const foreground of ['text', 'muted', 'accent', 'line']) {
        const minimum = foreground === 'line' ? 3 : 4.5;
        const value = contrast(palette[foreground], worst);
        assert.ok(value >= minimum, `${foreground}/${background}+texture-min: ${value.toFixed(3)} < ${minimum}`);
      }
    }
  });
}

test('texture contrast bounds match structural paper retained unchanged in source 1.0.3', async () => {
  for (const [name, expected] of [
    ['paper-light.svg', 'a955f1fd095d8d0ca4f68c3661a5d6c797a78c6b2c38f15f64d57fbb9b252e37'],
    ['paper-dark.svg', 'bc3bff4e9f0b163dd185b4d4376995dc854d7313b3a4ab86f2a35cadccdc99e0'],
  ]) {
    const bytes = await readFile(new URL(`../ui/textures/${name}`, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), expected, `${name}: reassess texture contrast bounds when updating artwork`);
  }
});

test('dialogue text stays readable over white behind the translucent ink and its brightest wear',()=>{
  const variables=Object.fromEntries([...css.matchAll(/--(dialogue-[a-z-]+)\s*:\s*([^;\n}]+)/g)].map(match=>[match[1],match[2].trim()]));
  assert.ok(variables['dialogue-ink-rgb'],'the actual dialogue ink color must be explicit');
  const ink=variables['dialogue-ink-rgb'].split(/\s+/).map(Number),opacity=Number(variables['dialogue-ink-opacity']);
  assert.equal(ink.length,3);assert.ok(ink.every(channel=>channel>=0&&channel<=255));assert.ok(opacity>0&&opacity<=1);
  // SVG filter alpha is clamped to [0,1]. Ignore dark deposits to maximize the
  // background, then bound wear at (1.15-.58)*.28 and dust at (.38-.22)*.3.
  // White behind the translucent base is brighter than either page theme.
  const over=(below,above,alpha)=>below.map((channel,i)=>channel*(1-alpha)+above[i]*alpha);
  let brightest=over([255,255,255],ink,opacity);
  brightest=over(brightest,[.38,.38,.33].map(v=>v*255),(1.15-.58)*.28);
  brightest=over(brightest,[.5,.49,.44].map(v=>v*255),(.38-.22)*.3);
  const background='#'+brightest.map(channel=>Math.ceil(channel).toString(16).padStart(2,'0')).join('');
  for(const role of ['text','muted','accent','current','history']){
    const foreground=variables[`dialogue-${role}`];assert.match(foreground||'',/^#[0-9a-f]{6}$/i,`dialogue-${role} must be testable`);
    const ratio=contrast(foreground,background);assert.ok(ratio>=4.5,`${role}/${background}+white: ${ratio.toFixed(3)} < 4.5`);
  }
});

test('dialogue material content matches the source used for alpha contrast bounds across Git line endings',async()=>{
  for(const [name,hash] of [
    ['dialogue-ink.svg','f94a62835078eb835013317f4da0f056d5b33c277ec36458fac5dd5c1e719245'],
    ['dialogue-frame.svg','382cd34f8c51c130bff14785297b40c18b33946b088feb4dbe342d914e13ba2d'],
  ]){
    const material=await readFile(new URL(`../ui/materials/${name}`,import.meta.url),'utf8');
    // Git converts CRLF/LF for these text SVGs; their alpha/filter content must
    // remain exact while checkout-specific line endings are irrelevant.
    assert.equal(createHash('sha256').update(material.replace(/\r\n/g,'\n')).digest('hex'),hash,`${name}: reassess alpha bounds after a material change`);
  }
});
