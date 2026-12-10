// 0.3.3: before and after pictures of the pill's narrative-age tag and the panel's first-coin lines, for review, and the fit check. node test/browser/narrative-shots.mjs (builds dist/extension first; PYRITE_CHROMIUM names
// the browser). Each view is a build's own content script fed the port messages its own background sent in a replay
// of a fixture (test/replay/drive.mjs): "before" is the 0.3.2 release (test/replay/compare.mjs takes it from the tag
// v0.3.2), "after" the new build. Writes test/browser/shots/0.3.3/<view>-<theme>.<before|after>.png:
//   pill-amber   fixture copycats (Solaneese): "same pic 46h ago", beside the red "poses as SOLANEESE +1" and the
//                deep check's label (the widest pill the fixtures give)
//   pill-grey    the same coin before its pictures are compared (the links stage): "name 46h ago"
//   pill-capped  live recording narrative-hbxhmn: "same pic 2d+ ago" (Jupiter's answer was full)
//   panel-bahd3v live recording narrative-bahd3v (the Oct 15 wave's first Waldo), panel open with "show all": no
//                amber copy (as 0.3.2), the grey tag "name 25d+ ago" and the grey Copies lines
//   panel        narrative-hbxhmn, panel open with "show all": the copy line with "first with this picture", its
//                axiom ↗ chart ↗ account ↗ chips, and the grey "first named Waldo" line in Copies
// The fit check: every pill view after, in the three themes and the three text sizes, must show all of its parts
// inside the pill (a pill with the tag may grow by 14em past the 360 px cap; the popup's pill wraps the tag under its
// words instead). Prints N/N.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { buildExtension } from '../../scripts/build.mjs';
import { v032Build } from '../replay/compare.mjs';
import { serve } from './lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outDir = join(root, 'test', 'browser', 'shots', '0.3.3');
const THEMES = ['paper', 'night', 'dark'];
const SIZES = ['normal', 'large', 'larger'];
const DETERMINISTIC = ['--run-all-compositor-stages-before-draw', '--disable-partial-raster', '--disable-threaded-animation', '--disable-threaded-scrolling', '--disable-checker-imaging', '--disable-gpu'];

const fixtureFile = (name) => [join(root, 'test', 'fixtures', 'replay', `${name}.json`), join(root, 'test', 'fixtures', 'narrative', `${name}.json`)].find((f) => {
  try {
    readFileSync(f);
    return true;
  } catch {
    return false;
  }
});

// a background's run of a fixture: its page-port messages
function replay(dir, fixture, build) {
  const out = join(root, 'test', 'out', 'replay', `${fixture}.${build}.for-narrative-shots.json`);
  mkdirSync(dirname(out), { recursive: true });
  const r = spawnSync(process.execPath, [join(root, 'test/replay/drive.mjs'), join(dir, 'background.js'), fixtureFile(fixture), out], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`replay ${fixture} ${build}: ${r.stderr}`);
  const run = JSON.parse(readFileSync(out, 'utf8'));
  const fx = JSON.parse(readFileSync(fixtureFile(fixture), 'utf8'));
  return { mint: fx.mint, clock: fx.clock, messages: run.trace.filter((e) => e.kind === 'port.out' && e.port === 0).map((e) => e.message), storage: run.storage };
}

// the popup's own page, reading the storage the background left (its popup.scan: the popup's re-read of the coin)
const POPUP_STUB = ({ local, session }) => {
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
    runtime: { id: 'hegfbajilkihmgclmnajpkhckogfplni', getManifest: () => ({ version: '0.3.3' }), connect: port },
    storage: { local: area(local), session: area(session), onChanged: { addListener() {} } },
    commands: { getAll: async () => [] },
    tabs: { create: async () => ({}) },
  };
};

async function popupView(browser, dir, rec, { theme, textSize = 'normal' }) {
  const local = { claudeOn: true, 'scan.log': [], ...(theme === 'paper' ? {} : { theme }), ...(textSize === 'normal' ? {} : { textSize }) };
  const page = await browser.newPage({ viewport: { width: 420, height: 900 }, deviceScaleFactor: 1 });
  await page.clock.setFixedTime(new Date(rec.clock + 60000));
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const chunk = /src="(\/chunks\/popup-[^"]+\.js)"/.exec(readFileSync(join(dir, 'popup.html'), 'utf8'))[1];
  const html = join(root, 'test', 'out', 'browser', 'narrative-popup.html');
  writeFileSync(html, `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Pyrite</title><style>html,body{margin:0;background:#0b0c10}</style>
<script>(${POPUP_STUB})(${JSON.stringify({ local, session: rec.storage.session })});</script>
<script type="module" src="${chunk}"></script></head><body></body></html>`);
  await serve(page, 'http://pyrite.test', dir, { '/narrative-popup.html': html });
  await page.goto('http://pyrite.test/narrative-popup.html');
  await page.waitForSelector('.popup .result .pill');
  await page.waitForTimeout(300);
  const fit = await page.evaluate(() => {
    const pill = document.querySelector('.popup .result .pill');
    const box = pill.getBoundingClientRect();
    const parts = [...pill.children].filter((e) => !e.hidden && e.getBoundingClientRect().width > 0);
    return { width: Math.round(box.width), out: parts.filter((e) => e.getBoundingClientRect().right > box.right - 1 + 0.5).map((e) => e.className.baseVal ?? e.className), tag: pill.querySelector('.tag')?.textContent ?? null };
  });
  const png = await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' });
  await page.close();
  return { png, fit, errors };
}

