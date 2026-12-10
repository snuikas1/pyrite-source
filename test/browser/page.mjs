// Proof (d): the content script of both builds on a test page at https://axiom.trade/meme/<mint> (served by
// Playwright's router), fed the background's port messages from a replay (test/replay/, the shipped build's run of
// the same fixture). At five points (pill after the free checks, panel opened by a real click, deep check running,
// deep check finished, every row after a click on "show all") it takes the shadow DOM, the adopted styles,
// everything the content script posted to the background, and a screenshot. Both builds must match exactly.
// Clock: Playwright's fake clock, advanced in steps; motion is off inside the shadow root (see page-stub.js).
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CSS_ADDED, PAGE_HIDE, TOKENS_ADDED } from './expected.mjs';
import { pixelDiff, serve } from './lib.mjs';

const CLOCK = new Date('2026-10-16T10:00:00Z');
const SCENARIOS = [
  { fixture: 'gtavi', theme: undefined },
  { fixture: 'gtavi', theme: 'night', textSize: 'large' },
  { fixture: 'gtavi-flags', theme: 'dark' },
  { fixture: 'brakko', theme: undefined },
  { fixture: 'solaneese', theme: undefined },
  { fixture: 'charity', theme: 'night' },
  { fixture: 'waldo', theme: undefined, textSize: 'larger' },
  { fixture: 'wallet', theme: undefined },
  { fixture: 'down', theme: undefined },
  // the live recordings too (made on a test PC with the shipped build), across the three themes
  { fixture: 'live-brakko', theme: undefined },
  { fixture: 'live-donation', theme: 'night' },
  { fixture: 'live-fiona-dbc', theme: 'dark' },
  { fixture: 'live-fiona-socials', theme: undefined },
  { fixture: 'live-gtavi', theme: 'night' },
  { fixture: 'live-moodeng', theme: 'dark' },
  { fixture: 'live-solaneese', theme: undefined },
  { fixture: 'live-waldo', theme: 'night' },
];

// 0.3.4: every finished deep check the page is told of carries a news date, as a 0.3.4 background sends it; 0.2.23
// reads past it and the new build's line is hidden (PAGE_HIDE), so both must still draw the same (pageControl shows
// the comparison flags the line when it is not hidden)
export const PAGE_NEWS_DATE = { date: '2025-10-20', precision: 'day', why: 'Page proof: the news date every finished deep check carries.' };

const withNewsDate = (message) =>
  message.type === 'deep' && message.deep?.state === 'done' ? { ...message, deep: { ...message.deep, result: { ...message.deep.result, newsDate: PAGE_NEWS_DATE } } } : message;

function backgroundMessages(root, fixture) {
  const out = join(root, 'test', 'out', 'replay', `${fixture}.for-page.json`);
  mkdirSync(join(root, 'test', 'out', 'replay'), { recursive: true });
  const r = spawnSync(process.execPath, [join(root, 'test/replay/drive.mjs'), join(root, 'shipped/0.2.23/extension/background.js'), join(root, 'test', 'fixtures', 'replay', `${fixture}.json`), out], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`replay ${fixture}: ${r.stderr}`);
  const trace = JSON.parse(readFileSync(out, 'utf8')).trace;
  return { mint: JSON.parse(readFileSync(join(root, 'test', 'fixtures', 'replay', `${fixture}.json`), 'utf8')).mint, messages: trace.filter((e) => e.kind === 'port.out' && e.port === 0).map((e) => withNewsDate(e.message)) };
}

