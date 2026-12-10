// 0.3.17 (docs/0.3.17-BRIEF.md): pictures of Paper, dimmed, for review, before (the 0.3.16 release, which
// test/replay/compare.mjs takes from its candidate at the tag v0.3.16) and after (the new build), on a near-black page
// like axiom's (#050608), in headless Chromium on a frozen clock: node test/browser/paper-shots.mjs (builds
// dist/extension first; PYRITE_CHROMIUM names the browser). Each view is a build's own code fed its own background's
// replay of a fixture (test/replay/drive.mjs); the deep answers are the fixture's own, or a copy's made for the picture.
// copycats' own answer quotes an X post its recording lacks, so the answer keeps no fact; the copies here drop the
// quotes (a fact with no quote is kept), and two more are made from it. Writes test/browser/shots/0.3.17/:
//   page-copycats.paper-<before|after>.png  the panel on copycats: its red finding (it carries a verified token's
//                                           name; the pill's "poses as"), the OG line, the finished deep box (Partly
//                                           true, its facts, its red flags)
//   page-split.paper-<before|after>.png     the panel on a copy of copycats whose two checks disagree (Story is false,
//                                           Story checks out): Split, with check 1's facts open
//   page-amber.paper-<before|after>.png     the panel on gtavi-flags: its amber finding (the X account renamed)
//   pills.paper-<before|after>.png          the pill in each tone with each deep word on it: checking; red (copycats)
//                                           and amber (gtavi-flags), each with Partly true, Story is false, Story
//                                           checks out and Split; grey (waldo: Can't confirm; gtavi: No story); no
//                                           finding and no deep check (brakko)
//   popup.paper-<before|after>.png          the popup on copycats
//   <page-copycats|page-split|page-amber|popup|pills>.paper-compare.png  before and after side by side
//   page-copycats.<night|dark>.png          the new build in Night and Dark
// The checks: each Paper view shows what it is for; every text the new Paper draws (the pill, the panel, the popup;
// pseudo-elements' text included; not the screen-reader-only line, which is not drawn) reaches 4.5:1 against what it
// is drawn on, read from the rendered page's computed colours with see-through layers laid over what is under them; in
// Night and Dark every view is the same picture, pixel for pixel, as the 0.3.16 release's. No page errors. Prints N/N.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { buildExtension } from '../../scripts/build.mjs';
import { releaseBuild } from '../replay/compare.mjs';
import { pixelDiff, serve } from './lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outDir = join(root, 'test', 'browser', 'shots', '0.3.17');
const BACKDROP = '#050608';
const DETERMINISTIC = ['--run-all-compositor-stages-before-draw', '--disable-partial-raster', '--disable-threaded-animation', '--disable-threaded-scrolling', '--disable-checker-imaging', '--disable-gpu'];

// copycats' own answer, its quotes dropped (Partly true), and two made from it for the pictures: its first story fact
// false (Story is false) and every story fact true (Story checks out)
const copycats = JSON.parse(readFileSync(join(root, 'test', 'fixtures', 'replay', 'copycats.json'), 'utf8'));
const OWN = { ...copycats.answers[0], facts: copycats.answers[0].facts.map(({ quote, ...f }) => f) };
const FALSE = { ...OWN, facts: OWN.facts.map((f, i) => (i === 0 ? { ...f, opinion: 'likely_false', why: 'Made for the picture: the check found no such name.' } : f)), summary: 'The story does not hold up: made for the picture.' };
const TRUE = { ...OWN, facts: OWN.facts.map((f) => ({ ...f, opinion: 'likely_true' })), summary: 'The story holds up: made for the picture.' };
const SPLIT = { checks: [FALSE, TRUE] };

