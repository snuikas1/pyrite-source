// 0.3.6: older news in its own blue (0.3.5's amber was also the panel's caution colour); fresh news stays green.
// 0.3.5: before and after pictures of a finished deep check with its news-date line, now in a tone by its age, the
// page's panel and the popup, in the three themes, a fresh date and an old one, for review, with a check of
// each. node test/browser/news-shots.mjs (builds dist/extension first; PYRITE_CHROMIUM names the browser). Each view is
// a build's own code fed its own background's replay of the Solaneese fixture (test/fixtures/replay/solaneese.json,
// checked 2026-10-16) on a copy whose deep answer is reshaped as 0.3.4 asks (fixtureCopy), with a news_date: fresh,
// 2026-10-15 ("news from Oct 15, 1 day old"), or old, 2025-10-20 ("news from Oct 2025, 1 yr old"). "before" is the
// 0.3.5 release (test/replay/compare.mjs takes it from the tag v0.3.5), "after" the new build. Writes
// test/browser/shots/0.3.6/news-<page|popup>-<theme>-<fresh|old>.<before|after>.png. (0.3.4's and 0.3.5's own pictures
// stay in shots/0.3.4/ and shots/0.3.5/.)
// The check, per view after: one line with the age's text, directly under the score line, its why as its title, tone
// green (fresh) or blue (old), its computed colour that theme's own --pyrite-panel-green or --pyrite-panel-blue (as
// the page resolves it, and as src/shared/ui/styles.js and themes.js define it), never the red, the amber or the score
// line's muted grey; before (0.3.5): the same line, green when fresh and the caution amber when old. Prints N/N.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { buildExtension } from '../../scripts/build.mjs';
import { DEFAULT_TOKENS } from '../../src/shared/ui/styles.js';
import { themeCss } from '../../src/shared/ui/themes.js';
import { releaseBuild } from '../replay/compare.mjs';
import { serve } from './lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outDir = join(root, 'test', 'browser', 'shots', '0.3.6');
const THEMES = ['paper', 'night', 'dark'];
const DETERMINISTIC = ['--run-all-compositor-stages-before-draw', '--disable-partial-raster', '--disable-threaded-animation', '--disable-threaded-scrolling', '--disable-checker-imaging', '--disable-gpu'];
const WHY = 'Test shot: the why names the source that dates the news.';
const AGES = {
  fresh: { date: '2026-10-15', text: 'news from Oct 15, 1 day old', tone: 'green', was: 'green' },
  old: { date: '2025-10-20', text: 'news from Oct 2025, 1 yr old', tone: 'blue', was: 'amber' },
};

// a theme's own token, as the source defines it (Paper is the default tokens; Night and Dark override them)
const token = (theme, name) => (theme === 'paper' ? DEFAULT_TOKENS[name] : new RegExp(`--pyrite-${name}: (#[0-9a-f]{6});`).exec(themeCss(':host', theme))?.[1]);
const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

// The fixture's copy: its first deep answer (Claude's real Solaneese answer of 0.2.x) reshaped as 0.3.4 asks, for
// every deep check: the "rename is happening now" fact and the "a year old" red flag taken out, the Chinese-name
// fact marked as the pitch, a summary for the facts left, the quotes dropped (the replay's evidence lacks the X post
// they quote, so code would drop the facts), and the age's news_date added.
function fixtureCopy(age) {
  const fx = JSON.parse(readFileSync(join(root, 'test', 'fixtures', 'replay', 'solaneese.json'), 'utf8'));
  const [first] = fx.answers;
  const facts = first.facts
    .filter((f) => !/happening now/.test(f.fact))
    .map(({ quote: _, ...f }, i) => ({ ...f, pitch: i === 0 }));
  const answer = {
    ...first,
    facts,
    summary: "The story partly holds up: Solana did get the Chinese name Solala (索拉拉), but the reason given is only the poster's word.",
    red_flags: first.red_flags.filter((f) => !/year old/.test(f)),
    news_date: { date: AGES[age].date, why: WHY },
  };
  const file = join(root, 'test', 'out', 'replay', `solaneese.news-shots-${age}.json`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ ...fx, answers: [answer] }));
  return { file, mint: fx.mint, clock: fx.clock, age };
}