// hide: the elements a later build adds (PAGE_HIDE), hidden and left out of the snapshot; the new build only
async function run(browser, dir, root, scenario, recorded, hide = []) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install({ time: CLOCK });
  const storage = { local: { ...(scenario.theme ? { theme: scenario.theme } : {}), ...(scenario.textSize ? { textSize: scenario.textSize } : {}) }, session: {} };
  await page.addInitScript({ content: `${readFileSync(join(root, 'test', 'browser', 'page-stub.js'), 'utf8')}(${JSON.stringify({ storage, hide })});` });
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>axiom test page</title>
<style>body{margin:0;background:#101114;color:#ddd;font:14px system-ui}</style></head>
<body><main><h1>Test page</h1><p>Stands in for axiom.trade's coin page.</p></main>
<script src="/__ext/content-scripts/content.js"></script></body></html>`;
  writeFileSync(join(root, 'test', 'out', 'browser', 'axiom-page.html'), html);
  await serve(page, 'https://axiom.trade', dir, {
    [`/meme/${recorded.mint}`]: join(root, 'test', 'out', 'browser', 'axiom-page.html'),
    '/__ext/content-scripts/content.js': join(dir, 'content-scripts', 'content.js'),
  });
  await page.goto(`https://axiom.trade/meme/${recorded.mint}`);
  await page.clock.runFor(1000);
  const shots = {};
  const snap = async (name) => {
    await page.clock.runFor(300);
    const snapshot = await page.evaluate(() => globalThis.__pyrite.snapshot());
    const animations = await page.evaluate(() => globalThis.__pyrite.roots.reduce((n, r) => n + r.getAnimations().length, 0));
    // 0.3.4: how many news-date lines the build drew (hidden in the proof); kept apart, never compared
    const news = await page.evaluate(() => globalThis.__pyrite.roots.reduce((n, r) => n + r.querySelectorAll('.deep-news').length, 0));
    shots[name] = { ...snapshot, png: await page.screenshot({ animations: 'disabled', caret: 'hide' }), animations, news };
  };
  const scanId = await page.evaluate(() => globalThis.__pyrite.posts.filter((p) => p.message.type === 'coin').at(-1)?.message.scanId ?? null);
  const fix = (m) => JSON.parse(JSON.stringify(m).replaceAll('"page-scan-1"', JSON.stringify(scanId)));
  const scanMessages = recorded.messages.filter((m) => m.type !== 'deep');
  const deepMessages = recorded.messages.filter((m) => m.type === 'deep');
  for (const m of scanMessages) {
    await page.evaluate((x) => globalThis.__pyrite.deliver(x), fix(m));
    await page.clock.runFor(200);
  }
  await snap('pill');
  const box = await page.evaluate(() => {
    const pill = globalThis.__pyrite.roots[0]?.querySelector('.pill');
    const r = pill?.getBoundingClientRect();
    return r && r.width > 0 ? { x: r.x + Math.min(20, r.width / 2), y: r.y + r.height / 2 } : null;
  });
  // after each click the pointer moves off the overlay: Chromium updates hover after a re-render on its own clock
  if (box) {
    await page.mouse.click(box.x, box.y);
    await page.mouse.move(900, 700);
  }
  await snap('panel');
  if (deepMessages.length > 0) {
    await page.evaluate((x) => globalThis.__pyrite.deliver(x), fix(deepMessages[0]));
    await page.clock.runFor(2500);
    await snap('deep-first');
    for (const m of deepMessages.slice(1)) {
      await page.evaluate((x) => globalThis.__pyrite.deliver(x), fix(m));
      await page.clock.runFor(700);
    }
    await snap('deep-last');
  }
  // every row: the panel's "show all", clicked like a user would
  const more = await page.evaluate(() => {
    const b = globalThis.__pyrite.roots[0]?.querySelector('.showall');
    const r = b?.getBoundingClientRect();
    return r && r.width > 0 ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
  });
  if (more) {
    await page.mouse.click(more.x, more.y);
    await page.mouse.move(900, 700);
    await snap('show-all');
  } else if (process.env.DEBUG_PAGE) {
    console.log('no show-all button:', await page.evaluate(() => globalThis.__pyrite.roots[0]?.querySelector('.panel')?.outerHTML.slice(0, 600)));
  }
  await page.close();
  return { shots, errors, clicked: box !== null };
}

