// 0.3.14 (proof 6): the page's panel, before and after, frame by frame as the scan's stages arrive, so the new order
// shows. node test/browser/speed-shots.mjs (builds dist/extension first; PYRITE_CHROMIUM names the browser).
// No recorded coin has both an old domain with a new site (the cert read) and an OG picture (the one pictures line the
// panel shows since 0.3.12), so there are two coins:
//   certs     GTAVI, on a copy of test/fixtures/replay/live030-gtavi.json (recorded live) changed as
//             test/fixtures/replay/gtavi-flags.json changes it: the domain answers as registered on 2019-03-02 and
//             certspotter that the site's certificate is from 2026-10-15, so the scan reads the certificates (a domain
//             years old, a site days old); certspotter answers CERT_MS virtual ms late, the slowest tenth of the 0.3.12
//             study's cert reads (15 reads: median 1,044 ms, p90 2,601, max 3,188), every other answer at once. Item 6:
//             0.3.13 sends the site row once, when the certificates land, and ends the scan then; 0.3.14 sends it at
//             once by the domain's age, ends the scan, and sends it again when they land.
//   pictures  test/fixtures/istatus/istatus-solana.json (recorded live), as recorded: its pictures compared find an
//             OG. Item 7: 0.3.13 sends the pictures after the links stage; 0.3.14 as soon as they are compared.
// Each view is a build's own code fed its own background's replay (test/replay/drive.mjs): "before" is the 0.3.13
// release (test/replay/compare.mjs takes it from its candidate), "after" the new build. The panel is opened on the
// first stage with every block shown, and shot after every stage message and the scan's end, at the virtual time each
// came, up to the deep press (a stage can come after the end: 0.3.14's cert update does). Writes
// test/browser/shots/0.3.14/speed-panel.<coin>.<before|after>.<n>-<stage>.png, prints what each frame showed, then N/N.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { buildExtension } from '../../scripts/build.mjs';
import { releaseBuild } from '../replay/compare.mjs';
import { serve } from './lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outDir = join(root, 'test', 'browser', 'shots', '0.3.14');
const DETERMINISTIC = [
  '--run-all-compositor-stages-before-draw',
  '--disable-partial-raster',
  '--disable-threaded-animation',
  '--disable-threaded-scrolling',
  '--disable-checker-imaging',
  '--disable-gpu',
];
const CERT_MS = 2600;
const CERTSPOTTER =
  'https://api.certspotter.com/v1/issuances?domain=examplecoinpg.site&include_subdomains=true&expand=dns_names';

function certsCopy() {
  const fx = JSON.parse(readFileSync(join(root, 'test', 'fixtures', 'replay', 'live030-gtavi.json'), 'utf8'));
  const flags = JSON.parse(readFileSync(join(root, 'test', 'fixtures', 'replay', 'gtavi-flags.json'), 'utf8'));
  const registered = JSON.parse(
    flags.responses.find((r) => r.url.includes('/domain/examplecoinpg.site')).body,
  ).events.find((e) => e.eventAction === 'registration').eventDate;
  const certs = flags.responses.find((r) => r.url === CERTSPOTTER);
  if (certs === undefined) throw new Error('gtavi-flags has no certspotter answer for the domain');
  let changed = 0;
  const responses = fx.responses.map((r) => {
    if (!/^https:\/\/rdap\.radix\.host\/rdap\/domain\/examplecoinpg\.site$/.test(r.url)) return r;
    const body = JSON.parse(Buffer.from(r.bodyBase64, 'base64').toString('utf8'));
    body.events = body.events.map((e) => (e.eventAction === 'registration' ? { ...e, eventDate: registered } : e));
    changed++;
    return { ...r, bodyBase64: Buffer.from(JSON.stringify(body)).toString('base64') };
  });
  if (changed === 0) throw new Error('live030-gtavi has no RDAP answer for the domain');
  const file = join(root, 'test', 'out', 'replay', 'live030-gtavi.speed-shots.json');
  mkdirSync(dirname(file), { recursive: true });
  const copy = {
    ...fx,
    source: `${fx.source}; for test/browser/speed-shots.mjs: the domain registered ${registered} and gtavi-flags' certspotter answer, ${CERT_MS} ms late`,
    responses: [...responses, certs],
    slow: [{ url: '^https://api\\.certspotter\\.com/', ms: CERT_MS }],
  };
  writeFileSync(file, JSON.stringify(copy));
  return { name: 'certs', file, mint: fx.mint, clock: fx.clock };
}

function picturesFixture() {
  const file = join(root, 'test', 'fixtures', 'istatus', 'istatus-solana.json');
  const fx = JSON.parse(readFileSync(file, 'utf8'));
  return { name: 'pictures', file, mint: fx.mint, clock: fx.clock };
}

