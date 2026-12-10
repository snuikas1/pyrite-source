// 0.3.17: Paper, dimmed. Bright Paper (#f5f1e8) glared on axiom.trade's near-black
// page; the 2026-10-15 redesign canvas's round 4 drew "Paper, dimmed", and its palette replaces Paper's. Night and Dark
// do not change. node test/paper-dim.mjs prints every Paper token old → new and every pair Paper draws with its
// contrast, then checks, and prints N/N:
//   1. the canvas's ten colours are on the tokens they map to
//   2. every other Paper colour token is the derivation's (re-derived here from 0.3.16's Paper and the canvas)
//   3. every text and glyph colour Paper draws reaches 4.5:1 on what it is drawn on
//   4. every non-colour Paper token, and Night's and Dark's token sets (their own and as drawn over Paper's), are
//      byte-identical to 0.3.16's
//   5. the deep check is untouched: the bridge, its prompt and its schema byte-identical to 0.3.16's
// The derivation: the canvas is a tone map. Its ten old → new pairs give a luminance curve (piecewise linear in relative
// luminance). Every derived colour gets the luminance the curve gives its old one. An ink keeps its own hue (its linear
// RGB scaled), as the canvas's muted, faint, green, amber and red were made; a tint or a line first takes the surface's
// own shift (#f5f1e8 → #d9d2c3, channel by channel in linear light), as the canvas's border and divider were (this
// method gives the canvas's own colours back within 3 levels a channel). Then, where something drawn on a derived
// surface would fall under 4.5:1, that surface is lightened (its hue kept) to the darkest value where it all reaches it.
// Alphas: an overlay keeps its alpha when the same contrast rounds to it. 0.3.16 is the tag v0.3.16.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DEFAULT_TOKENS } from '../src/shared/ui/styles.js';
import { themeTokens } from '../src/shared/ui/themes.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'v0.3.16';
const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: 1 << 26 });

async function baseModule(path) {
  const file = join(root, 'test', 'out', 'paper-dim', `${BASE}-${path.split('/').at(-1).replace('.js', '.mjs')}`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, git('show', `${BASE}:${path}`));
  return import(pathToFileURL(file).href);
}
const OLD = (await baseModule('src/shared/ui/styles.js')).DEFAULT_TOKENS;
const oldThemes = (await baseModule('src/shared/ui/themes.js')).themeTokens;
const NEW = DEFAULT_TOKENS;

// colour arithmetic (WCAG 2 relative luminance and contrast ratio)
const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hexOf = (rgb) => `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
const lin = (c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const unlin = (l) => 255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055);
const lumOfLinear = (l) => 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
const lum = (rgb) => lumOfLinear(rgb.map(lin));
const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
// a colour (#rrggbb) or rgba(0, 0, 0, a) over what is under it, as the browser composites it
const color = (value, under) => {
  if (value.startsWith('#')) return rgbOf(value);
  const m = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(value);
  if (!m || under === undefined) throw new Error(`not a colour here: ${value}`);
  const a = Number(m[4]);
  return [m[1], m[2], m[3]].map((c, i) => a * Number(c) + (1 - a) * under[i]);
};

// 1. the canvas: round 4's "Paper, dimmed", its roles and the tokens they map to. The canvas has a border and a
// divider; Pyrite has one hairline for the pill's and panel's edge and the panel's inner rules, and 0.3.16's hairline
// was the canvas's old border (#ddd5c3), so the hairline takes the border.
const CANVAS = {
  surface: ['#f5f1e8', '#d9d2c3', ['surface', 'panel-surface', 'mark-eye']],
  border: ['#ddd5c3', '#bfb6a3', ['hairline']],
  divider: ['#e4dccb', '#c8bfad', []],
  title: ['#14110c', '#14110c', ['act-deep-hover']],
  text: ['#1d1a14', '#1f1b15', ['text', 'panel-text', 'error-text']],
  muted: ['#655c4c', '#554d3f', ['text-muted', 'panel-muted']],
  faint: ['#6f6656', '#5a5245', ['panel-grey', 'panel-grey-glyph']],
  ok: ['#2c7a4b', '#24653e', ['panel-green', 'panel-green-glyph']],
  own: ['#9a6200', '#7d4f00', ['panel-amber', 'panel-amber-glyph', 'amber-edge', 'amber-glyph']],
  bad: ['#b3362c', '#962c23', ['panel-red', 'panel-red-glyph', 'red-edge', 'red-glyph']],
};

// 2. the derivation
const points = Object.values(CANVAS)
  .map(([o, n]) => [lum(rgbOf(o)), lum(rgbOf(n))])
  .sort((a, b) => a[0] - b[0]);
const curve = (L) => {
  for (let i = 1; i < points.length; i++) {
    if (L <= points[i][0]) {
      const [a, b] = [points[i - 1], points[i]];
      return a[1] + ((L - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
    }
  }
  throw new Error(`luminance ${L} past the canvas's lightest`);
};
const shift = rgbOf(CANVAS.surface[1]).map((v, i) => lin(v) / lin(rgbOf(CANVAS.surface[0])[i]));
const atLuminance = (linear, L) => hexOf(linear.map((v) => unlin((v * L) / lumOfLinear(linear))));
const derived = (old, kind, L) => {
  const linear = rgbOf(old).map((v, i) => lin(v) * (kind === 'tint' ? shift[i] : 1));
  return atLuminance(linear, L ?? curve(lum(rgbOf(old))));
};
const DERIVED = {
  'red-surface': 'tint',
  'amber-surface': 'tint',
  'chip-surface': 'tint',
  'error-edge': 'tint',
  'chip-text': 'ink',
  'checking-text': 'ink',
  'grey-text': 'ink',
  'red-text': 'ink',
  'amber-text': 'ink',
  'panel-blue': 'ink',
  'act-deep': 'ink',
  'mark-top': 'ink',
  'mark-left': 'ink',
  'mark-right': 'ink',
};
// overlays: [token, what it lies on]; mark-line and mark-shade lie on nothing since 0.3.6 (the buddy logo has no line
// or shade parts) and keep their values
const ALPHAS = { 'act-surface': 'surface', 'act-hover': 'surface' };
const UNDRAWN = ['mark-line', 'mark-shade'];

