// Screenshots of what 0.3.0 adds, for review the look: node test/browser/shots.mjs (builds first). Writes
// test/browser/shots/0.3.21/<view>-<theme>.png (0.3.0's own pictures, with the watch trial, stay in shots/0.3.0/)
// in the Paper, Night and Dark themes, new build only, in headless
// Chromium on a frozen clock. What each view shows comes from the new build itself: the page views are fed the port
// messages the new background sent in a replay (test/replay/drive.mjs on a fixture), the popup views read the
// session storage it left. The states a replay doesn't reach (a re-ask, a dropped connection) are written by hand in
// the stored deep state's own shape.
//   page-copycats-vamp  copycat findings (fixture copycats); 0.3.0 drew the vamp-risk line under the rating, 0.3.7 none
//   page-reask          the deep check's re-ask progress step
//   page-dropped        "connection dropped, press ↻"
//   popup-settings      the Hotkey row (Alt+Shift+P) and copycat findings in the popup (no vamp line)
// 0.3.21 removed the watch trial: its page-watch view (the watching button, an alert line and the pill's ring) is gone,
// and every view must show no watch: no watch button in the panel's head, no Watch row in the popup, no watch text.
//   popup-reask         the re-ask step in the popup
//   popup-dropped       "connection dropped, press ↻" in the popup
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { buildExtension } from '../../scripts/build.mjs';
import { serve } from './lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dist = join(root, 'dist', 'extension');
const outDir = join(root, 'test', 'browser', 'shots', '0.3.21');
const THEMES = ['paper', 'night', 'dark'];
const DETERMINISTIC = ['--run-all-compositor-stages-before-draw', '--disable-partial-raster', '--disable-threaded-animation', '--disable-threaded-scrolling', '--disable-checker-imaging', '--disable-gpu'];

// the new background's run of a fixture: its port-0 messages and its final storage
function replay(fixture) {
  const out = join(root, 'test', 'out', 'replay', `${fixture}.for-shots.json`);
  mkdirSync(dirname(out), { recursive: true });
  const r = spawnSync(process.execPath, [join(root, 'test/replay/drive.mjs'), join(dist, 'background.js'), join(root, 'test', 'fixtures', 'replay', `${fixture}.json`), out], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`replay ${fixture}: ${r.stderr}`);
  const run = JSON.parse(readFileSync(out, 'utf8'));
  const fx = JSON.parse(readFileSync(join(root, 'test', 'fixtures', 'replay', `${fixture}.json`), 'utf8'));
  return { mint: fx.mint, clock: fx.clock, messages: run.trace.filter((e) => e.kind === 'port.out' && e.port === 0).map((e) => e.message), storage: run.storage };
}

// a deep state written by hand, in the stored shape (src/shared/deep-state.js)
const running = (mint, ticker, startedAt, step) => ({ mint, ticker, startedAt, ran: 'sonnet · high', state: 'running', live: { step, facts: [] } });
const dropped = (mint, ticker, startedAt) => ({ mint, ticker, startedAt, ran: 'sonnet · high', state: 'failed', ms: 41000, reason: 'connection dropped' });
const REASK_STEP = { kind: 'reask', text: '5 of 6 lookups' };

async function pageShot(browser, theme, view, file) {
  const fixture = view === 'copycats-vamp' ? 'copycats' : 'gtavi';
  const rec = replay(fixture);
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install({ time: new Date(rec.clock + 60000) });
  const storage = { local: theme === 'paper' ? {} : { theme }, session: {} };
  await page.addInitScript({ content: `${readFileSync(join(root, 'test', 'browser', 'page-stub.js'), 'utf8')}(${JSON.stringify({ storage })});` });
  const html = join(root, 'test', 'out', 'browser', 'axiom-page.html');
  mkdirSync(dirname(html), { recursive: true });
  writeFileSync(html, `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>axiom test page</title>
<style>body{margin:0;background:#101114;color:#ddd;font:14px system-ui}</style></head>
<body><main><h1>Test page</h1><p>Stands in for axiom.trade's coin page.</p></main>
<script src="/__ext/content-scripts/content.js"></script></body></html>`);
  await serve(page, 'https://axiom.trade', dist, { [`/meme/${rec.mint}`]: html, '/__ext/content-scripts/content.js': join(dist, 'content-scripts', 'content.js') });
  await page.goto(`https://axiom.trade/meme/${rec.mint}`);
  await page.clock.runFor(1000);
  const scanId = await page.evaluate(() => globalThis.__pyrite.posts.filter((p) => p.message.type === 'coin').at(-1)?.message.scanId ?? null);
  const deliver = async (m, ms = 200) => {
    await page.evaluate((x) => globalThis.__pyrite.deliver(x), JSON.parse(JSON.stringify(m).replaceAll('"page-scan-1"', JSON.stringify(scanId))));
    await page.clock.runFor(ms);
  };
  // the coin's own messages: for the hand-written deep states, the free checks only
  const messages = view === 'copycats-vamp' ? rec.messages : rec.messages.filter((m) => m.type === 'stage' || m.type === 'end');
  for (const m of messages) await deliver(m);
  if (view === 'reask') await deliver({ type: 'deep', mint: rec.mint, deep: running(rec.mint, 'DACITY', rec.clock + 20000, REASK_STEP) }, 1000);
  if (view === 'dropped') await deliver({ type: 'deep', mint: rec.mint, deep: dropped(rec.mint, 'DACITY', rec.clock + 5000) }, 1000);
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
    return box !== null;
  };
  const opened = await click('.pill');
  if (view === 'copycats-vamp') await click('.showall');
  const png = await page.screenshot({ animations: 'disabled', caret: 'hide' });
  const text = await page.evaluate(() => globalThis.__pyrite.roots[0]?.querySelector('.panel')?.innerText ?? '');
  // 0.3.21: the panel's head, for the check that it holds no watch button
  const head = await page.evaluate(() => {
    const h = globalThis.__pyrite.roots[0]?.querySelector('.panel .head');
    return h ? { text: h.innerText, watch: h.querySelector('.watch') !== null, buttons: [...h.querySelectorAll('button')].map((b) => b.className) } : null;
  });
  await page.close();
  writeFileSync(file, png);
  return { opened, errors, text, head, watched: head === null || head.watch || /\bwatch/i.test(head.text) || /\bwatch/i.test(text) };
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