function fixtureCopy(name, base, answers) {
  const fx = JSON.parse(readFileSync(join(root, 'test', 'fixtures', 'replay', `${base}.json`), 'utf8'));
  const file = join(root, 'test', 'out', 'replay', `${name}.paper-shots.json`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(answers === undefined ? fx : { ...fx, answers }));
  return { name, file, mint: fx.mint, clock: fx.clock };
}
const FIXTURES = {
  copycats: fixtureCopy('copycats', 'copycats', [OWN]),
  'copycats-false': fixtureCopy('copycats-false', 'copycats', [FALSE]),
  'copycats-true': fixtureCopy('copycats-true', 'copycats', [TRUE]),
  'copycats-split': fixtureCopy('copycats-split', 'copycats', [SPLIT]),
  'gtavi-flags': fixtureCopy('gtavi-flags', 'gtavi-flags'),
  'gtavi-flags-partly': fixtureCopy('gtavi-flags-partly', 'gtavi-flags', [OWN]),
  'gtavi-flags-false': fixtureCopy('gtavi-flags-false', 'gtavi-flags', [FALSE]),
  'gtavi-flags-true': fixtureCopy('gtavi-flags-true', 'gtavi-flags', [TRUE]),
  'gtavi-flags-split': fixtureCopy('gtavi-flags-split', 'gtavi-flags', [SPLIT]),
  waldo: fixtureCopy('waldo', 'waldo'),
  gtavi: fixtureCopy('gtavi', 'gtavi'),
  brakko: fixtureCopy('brakko', 'brakko'),
};

// a background's run of a fixture copy: its page-port messages and its final storage
function replay(dir, fx, build) {
  const out = join(root, 'test', 'out', 'replay', `${fx.name}.${build}.for-paper-shots.json`);
  const r = spawnSync(process.execPath, [join(root, 'test/replay/drive.mjs'), join(dir, 'background.js'), fx.file, out], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`replay ${fx.name} (${build}): ${r.stderr}`);
  const run = JSON.parse(readFileSync(out, 'utf8'));
  return { mint: fx.mint, clock: fx.clock, messages: run.trace.filter((e) => e.kind === 'port.out' && e.port === 0).map((e) => e.message), storage: run.storage };
}