// a background's run of the copy: its page-port messages and the storage it left
function replay(dir, fx, build) {
  const out = join(root, 'test', 'out', 'replay', `solaneese.${build}.for-news-shots-${fx.age}.json`);
  const r = spawnSync(process.execPath, [join(root, 'test/replay/drive.mjs'), join(dir, 'background.js'), fx.file, out], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`replay ${build}: ${r.stderr}`);
  const run = JSON.parse(readFileSync(out, 'utf8'));
  return { mint: fx.mint, clock: fx.clock, messages: run.trace.filter((e) => e.kind === 'port.out' && e.port === 0).map((e) => e.message), storage: run.storage };
}

// what the check reads in a document or shadow root: the news line, where it sits, its colour, and the panel's tokens
// as the page resolves them on the line
const READ = (scope) => {
  const lines = [...scope.querySelectorAll('.deep-news')];
  const line = lines[0] ?? null;
  const scores = scope.querySelector('.deep-scores');
  const style = line ? getComputedStyle(line) : null;
  const tokenOf = (name) => style?.getPropertyValue(`--pyrite-${name}`).trim() ?? null;
  return {
    count: lines.length,
    text: line?.textContent ?? null,
    title: line?.title ?? null,
    tone: line?.dataset.tone ?? null,
    after: line?.previousElementSibling?.className ?? null,
    color: style?.color ?? null,
    scoresColor: scores ? getComputedStyle(scores).color : null,
    tokens: { green: tokenOf('panel-green'), blue: tokenOf('panel-blue'), amber: tokenOf('panel-amber'), red: tokenOf('panel-red'), muted: tokenOf('panel-muted') },
  };
};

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

async function popupView(browser, dir, rec, theme) {
  const local = { claudeOn: true, 'scan.log': [], ...(theme === 'paper' ? {} : { theme }) };
  const page = await browser.newPage({ viewport: { width: 420, height: 900 }, deviceScaleFactor: 1 });
  await page.clock.setFixedTime(new Date(rec.clock + 600000));
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const chunk = /src="(\/chunks\/popup-[^"]+\.js)"/.exec(readFileSync(join(dir, 'popup.html'), 'utf8'))[1];
  const html = join(root, 'test', 'out', 'browser', 'news-popup.html');
  mkdirSync(dirname(html), { recursive: true });
  writeFileSync(html, `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Pyrite</title><style>html,body{margin:0;background:#0b0c10}</style>
<script>(${POPUP_STUB})(${JSON.stringify({ local, session: rec.storage.session })});</script>
<script type="module" src="${chunk}"></script></head><body></body></html>`);
  await serve(page, 'http://pyrite.test', dir, { '/news-popup.html': html });
  await page.goto('http://pyrite.test/news-popup.html');
  await page.waitForSelector('.popup .deep-head');
  await page.waitForTimeout(300);
  const read = await page.evaluate(`(${READ})(document)`);
  const png = await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' });
  await page.close();
  return { png, read, errors };
}