// 3. every pair Paper draws: [text or glyph token, background token(s) composited bottom first, where]
const PILL_TINTS = ['surface', 'red-surface', 'amber-surface'];
const PAIRS = [
  ['text', ['surface'], 'pill: the words of a pill with no tone of its own'],
  ['checking-text', ['surface'], 'pill: "checking …"'],
  ['grey-text', ['surface'], 'pill: a clear coin'],
  ['error-text', ['surface'], 'pill: "check failed"'],
  ['red-text', ['red-surface'], 'pill: a red finding'],
  ['red-glyph', ['red-surface'], 'pill: a red finding\'s ✕ or !'],
  ['amber-text', ['amber-surface'], 'pill: an amber finding'],
  ['amber-glyph', ['amber-surface'], 'pill: an amber finding\'s !'],
  ...PILL_TINTS.flatMap((s) => [
    ['act-deep', [s, 'act-surface'], 'pill: the deep check\'s magnifier'],
    ['act-deep-hover', [s, 'act-hover'], 'pill: the magnifier, hovered'],
    ['text', [s, 'act-hover'], 'pill: the running deep check\'s dots'],
    ...['panel-green', 'panel-amber', 'panel-red', 'panel-grey'].map((t) => [t, [s], 'pill: the deep check\'s label (its background is the pill\'s)']),
  ]),
  ['panel-text', ['panel-surface'], 'panel and popup: text'],
  ['panel-muted', ['panel-surface'], 'panel and popup: muted text, the head\'s buttons'],
  ...['panel-red', 'panel-amber', 'panel-green', 'panel-grey', 'panel-blue'].map((t) => [t, ['panel-surface'], 'panel: the verdict, fact statuses, notes, scores, news date, vote answers']),
  ...['panel-red-glyph', 'panel-amber-glyph', 'panel-green-glyph', 'panel-grey-glyph'].map((t) => [t, ['panel-surface'], 'panel: a finding\'s or fact\'s glyph']),
  ['act-deep', ['panel-surface'], 'panel: the head\'s deep check button'],
  ['act-deep-hover', ['panel-surface'], 'panel: the deep check button, hovered'],
  ['chip-text', ['chip-surface'], 'panel and popup: chips (OG ↗, sources), buttons'],
  ['panel-muted', ['chip-surface'], 'popup: a disabled button, the coin field\'s placeholder'],
  ['panel-text', ['chip-surface'], 'popup: the coin field\'s text'],
  ['panel-surface', ['panel-text'], 'popup: a pressed switch or size button'],
];
// not drawn: the pill's slot 1 (hidden since 0.3.0's pill) and its narrative tag (gone since 0.3.12); listed so the
// table shows them
const NOT_DRAWN = [
  ...PILL_TINTS.map((s) => ['text-muted', [s], 'pill: slot 1 and the tag (not drawn)']),
  ...PILL_TINTS.map((s) => ['amber-text', [s], 'pill: the amber tag (not drawn since 0.3.12)']),
];
// lines and marks that are not text, for the table (no 4.5 rule)
const LINES = [
  ['hairline', ['panel-surface'], 'the edge and inner rules'],
  ['red-edge', ['red-surface'], 'a red pill\'s edge'],
  ['amber-edge', ['amber-surface'], 'an amber pill\'s edge'],
  ['error-edge', ['surface'], 'a failed pill\'s dashed edge'],
  ['text-muted', ['surface'], 'the pill\'s focus ring'],
  ['panel-muted', ['panel-surface'], 'the panel\'s focus ring'],
  ['mark-eye', ['mark-left'], 'the logo\'s eyes on its face'],
  ['mark-right', ['surface'], 'the logo\'s lightest face on the pill'],
];
const ratioOf = (tokens, [fg, bgs]) => {
  let under = null;
  for (const b of bgs) under = color(tokens[b], under ?? undefined);
  return contrast(color(tokens[fg], under), under);
};

