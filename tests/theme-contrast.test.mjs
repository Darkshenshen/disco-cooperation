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

test('texture contrast bounds match the retained source 1.0.2 structural assets', async () => {
  for (const [name, expected] of [
    ['paper-light.svg', 'a955f1fd095d8d0ca4f68c3661a5d6c797a78c6b2c38f15f64d57fbb9b252e37'],
    ['paper-dark.svg', 'bc3bff4e9f0b163dd185b4d4376995dc854d7313b3a4ab86f2a35cadccdc99e0'],
  ]) {
    const bytes = await readFile(new URL(`../ui/textures/${name}`, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), expected, `${name}: reassess texture contrast bounds when updating artwork`);
  }
});