async function pageView(browser, dir, rec, theme) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install({ time: new Date(rec.clock + 60000) });
  const storage = { local: theme === 'paper' ? {} : { theme }, session: {} };
  await page.addInitScript({ content: `${readFileSync(join(root, 'test', 'browser', 'page-stub.js'), 'utf8')}(${JSON.stringify({ storage })});` });
  const html = join(root, 'test', 'out', 'browser', 'axiom-page.html');
  writeFileSync(html, `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>axiom test page</title>
<style>body{margin:0;background:#101114;color:#ddd;font:14px system-ui}</style></head>
<body><main><h1>Test page</h1><p>Stands in for axiom.trade's coin page.</p></main>
<script src="/__ext/content-scripts/content.js"></script></body></html>`);
  await serve(page, 'https://axiom.trade', dir, { [`/meme/${rec.mint}`]: html, '/__ext/content-scripts/content.js': join(dir, 'content-scripts', 'content.js') });
  await page.goto(`https://axiom.trade/meme/${rec.mint}`);
  await page.clock.runFor(1000);
  const scanId = await page.evaluate(() => globalThis.__pyrite.posts.filter((p) => p.message.type === 'coin').at(-1)?.message.scanId ?? null);
  for (const m of rec.messages) {
    await page.evaluate((x) => globalThis.__pyrite.deliver(x), JSON.parse(JSON.stringify(m).replaceAll('"page-scan-1"', JSON.stringify(scanId))));
    await page.clock.runFor(200);
  }
  const box = await page.evaluate(() => {
    const r = globalThis.__pyrite.roots[0]?.querySelector('.pill')?.getBoundingClientRect();
    return r && r.width > 0 ? { x: r.x + Math.min(20, r.width / 2), y: r.y + r.height / 2 } : null;
  });
  if (box) {
    await page.mouse.click(box.x, box.y);
    await page.mouse.move(900, 700);
    await page.clock.runFor(300);
  }
  const read = await page.evaluate(`(${READ})(globalThis.__pyrite.roots[0])`);
  const png = await page.screenshot({ animations: 'disabled', caret: 'hide', clip: { x: 0, y: 40, width: 440, height: 760 } });
  await page.close();
  return { png, read, errors };
}

await buildExtension();
mkdirSync(outDir, { recursive: true });
const builds = { before: releaseBuild('0.3.5'), after: join(root, 'dist', 'extension') };
const browser = await chromium.launch({ args: DETERMINISTIC, ...(process.env.PYRITE_CHROMIUM ? { executablePath: process.env.PYRITE_CHROMIUM } : {}) });
console.log(`Chromium ${browser.version()}`);
const recs = {};
for (const age of Object.keys(AGES)) {
  const fx = fixtureCopy(age);
  recs[age] = Object.fromEntries(Object.entries(builds).map(([build, dir]) => [build, replay(dir, fx, build)]));
}
let good = 0;
let total = 0;
for (const [kind, view] of [['page', pageView], ['popup', popupView]]) {
  for (const theme of THEMES) {
    for (const [age, want] of Object.entries(AGES)) {
      const shots = {};
      for (const [build, dir] of Object.entries(builds)) {
        shots[build] = await view(browser, dir, recs[age][build], theme);
        writeFileSync(join(outDir, `news-${kind}-${theme}-${age}.${build}.png`), shots[build].png);
      }
      const a = shots.after.read;
      const b = shots.before.read;
      const own = token(theme, `panel-${want.tone}`);
      const pass =
        a.count === 1 &&
        a.text === want.text &&
        a.title === WHY &&
        a.tone === want.tone &&
        a.after === 'deep-scores' &&
        own !== undefined &&
        a.tokens[want.tone] === own &&
        a.color === rgb(own) &&
        a.color !== rgb(a.tokens.red) &&
        a.color !== rgb(a.tokens.amber) &&
        a.color !== a.scoresColor &&
        a.scoresColor === rgb(a.tokens.muted) &&
        b.count === 1 &&
        b.text === want.text &&
        b.tone === want.was &&
        b.color === rgb(b.tokens[want.was]) &&
        shots.after.errors.length === 0 &&
        shots.before.errors.length === 0;
      total++;
      if (pass) good++;
      console.log(
        `${pass ? 'ok  ' : 'FAIL'} ${kind} ${theme} ${age}: after "${a.text}" (title "${a.title}"), under .${a.after}, tone ${a.tone ?? 'none'}, colour ${a.color} (the theme's ${want.tone} ${own} = ${own ? rgb(own) : '?'}; page token ${a.tokens[want.tone]}; red ${a.tokens.red}; score line ${a.scoresColor}); before (0.3.5): ${b.count} line "${b.text}", tone ${b.tone ?? 'none'}, colour ${b.color}${shots.after.errors.length + shots.before.errors.length ? `; errors: ${[...shots.after.errors, ...shots.before.errors].join('; ')}` : ''}`,
      );
    }
  }
}
await browser.close();
console.log(`${good}/${total}`);
process.exit(good === total ? 0 : 1);