async function popupShot(browser, theme, view, file) {
  const rec = replay('copycats');
  const session = structuredClone(rec.storage.session);
  const deepKey = `deep.${rec.mint}`;
  if (view === 'reask') session[deepKey] = running(rec.mint, 'Solaneese', rec.clock + 20000, REASK_STEP);
  if (view === 'dropped') session[deepKey] = dropped(rec.mint, 'Solaneese', rec.clock + 5000);
  const local = { claudeOn: true, deepThorough: true, deepFees: true, botVolume: true, textSize: 'normal', 'scan.log': [], ...(theme === 'paper' ? {} : { theme }) };
  const commands = [{ name: 'deep-check', description: 'Deep check the coin open on axiom.trade', shortcut: 'Alt+Shift+P' }];
  const page = await browser.newPage({ viewport: { width: 420, height: 900 }, deviceScaleFactor: 1 });
  await page.clock.setFixedTime(new Date(rec.clock + 60000));
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const chunk = /src="(\/chunks\/popup-[^"]+\.js)"/.exec(readFileSync(join(dist, 'popup.html'), 'utf8'))[1];
  const html = join(root, 'test', 'out', 'browser', 'shots-popup.html');
  writeFileSync(html, `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Pyrite</title><style>html,body{margin:0;background:#0b0c10}</style>
<script>(${POPUP_STUB})(${JSON.stringify({ local, session, commands, version: '0.3.0' })});</script>
<script type="module" src="${chunk}"></script></head><body></body></html>`);
  await serve(page, 'http://pyrite.test', dist, { '/popup-shot.html': html });
  await page.goto('http://pyrite.test/popup-shot.html');
  await page.waitForSelector('.popup');
  await page.waitForTimeout(400);
  await page.evaluate(() => document.fonts.ready);
  const png = await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' });
  const text = await page.evaluate(() => document.querySelector('.popup')?.innerText ?? '');
  // 0.3.21: no Watch row (its switch was labelled "Watch held coins")
  const row = await page.evaluate(() => document.querySelector('.popup .switch[aria-label="Watch held coins"]') !== null);
  await page.close();
  writeFileSync(file, png);
  return { opened: true, errors, text, watched: row || /\bwatch/i.test(text) };
}

await buildExtension();
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ args: DETERMINISTIC, ...(process.env.PYRITE_CHROMIUM ? { executablePath: process.env.PYRITE_CHROMIUM } : {}) });
console.log(`Chromium ${browser.version()}`);
const VIEWS = [
  // 0.3.7: no vamp line (0.3.0's pictures in shots/0.3.0 show it)
  ['page', 'copycats-vamp', /^(?![\s\S]*Vamp risk)[\s\S]*cop(?:y|ies)/i],
  ['page', 'reask', /asking again: 5 of 6 lookups/],
  ['page', 'dropped', /connection dropped, press ↻/],
  ['popup', 'settings', /^(?![\s\S]*Vamp risk)[\s\S]*Hotkey\s*Alt\+Shift\+P/],
  ['popup', 'reask', /asking again: 5 of 6 lookups/],
  ['popup', 'dropped', /connection dropped, press ↻/],
];
let good = 0;
let total = 0;
for (const [where, view, expect] of VIEWS) {
  for (const theme of THEMES) {
    const file = join(outDir, `${where}-${view}-${theme}.png`);
    const r = where === 'page' ? await pageShot(browser, theme, view, file) : await popupShot(browser, theme, view, file);
    const pass = r.opened && r.errors.length === 0 && expect.test(r.text) && r.watched === false;
    total++;
    if (pass) good++;
    console.log(`${pass ? 'ok  ' : 'FAIL'} ${file.slice(root.length + 1)}${pass ? '' : `: ${r.errors.join('; ') || r.text.slice(0, 400).replace(/\n/g, ' | ')}`}${where === 'page' ? ` (head buttons: ${r.head?.buttons.join(', ')})` : ''}`);
  }
}
await browser.close();
console.log(`${good}/${total}`);
process.exit(good === total ? 0 : 1);
