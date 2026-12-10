// 0.3.18 (docs/0.3.18-BRIEF.md): pictures of the Check name box for review, on a near-black page like axiom's
// (#050608), in headless Chromium on a frozen clock: node test/browser/name-shots.mjs (builds dist/extension first;
// PYRITE_CHROMIUM names the browser). Each view is the new build's page fed its own background's replay of copycats
// (test/replay/drive.mjs; its deep answer without quotes, as test/browser/paper-shots.mjs has it), then one state of
// the name check as the background sends it (a `name` message), the panel open. The name answers are made for the
// picture (the Doge story, as in the unit tests' Yandex page); their addresses are stand-ins. Writes
// test/browser/shots/0.3.18/:
//   name-idle.paper.png            the button, before any press
//   name-running.paper.png         the check running: its time and its latest lookup
//   name-answer.paper.png          two lines: First posted (confirmed, Original ↗) and Most popular (oldest found,
//                                  its likes, Popular ↗)
//   name-nolink.paper.png          a first post whose address the check never saw (no button), the popular one none found
//   name-nothing.paper.png         nothing found, and Yandex did not answer
//   name-error.paper.png           a failure: the plan's limit reached
//   name-answer.<night|dark>.png   the two-line answer in Night and Dark
//   name-answer.paper-larger.png   the two-line answer at the largest text size
//   name-states.paper.png          the name box alone in each state above, one under the other
//   popup-answer.paper.png         the popup on copycats with the two-line answer
// 0.3.20 (docs/0.3.20-BRIEF.md): writes test/browser/shots/0.3.20/ instead, with the nothing-found line by the
// picture's kind, Yandex answered:
//   name-nothing-made.paper.png    a picture made for the coin
//   name-nothing-edit.paper.png    an edited picture of a real subject
//   name-nothing-posted.paper.png  a picture as posted (an answer without a kind, name-nothing.paper.png, reads the same)
//   name-nothing-edit.<night|dark>.png  the edit line in Night and Dark
// The checks: each view's box reads as it should (the button, the running time and step, the lines, the grey tags,
// the links in a new tab with rel noopener, the notes, the foot); every text drawn in the name box reaches 4.5:1 on
// what is under it in all three themes (read from the rendered page's computed colours); with the name box hidden
// the panel is the same picture, pixel for pixel, as the 0.3.17 release's, in Paper, Night and Dark; no page errors.
// Prints N/N.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { buildExtension } from '../../scripts/build.mjs';
import { releaseBuild } from '../replay/compare.mjs';
import { pixelDiff, serve } from './lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outDir = join(root, 'test', 'browser', 'shots', '0.3.20');
const BACKDROP = '#050608';
const BACKDROP_RGB = [5, 6, 8, 1];
const DETERMINISTIC = ['--run-all-compositor-stages-before-draw', '--disable-partial-raster', '--disable-threaded-animation', '--disable-threaded-scrolling', '--disable-checker-imaging', '--disable-gpu'];

// copycats with its own deep answer, its quotes dropped (paper-shots.mjs: the answer quotes a post its recording lacks)
const copycats = JSON.parse(readFileSync(join(root, 'test', 'fixtures', 'replay', 'copycats.json'), 'utf8'));
const OWN = { ...copycats.answers[0], facts: copycats.answers[0].facts.map(({ quote, ...f }) => f) };
const FIXTURE = (() => {
  const file = join(root, 'test', 'out', 'replay', 'copycats.name-shots.json');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ ...copycats, answers: [OWN] }));
  return { file, mint: copycats.mint, clock: copycats.clock };
})();