// a background's run of a coin: its page-port messages up to the deep press, each with its virtual time, and when
// certspotter's answers came (the replay logs a request when it is answered)
function replay(dir, fx, build) {
  const out = join(root, 'test', 'out', 'replay', `speed-shots.${fx.name}.${build}.json`);
  const r = spawnSync(
    process.execPath,
    [join(root, 'test/replay/drive.mjs'), join(dir, 'background.js'), fx.file, out],
    { encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error(`replay ${fx.name} ${build}: ${r.stderr}`);
  const run = JSON.parse(readFileSync(out, 'utf8'));
  const page = run.trace.filter((e) => e.kind === 'port.out' && e.port === 0);
  const deep = page.findIndex((e) => e.message.type === 'deep');
  return {
    mint: fx.mint,
    clock: fx.clock,
    messages: page.slice(0, deep === -1 ? page.length : deep).map((e) => ({ at: e.at, message: e.message })),
    certsIn: run.trace.filter((e) => e.kind === 'fetch' && e.url === CERTSPOTTER).map((e) => e.at),
    errors: run.errors,
  };
}

// what a frame shows: the head's site line, the status, the panel's lines and each block's, with their tones
const READ = (scope) => {
  const line = (x) => `${x.dataset.tone}: ${x.querySelector('.reason')?.textContent ?? ''}`;
  return {
    site: scope.querySelector('.head .site')?.textContent ?? null,
    status: scope.querySelector('.body .status')?.textContent ?? null,
    items: [...scope.querySelectorAll('.body > .item')].map(line),
    blocks: [...scope.querySelectorAll('.body > section.block')].map((b) => ({
      title: b.querySelector('h3')?.textContent ?? '',
      items: [...b.querySelectorAll('.item')].map(line),
    })),
  };
};

async function frames(browser, dir, rec, coin, build) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install({ time: new Date(rec.clock) });
  const storage = { local: {}, session: {} };
  await page.addInitScript({
    content: `${readFileSync(join(root, 'test', 'browser', 'page-stub.js'), 'utf8')}(${JSON.stringify({ storage })});`,
  });
  const html = join(root, 'test', 'out', 'browser', 'axiom-page.html');
  mkdirSync(dirname(html), { recursive: true });
  writeFileSync(
    html,
    `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>axiom test page</title>
<style>body{margin:0;background:#101114;color:#ddd;font:14px system-ui}</style></head>
<body><main><h1>Test page</h1><p>Stands in for axiom.trade's coin page.</p></main>
<script src="/__ext/content-scripts/content.js"></script></body></html>`,
  );
  await serve(page, 'https://axiom.trade', dir, {
    [`/meme/${rec.mint}`]: html,
    '/__ext/content-scripts/content.js': join(dir, 'content-scripts', 'content.js'),
  });
  await page.goto(`https://axiom.trade/meme/${rec.mint}`);
  await page.clock.runFor(1000);
  const scanId = await page.evaluate(
    () => globalThis.__pyrite.posts.filter((p) => p.message.type === 'coin').at(-1)?.message.scanId ?? null,
  );
  const shots = [];
  let at = 0;
  let open = false;
  for (const { at: when, message } of rec.messages) {
    if (when > at) await page.clock.runFor(when - at);
    at = Math.max(at, when);
    await page.evaluate(
      (x) => globalThis.__pyrite.deliver(x),
      JSON.parse(JSON.stringify(message).replaceAll('"page-scan-1"', JSON.stringify(scanId))),
    );
    await page.clock.runFor(50);
    at += 50;
    if (!open) {
      const box = await page.evaluate(() => {
        const r = globalThis.__pyrite.roots[0]?.querySelector('.pill')?.getBoundingClientRect();
        return r && r.width > 0 ? { x: r.x + Math.min(20, r.width / 2), y: r.y + r.height / 2 } : null;
      });
      if (box) {
        await page.mouse.click(box.x, box.y);
        await page.mouse.move(900, 900);
        await page.clock.runFor(300);
        // every block shown
        await page.evaluate(() => globalThis.__pyrite.roots[0].querySelector('.more .showall')?.click());
        await page.clock.runFor(300);
        at += 600;
        open = true;
      }
    }
    if (message.type !== 'stage' && message.type !== 'end') continue;
    const name = message.type === 'end' ? 'end' : message.message.stage;
    const read = await page.evaluate(`(${READ})(globalThis.__pyrite.roots[0])`);
    const png = await page.screenshot({
      animations: 'disabled',
      caret: 'hide',
      clip: { x: 0, y: 40, width: 440, height: 600 },
    });
    const file = join(outDir, `speed-panel.${coin}.${build}.${shots.length + 1}-${name}.png`);
    writeFileSync(file, png);
    shots.push({ name, at: when, read, file, message });
  }
  await page.close();
  return { shots, errors };
}

await buildExtension();
mkdirSync(outDir, { recursive: true });
for (const f of readdirSync(outDir)) if (f.startsWith('speed-panel.')) rmSync(join(outDir, f));
const builds = { before: releaseBuild('0.3.13'), after: join(root, 'dist', 'extension') };
const coins = [certsCopy(), picturesFixture()];
const recs = {};
for (const fx of coins)
  recs[fx.name] = Object.fromEntries(Object.entries(builds).map(([build, dir]) => [build, replay(dir, fx, build)]));
const browser = await chromium.launch({
  args: DETERMINISTIC,
  ...(process.env.PYRITE_CHROMIUM ? { executablePath: process.env.PYRITE_CHROMIUM } : {}),
});
console.log(`Chromium ${browser.version()}`);
const views = {};
for (const fx of coins) {
  views[fx.name] = {};
  for (const build of Object.keys(builds))
    views[fx.name][build] = await frames(browser, builds[build], recs[fx.name][build], fx.name, build);
}
await browser.close();

const siteState = (shot) => shot.message.message?.rows?.find((r) => r.row === 'site')?.slot1?.state ?? null;
const lines = (read) => [...read.items, ...read.blocks.flatMap((b) => b.items.map((i) => `[${b.title}] ${i}`))];
for (const fx of coins) {
  for (const build of Object.keys(builds)) {
    const rec = recs[fx.name][build];
    console.log(
      `\n${fx.name}, ${build}${rec.certsIn.length ? `: certspotter answered at ${rec.certsIn.join(', ')} ms (the page scan's, the popup re-read's), each ${CERT_MS} ms after it was asked` : ''}; replay errors: ${rec.errors.length}`,
    );
    for (const s of views[fx.name][build].shots) {
      console.log(
        `  ${String(s.at).padStart(5)} ms  ${s.name}${s.name === 'site' ? ` (${siteState(s)})` : ''}  site line: ${JSON.stringify(s.read.site)}; status ${JSON.stringify(s.read.status)}`,
      );
      for (const l of lines(s.read)) console.log(`             ${l}`);
    }
  }
}

const shots = (coin, build) => views[coin][build].shots;
const order = (coin, build) => shots(coin, build).map((s) => s.name);
const first = (coin, build, name) => shots(coin, build).find((s) => s.name === name) ?? null;
const sites = (build) => shots('certs', build).filter((s) => s.name === 'site');
// when the page scan's certificates landed
const certAt = (build) => recs.certs[build].certsIn[0] ?? Infinity;
const last = (coin, build) => shots(coin, build).at(-1).read;
// the OG line on a frame
const og = (s) => lines(s.read).some((l) => / OG: /.test(l) || /: OG: /.test(l));
const ogFrom = (build) => shots('pictures', build).findIndex(og);
const checks = [
  [
    `certs: both builds read the certificates for the page scan, answered ${CERT_MS} ms after its start`,
    () => certAt('before') === CERT_MS && certAt('after') === CERT_MS,
  ],
  [
    "certs, before: one site stage, sent once the certificates landed, with the site's age from them (aged_domain)",
    () =>
      sites('before').length === 1 &&
      sites('before')[0].at >= certAt('before') &&
      siteState(sites('before')[0]) === 'aged_domain',
  ],
  [
    "certs, before: the scan's end waits for the certificates",
    () => first('certs', 'before', 'end').at >= certAt('before'),
  ],
  [
    "certs, after: the site stage out before the certificates landed, without the site's age (age_pending: 'checking site age'), and the scan's end too",
    () =>
      sites('after')[0]?.at < certAt('after') &&
      siteState(sites('after')[0]) === 'age_pending' &&
      sites('after')[0].read.site === 'checking site age' &&
      first('certs', 'after', 'end').at < certAt('after'),
  ],
  [
    "certs, after: a second site stage once they landed, with the site's age from them (aged_domain)",
    () =>
      sites('after').length === 2 &&
      sites('after')[1].at >= certAt('after') &&
      siteState(sites('after')[1]) === 'aged_domain',
  ],
  [
    "certs, after: the panel's site line changes when the certificates land, to before's",
    () =>
      sites('after')[0].read.site !== sites('after')[1].read.site &&
      sites('after')[1].read.site === sites('before')[0].read.site,
  ],
  [
    'pictures, before: the links stage first, the OG line only from the pictures stage after it',
    () =>
      order('pictures', 'before').indexOf('links') < order('pictures', 'before').indexOf('pictures') &&
      ogFrom('before') === order('pictures', 'before').indexOf('pictures'),
  ],
  [
    'pictures, after: the pictures stage before the links stage, the OG line from it',
    () =>
      order('pictures', 'after').indexOf('pictures') < order('pictures', 'after').indexOf('links') &&
      ogFrom('after') === order('pictures', 'after').indexOf('pictures'),
  ],
  [
    'both coins: the last frame shows the same lines in both builds',
    () => coins.every((fx) => JSON.stringify(last(fx.name, 'before')) === JSON.stringify(last(fx.name, 'after'))),
  ],
  [
    'no page or replay errors',
    () =>
      coins.every(
        (fx) =>
          Object.values(views[fx.name]).every((v) => v.errors.length === 0) &&
          Object.values(recs[fx.name]).every((r) => r.errors.length === 0),
      ),
  ],
];
let good = 0;
console.log('');
for (const [what, ok] of checks) {
  let pass = false;
  try {
    pass = ok() === true;
  } catch {}
  if (pass) good++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${what}`);
}
for (const fx of coins)
  for (const build of Object.keys(builds)) for (const s of shots(fx.name, build)) console.log(`wrote ${s.file}`);
console.log(`${good}/${checks.length}`);
process.exit(good === checks.length ? 0 : 1);