async function view(browser, dir, rec, { theme, textSize = 'normal', beforePictures = false, panel = false }) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install({ time: new Date(rec.clock + 60000) });
  const storage = { local: { ...(theme === 'paper' ? {} : { theme }), ...(textSize === 'normal' ? {} : { textSize }) }, session: {} };
  await page.addInitScript({ content: `${readFileSync(join(root, 'test', 'browser', 'page-stub.js'), 'utf8')}(${JSON.stringify({ storage })});` });
  const html = join(root, 'test', 'out', 'browser', 'axiom-page.html');
  mkdirSync(dirname(html), { recursive: true });
  writeFileSync(html, `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>axiom test page</title>
<style>body{margin:0;background:#101114;color:#ddd;font:14px system-ui}</style></head>
<body><main><h1>Test page</h1><p>Stands in for axiom.trade's coin page.</p></main>
<script src="/__ext/content-scripts/content.js"></script></body></html>`);
  await serve(page, 'https://axiom.trade', dir, { [`/meme/${rec.mint}`]: html, '/__ext/content-scripts/content.js': join(dir, 'content-scripts', 'content.js') });
  await page.goto(`https://axiom.trade/meme/${rec.mint}`);
  await page.clock.runFor(1000);
  const scanId = await page.evaluate(() => globalThis.__pyrite.posts.filter((p) => p.message.type === 'coin').at(-1)?.message.scanId ?? null);
  const cut = beforePictures ? rec.messages.findIndex((m) => m.type === 'stage' && m.message.stage === 'pictures') : -1;
  const messages = cut === -1 ? rec.messages : rec.messages.slice(0, cut);
  for (const m of messages) {
    await page.evaluate((x) => globalThis.__pyrite.deliver(x), JSON.parse(JSON.stringify(m).replaceAll('"page-scan-1"', JSON.stringify(scanId))));
    await page.clock.runFor(200);
  }
  const click = async (selector) => {
    const box = await page.evaluate((sel) => {
      const r = globalThis.__pyrite.roots[0]?.querySelector(sel)?.getBoundingClientRect();
      return r && r.width > 0 ? { x: r.x + Math.min(20, r.width / 2), y: r.y + r.height / 2 } : null;
    }, selector);
    if (box) {
      await page.mouse.click(box.x, box.y);
      await page.mouse.move(900, 700);
      await page.clock.runFor(300);
    }
  };
  if (panel) {
    await click('.pill');
    await click('.showall');
  }
  // the pill's parts, each inside the pill's box (its 360 px cap clips anything past it)
  const fit = await page.evaluate(() => {
    const pill = globalThis.__pyrite.roots[0]?.querySelector('.pill');
    if (!pill) return null;
    const box = pill.getBoundingClientRect();
    const parts = [...pill.querySelectorAll(':scope > *, :scope > .acts > *')].filter((e) => !e.hidden && e.getBoundingClientRect().width > 0 && !e.classList.contains('acts'));
    const out = parts.filter((e) => e.getBoundingClientRect().right > box.right - 1 + 0.5).map((e) => e.className.baseVal ?? e.className);
    const tag = pill.querySelector('.tag');
    return { width: Math.round(box.width), max: parseFloat(getComputedStyle(pill).maxWidth), out, tag: tag?.textContent ?? null, tagTitle: tag?.title ?? null, words: pill.querySelector('.words')?.textContent ?? null, label: pill.querySelector('.coin:not([hidden])')?.textContent ?? null, title: pill.title };
  });
  const text = await page.evaluate(() => globalThis.__pyrite.roots[0]?.querySelector('.panel')?.innerText ?? '');
  const chips = await page.evaluate(() => [...(globalThis.__pyrite.roots[0]?.querySelectorAll('.panel .chip') ?? [])].map((a) => `${a.textContent} ${a.getAttribute('href') ?? ''} ${a.getAttribute('target') ?? ''}`));
  const png = await page.screenshot({ animations: 'disabled', caret: 'hide', clip: panel ? { x: 0, y: 40, width: 440, height: 760 } : { x: 0, y: 48, width: 600, height: 40 } });
  await page.close();
  return { png, fit, text, chips, errors };
}