// the name check's states, as the background keeps them (src/shared/name-state.js)
const MINT = copycats.mint;
const NOW = copycats.clock + 60000;
const RAN = 'Sonnet 5.5 · high';
const FIRST = { name: 'Kabosu', site: 'kabochan.blog.jp', date: '2010-02-13', likes: '', url: 'https://kabochan.blog.jp/archives/52222220.html', sure: 'confirmed', proof: 'https://knowyourmeme.com/memes/doge' };
const POPULAR = { name: 'Doge', site: 'Reddit', date: '2013-12-08', likes: '48.2k upvotes', url: 'https://www.reddit.com/r/pics/comments/1sdhw3/doge/', sure: 'oldest_found', proof: null };
const done = (result, over = {}) => ({ mint: MINT, startedAt: NOW - 120000, ran: RAN, state: 'done', ms: 74000, result, yandex: 'answered', picture: 'axiom', lookups: { allowed: 9, refused: 0 }, use: null, ...over });
const STATES = {
  idle: null,
  running: { mint: MINT, startedAt: NOW - 23000, ran: RAN, state: 'running', phase: 'claude', step: { kind: 'search', text: 'kabosu shiba inu original photo' } },
  answer: done({ first: FIRST, popular: POPULAR }),
  nolink: done({ first: { ...FIRST, url: null, sure: 'oldest_found', proof: null }, popular: null }, { lookups: { allowed: 14, refused: 0 } }),
  nothing: done({ first: null, popular: null }, { yandex: 'captcha', ms: 52000, lookups: { allowed: 6, refused: 0 } }),
  // 0.3.20: nothing found, by the picture's kind
  'nothing-made': done({ picture: 'made_for_coin', first: null, popular: null }, { ms: 41000, lookups: { allowed: 4, refused: 0 } }),
  'nothing-edit': done({ picture: 'edit', first: null, popular: null }, { ms: 96000, lookups: { allowed: 11, refused: 0 } }),
  'nothing-posted': done({ picture: 'as_posted', first: null, popular: null }, { ms: 88000, lookups: { allowed: 10, refused: 0 } }),
  error: { mint: MINT, startedAt: NOW - 30000, ran: RAN, state: 'failed', ms: 4000, reason: 'limit reached' },
};

// a background's run of the fixture: its page-port messages and its final storage
function replay(dir, build) {
  const out = join(root, 'test', 'out', 'replay', `copycats.${build}.for-name-shots.json`);
  const r = spawnSync(process.execPath, [join(root, 'test/replay/drive.mjs'), join(dir, 'background.js'), FIXTURE.file, out], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`replay (${build}): ${r.stderr}`);
  const run = JSON.parse(readFileSync(out, 'utf8'));
  return { mint: FIXTURE.mint, clock: FIXTURE.clock, messages: run.trace.filter((e) => e.kind === 'port.out' && e.port === 0).map((e) => e.message), storage: run.storage };
}

// every text drawn in a scope, each with its colour and what is under it (test/browser/paper-shots.mjs SWEEP, the
// same function)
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

// what the checks read in the name box
const READ = (box) =>
  box === null
    ? null
    : {
        button: (() => {
          const b = box.querySelector('.name-check');
          return b ? { text: b.textContent, disabled: b.disabled, title: b.title } : null;
        })(),
        run: box.querySelector('.name-run')?.textContent ?? null,
        step: box.querySelector('.name-step')?.textContent ?? null,
        lines: [...box.querySelectorAll('.name-line')].map((li) => ({
          key: li.dataset.key,
          label: li.querySelector('.name-label')?.textContent ?? null,
          name: li.querySelector('.name-name')?.textContent ?? null,
          text: li.querySelector('.name-text')?.textContent ?? null,
          tag: li.querySelector('.name-tag')?.textContent ?? null,
          tagTitle: li.querySelector('.name-tag')?.title ?? null,
          link: (() => {
            const a = li.querySelector('a.chip');
            return a ? { text: a.textContent, href: a.getAttribute('href'), target: a.target, rel: a.rel } : null;
          })(),
          chips: li.querySelectorAll('.chip').length,
        })),
        notes: [...box.querySelectorAll('.name-note')].map((n) => n.textContent),
        foot: box.querySelector('.name-foot')?.textContent ?? null,
        footTitle: box.querySelector('.name-foot')?.title ?? null,
        busy: box.getAttribute('aria-busy'),
      };

const pageHtml = () => {
  const html = join(root, 'test', 'out', 'browser', 'name-axiom-page.html');
  mkdirSync(dirname(html), { recursive: true });
  writeFileSync(html, `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>axiom test page</title>
<style>html,body{margin:0;background:${BACKDROP};color:#ddd;font:14px system-ui}</style></head>
<body><main></main>
<script src="/__ext/content-scripts/content.js"></script></body></html>`);
  return html;
};

