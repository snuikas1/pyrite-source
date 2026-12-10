// 0.3.6: before (the 0.3.5 release) and after (the new build) pictures of the sweep's visible fixes, with a check of
// each. node test/browser/sweep-shots.mjs (builds dist/extension first; PYRITE_CHROMIUM names the browser). Writes
// test/browser/shots/0.3.6/<view>-<theme>.<before|after>.png.
//   copy-pill        ELOGE, as the checks saw it (first of 19 in the last 24 hours, an older ELOGE from Aug 2):
//                    the pill at the links stage. Before: amber "! copy #1 of 19". After: no copy on the pill, the grey
//                    tag "name 2mo ago"
//   copy-panel       the panel with "show all", the pictures compared (the August ELOGE has another picture), and the
//                    vamp line. Before: "copy #1 of 19 named ELOGE in 24h; first named ELOGE …" and "22 copies". After:
//                    "first of 19 coins named ELOGE in 24h; an older ELOGE launched Aug 2 …" and "22 other coins named
//                    ELOGE, 18 in 24h"
//   copy-samepic     the same, the August ELOGE with this coin's picture: an amber copy of the older coin either way,
//                    worded "first of 19 … an older ELOGE with this picture launched …" after
//   vamp-unread      (0.3.6 only: the vamp line when the post's author could not be read; gone with the line in 0.3.7)
//   0.3.7: the vamp line is gone, so "after" (the new build) shows none in any view, and its views' checks say so.
//   size-<theme>     item 14: the page panel and the popup at A, A+ and A++ in each theme: the computed font size must be
//                    12, 13.8 and 15.6 px everywhere after (before: Dark stays at 12 px)
// Each view is the build's own content script (or popup) fed messages made by that build's own source: the copycat
// check (checks/copycats.js) and the vamp line (vamp/doors.js, 0.3.5's only since 0.3.7) run on the same ELOGE data,
// 0.3.5's from the tag v0.3.5.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, win32 } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { buildExtension, resolvePlugin } from '../../scripts/build.mjs';
import { releaseBuild } from '../replay/compare.mjs';
import { serve } from './lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outDir = join(root, 'test', 'browser', 'shots', '0.3.6');
const THEMES = ['paper', 'night', 'dark'];
const SIZES = { normal: 12, large: 13.8, larger: 15.6 };
const DETERMINISTIC = ['--run-all-compositor-stages-before-draw', '--disable-partial-raster', '--disable-threaded-animation', '--disable-threaded-scrolling', '--disable-checker-imaging', '--disable-gpu'];

// 0.3.5's source, from its tag (once)
function v035Tree() {
  const dir = join(root, 'test', 'out', 'v035tree');
  const stamp = join(dir, '.tag');
  const sha = execFileSync('git', ['rev-parse', 'v0.3.5^{commit}'], { cwd: root, encoding: 'utf8' }).trim();
  if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== sha) {
    mkdirSync(dir, { recursive: true });
    const tar = execFileSync('git', ['archive', '--format=tar', sha, 'src'], { cwd: root, maxBuffer: 1 << 28 });
    const tarExe = process.platform === 'win32' ? win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
    execFileSync(tarExe, ['-x', '-f', '-', '-C', dir], { input: tar });
    writeFileSync(stamp, sha);
  }
  return dir;
}
let n = 0;
async function load(base, entry) {
  const outfile = join(root, 'test', 'out', 'sweep-shots', `${++n}.mjs`);
  mkdirSync(dirname(outfile), { recursive: true });
  await build({ entryPoints: [join(base, entry)], outfile, bundle: true, format: 'esm', target: 'esnext', charset: 'utf8', logLevel: 'silent', plugins: [resolvePlugin()] });
  return import(pathToFileURL(outfile).href);
}

