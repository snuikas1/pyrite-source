// 0.3.6, items 14 and 15 (the maintainer's notes, open bugs re-checked on 0.3.5):
//   item 14  the Dark theme ignored the text size (A / A+ / A++): the page and the popup wrote the size rule, then the
//            theme's block, and Dark's block sets the font size itself, so it won. The browser shots
//            (test/browser/theme-shots.mjs) measure the drawn sizes in all three themes.
//   item 15  the unused "Assay" direction and the cube, cluster and pyritohedron logos shipped in the page and popup
//            bundles; nothing drew them. Removed; the buddy logo is byte for byte as before.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const srcFiles = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? srcFiles(join(dir, f)) : [join(dir, f)]));
// the sheet the page (overlay.js) and the popup (popup/index.js) write for a size and a theme, in each build
async function lookSheet(t, size, theme) {
  const m = await t.bundle(t.target, 'src/shared/ui/text-size.js');
  if (m.lookCss) return m.lookCss(':host', size, theme);
  const { themeCss } = await t.bundle(t.target, 'src/shared/ui/themes.js');
  return m.textSizeCss(':host', size) + themeCss(':host', theme);
}
// the font size the sheet leaves in force: the last --pyrite-font-size it sets
const fontSize = (css) => [...css.matchAll(/--pyrite-font-size: ([^;]+);/g)].at(-1)?.[1];

export const cases = [
  {
    name: 'item 14: in every theme the text size is the last word on the font size: A 12px, A+ 12px × 1.15, A++ 12px × 1.3',
    item: '0.3.6',
    run: async (t) => {
      for (const theme of [undefined, 'night', 'dark']) {
        const got = [];
        for (const size of ['normal', 'large', 'larger']) got.push(fontSize(await lookSheet(t, size, theme)));
        t.eq(got, ['calc(12px * 1)', 'calc(12px * 1.15)', 'calc(12px * 1.3)'], `theme ${theme ?? 'paper'}`);
      }
    },
  },
  {
    name: "item 14: the page's overlay and the popup both write the size after the theme (one helper, lookCss)",
    item: '0.3.6',
    run: (t) => {
      const base = t.baseOf(t.target);
      const overlay = readFileSync(join(base, 'src/content/overlay.js'), 'utf8');
      const popup = readFileSync(join(base, 'src/popup/index.js'), 'utf8');
      t.ok(overlay.includes("sizeSheet.replaceSync(lookCss(':host', settings.textSize, settings.theme));"), 'overlay');
      t.ok(popup.includes("sizeSheet.replaceSync(lookCss(':root', size, local.theme));"), 'popup');
    },
  },
  {
    name: 'item 15: no source names the Assay direction or the cube, cluster or pyritohedron logos',
    item: '0.3.6',
    run: (t) => {
      const hits = srcFiles(join(t.baseOf(t.target), 'src')).filter((f) => /\bassay\b|Bahnschrift|pyritohedron|CLUSTER_BOXES|cutFace|faceLines|kind === 'cube'/i.test(readFileSync(f, 'utf8').replace(/^\/\/.*$/gm, '')));
      t.eq(hits.map((f) => f.slice(t.baseOf(t.target).length)), [], 'files');
    },
  },
  {
    name: 'item 15: the logo is the buddy, as 0.2.23 drew it at every size the panel and popup use',
    item: null,
    run: async (t) => {
      const { markShape } = await t.bundle(t.target, 'src/shared/ui/mark.js');
      const shape = (size) => (t.target === 'new' ? markShape() : markShape('buddy', size));
      const want = '{"viewBox":"-11.43 -11.43 22.86 22.86","parts":[';
      for (const size of [14, 20]) {
        const s = JSON.stringify(shape(size));
        t.ok(s.startsWith(want) && s.split('"kind":"face"').length === 4 && s.split('"kind":"eye"').length === 3 && !s.includes('"lines"'), `${size}: ${s.slice(0, 200)}`);
      }
      // the same bytes from both builds (a size the old code drew without grain lines)
      t.eq(JSON.stringify(shape(14)).length, 850, 'length');
    },
  },
];