// every text drawn in a scope (a shadow root or the popup's document), each with its colour and what is under it:
// the backgrounds of it and its ancestors (across the shadow root to its host), see-through ones laid over the
// first solid one, the page's backdrop when none is. Pseudo-elements with text count as their own
const SWEEP = (scope, backdrop) => {
  const rgba = (s) => {
    const m = /^rgba?\(([^)]+)\)$/.exec(String(s).trim());
    if (!m) return null;
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  };
  const over = (top, under) => [0, 1, 2].map((i) => top[3] * top[i] + (1 - top[3]) * under[i]);
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const parentOf = (e) => e.parentElement ?? (e.getRootNode() instanceof ShadowRoot ? e.getRootNode().host : null);
  const under = (e) => {
    const layers = [];
    for (let x = e; x; x = parentOf(x)) {
      const c = rgba(getComputedStyle(x).backgroundColor);
      if (c && c[3] > 0) {
        layers.push(c);
        if (c[3] === 1) break;
      }
    }
    let base = layers.at(-1)?.[3] === 1 ? layers.pop() : backdrop;
    for (const layer of layers.reverse()) base = over(layer, base);
    return base.slice(0, 3).map((v) => Math.round(v));
  };
  const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  const name = (e, pseudo = '') => `${e.tagName.toLowerCase()}${e.classList.length ? `.${[...e.classList].join('.')}` : ''}${e.dataset.tone ? `[${e.dataset.tone}]` : ''}${pseudo}`;
  const out = [];
  const each = (e, pseudo, text) => {
    const style = getComputedStyle(e, pseudo || null);
    if (style.visibility !== 'visible' || style.display === 'none') return;
    const ink = rgba(style.color);
    if (!ink || ink[3] === 0) return;
    const bg = under(e);
    const fg = ink[3] === 1 ? ink.slice(0, 3) : over(ink, bg).map((v) => Math.round(v));
    out.push({ what: name(e, pseudo), text: text.trim().slice(0, 40), fg: hex(fg), bg: hex(bg), ratio: Math.round(ratio(fg, bg) * 100) / 100 });
  };
  for (const e of scope.querySelectorAll('*')) {
    // not drawn: no box, or a box of a pixel or less (the screen-reader-only line)
    const box = e.getBoundingClientRect();
    if (e.getClientRects().length === 0 || box.width <= 1 || box.height <= 1 || e.closest('.sr-only')) continue;
    const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('');
    if (own.trim() !== '') each(e, '', own);
    for (const pseudo of ['::before', '::after']) {
      const content = getComputedStyle(e, pseudo).content;
      if (content && content !== 'none' && content !== 'normal' && content.replace(/["']/g, '').trim() !== '') each(e, pseudo, content.replace(/["']/g, ''));
    }
  }
  return out;
};
const BACKDROP_RGB = [5, 6, 8, 1];

// what the checks read in the page's shadow root
const READ = (scope) => ({
  pill: (() => {
    const p = scope.querySelector('.pill');
    const coin = scope.querySelector('.pill .coin');
    return p && !p.hidden ? { tone: p.dataset.tone, text: p.innerText, coin: coin && !coin.hidden ? { text: coin.textContent, tone: coin.dataset.tone } : null } : null;
  })(),
  items: [...scope.querySelectorAll('.panel .item')].filter((e) => e.getClientRects().length > 0).map((e) => ({ tone: e.dataset.tone, text: e.innerText })),
  answer: scope.querySelector('.deep-answer') ? { text: scope.querySelector('.deep-answer').textContent, tone: scope.querySelector('.deep-answer').dataset.tone } : null,
  facts: [...scope.querySelectorAll('.deep-item')].filter((e) => e.getClientRects().length > 0).map((e) => e.dataset.tone),
  flags: [...scope.querySelectorAll('.deep-flags li')].filter((e) => e.getClientRects().length > 0).length,
  votes: [...scope.querySelectorAll('.deep-vote')].map((v) => ({ answer: v.querySelector('.deep-vote-answer')?.textContent ?? null, tone: v.dataset.tone, expanded: v.querySelector('.deep-vote-toggle')?.getAttribute('aria-expanded') ?? null })),
  panel: scope.querySelector('.panel:not([hidden])')?.innerText ?? '',
});

const pageHtml = () => {
  const html = join(root, 'test', 'out', 'browser', 'paper-axiom-page.html');
  mkdirSync(dirname(html), { recursive: true });
  writeFileSync(html, `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>axiom test page</title>
<style>html,body{margin:0;background:${BACKDROP};color:#ddd;font:14px system-ui}</style></head>
<body><main></main>
<script src="/__ext/content-scripts/content.js"></script></body></html>`);
  return html;
};

// a page view: the coin's messages (all, or the first `upTo`), the panel opened (and `then` pressed) or the pill alone
async function pageView(browser, dir, rec, { theme = 'paper', panel = true, upTo = null, then = [] } = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1400 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install({ time: new Date(rec.clock + 60000) });
  const storage = { local: theme === 'paper' ? {} : { theme }, session: {} };
  await page.addInitScript({ content: `${readFileSync(join(root, 'test', 'browser', 'page-stub.js'), 'utf8')}(${JSON.stringify({ storage })});` });
  await serve(page, 'https://axiom.trade', dir, { [`/meme/${rec.mint}`]: pageHtml(), '/__ext/content-scripts/content.js': join(dir, 'content-scripts', 'content.js') });
  await page.goto(`https://axiom.trade/meme/${rec.mint}`);
  await page.clock.runFor(1000);
  const scanId = await page.evaluate(() => globalThis.__pyrite.posts.filter((p) => p.message.type === 'coin').at(-1)?.message.scanId ?? null);
  for (const m of upTo === null ? rec.messages : rec.messages.slice(0, upTo)) {
    await page.evaluate((x) => globalThis.__pyrite.deliver(x), JSON.parse(JSON.stringify(m).replaceAll('"page-scan-1"', JSON.stringify(scanId))));
    await page.clock.runFor(200);
  }
  const press = async (selector) => {
    const box = await page.evaluate((sel) => {
      const r = globalThis.__pyrite.roots[0]?.querySelector(sel)?.getBoundingClientRect();
      return r && r.width > 0 ? { x: r.x + Math.min(20, r.width / 2), y: r.y + r.height / 2 } : null;
    }, selector);
    if (box) {
      await page.mouse.click(box.x, box.y);
      await page.mouse.move(1200, 1350);
      await page.clock.runFor(300);
    }
    return box !== null;
  };
  let opened = true;
  if (panel) {
    opened = await press('.pill');
    for (const selector of then) opened = (await press(selector)) && opened;
  }
  const clip = await page.evaluate((margin) => {
    const scope = globalThis.__pyrite.roots[0];
    const rects = ['.pill', '.panel:not([hidden])'].map((s) => scope?.querySelector(s)?.getBoundingClientRect()).filter((r) => r && r.width > 0);
    if (rects.length === 0) return null;
    const x = Math.max(0, Math.floor(Math.min(...rects.map((r) => r.left)) - margin));
    const y = Math.max(0, Math.floor(Math.min(...rects.map((r) => r.top)) - margin));
    return { x, y, width: Math.ceil(Math.max(...rects.map((r) => r.right)) + margin) - x, height: Math.ceil(Math.max(...rects.map((r) => r.bottom)) + margin) - y };
  }, panel ? 24 : 12);
  const read = await page.evaluate(`(${READ})(globalThis.__pyrite.roots[0])`);
  const sweep = await page.evaluate(`(${SWEEP})(globalThis.__pyrite.roots[0], ${JSON.stringify(BACKDROP_RGB)})`);
  const png = await page.screenshot({ animations: 'disabled', caret: 'hide', ...(clip ? { clip } : {}) });
  await page.close();
  return { png, read, sweep, errors, opened };
}

const POPUP_STUB = ({ local, session, commands, version }) => {
  const area = (o) => ({
    get: async (k) => {
      if (k == null) return { ...o };
      const ks = Array.isArray(k) ? k : typeof k === 'string' ? [k] : Object.keys(k);
      const r = {};
      for (const x of ks) if (x in o) r[x] = JSON.parse(JSON.stringify(o[x]));
      return r;
    },
    set: async (v) => Object.assign(o, v),
    remove: async () => {},
  });
  const port = () => ({ postMessage() {}, onDisconnect: { addListener() {} }, onMessage: { addListener() {} }, disconnect() {} });
  globalThis.chrome = {
    runtime: { id: 'hegfbajilkihmgclmnajpkhckogfplni', getManifest: () => ({ version }), connect: port },
    storage: { local: area(local), session: area(session), onChanged: { addListener() {} } },
    commands: { getAll: async () => commands },
    tabs: { create: async () => ({}) },
  };
};

// the popup on a fixture's stored session, as shots.mjs draws it, on the backdrop
async function popupView(browser, dir, rec, theme = 'paper') {
  const local = { claudeOn: true, deepThorough: true, deepFees: true, botVolume: true, textSize: 'normal', 'scan.log': [], ...(theme === 'paper' ? {} : { theme }) };
  const commands = [{ name: 'deep-check', description: 'Deep check the coin open on axiom.trade', shortcut: 'Alt+Shift+P' }];
  const page = await browser.newPage({ viewport: { width: 420, height: 900 }, deviceScaleFactor: 1 });
  await page.clock.setFixedTime(new Date(rec.clock + 60000));
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const chunk = /src="(\/chunks\/popup-[^"]+\.js)"/.exec(readFileSync(join(dir, 'popup.html'), 'utf8'))[1];
  const version = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')).version;
  const html = join(root, 'test', 'out', 'browser', 'paper-shots-popup.html');
  writeFileSync(html, `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Pyrite</title><style>html,body{margin:0;background:${BACKDROP}}</style>
<script>(${POPUP_STUB})(${JSON.stringify({ local, session: structuredClone(rec.storage.session), commands, version })});</script>
<script type="module" src="${chunk}"></script></head><body></body></html>`);
  await serve(page, 'http://pyrite.test', dir, { '/popup-shot.html': html });
  await page.goto('http://pyrite.test/popup-shot.html');
  await page.waitForSelector('.popup');
  await page.waitForTimeout(400);
  await page.evaluate(() => document.fonts.ready);
  const sweep = await page.evaluate(`(${SWEEP})(document.querySelector('.popup'), ${JSON.stringify(BACKDROP_RGB)})`);
  const text = await page.evaluate(() => document.querySelector('.popup')?.innerText ?? '');
  const png = await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' });
  await page.close();
  return { png, read: { text }, sweep, errors, opened: true };
}