// the derived values, the 4.5 lift applied to surfaces something is drawn on
function derive() {
  const tokens = { ...OLD };
  for (const [, [, n, to]] of Object.entries(CANVAS)) for (const t of to) tokens[t] = n;
  for (const [t, kind] of Object.entries(DERIVED)) tokens[t] = derived(OLD[t], kind);
  for (const [t, on] of Object.entries(ALPHAS)) {
    const want = contrast(rgbOf(OLD[on]), color(OLD[t], rgbOf(OLD[on])));
    const m = /^rgba\(0, 0, 0, ([\d.]+)\)$/.exec(OLD[t]);
    const decimals = m[1].split('.')[1]?.length ?? 0;
    let best = null;
    for (let a = 0; a <= 0.5; a += 0.0001) {
      const d = Math.abs(contrast(rgbOf(tokens[on]), color(`rgba(0, 0, 0, ${a})`, rgbOf(tokens[on]))) - want);
      if (best === null || d < best.d) best = { a, d };
    }
    tokens[t] = `rgba(0, 0, 0, ${String(Number(best.a.toFixed(decimals)))})`;
  }
  for (const t of UNDRAWN) tokens[t] = OLD[t];
  const lifts = {};
  for (const surface of Object.keys(DERIVED).filter((t) => DERIVED[t] === 'tint')) {
    const on = PAIRS.filter(([, bgs]) => bgs[0] === surface);
    const linear = rgbOf(OLD[surface]).map((v, i) => lin(v) * shift[i]);
    let L = lum(rgbOf(tokens[surface]));
    const from = tokens[surface];
    while (on.some((p) => ratioOf(tokens, p) < 4.5)) {
      L += 0.0001;
      tokens[surface] = atLuminance(linear, L);
    }
    if (tokens[surface] !== from) lifts[surface] = { from, to: tokens[surface], by: on.filter((p) => ratioOf({ ...tokens, [surface]: from }, p) < 4.5).map(([fg]) => fg) };
  }
  return { tokens, lifts };
}