// the new build's sheets less the rules a 0.3.0 item added (expected.mjs); returns how many it took out. A sheet is
// its rules' text, one rule a line, except that a block rule (@keyframes, @media) spans lines: such a rule counts as
// added when its first line starts with a listed start, or when it is an @media rule whose every inner rule does.
function dropAddedCss(snapshot) {
  let n = 0;
  const listed = (line) => CSS_ADDED.some(([start]) => line.trimStart().startsWith(start));
  for (const root of snapshot.roots ?? []) {
    root.css = root.css.map((sheet) => {
      const rules = [];
      let depth = 0;
      for (const line of sheet.split('\n')) {
        if (depth === 0) rules.push([]);
        rules.at(-1).push(line);
        depth += (line.match(/{/g) ?? []).length - (line.match(/}/g) ?? []).length;
      }
      const kept = rules
        .filter((lines) => {
          const inner = lines.slice(1, -1);
          const added = listed(lines[0]) || (lines[0].startsWith('@media') && inner.length > 0 && inner.every(listed));
          if (added) n++;
          return !added;
        })
        .map((lines) => lines.join('\n'))
        // 0.3.6: a token a later item adds to a theme's token rule (TOKENS_ADDED)
        .map((rule) => TOKENS_ADDED.reduce((text, [token]) => text.replace(new RegExp(` ?${token}: [^;]+;`), () => (n++, '')), rule));
      // 0.3.6 (SIZE_AFTER_THEME): a sheet of a theme's token rule and then the text-size rule goes back to 0.2.23's order
      const isSize = (rule) => /^:host \{ --pyrite-font-size: calc\([^)]*\); \}$/.test(rule.trim());
      if (kept.length === 2 && !isSize(kept[0]) && kept[0].trimStart().startsWith(':host {') && isSize(kept[1])) {
        kept.reverse();
        n++;
      }
      return kept.join('\n');
    });
  }
  return n;
}

// compares one snapshot of both builds: shadow DOM, styles (less the rules 0.3.0 adds), page body and posts as JSON,
// then the screenshot
async function compare(cmp, a, b) {
  const { png: pa, animations: na, news: _, ...da } = a;
  const pb = b?.png;
  const nb = b?.animations;
  const db = b === undefined ? undefined : (({ png, animations, news, ...rest }) => structuredClone(rest))(b);
  const cssAdded = db === undefined ? 0 : dropAddedCss(db);
  const domSame = db !== undefined && JSON.stringify(da) === JSON.stringify(db);
  const px = b === undefined ? { same: false, differing: -1 } : await pixelDiff(cmp, pa, pb);
  return { domSame, px, da, db, na, nb, cssAdded };
}

const hideFor = (build) => (build === 'shipped' ? [] : PAGE_HIDE.map(([s]) => s));

