// One replay: runs a background build (the service worker script) inside test/replay/env.mjs on one fixture and
// writes everything it did as JSON. Usage: node drive.mjs <background.js> <fixture.json> <out.json> [--record]
// [--slow-timeline <ms>] [--jupiter-full <ms>]
// --record fetches for real instead and saves every answer into the fixture's `responses` (see record.mjs).
// --slow-timeline (0.3.10): each X timeline page (fxtwitter's /statuses) answers <ms> virtual ms late, so the scan's
// links stage is ready before the timeline is (see env.mjs, slow). A fixture's "slow" list does the same for the URLs
// it names (0.3.14).
// --jupiter-full (0.3.10 review): Jupiter's rate window full for <ms> virtual ms from the scan's first Jupiter request
// (its coin read), as quick browsing leaves it: every Jupiter request in it is answered 429 with an x-ratelimit-reset
// at its end, so the build's Jupiter gate (services/jupiter.js) holds every call until then (see env.mjs, held).
// The page asks for the coin over the 'pyrite' port as the content script does, then for a deep check; then the
// popup re-reads the coin with ↻ (fresh + redeep), which starts the deep check again from the background. A fixture
// with "watch": true then goes on as the watch trial (0.3.0 to 0.3.20) did: the panel's watch button, five minutes, the
// tab's tick, and the panel opened on the coin's alert (both builds get the same messages; 0.2.23 knows none of them,
// and since 0.3.21, which removed the trial, neither does the new build: only the tick still wakes the scoreboard).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { createEnv } from './env.mjs';

const [script, fixtureFile, outFile, ...flags] = process.argv.slice(2);
const recording = flags.includes('--record');
const slowAt = flags.indexOf('--slow-timeline');
const slowTimelineMs = slowAt === -1 ? 0 : Number(flags[slowAt + 1]);
const fullAt = flags.indexOf('--jupiter-full');
const jupiterFullMs = fullAt === -1 ? 0 : Number(flags[fullAt + 1]);
// an X timeline page (checkTimeline in src/background/x/fetch.js)
const TIMELINE_PAGE_RE = /^https:\/\/api\.fxtwitter\.com\/2\/profile\/[^/]+\/statuses(?:\?|$)/;
// a Jupiter call (services/jupiter.js: the coin read and the copycat check's searches)
const JUPITER_RE = /^https:\/\/lite-api\.jup\.ag\//;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const fixture = JSON.parse(readFileSync(fixtureFile, 'utf8'));
const answers = fixture.answers ?? [];
let deeps = 0;
// 0.3.13: a deep press sends the vote's two checks (deep-<uuid>-1 and -2); both get that press's answer, and the
// press counts once, so a fixture's answers go to presses as before. An answer { "checks": [a, b] } gives each check
// its own (a split); a build from before the vote sends one check, which gets a
const VOTE_ID = /^(deep-[0-9a-f-]{36})-(\d+|q)$/;
// --story-answer (0.3.26): every deep check, and a press's quick take (deep-<uuid>-q), is answered in the story
// check's shape (deep-schema.json), its proof page among the addresses the bridge saw
const storyAnswer = flags.includes('--story-answer');
const STORY_ANSWER = { proof: [{ url: 'https://example.com/story', kind: 'press' }], verdict: 'true', why: '', summary: 'Replay: the story happened as the coin says.', news_date: { date: '2025-10-20', why: 'Replay: the outlet dates it.' }, coin_address_url: null };
const pressed = new Map();