let good = 0;
let total = 0;
const check = (ok, line) => {
  total++;
  if (ok) good++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${line}`);
};
const { tokens: want, lifts } = derive();
const isColour = (v) => /^#[0-9a-f]{6}$/.test(v) || /^rgba\(/.test(v) || v === 'transparent';
const colourTokens = Object.keys(OLD).filter((t) => isColour(OLD[t]) && t !== 'lift');

console.log(`Paper's tokens, ${BASE} → this tree (${Object.keys(NEW).length} tokens, ${colourTokens.length} of them colours)`);
for (const t of Object.keys(OLD)) {
  const role = Object.entries(CANVAS).find(([, [, , to]]) => to.includes(t))?.[0];
  const how = role ? `canvas ${role}` : t in DERIVED ? `derived (${DERIVED[t]})${lifts[t] ? `, lifted from ${lifts[t].from} for ${lifts[t].by.join(', ')}` : ''}` : t in ALPHAS ? 'derived (alpha)' : UNDRAWN.includes(t) ? 'not drawn, kept' : isColour(OLD[t]) && t !== 'lift' ? 'kept' : 'not a colour, kept';
  console.log(`  ${t.padEnd(18)} ${String(OLD[t]).padEnd(18)} → ${String(NEW[t]).padEnd(18)} ${OLD[t] === NEW[t] ? 'same' : 'changed'}; ${how}`);
}
console.log('\nPairs Paper draws (contrast 0.3.16 → this tree):');
for (const p of [...PAIRS, ...NOT_DRAWN, ...LINES]) {
  const [fg, bgs, where] = p;
  console.log(`  ${fg.padEnd(16)} on ${bgs.join(' + ').padEnd(28)} ${ratioOf(OLD, p).toFixed(2).padStart(5)} → ${ratioOf(NEW, p).toFixed(2).padStart(5)}  ${where}${PAIRS.includes(p) && ratioOf(NEW, p) < 4.5 ? '  UNDER 4.5' : ''}`);
}
console.log('');

// 1
const canvasBad = Object.entries(CANVAS).flatMap(([role, [, n, to]]) => to.filter((t) => NEW[t] !== n).map((t) => `${t} ${NEW[t]} (canvas ${role} ${n})`));
check(canvasBad.length === 0, `the canvas's colours on their tokens (${Object.values(CANVAS).reduce((n, [, , to]) => n + to.length, 0)} tokens)${canvasBad.length ? `: ${canvasBad.join(', ')}` : ''}`);
// 2
const derivedBad = colourTokens.filter((t) => NEW[t] !== want[t]).map((t) => `${t} ${NEW[t]} (derived ${want[t]})`);
check(derivedBad.length === 0, `every other colour token is the derivation's (${colourTokens.length} colour tokens in all)${derivedBad.length ? `: ${derivedBad.join(', ')}` : ''}`);
// 3
const under = PAIRS.filter((p) => ratioOf(NEW, p) < 4.5);
const lowest = PAIRS.map((p) => [ratioOf(NEW, p), p]).sort((a, b) => a[0] - b[0])[0];
check(under.length === 0, `every text and glyph pair Paper draws reaches 4.5:1 (${PAIRS.length} pairs; lowest ${lowest[0].toFixed(2)}, ${lowest[1][0]} on ${lowest[1][1].join(' + ')})${under.length ? `: under: ${under.map(([f, b]) => `${f} on ${b.join(' + ')}`).join(', ')}` : ''}`);
// 4
const nonColour = Object.keys(OLD).filter((t) => !colourTokens.includes(t));
const keys = (o) => Object.keys(o).join();
const nonColourBad = nonColour.filter((t) => NEW[t] !== OLD[t]);
check(nonColourBad.length === 0 && keys(NEW) === keys(OLD), `the ${nonColour.length} non-colour tokens (${nonColour.join(', ')}) byte-identical, the same ${Object.keys(OLD).length} tokens in the same order${nonColourBad.length ? `: ${nonColourBad.join(', ')}` : ''}`);
for (const theme of ['night', 'dark']) {
  const own = JSON.stringify(themeTokens(theme)) === JSON.stringify(oldThemes(theme));
  const drawn = JSON.stringify({ ...NEW, ...themeTokens(theme) }) === JSON.stringify({ ...OLD, ...oldThemes(theme) });
  check(own && drawn, `${theme}: its own ${Object.keys(themeTokens(theme)).length} tokens and the ${Object.keys({ ...NEW, ...themeTokens(theme) }).length} it draws with (over Paper's) byte-identical to ${BASE}'s`);
}
const themesFile = readFileSync(join(root, 'src', 'shared', 'ui', 'themes.js')).equals(git('show', `${BASE}:src/shared/ui/themes.js`));
check(themesFile, `src/shared/ui/themes.js byte-identical to ${BASE}'s`);
// 5
for (const f of ['bridge/pyrite-bridge.mjs', 'utils/claude/deep-system-prompt.md', 'utils/claude/deep-schema.json']) {
  check(readFileSync(join(root, 'release-files', f)).equals(git('show', `${BASE}:release-files/${f}`)), `release-files/${f} byte-identical to ${BASE}'s`);
}
console.log(`${good}/${total}`);
process.exit(good === total ? 0 : 1);