export async function pageProof(browser, builds, root, runId = 'run') {
  const out = join(root, 'test', 'out', 'browser');
  const kept = join(out, 'runs', runId);
  mkdirSync(out, { recursive: true });
  const results = [];
  const cmp = await browser.newPage();
  const only = process.env.PAGE_FIXTURES?.split(',');
  for (const scenario of SCENARIOS.filter((x) => !only || only.includes(x.fixture))) {
    const recorded = backgroundMessages(root, scenario.fixture);
    const runs = {};
    for (const [build, dir] of Object.entries(builds)) runs[build] = await run(browser, dir, root, scenario, recorded, hideFor(build));
    const label = `${scenario.fixture}${scenario.theme ? `-${scenario.theme}` : ''}${scenario.textSize ? `-${scenario.textSize}` : ''}`;
    const names = [Object.keys(runs.shipped.shots).join(' '), Object.keys(runs.rebuilt.shots).join(' ')];
    if (names[0] !== names[1]) results.push({ name: `${label} snapshots`, pass: false, detail: `shipped took ${names[0]}; rebuilt took ${names[1]}` });
    const errs = [...runs.shipped.errors, ...runs.rebuilt.errors];
    const first = {};
    for (const name of Object.keys(runs.shipped.shots)) {
      const c = await compare(cmp, runs.shipped.shots[name], runs.rebuilt.shots[name]);
      first[name] = c;
      writeFileSync(join(out, `page-${label}-${name}.shipped.png`), runs.shipped.shots[name].png);
      if (runs.rebuilt.shots[name]) writeFileSync(join(out, `page-${label}-${name}.rebuilt.png`), runs.rebuilt.shots[name].png);
      writeFileSync(join(out, `page-${label}-${name}.shipped.json`), JSON.stringify(c.da, null, 1));
      if (runs.rebuilt.shots[name]) writeFileSync(join(out, `page-${label}-${name}.rebuilt.json`), JSON.stringify(c.db, null, 1));
      // the first take of any snapshot that differed, under this run's own folder
      if (!(c.domSame && c.px.same && errs.length === 0)) {
        mkdirSync(kept, { recursive: true });
        for (const build of Object.keys(builds)) {
          const shot = runs[build].shots[name];
          if (!shot) continue;
          const { png, animations, news, ...json } = shot;
          writeFileSync(join(kept, `page-${label}-${name}.${build}.take1.png`), png);
          writeFileSync(join(kept, `page-${label}-${name}.${build}.take1.json`), JSON.stringify(json, null, 1));
        }
      }
    }
    // pixels only (DOM, styles and posts identical, no page errors): run the scenario once more on both builds and
    // compare that snapshot's retake
    const pixelOnly = Object.keys(first).filter((n) => first[n].domSame && !first[n].px.same && errs.length === 0);
    let again = null;
    if (pixelOnly.length > 0) {
      again = {};
      for (const [build, dir] of Object.entries(builds)) again[build] = await run(browser, dir, root, scenario, recorded, hideFor(build));
    }
    for (const name of Object.keys(first)) {
      const { domSame, px, da, na, nb, cssAdded } = first[name];
      const shadowChars = da.roots.reduce((n, r) => n + r.html.length, 0);
      const news = runs.rebuilt.shots[name]?.news ?? 0;
      let pass = domSame && px.same && errs.length === 0;
      let pixels = px.same ? 'identical' : `differ (${px.differing})`;
      if (pixelOnly.includes(name)) {
        const c2 = again.shipped.shots[name] ? await compare(cmp, again.shipped.shots[name], again.rebuilt.shots[name]) : { domSame: false, px: { same: false, differing: -1 }, da: null };
        const errs2 = [...again.shipped.errors, ...again.rebuilt.errors];
        const dom2 = c2.domSame && JSON.stringify(c2.da) === JSON.stringify(da);
        for (const build of Object.keys(builds)) if (again[build].shots[name]) writeFileSync(join(kept, `page-${label}-${name}.${build}.take2.png`), again[build].shots[name].png);
        pass = dom2 && c2.px.same && errs2.length === 0;
        pixels = pass ? `same after one retake (first take: ${px.differing} pixels differed)` : `differ (${px.differing}), retake: ${c2.px.same ? 'pixels identical' : `${c2.px.differing} pixels differ`}${dom2 ? '' : ', DOM differs'}${errs2.length ? `, page errors: ${errs2.join('; ')}` : ''}`;
      }
      const keptNote = domSame && px.same && errs.length === 0 ? '' : `, kept in ${kept.replace(/^.*?test\/out\//, 'test/out/')}`;
      results.push({
        name: `${label} ${name}`,
        pass,
        detail: `shadow DOM ${domSame ? 'identical' : 'differs'} (${shadowChars} chars, ${da.posts.length} posts to the background${cssAdded ? `; ${cssAdded} CSS rules of 0.3.0 left out` : ''}${news ? `; ${news} news-date line hidden` : ''}), pixels ${pixels}${na || nb ? `, animations running: ${na}/${nb}` : ''}${runs.shipped.clicked ? '' : ', no pill to click'}${errs.length ? `, page errors: ${errs.join('; ')}` : ''}${keptNote}`,
      });
    }
  }
  await cmp.close();
  return results;
}

// 0.3.4, the control: one scenario again with every PAGE_HIDE element hidden but the news-date line. The comparison
// must flag its finished deep check (shadow DOM and pixels), or hiding the line proves nothing.
export async function pageControl(browser, builds, root, scenario = SCENARIOS[0]) {
  const recorded = backgroundMessages(root, scenario.fixture);
  const hide = PAGE_HIDE.map(([s]) => s).filter((s) => s !== '.deep-news');
  const shipped = await run(browser, builds.shipped, root, scenario, recorded, []);
  const rebuilt = await run(browser, builds.rebuilt, root, scenario, recorded, hide);
  const cmp = await browser.newPage();
  const c = await compare(cmp, shipped.shots['deep-last'], rebuilt.shots['deep-last']);
  await cmp.close();
  const flagged = !c.domSame && !c.px.same;
  return {
    name: `${scenario.fixture} deep-last, the news-date line not hidden`,
    pass: flagged && rebuilt.shots['deep-last'].news === 1,
    detail: `${rebuilt.shots['deep-last'].news} news-date line drawn; the comparison ${flagged ? 'flags it' : 'MISSES it'}: shadow DOM ${c.domSame ? 'identical' : 'differs'}, pixels ${c.px.same ? 'identical' : `differ (${c.px.differing})`}`,
  };
}