// the bridge as pyrite-bridge.mjs answers: ready on 'on'; a deep check streams two lookups and its facts, then the
// answer (or fails when the fixture has none)
function bridgeScript(message) {
  if (message.type === 'on') return [{ type: 'state', state: 'ready', detail: null, model: 'sonnet', effort: 'high' }];
  if (message.type === 'off') return [{ type: 'state', state: 'off', detail: null }];
  if (message.type !== 'deep') return [];
  const press = VOTE_ID.exec(message.id)?.[1] ?? message.id;
  if (!pressed.has(press)) pressed.set(press, deeps++);
  const pick = answers.length === 0 ? null : answers[pressed.get(press) % answers.length];
  const answer = storyAnswer ? STORY_ANSWER : Array.isArray(pick?.checks) ? pick.checks[(Number(VOTE_ID.exec(message.id)?.[2] ?? 1) - 1) % pick.checks.length] : pick;
  if (answer === null) return [{ type: 'failed', id: message.id, reason: 'error', afterMs: 1000 }];
  // a press's quick take answers first, as it does live (one step of lookups at low effort)
  if (storyAnswer && message.id.endsWith('-q')) {
    return [{ type: 'deep_result', id: message.id, structured_output: answer, usage: null, lookups: { allowed: 4, refused: 0 }, seen: ['https://example.com/story'], afterMs: 8000 }];
  }
  return [
    { type: 'deep_progress', id: message.id, kind: 'search', text: 'coin story', afterMs: 2000 },
    { type: 'deep_progress', id: message.id, kind: 'read', text: 'https://example.com/story', afterMs: 4000 },
    ...(answer.facts ?? []).map((item, index) => ({ type: 'deep_item', id: message.id, list: 'facts', index, item, afterMs: 5000 + index })),
    {
      type: 'deep_result',
      id: message.id,
      structured_output: answer,
      usage: { input_tokens: 51234, output_tokens: 2345, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0, cost_usd: 0.12 },
      lookups: { allowed: 8, refused: 1 },
      ...(storyAnswer && { seen: ['https://example.com/story'] }),
      planUsage: { status: 'allowed', fiveHour: { utilization: 0.25, resetsAt: fixture.clock + 3600000 }, sevenDay: null },
      afterMs: 30000,
    },
  ];
}

const env = createEnv({
  clock: fixture.clock,
  responses: fixture.responses,
  bridgeScript,
  // the build's own manifest (0.2.23's for the shipped build)
  manifest: JSON.parse(readFileSync(join(dirname(resolve(script)), 'manifest.json'), 'utf8')),
  record: recording,
  // 0.3.14: a fixture's own late answers, "slow": [{ "url": <regular expression>, "ms": <virtual ms> }] (no recorded
  // fixture has any; test/browser/speed-shots.mjs writes a copy with one)
  slow: [
    ...(slowTimelineMs > 0 ? [{ test: (url) => TIMELINE_PAGE_RE.test(url), ms: slowTimelineMs }] : []),
    ...(fixture.slow ?? []).map((s) => ({ test: (url) => new RegExp(s.url).test(url), ms: s.ms })),
  ],
  held: jupiterFullMs > 0 ? { test: (url) => JUPITER_RE.test(url), ms: jupiterFullMs } : null,
});
for (const [k, v] of Object.entries(fixture.storage?.local ?? {})) env.local.data.set(k, v);
env.install();
const errors = [];
process.on('unhandledRejection', (e) => errors.push(`unhandled: ${e?.message ?? e}`));
const realLog = console.log;
for (const level of ['log', 'warn', 'error', 'info', 'debug']) console[level] = (...a) => env.log(`console.${level}`, { text: a.map((x) => (x instanceof Error ? `${x.name}: ${x.message}` : typeof x === 'string' ? x : JSON.stringify(x))).join(' ') });

vm.runInThisContext(readFileSync(script, 'utf8'), { filename: 'background.js' });
const step = async (name, until) => {
  env.log('step', { name });
  const ok = await env.settle(until);
  if (!ok) errors.push(`${name}: did not settle`);
};
await step('startup');

const page = env.connectPage('pyrite');
page.send({ type: 'coin', address: fixture.mint, scanId: 'page-scan-1' });
await step('page scan');
page.send({ type: 'deep', scanId: 'page-scan-1' });
await step('page deep');

const popup = env.connectPage('pyrite-popup');
popup.send({ type: 'coin', address: fixture.mint, scanId: 'popup-scan-1', fresh: true, redeep: true });
await step('popup re-read with redeep');

if (fixture.watch) {
  page.send({ type: 'watch', mint: fixture.mint, on: true });
  await step('watch on');
  env.advance(5 * 60 * 1000);
  page.send({ type: 'tick' });
  await step('watch tick');
  page.send({ type: 'watch_seen', mint: fixture.mint });
  await step('watch seen');
}

const out = {
  build: script,
  fixture: fixtureFile.replace(root + '/', ''),
  errors,
  trace: env.trace,
  storage: { local: Object.fromEntries(env.local.data), session: Object.fromEntries(env.session.data) },
};
writeFileSync(outFile, JSON.stringify(out, null, 1));
// recordedWith is the build's path from the repo root, with forward slashes on every system
if (recording) writeFileSync(fixtureFile, JSON.stringify({ ...fixture, recordedWith: relative(root, resolve(script)).split(sep).join('/'), responses: env.recorded }, null, 1) + '\n');
realLog(`${env.trace.length} events, ${errors.length} errors`);
process.exit(0);