// a page view: the coin's messages, then the name state (when the build has a name box), the panel opened; `hideName`
// hides the name box (for the comparison with 0.3.17)
async function pageView(browser, dir, rec, { theme = 'paper', size = 'normal', name = null, hideName = false } = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1600 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install({ time: new Date(NOW) });
  const local = { ...(theme === 'paper' ? {} : { theme }), ...(size === 'normal' ? {} : { textSize: size }) };
  await page.addInitScript({ content: `${readFileSync(join(root, 'test', 'browser', 'page-stub.js'), 'utf8')}(${JSON.stringify({ storage: { local, session: {} }, hide: hideName ? ['.name-box'] : [] })});` });
  await serve(page, 'https://axiom.trade', dir, { [`/meme/${rec.mint}`]: pageHtml(), '/__ext/content-scripts/content.js': join(dir, 'content-scripts', 'content.js') });
  await page.goto(`https://axiom.trade/meme/${rec.mint}`);
  await page.clock.runFor(1000);
  const scanId = await page.evaluate(() => globalThis.__pyrite.posts.filter((p) => p.message.type === 'coin').at(-1)?.message.scanId ?? null);
  for (const m of rec.messages) {
    await page.evaluate((x) => globalThis.__pyrite.deliver(x), JSON.parse(JSON.stringify(m).replaceAll('"page-scan-1"', JSON.stringify(scanId))));
    await page.clock.runFor(200);
  }
  if (name !== null) {
    await page.evaluate((x) => globalThis.__pyrite.deliver(x), { type: 'name', mint: rec.mint, name });
    await page.clock.runFor(200);
  }
  const box = await page.evaluate(() => {
    const r = globalThis.__pyrite.roots[0]?.querySelector('.pill')?.getBoundingClientRect();
    return r && r.width > 0 ? { x: r.x + Math.min(20, r.width / 2), y: r.y + r.height / 2 } : null;
  });
  if (box) {
    await page.mouse.click(box.x, box.y);
    await page.mouse.move(1200, 1550);
    await page.clock.runFor(300);
  }
  const rectOf = (selectors, margin) =>
    page.evaluate(
      ([sels, m]) => {
        const scope = globalThis.__pyrite.roots[0];
        const rects = sels.map((s) => scope?.querySelector(s)?.getBoundingClientRect()).filter((r) => r && r.width > 0);
        if (rects.length === 0) return null;
        const x = Math.max(0, Math.floor(Math.min(...rects.map((r) => r.left)) - m));
        const y = Math.max(0, Math.floor(Math.min(...rects.map((r) => r.top)) - m));
        return { x, y, width: Math.ceil(Math.max(...rects.map((r) => r.right)) + m) - x, height: Math.ceil(Math.max(...rects.map((r) => r.bottom)) + m) - y };
      },
      [selectors, margin],
    );
  const clip = await rectOf(['.pill', '.panel:not([hidden])'], 24);
  const nameClip = await rectOf(['.name-box'], 0);
  const read = await page.evaluate(`(${READ})(globalThis.__pyrite.roots[0]?.querySelector('.name-box') ?? null)`);
  const sweep = await page.evaluate(`(() => { const box = globalThis.__pyrite.roots[0]?.querySelector('.name-box'); return box ? (${SWEEP})(box, ${JSON.stringify(BACKDROP_RGB)}) : []; })()`);
  // the panel scrolled to show the name box, when it sits below the panel's fold
  const png = await page.screenshot({ animations: 'disabled', caret: 'hide', ...(clip ? { clip } : {}) });
  const namePng = nameClip ? await page.screenshot({ animations: 'disabled', caret: 'hide', clip: nameClip }) : null;
  await page.close();
  return { png, namePng, read, sweep, errors, opened: box !== null };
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

// the popup on the fixture's stored session with the name answer kept, as paper-shots.mjs draws it
async function popupView(browser, dir, rec, name) {
  const local = { claudeOn: true, deepThorough: true, deepFees: true, botVolume: true, textSize: 'normal', 'scan.log': [] };
  const commands = [{ name: 'deep-check', description: 'Deep check the coin open on axiom.trade', shortcut: 'Alt+Shift+P' }];
  const page = await browser.newPage({ viewport: { width: 420, height: 900 }, deviceScaleFactor: 1 });
  await page.clock.setFixedTime(new Date(NOW));
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const chunk = /src="(\/chunks\/popup-[^"]+\.js)"/.exec(readFileSync(join(dir, 'popup.html'), 'utf8'))[1];
  const version = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')).version;
  const html = join(root, 'test', 'out', 'browser', 'name-shots-popup.html');
  const session = { ...structuredClone(rec.storage.session), [`name.${rec.mint}`]: name };
  writeFileSync(html, `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Pyrite</title><style>html,body{margin:0;background:${BACKDROP}}</style>
<script>(${POPUP_STUB})(${JSON.stringify({ local, session, commands, version })});</script>
<script type="module" src="${chunk}"></script></head><body></body></html>`);
  await serve(page, 'http://pyrite.test', dir, { '/popup-shot.html': html });
  await page.goto('http://pyrite.test/popup-shot.html');
  await page.waitForSelector('.popup');
  await page.waitForTimeout(400);
  await page.evaluate(() => document.fonts.ready);
  const read = await page.evaluate(`(${READ})(document.querySelector('.popup .name-box'))`);
  const sweep = await page.evaluate(`(() => { const box = document.querySelector('.popup .name-box'); return box ? (${SWEEP})(box, ${JSON.stringify(BACKDROP_RGB)}) : []; })()`);
  const png = await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' });
  await page.close();
  return { png, read, sweep, errors, opened: true };
}