// pictures laid out on the backdrop: in a row (side by side, with a caption over each) or a column
async function compose(browser, pngs, captions, row) {
  const page = await browser.newPage();
  const b64 = await page.evaluate(
    async ([list, words, across, backdrop]) => {
      const imgs = await Promise.all(list.map(async (x) => createImageBitmap(await (await fetch(`data:image/png;base64,${x}`)).blob())));
      const gap = 16;
      const head = words.length ? 28 : 0;
      const w = across ? imgs.reduce((s, i) => s + i.width, 0) + gap * (imgs.length + 1) : Math.max(...imgs.map((i) => i.width)) + gap * 2;
      const h = across ? Math.max(...imgs.map((i) => i.height)) + head + gap * 2 : imgs.reduce((s, i) => s + i.height, 0) + gap * (imgs.length + 1);
      const c = new OffscreenCanvas(w, h);
      const g = c.getContext('2d');
      g.fillStyle = backdrop;
      g.fillRect(0, 0, w, h);
      g.font = '13px system-ui, sans-serif';
      g.fillStyle = '#9aa0a6';
      let at = gap;
      imgs.forEach((img, i) => {
        if (across) {
          if (words[i]) g.fillText(words[i], at, gap + 14);
          g.drawImage(img, at, gap + head);
          at += img.width + gap;
        } else {
          g.drawImage(img, gap, at);
          at += img.height + gap;
        }
      });
      const blob = await c.convertToBlob({ type: 'image/png' });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(s);
    },
    [pngs.map((p) => p.toString('base64')), captions, row, BACKDROP],
  );
  await page.close();
  return Buffer.from(b64, 'base64');
}

