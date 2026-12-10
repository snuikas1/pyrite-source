// 0.3.13: before and after pictures of a split vote, the pill and the page's panel, for review, with a check of
// each. node test/browser/vote-shots.mjs (builds dist/extension first; PYRITE_CHROMIUM names the browser). Each view is
// a build's own code fed its own background's replay of pablo (test/fixtures/replay/live0313-pablo-3aay.json, the coin
// whose deep check said "Story is false" at 6:29 PM and "Story checks out" at 6:32 PM on 2026-10-21) on a copy whose
// every deep press gets two answers made for the picture: check 1 says the story is false, check 2 that it checks
// out (test/replay/drive.mjs gives each of the vote's checks its own; a build from before the vote gets the first).
// "before" is the 0.3.12 release (test/replay/compare.mjs takes it from the tag v0.3.12), "after" the new build, once
// as it opens and once with check 1's facts open. Writes test/browser/shots/0.3.13/vote-page-split.<before|after|
// after-open>.png.
// The check: after, the pill says Split in amber with no coin score, the panel's answer is Split in amber with the
// split lead, two answers follow (Check 1: Story is false, red; Check 2: Story checks out, green), each with its facts
// toggle closed, no facts list of its own, and "2 checks disagree" in the foot; open, check 1's toggle says so and its
// facts show, check 2's stay closed. Before (0.3.12): the pill and the panel say Story is false, with no vote. Prints
// N/N.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { buildExtension } from '../../scripts/build.mjs';
import { SPLIT_LEAD, VERDICT_VIEW } from '../../src/shared/panel/deep-view-model.js';
import { releaseBuild } from '../replay/compare.mjs';
import { serve } from './lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outDir = join(root, 'test', 'browser', 'shots', '0.3.13');
const DETERMINISTIC = ['--run-all-compositor-stages-before-draw', '--disable-partial-raster', '--disable-threaded-animation', '--disable-threaded-scrolling', '--disable-checker-imaging', '--disable-gpu'];

// the two answers, made for the picture from the story as the brief tells it (Mexico's Senate passed the "Ley
// Antimemes" on 2026-09-30, 68-34: 1 to 5 years for deceptive commercial use of institutional graphic identity; it
// still goes to the deputies and names no memes); their sources are stand-ins
const source = (n) => [{ title: `Test shot source ${n}`, url: `https://example.com/ley-antimemes-${n}` }];
const base = { claims: [], tech: { score: null, why: 'The coin claims no product or technology.', sources: [] }, story_link: { status: 'not_tied', why: 'Nobody in the story is shown to back the coin.' }, red_flags: ['The poster\'s account is a month old with 9 followers'], charity: { status: 'none', why: '' } };
const FALSE = {
  ...base,
  facts: [
    { fact: 'Mexico can jail you up to 5 years for a meme', source_in_evidence: 'x_post', about: 'story', pitch: true, opinion: 'likely_false', why: 'The bill punishes deceptive commercial use of institutional graphic identity; it names no memes.', sources: source(1) },
    { fact: "Mexico's Senate passed the bill on Sep 30", source_in_evidence: 'x_post', about: 'story', opinion: 'likely_true', why: 'The Senate passed it 68-34; it still goes to the deputies.', sources: source(2) },
  ],
  summary: 'The story does not hold up: the bill names no memes and is not law yet.',
};
const TRUE = {
  ...base,
  facts: [
    { fact: "Mexico's Senate passed a bill with up to 5 years in prison that critics call the meme ban", source_in_evidence: 'x_post', about: 'story', pitch: true, opinion: 'likely_true', why: 'The Senate passed the "Ley Antimemes" 68-34 on Sep 30, with 1 to 5 years for misuse of institutional images.', sources: source(3) },
    { fact: 'The bill passed the Senate on Sep 30', source_in_evidence: 'x_post', about: 'story', opinion: 'likely_true', why: 'Press reports the 68-34 vote.', sources: source(4) },
  ],
  summary: 'The story holds up: the Senate passed the bill the post is about.',
};

function fixtureCopy() {
  const fx = JSON.parse(readFileSync(join(root, 'test', 'fixtures', 'replay', 'live0313-pablo-3aay.json'), 'utf8'));
  const file = join(root, 'test', 'out', 'replay', 'live0313-pablo-3aay.vote-shots.json');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ ...fx, answers: [{ checks: [FALSE, TRUE] }] }));
  return { file, mint: fx.mint, clock: fx.clock };
}

// a background's run of the copy: its page-port messages
function replay(dir, fx, build) {
  const out = join(root, 'test', 'out', 'replay', `live0313-pablo-3aay.${build}.for-vote-shots.json`);
  const r = spawnSync(process.execPath, [join(root, 'test/replay/drive.mjs'), join(dir, 'background.js'), fx.file, out], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`replay ${build}: ${r.stderr}`);
  const run = JSON.parse(readFileSync(out, 'utf8'));
  return { mint: fx.mint, clock: fx.clock, messages: run.trace.filter((e) => e.kind === 'port.out' && e.port === 0).map((e) => e.message) };
}