// pictures one under the other on the backdrop
async function column(browser, pngs) {
  const page = await browser.newPage();
  const b64 = await page.evaluate(
    async ([list, backdrop]) => {
      const imgs = await Promise.all(list.map(async (x) => createImageBitmap(await (await fetch(`data:image/png;base64,${x}`)).blob())));
      const gap = 16;
      const w = Math.max(...imgs.map((i) => i.width)) + gap * 2;
      const h = imgs.reduce((s, i) => s + i.height, 0) + gap * (imgs.length + 1);
      const c = new OffscreenCanvas(w, h);
      const g = c.getContext('2d');
      g.fillStyle = backdrop;
      g.fillRect(0, 0, w, h);
      let at = gap;
      for (const img of imgs) {
        g.drawImage(img, gap, at);
        at += img.height + gap;
      }
      const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(s);
    },
    [pngs.map((p) => p.toString('base64')), BACKDROP],
  );
  await page.close();
  return Buffer.from(b64, 'base64');
}

await buildExtension();
mkdirSync(outDir, { recursive: true });
const builds = { v0317: releaseBuild('0.3.17'), new: join(root, 'dist', 'extension') };
const browser = await chromium.launch({ args: DETERMINISTIC, ...(process.env.PYRITE_CHROMIUM ? { executablePath: process.env.PYRITE_CHROMIUM } : {}) });
console.log(`Chromium ${browser.version()}`);
const recs = { v0317: replay(builds.v0317, 'v0317'), new: replay(builds.new, 'new') };

const shots = {};
for (const [key, name] of Object.entries(STATES)) shots[`name-${key}.paper`] = await pageView(browser, builds.new, recs.new, { name });
for (const theme of ['night', 'dark']) shots[`name-answer.${theme}`] = await pageView(browser, builds.new, recs.new, { theme, name: STATES.answer });
for (const theme of ['night', 'dark']) shots[`name-nothing-edit.${theme}`] = await pageView(browser, builds.new, recs.new, { theme, name: STATES['nothing-edit'] });
shots['name-answer.paper-larger'] = await pageView(browser, builds.new, recs.new, { size: 'larger', name: STATES.answer });
shots['popup-answer.paper'] = await popupView(browser, builds.new, recs.new, STATES.answer);
// the panel with the name box hidden, beside 0.3.17's, in each theme
const same = {};
for (const theme of ['paper', 'night', 'dark']) {
  same[theme] = {
    v0317: await pageView(browser, builds.v0317, recs.v0317, { theme }),
    new: await pageView(browser, builds.new, recs.new, { theme, hideName: true }),
  };
}