// ELOGE as the copywave unit test rebuilds it: this coin 2 h old, 18 coins with the name after it in 24 hours, 4 older
const NOW = Date.parse('2026-10-17T18:00:00Z');
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const mintOf = (k) => {
  let v = 0n;
  for (let i = 0; i < 32; i++) v = (v << 8n) + BigInt((k * 37 + i * 11 + 1) % 256);
  let s = '';
  while (v > 0n) (s = B58[Number(v % 58n)] + s), (v /= 58n);
  return s;
};
const MINT = mintOf(1);
const DWDZ = 'DWDZ7V16zYRnTPLHgAumunnV62DaT9Xa48FtyHYMpump';
const OLDER = [[DWDZ, '2026-08-02T14:05:00Z'], [mintOf(2), '2026-08-20T09:00:00Z'], [mintOf(3), '2026-09-14T12:00:00Z'], [mintOf(4), '2026-10-09T08:00:00Z']];
const WAVE = Array.from({ length: 18 }, (_, i) => [mintOf(10 + i), new Date(Date.parse('2026-10-17T16:01:00Z') + i * 300000).toISOString()]);
const pair = ([mint, iso], image) => ({ chainId: 'solana', pairAddress: `${mint.slice(0, 30)}pair`, baseToken: { address: mint, name: 'Elon as a Doge', symbol: 'ELOGE' }, quoteToken: { address: 'So11111111111111111111111111111111111111112', name: 'Wrapped SOL', symbol: 'SOL' }, pairCreatedAt: Date.parse(iso), liquidity: { usd: 1 }, info: image ? { imageUrl: image } : {} });
const TABLE = {
  'https://api.dexscreener.com/latest/dex/search?q=ELOGE': { pairs: [pair([MINT, '2026-10-17T16:00:00Z'], 'https://img/own.png'), ...OLDER.map((c, i) => pair(c, `https://img/old${i}.png`)), ...WAVE.map((c) => pair(c))] },
  'https://lite-api.jup.ag/tokens/v2/search?query=ELOGE': [],
};
const ctx = { now: () => NOW, sleep: async () => {}, fetch: async (url) => (TABLE[url] ? { ok: true, status: 200, url, body: JSON.stringify(TABLE[url]), truncated: false, headers: new Headers() } : { ok: false, reason: 'unreachable', status: null, url }) };
const COIN = { mint: MINT, name: 'ELOGE', symbol: 'ELOGE', createdAt: Date.parse('2026-10-17T16:00:00Z') };
const SITE = { key: 'site', row: 'site', slot1: { state: 'no_site' }, receipts: [] };
const WALLET = { routing: { creatorKind: 'wallet', config: null, canEditCreatorFee: null, launchpad: 'launchlab' }, donation: null };
const POST = { createdAt: COIN.createdAt - 9000, author: 'someone' };

// a build's messages for one view: the scan's stages, its end, the pictures stage, and the vamp line when the build
// has one (0.3.7 has none)
async function messages(base, { pic, author }) {
  const cc = await load(base, 'src/background/checks/copycats.js');
  const doors = existsSync(join(base, 'src/background/vamp/doors.js')) ? await load(base, 'src/background/vamp/doors.js') : null;
  const c = await cc.checkCopycats(COIN, ctx);
  const firsts = { nameFirst: { ...c.older[0], picture: pic }, picFirst: pic === 'same' ? { ...c.older[0], picture: 'same' } : null };
  const stage = (name, rows) => ({ type: 'stage', message: { mint: MINT, scanId: 'page-scan-1', stage: name, rows } });
  // after a deep check that found the story's people not tied to the coin (its fees then go to an unrelated wallet)
  const vamp = doors?.vampState({ mint: MINT, now: NOW, copy: c, image: { state: 'closed', same: 0, compared: 5, text: "5 copies' images differ" }, coin: COIN, post: POST, xHandle: null, author, fees: WALLET, deep: { state: 'done', result: { storyLink: { status: 'named_after' } } } });
  return [stage('resolve', []), stage('site', [SITE]), stage('links', cc.copycatFindings(c)), { type: 'end', scanId: 'page-scan-1', failed: false }, ...(pic ? [stage('pictures', cc.pictureRows(c, firsts))] : []), ...(vamp ? [{ type: 'vamp', mint: MINT, vamp }] : [])];
}