// what the check reads in the page's shadow root: the pill's word, the panel's answer and lead, the vote's answers and
// the foot
const READ = (scope) => {
  const coin = scope.querySelector('.pill .coin');
  const answer = scope.querySelector('.deep-answer');
  return {
    pill: coin ? { text: coin.textContent, tone: coin.dataset.tone, hidden: coin.hidden, title: coin.title } : null,
    answer: answer ? { text: answer.textContent, tone: answer.dataset.tone } : null,
    lead: scope.querySelector('.deep-summary')?.textContent ?? null,
    votes: [...scope.querySelectorAll('.deep-vote')].map((v) => ({
      answer: v.querySelector('.deep-vote-answer')?.textContent ?? null,
      tone: v.dataset.tone,
      lead: v.querySelector('.deep-vote-lead')?.textContent ?? null,
      expanded: v.querySelector('.deep-vote-toggle')?.getAttribute('aria-expanded') ?? null,
      toggle: v.querySelector('.deep-vote-toggle')?.textContent ?? null,
      facts: [...v.querySelectorAll('.deep-vote-more .deep-text')].map((x) => x.textContent),
    })),
    ownFacts: scope.querySelectorAll('.deep-box > .deep-list:not(.deep-tech) .deep-item').length,
    foot: scope.querySelector('.deep-foot-model')?.textContent ?? null,
  };
};

async function pageView(browser, dir, rec, open) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install({ time: new Date(rec.clock + 60000) });
  const storage = { local: {}, session: {} };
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
    await page.mouse.move(900, 900);
    await page.clock.runFor(300);
  }
  if (open) {
    await page.evaluate(() => globalThis.__pyrite.roots[0].querySelector('.deep-vote-toggle')?.click());
    await page.mouse.move(900, 900);
    await page.clock.runFor(300);
  }
  const read = await page.evaluate(`(${READ})(globalThis.__pyrite.roots[0])`);
  const png = await page.screenshot({ animations: 'disabled', caret: 'hide', clip: { x: 0, y: 40, width: 440, height: 960 } });
  await page.close();
  return { png, read, errors };
}

await buildExtension();
mkdirSync(outDir, { recursive: true });
const builds = { before: releaseBuild('0.3.12'), after: join(root, 'dist', 'extension') };
const browser = await chromium.launch({ args: DETERMINISTIC, ...(process.env.PYRITE_CHROMIUM ? { executablePath: process.env.PYRITE_CHROMIUM } : {}) });
console.log(`Chromium ${browser.version()}`);
const fx = fixtureCopy();
const recs = Object.fromEntries(Object.entries(builds).map(([build, dir]) => [build, replay(dir, fx, build)]));
const shots = {
  before: await pageView(browser, builds.before, recs.before, false),
  after: await pageView(browser, builds.after, recs.after, false),
  'after-open': await pageView(browser, builds.after, recs.after, true),
};
await browser.close();
for (const [name, shot] of Object.entries(shots)) writeFileSync(join(outDir, `vote-page-split.${name}.png`), shot.png);

const FALSE_TEXT = VERDICT_VIEW.does_not_hold_up.text;
const TRUE_TEXT = VERDICT_VIEW.holds_up.text;
const closedVotes = (votes) =>
  votes.length === 2 &&
  votes[0].answer === `Check 1: ${FALSE_TEXT}` &&
  votes[0].tone === 'red' &&
  votes[1].answer === `Check 2: ${TRUE_TEXT}` &&
  votes[1].tone === 'green' &&
  votes.every((v) => v.lead !== null);
const checks = [
  ['before: the pill and the panel say Story is false, no vote', (r) => r.pill?.text === FALSE_TEXT && r.pill.tone === 'red' && r.answer?.text === FALSE_TEXT && r.answer.tone === 'red' && r.votes.length === 0, 'before'],
  ['after: the pill says Split in amber, no coin score', (r) => r.pill?.text === 'Split' && r.pill.tone === 'amber' && !r.pill.hidden && r.pill.title.includes('Split, the two checks disagree') && !/coin \d/.test(r.pill.title), 'after'],
  ['after: the panel says Split in amber, with the split lead', (r) => r.answer?.text === 'Split' && r.answer.tone === 'amber' && r.lead === SPLIT_LEAD, 'after'],
  ['after: both answers, each its verdict, tone, summary and toggle closed; no facts list of the panel\'s own', (r) => closedVotes(r.votes) && r.votes.every((v) => v.expanded === 'false' && v.toggle === 'show its facts' && v.facts.length === 0) && r.ownFacts === 0, 'after'],
  ['after: "2 checks disagree" in the foot', (r) => r.foot?.includes('2 checks disagree') === true, 'after'],
  ["open: check 1's facts show, check 2's stay closed", (r) => closedVotes(r.votes) && r.votes[0].expanded === 'true' && r.votes[0].toggle === 'hide its facts' && r.votes[0].facts.includes(FALSE.facts[0].fact) && r.votes[1].expanded === 'false' && r.votes[1].facts.length === 0, 'after-open'],
  ['no page errors', () => Object.values(shots).every((s) => s.errors.length === 0), 'after'],
];
let good = 0;
for (const [what, ok, shot] of checks) {
  const pass = ok(shots[shot].read);
  if (pass) good++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${what}${pass ? '' : `: ${JSON.stringify(shots[shot].read)}${shots[shot].errors.length ? `; errors: ${shots[shot].errors.join('; ')}` : ''}`}`);
}
for (const name of Object.keys(shots)) console.log(`wrote ${join(outDir, `vote-page-split.${name}.png`)}`);
console.log(`${good}/${checks.length}`);
process.exit(good === checks.length ? 0 : 1);