const written = [];
const write = (name, png) => {
  writeFileSync(join(outDir, `${name}.png`), png);
  written.push(join(outDir, `${name}.png`));
};
for (const [name, s] of Object.entries(shots)) write(name, s.png);
write('name-states.paper', await column(browser, Object.keys(STATES).map((key) => shots[`name-${key}.paper`].namePng)));

// the checks
const checks = [];
const check = (what, pass, detail) => checks.push([what, pass, detail]);
const r = (name) => shots[name].read;
const EXT = { target: '_blank', rel: 'noopener noreferrer' };
check('idle: the button says Check name and can be pressed, nothing else in the box', r('name-idle.paper')?.button?.text === 'Check name' && r('name-idle.paper').button.disabled === false && r('name-idle.paper').lines.length === 0 && r('name-idle.paper').notes.length === 0 && r('name-idle.paper').foot === null, JSON.stringify(r('name-idle.paper')));
const run = r('name-running.paper');
check('running: the button waits, its time counts from the start, its latest lookup shows, the foot names the model', run?.button?.disabled === true && /^\d+ s$/.test(run.run ?? '') && Number.parseInt(run.run, 10) >= 23 && run.step === 'searching: kabosu shiba inu original photo' && run.foot === `running on ${RAN}` && run.busy === 'true', JSON.stringify(run));
const ans = r('name-answer.paper');
check(
  'answer: First posted (Kabosu, kabochan.blog.jp, Feb 13, 2010, confirmed, Original ↗ to the post) and Most popular (Doge, Reddit, its date and likes, oldest found, Popular ↗ to the post), each link in a new tab with rel noopener',
  ans?.lines.length === 2 &&
    ans.lines[0].label === 'First posted' && ans.lines[0].name === 'Kabosu' && ans.lines[0].text.includes('kabochan.blog.jp') && ans.lines[0].tag === 'confirmed' && ans.lines[0].tagTitle.endsWith(FIRST.proof) &&
    JSON.stringify(ans.lines[0].link) === JSON.stringify({ text: 'Original ↗', href: FIRST.url, ...EXT }) &&
    ans.lines[1].label === 'Most popular' && ans.lines[1].name === 'Doge' && ans.lines[1].text.includes('Reddit') && ans.lines[1].text.includes('48.2k upvotes') && ans.lines[1].tag === 'oldest found' &&
    JSON.stringify(ans.lines[1].link) === JSON.stringify({ text: 'Popular ↗', href: POPULAR.url, ...EXT }) &&
    ans.notes.length === 0 && ans.foot === `${RAN} · 74 s · 9 web lookups` && ans.button.disabled === false,
  JSON.stringify(ans),
);
const nolink = r('name-nolink.paper');
check('a line without a seen address: its text and tag, no button; the missing post says none found, with no tag and no button', nolink?.lines.length === 2 && nolink.lines[0].tag === 'oldest found' && nolink.lines[0].chips === 0 && nolink.lines[0].link === null && nolink.lines[1].text === 'none found' && nolink.lines[1].tag === null && nolink.lines[1].chips === 0, JSON.stringify(nolink));
const nothing = r('name-nothing.paper');
check('nothing found: no lines, one plain line saying so, and the note that Yandex did not answer', nothing?.lines.length === 0 && nothing.notes[0] === 'Nothing found: no post of this picture outside coin pages.' && nothing.notes[1] === "Yandex didn't answer (captcha): web search only.", JSON.stringify(nothing));
// 0.3.20: the line by the picture's kind, the only note when Yandex answered
const NOTHING = {
  'nothing-made': 'Nothing found: a picture made for the coin, with no post outside coin pages.',
  'nothing-edit': 'Nothing found: an edited picture of a real subject. No post of the original turned up.',
  'nothing-posted': 'Nothing found: no post of this picture outside coin pages.',
};
for (const [key, words] of Object.entries(NOTHING)) {
  const v = r(`name-${key}.paper`);
  check(`${key}: no lines, the one plain line "${words}", the button pressable again`, v?.lines.length === 0 && JSON.stringify(v.notes) === JSON.stringify([words]) && v.button.disabled === false, JSON.stringify(v));
}
const madeOnly = Object.entries(shots).filter(([, s]) => (s.read?.notes ?? []).some((n) => n.includes('made for the coin'))).map(([n]) => n);
check('"made for the coin" is drawn only for a picture made for the coin', JSON.stringify(madeOnly) === JSON.stringify(['name-nothing-made.paper']), JSON.stringify(madeOnly));
for (const theme of ['night', 'dark']) {
  check(`name-nothing-edit.${theme}: the same edit line as in Paper`, JSON.stringify(r(`name-nothing-edit.${theme}`)) === JSON.stringify(r('name-nothing-edit.paper')), JSON.stringify(r(`name-nothing-edit.${theme}`)));
}
const error = r('name-error.paper');
check('an error: the plain stop line, the button pressable again', error?.lines.length === 0 && error.notes[0] === 'Name check stopped: your Claude plan limit is reached.' && error.button.disabled === false, JSON.stringify(error));
for (const name of ['name-answer.night', 'name-answer.dark', 'name-answer.paper-larger', 'popup-answer.paper']) {
  check(`${name}: the same two lines, tags and links`, JSON.stringify(r(name)?.lines) === JSON.stringify(ans?.lines), JSON.stringify(r(name)));
}
const lowest = (list) => list.reduce((m, s) => (m === null || s.ratio < m.ratio ? s : m), null);
for (const [label, names] of [
  ['Paper', ['name-idle.paper', 'name-running.paper', 'name-answer.paper', 'name-nolink.paper', 'name-nothing.paper', 'name-nothing-made.paper', 'name-nothing-edit.paper', 'name-nothing-posted.paper', 'name-error.paper', 'name-answer.paper-larger', 'popup-answer.paper']],
  ['Night', ['name-answer.night', 'name-nothing-edit.night']],
  ['Dark', ['name-answer.dark', 'name-nothing-edit.dark']],
]) {
  const sweep = names.flatMap((n) => shots[n].sweep.map((s) => ({ ...s, view: n })));
  check(`${label}: every text drawn in the name box reaches 4.5:1 (${sweep.length} texts; lowest ${JSON.stringify(lowest(sweep))})`, sweep.length > 0 && sweep.every((s) => s.ratio >= 4.5), JSON.stringify(sweep.filter((s) => s.ratio < 4.5)));
}
const diffPage = await browser.newPage();
for (const theme of ['paper', 'night', 'dark']) {
  const d = await pixelDiff(diffPage, same[theme].v0317.png, same[theme].new.png);
  check(`${theme}: with the name box hidden, copycats' panel is the same picture as 0.3.17's`, d.same === true, JSON.stringify(d));
}
check('0.3.17 draws no name box', Object.values(same).every((s) => s.v0317.read === null), '');
const all = [...Object.values(shots), ...Object.values(same).flatMap((s) => [s.v0317, s.new])];
check('no page errors', all.every((s) => s.errors.length === 0), all.flatMap((s) => s.errors).join(' | '));
check('every pill press found the pill', all.every((s) => s.opened), '');
await browser.close();

// the texts drawn in the name box, one line per colour pair (the lowest ratio of each)
const pairs = (list) => {
  const m = new Map();
  for (const s of list) {
    const k = `${s.fg} on ${s.bg}`;
    if (!m.has(k) || s.ratio < m.get(k).ratio) m.set(k, s);
  }
  return [...m.values()].sort((a, b) => a.ratio - b.ratio);
};
const every = Object.entries(shots).flatMap(([n, s]) => s.sweep.map((x) => ({ ...x, view: n })));
console.log(`\nname box: ${pairs(every).length} colour pairs drawn as text, lowest first`);
for (const s of pairs(every)) console.log(`  ${s.ratio.toFixed(2).padStart(5)}  ${s.fg} on ${s.bg}  ${s.view} ${s.what} "${s.text}"`);
console.log('');
let good = 0;
for (const [what, pass, detail] of checks) {
  if (pass) good++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${what}${pass ? '' : `: ${detail}`}`);
}
for (const file of written) console.log(`wrote ${file}`);
console.log(`${good}/${checks.length}`);
process.exit(good === checks.length ? 0 : 1);