async function pageView(browser, dir, msgs, { theme, textSize = 'normal', panel = false }) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install({ time: new Date(NOW + 60000) });
  const storage = { local: { ...(theme === 'paper' ? {} : { theme }), ...(textSize === 'normal' ? {} : { textSize }) }, session: {} };
  await page.addInitScript({ content: `${readFileSync(join(root, 'test', 'browser', 'page-stub.js'), 'utf8')}(${JSON.stringify({ storage })});` });
  const html = join(root, 'test', 'out', 'browser', 'axiom-page.html');
  mkdirSync(dirname(html), { recursive: true });
  writeFileSync(html, `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>axiom test page</title>
<style>body{margin:0;background:#101114;color:#ddd;font:14px system-ui}</style></head>
<body><main><h1>Test page</h1><p>Stands in for axiom.trade's coin page.</p></main>
<script src="/__ext/content-scripts/content.js"></script></body></html>`);
  await serve(page, 'https://axiom.trade', dir, { [`/meme/${MINT}`]: html, '/__ext/content-scripts/content.js': join(dir, 'content-scripts', 'content.js') });
  await page.goto(`https://axiom.trade/meme/${MINT}`);
  await page.clock.runFor(1000);
  const scanId = await page.evaluate(() => globalThis.__pyrite.posts.filter((p) => p.message.type === 'coin').at(-1)?.message.scanId ?? null);
  for (const m of msgs) {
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
  const read = await page.evaluate(() => {
    const r = globalThis.__pyrite.roots[0];
    const pill = r?.querySelector('.pill');
    const panelEl = r?.querySelector('.panel');
    return {
      pill: pill?.innerText.replace(/\s+/g, ' ').trim() ?? null,
      tone: pill?.dataset.tone ?? null,
      tag: pill?.querySelector('.tag')?.textContent ?? null,
      panel: panelEl && !panelEl.hidden ? panelEl.innerText : '',
      vamp: r?.querySelector('.vamp')?.textContent ?? null,
      fontSize: panelEl && !panelEl.hidden ? getComputedStyle(panelEl).fontSize : pill ? getComputedStyle(pill).fontSize : null,
    };
  });
  const png = await page.screenshot({ animations: 'disabled', caret: 'hide', clip: panel ? { x: 0, y: 40, width: 440, height: 760 } : { x: 0, y: 48, width: 600, height: 40 } });
  await page.close();
  return { png, read, errors };
}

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
    runtime: { id: 'hegfbajilkihmgclmnajpkhckogfplni', getManifest: () => ({ version: '0.3.6' }), connect: port },
    storage: { local: area(local), session: area(session), onChanged: { addListener() {} } },
    commands: { getAll: async () => [] },
    tabs: { create: async () => ({}) },
  };
};

async function popupView(browser, dir, { theme, textSize }) {
  const local = { claudeOn: true, 'scan.log': [], ...(theme === 'paper' ? {} : { theme }), ...(textSize === 'normal' ? {} : { textSize }) };
  const page = await browser.newPage({ viewport: { width: 420, height: 700 }, deviceScaleFactor: 1 });
  await page.clock.setFixedTime(new Date(NOW));
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const chunk = /src="(\/chunks\/popup-[^"]+\.js)"/.exec(readFileSync(join(dir, 'popup.html'), 'utf8'))[1];
  const html = join(root, 'test', 'out', 'browser', 'sweep-popup.html');
  writeFileSync(html, `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Pyrite</title><style>html,body{margin:0;background:#0b0c10}</style>
<script>(${POPUP_STUB})(${JSON.stringify({ local, session: {} })});</script>
<script type="module" src="${chunk}"></script></head><body></body></html>`);
  await serve(page, 'http://pyrite.test', dir, { '/sweep-popup.html': html });
  await page.goto('http://pyrite.test/sweep-popup.html');
  await page.waitForSelector('.popup');
  await page.waitForTimeout(300);
  const fontSize = await page.evaluate(() => getComputedStyle(document.querySelector('.popup')).fontSize);
  const png = await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' });
  await page.close();
  return { png, read: { fontSize }, errors };
}