await buildExtension();
mkdirSync(outDir, { recursive: true });
const builds = { before: v032Build(), after: join(root, 'dist', 'extension') };
const browser = await chromium.launch({ args: DETERMINISTIC, ...(process.env.PYRITE_CHROMIUM ? { executablePath: process.env.PYRITE_CHROMIUM } : {}) });
console.log(`Chromium ${browser.version()}`);
const recs = {};
for (const [build, dir] of Object.entries(builds)) for (const f of ['copycats', 'narrative-hbxhmn', 'narrative-bahd3v']) recs[`${f}.${build}`] = replay(dir, f, build);
const VIEWS = [
  ['pill-amber', 'copycats', {}, (r) => r.fit?.tag === 'same pic 46h ago'],
  ['pill-grey', 'copycats', { beforePictures: true }, (r) => r.fit?.tag === 'name 46h ago'],
  ['pill-capped', 'narrative-hbxhmn', {}, (r) => r.fit?.tag === 'same pic 2d+ ago'],
  // the fix round: BAhD3v, the wave's first Waldo, no amber (as 0.3.2) but the grey tag and the grey Copies lines
  ['panel-bahd3v', 'narrative-bahd3v', { panel: true }, (r) => /^name 25d\+ ago$/.test(r.fit?.tag ?? '') && !/copy:/.test(r.text) && /first named Waldo: Sep 22 13:51 UTC, 25d\+ ago, picture not checked/.test(r.text) && r.fit.words === ''],
  ['panel', 'narrative-hbxhmn', { panel: true }, (r) => /first with this picture: Oct 15 20:07 UTC, 2d\+ ago/.test(r.text) && /first named Waldo: Sep 22 13:51 UTC, 25d\+ ago/.test(r.text) && r.chips.some((c) => c.startsWith('axiom ↗ https://axiom.trade/meme/8QmWvrTZJgeWvy7u4AcZrQYSTdZquyEb9ueR53yC98pv _blank'))],
];
let good = 0;
let total = 0;
const result = (pass, line) => {
  total++;
  if (pass) good++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${line}`);
};
for (const [name, fixture, opts, expect] of VIEWS) {
  for (const theme of THEMES) {
    const shots = {};
    for (const build of Object.keys(builds)) {
      shots[build] = await view(browser, builds[build], recs[`${fixture}.${build}`], { ...opts, theme });
      writeFileSync(join(outDir, `${name}-${theme}.${build}.png`), shots[build].png);
    }
    const a = shots.after;
    const b = shots.before;
    result(expect(a) && a.errors.length === 0 && b.errors.length === 0 && (b.fit?.tag ?? null) === null, `${name}-${theme}: before (0.3.2) tag ${b.fit?.tag ?? 'none'}; after "${a.fit?.tag}"${name === 'panel' ? `; chips ${a.chips.map((c) => c.split(' ').slice(0, 2).join(' ')).join(', ')}` : `, pill ${a.fit?.width} px (before ${b.fit?.width} px), words "${a.fit?.words}", label "${a.fit?.label ?? '-'}"`}`);
  }
}
// the fit: every pill view after, three themes by three text sizes
for (const [name, fixture, opts] of VIEWS.filter(([n]) => n.startsWith('pill'))) {
  for (const theme of THEMES) {
    for (const textSize of SIZES) {
      const r = await view(browser, builds.after, recs[`${fixture}.after`], { ...opts, theme, textSize });
      if (textSize !== 'normal') writeFileSync(join(outDir, `${name}-${theme}-${textSize}.after.png`), r.png);
      result(r.fit !== null && r.fit.out.length === 0 && r.fit.width <= r.fit.max && r.errors.length === 0, `fit ${name} ${theme} ${textSize}: ${r.fit?.width} px of at most ${Math.round(r.fit?.max)}, ${r.fit?.out.length ? `clipped: ${r.fit.out.join(', ')}` : 'every part inside'}`);
    }
  }
}
// the popup's pill (the popup is 380 px wide): the same coins, three themes by three text sizes
for (const fixture of ['copycats', 'narrative-hbxhmn']) {
  for (const theme of THEMES) {
    for (const textSize of SIZES) {
      const r = await popupView(browser, builds.after, recs[`${fixture}.after`], { theme, textSize });
      if (textSize === 'normal' || textSize === 'larger') {
        writeFileSync(join(outDir, `popup-${fixture}-${theme}-${textSize}.after.png`), r.png);
        if (textSize === 'normal') writeFileSync(join(outDir, `popup-${fixture}-${theme}-${textSize}.before.png`), (await popupView(browser, builds.before, recs[`${fixture}.before`], { theme, textSize })).png);
      }
      result(r.fit.tag !== null && r.fit.out.length === 0 && r.errors.length === 0, `fit popup ${fixture} ${theme} ${textSize}: "${r.fit.tag}", ${r.fit.width} px, ${r.fit.out.length ? `clipped: ${r.fit.out.join(', ')}` : 'every part inside'}${r.errors.length ? `, errors: ${r.errors.join('; ')}` : ''}`);
    }
  }
}
await browser.close();
console.log(`${good}/${total}`);
process.exit(good === total ? 0 : 1);