await buildExtension();
mkdirSync(outDir, { recursive: true });
const builds = { before: releaseBuild('0.3.16'), after: join(root, 'dist', 'extension') };
const browser = await chromium.launch({ args: DETERMINISTIC, ...(process.env.PYRITE_CHROMIUM ? { executablePath: process.env.PYRITE_CHROMIUM } : {}) });
console.log(`Chromium ${browser.version()}`);
const recs = Object.fromEntries(Object.keys(builds).map((b) => [b, Object.fromEntries(Object.entries(FIXTURES).map(([k, fx]) => [k, replay(builds[b], fx, b)]))]));

// the views, each in a build: the Paper pictures, and the ones checked against 0.3.16 in Night and Dark
// the pill: [what, fixture, how far, its tone, its deep word and that word's tone (null: none)]
const PILLS = [
  ['checking', 'copycats', { upTo: 2 }, 'checking', null, null],
  ['red, Partly true', 'copycats', {}, 'red', 'Partly true', 'amber'],
  ['red, Story is false', 'copycats-false', {}, 'red', 'Story is false', 'red'],
  ['red, Story checks out', 'copycats-true', {}, 'red', 'Story checks out', 'green'],
  ['red, Split', 'copycats-split', {}, 'red', 'Split', 'amber'],
  ['amber, No story', 'gtavi-flags', {}, 'amber', 'No story', 'grey'],
  ['amber, Partly true', 'gtavi-flags-partly', {}, 'amber', 'Partly true', 'amber'],
  ['amber, Story is false', 'gtavi-flags-false', {}, 'amber', 'Story is false', 'red'],
  ['amber, Story checks out', 'gtavi-flags-true', {}, 'amber', 'Story checks out', 'green'],
  ['amber, Split', 'gtavi-flags-split', {}, 'amber', 'Split', 'amber'],
  ["grey, Can't confirm", 'waldo', {}, 'grey', "Can't confirm", 'amber'],
  ['grey, No story', 'gtavi', {}, 'grey', 'No story', 'grey'],
  ['no finding, no deep check', 'brakko', {}, 'grey', null, null],
];
const PAGES = [
  ['page-copycats', 'copycats', ['.showall']],
  ['page-split', 'copycats-split', ['.deep-vote-toggle']],
  ['page-amber', 'gtavi-flags', []],
];
const view = (build, key, theme, opts) => pageView(browser, builds[build], recs[build][key], { theme, ...opts });
const shots = {};
for (const build of Object.keys(builds)) {
  for (const theme of ['paper', 'night', 'dark']) {
    for (const [name, key, then] of PAGES) shots[`${name}.${theme}-${build}`] = await view(build, key, theme, { then });
    shots[`popup.${theme}-${build}`] = await popupView(browser, builds[build], recs[build].copycats, theme);
    const pills = [];
    for (const [what, key, opts, ...want] of PILLS) pills.push({ what, want, ...(await view(build, key, theme, { panel: false, ...opts })) });
    shots[`pills.${theme}-${build}`] = { png: await compose(browser, pills.map((p) => p.png), [], false), pills, errors: pills.flatMap((p) => p.errors), sweep: pills.flatMap((p) => p.sweep.map((s) => ({ ...s, pill: p.what }))), opened: true };
  }
}
const VIEWS = ['page-copycats', 'page-split', 'page-amber', 'pills', 'popup'];
const written = [];
const write = (name, png) => {
  writeFileSync(join(outDir, `${name}.png`), png);
  written.push(join(outDir, `${name}.png`));
};
for (const name of VIEWS) for (const build of Object.keys(builds)) write(`${name}.paper-${build}`, shots[`${name}.paper-${build}`].png);
for (const name of VIEWS) write(`${name}.paper-compare`, await compose(browser, [shots[`${name}.paper-before`].png, shots[`${name}.paper-after`].png], ['0.3.16 Paper', '0.3.17 Paper, dimmed'], true));
for (const theme of ['night', 'dark']) write(`page-copycats.${theme}`, shots[`page-copycats.${theme}-after`].png);