await buildExtension();
mkdirSync(outDir, { recursive: true });
const builds = { before: releaseBuild('0.3.5'), after: join(root, 'dist', 'extension') };
const sources = { before: v035Tree(), after: root };
const browser = await chromium.launch({ args: DETERMINISTIC, ...(process.env.PYRITE_CHROMIUM ? { executablePath: process.env.PYRITE_CHROMIUM } : {}) });
console.log(`Chromium ${browser.version()}`);
let good = 0;
let total = 0;
const result = (pass, line) => {
  total++;
  if (pass) good++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${line}`);
};
const has = (text, s) => text.includes(s);
const VIEWS = [
  ['copy-pill', { pic: null, author: { state: 'other' } }, { panel: false }, (a, b) => b.read.pill?.includes('copy #1 of 19') && b.read.tone === 'amber' && !/copy #1/.test(a.read.pill) && a.read.tone !== 'amber' && a.read.tag === 'name 2mo ago'],
  ['copy-panel', { pic: 'other', author: { state: 'other' } }, { panel: true }, (a, b) => has(b.read.panel, 'copy #1 of 19 named ELOGE in 24h') && has(b.read.vamp ?? '', '22 copies') && has(a.read.panel, 'first of 19 coins named ELOGE in 24h; an older ELOGE launched Aug 2 14:05 UTC, 2mo ago, another picture') && !/copy #1/.test(a.read.panel) && a.read.vamp === null && !/Vamp risk/.test(a.read.panel)],
  ['copy-samepic', { pic: 'same', author: { state: 'other' } }, { panel: true }, (a, b) => has(b.read.panel, 'copy #1 of 19 named ELOGE in 24h; first with this picture') && has(a.read.panel, 'first of 19 coins named ELOGE in 24h; an older ELOGE with this picture launched Aug 2 14:05 UTC, 2mo ago') && a.read.tone === 'amber' && a.read.pill.includes('copy of an older coin')],
];
for (const [name, data, opts, expect] of VIEWS) {
  const msgs = { before: await messages(sources.before, data), after: await messages(sources.after, data) };
  for (const theme of THEMES) {
    const shots = {};
    for (const b of Object.keys(builds)) {
      shots[b] = await pageView(browser, builds[b], msgs[b], { ...opts, theme });
      writeFileSync(join(outDir, `${name}-${theme}.${b}.png`), shots[b].png);
    }
    const ok = expect(shots.after, shots.before) && shots.after.errors.length === 0 && shots.before.errors.length === 0;
    result(ok, `${name} ${theme}: before pill "${shots.before.read.pill}" (${shots.before.read.tone}), vamp "${shots.before.read.vamp}"; after pill "${shots.after.read.pill}" (${shots.after.read.tone}, tag ${shots.after.read.tag}), vamp "${shots.after.read.vamp}"${opts.panel ? `; after panel: ${shots.after.read.panel.replace(/\s+/g, ' ').slice(0, 400)}` : ''}${[...shots.after.errors, ...shots.before.errors].length ? `; errors ${[...shots.after.errors, ...shots.before.errors].join('; ')}` : ''}`);
  }
}
// item 14: the text size in every theme, the page panel and the popup
const msgs = await messages(sources.after, { pic: 'other', author: { state: 'other' } });
const msgsBefore = await messages(sources.before, { pic: 'other', author: { state: 'other' } });
for (const theme of THEMES) {
  for (const [textSize, px] of Object.entries(SIZES)) {
    const after = await pageView(browser, builds.after, msgs, { theme, textSize, panel: true });
    const before = await pageView(browser, builds.before, msgsBefore, { theme, textSize, panel: true });
    const pAfter = await popupView(browser, builds.after, { theme, textSize });
    const pBefore = await popupView(browser, builds.before, { theme, textSize });
    if (theme === 'dark' || textSize === 'larger') {
      writeFileSync(join(outDir, `size-${theme}-page-${textSize}.after.png`), after.png);
      writeFileSync(join(outDir, `size-${theme}-page-${textSize}.before.png`), before.png);
      writeFileSync(join(outDir, `size-${theme}-popup-${textSize}.after.png`), pAfter.png);
      writeFileSync(join(outDir, `size-${theme}-popup-${textSize}.before.png`), pBefore.png);
    }
    const want = `${px}px`;
    result(after.read.fontSize === want && pAfter.read.fontSize === want && after.errors.length === 0 && pAfter.errors.length === 0, `size ${theme} ${textSize}: after page ${after.read.fontSize}, popup ${pAfter.read.fontSize} (want ${want}); before (0.3.5) page ${before.read.fontSize}, popup ${pBefore.read.fontSize}`);
  }
}
await browser.close();
console.log(`${good}/${total}`);
process.exit(good === total ? 0 : 1);