// the checks
const pillLine = (p) => `${p.what}: ${p.read.pill?.tone ?? 'none'}${p.read.pill?.coin ? ` / ${p.read.pill.coin.text} (${p.read.pill.coin.tone})` : ''}`;
const pillOk = (p) => {
  const [tone, word, wordTone] = p.want;
  return p.read.pill !== null && p.read.pill.tone === tone && (word === null ? p.read.pill.coin === null : p.read.pill.coin?.text === word && p.read.pill.coin.tone === wordTone);
};
const lowest = (list) => list.reduce((m, s) => (m === null || s.ratio < m.ratio ? s : m), null);
const failing = (list) => list.filter((s) => s.ratio < 4.5);
const checks = [];
const check = (what, pass, detail) => checks.push([what, pass, detail]);
for (const build of Object.keys(builds)) {
  const own = shots[`page-copycats.paper-${build}`].read;
  check(`${build}: copycats' panel: the red finding, the OG line, the finished deep box (Partly true in amber, a true fact in green and a false one in red, 3 red flags)`, own.items.some((i) => i.tone === 'red' && /verified token/.test(i.text)) && own.items.some((i) => /^OG: /m.test(i.text)) && own.answer?.text === 'Partly true' && own.answer.tone === 'amber' && own.facts.join() === 'green,red' && own.flags === 3, JSON.stringify(own).slice(0, 700));
  const split = shots[`page-split.paper-${build}`].read;
  check(`${build}: the split copy's panel says Split in amber, check 1 Story is false (red, its facts open), check 2 Story checks out (green)`, split.answer?.text === 'Split' && split.answer.tone === 'amber' && split.votes.length === 2 && split.votes[0].tone === 'red' && split.votes[0].expanded === 'true' && split.votes[1].tone === 'green' && split.votes[1].expanded === 'false', JSON.stringify(split).slice(0, 700));
  const amber = shots[`page-amber.paper-${build}`].read;
  check(`${build}: gtavi-flags' panel shows its amber finding`, amber.items.some((i) => i.tone === 'amber'), JSON.stringify(amber).slice(0, 700));
  const popup = shots[`popup.paper-${build}`].read.text;
  check(`${build}: the popup shows copycats' finding and deep answer (poses as, Partly true)`, /poses as/.test(popup) && /Partly true/.test(popup), popup.slice(0, 400));
  const pills = shots[`pills.paper-${build}`].pills;
  check(`${build}: every pill has its tone and deep word (${pills.length} pills)`, pills.every(pillOk), pills.filter((p) => !pillOk(p)).map(pillLine).join('; '));
}
const sweepOf = (theme, build) => VIEWS.flatMap((name) => shots[`${name}.${theme}-${build}`].sweep.map((s) => ({ ...s, view: name })));
const newSweep = sweepOf('paper', 'after');
const oldSweep = sweepOf('paper', 'before');
check(`after: every text Paper draws reaches 4.5:1 on what is under it (${newSweep.length} texts; lowest ${JSON.stringify(lowest(newSweep))})`, newSweep.length > 0 && failing(newSweep).length === 0, JSON.stringify(failing(newSweep)));
const diffPage = await browser.newPage();
for (const theme of ['night', 'dark']) {
  for (const name of VIEWS) {
    const [a, b] = [shots[`${name}.${theme}-before`], shots[`${name}.${theme}-after`]];
    const d = await pixelDiff(diffPage, a.png, b.png);
    check(`${theme}: ${name} is the same picture as 0.3.16's`, d.same === true, JSON.stringify(d));
  }
}
check('no page errors', Object.values(shots).every((s) => s.errors.length === 0), Object.entries(shots).filter(([, s]) => s.errors.length).map(([k, s]) => `${k}: ${s.errors.join('; ')}`).join(' | '));
check('every press found its target', Object.values(shots).every((s) => s.opened), Object.entries(shots).filter(([, s]) => !s.opened).map(([k]) => k).join(', '));
await browser.close();

// the texts drawn, before and after, one line per colour pair (the lowest ratio of each)
const pairs = (list) => {
  const m = new Map();
  for (const s of list) {
    const k = `${s.fg} on ${s.bg}`;
    if (!m.has(k) || s.ratio < m.get(k).ratio) m.set(k, s);
  }
  return [...m.values()].sort((a, b) => a.ratio - b.ratio);
};
console.log(`\nafter: ${pairs(newSweep).length} colour pairs drawn as text, lowest first`);
for (const s of pairs(newSweep)) console.log(`  ${s.ratio.toFixed(2).padStart(5)}  ${s.fg} on ${s.bg}  ${s.view}${s.pill ? ` (${s.pill})` : ''} ${s.what} "${s.text}"`);
console.log(`before (0.3.16): ${pairs(oldSweep).length} colour pairs, lowest ${JSON.stringify(lowest(oldSweep))}; under 4.5: ${pairs(oldSweep).filter((s) => s.ratio < 4.5).map((s) => `${s.ratio} ${s.fg} on ${s.bg} ${s.what}`).join('; ') || 'none'}`);
console.log(`\npills, before: ${shots['pills.paper-before'].pills.map(pillLine).join('; ')}`);
console.log(`pills, after:  ${shots['pills.paper-after'].pills.map(pillLine).join('; ')}\n`);
let good = 0;
for (const [what, pass, detail] of checks) {
  if (pass) good++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${what}${pass ? '' : `: ${detail}`}`);
}
for (const file of written) console.log(`wrote ${file}`);
console.log(`${good}/${checks.length}`);
process.exit(good === checks.length ? 0 : 1);
