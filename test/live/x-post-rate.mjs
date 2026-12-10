// 0.3.31: how often the coin's X post comes back empty, and whether the race and the retry save it. Live: it reads
// fxtwitter (api.fxtwitter.com), and finds coins that link a post through Dexscreener and Jupiter, so it needs a
// network that reaches those hosts (a test PC or Mac; the cloud session this was written in could not). Nothing is
// written to the extension, the repo or any account; it asks the same public read Pyrite asks (x/fetch.js checkStatus).
//
// Usage: node test/live/x-post-rate.mjs [--n 20] [--gap 4] [--coins <mint>,<mint>…] [--posts <id>,<id>…]
//   --n      how many posts to measure (default 20)
//   --gap    seconds between one post and the next (default 4), and --spacing seconds between one post's three
//            variants (default 1.5), so the tries do not start one fxtwitter burst
//   --coins  coins (mint addresses) whose Jupiter and Dexscreener links are read for a post
//   --posts  post ids to measure directly (x.com/<handle>/status/<id>): skips finding coins
// With neither, it takes the latest Dexscreener profiles and boosts and Jupiter's recent coins, in that order, and keeps
// the coins that link a post (x.com/<handle>/status/<id> or x.com/i/status/<id>).
//
// For each post, three variants, in an order that rotates from post to post (as the 0.3.14 speed study did, so
// fxtwitter's mood reaches each alike):
//   single   one request, as 0.3.30 and before read the post
//   race     two requests at once, the first 200 wins (what the profile and timeline reads do since 0.3.14, and the post since 0.3.31)
//   retry    the race; when it fails like a passing failure, one pause of 1 s and a second race (what 0.3.31 does)
// A read counts when it is HTTP 200 and Pyrite's own parser (src/background/x/parse.js) takes the post from it.
// "Gone" below is a post no variant could read in any of its tries (a deleted post is the same 404): it is left out of
// the rates, because no read could save it. Writes test/out/x-post-rate-<date>.json with every request.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isOkCode, parseFxStatus, parseXUser } from '../../src/background/x/parse.js';

const FX = process.env.FXTWITTER_BASE ?? 'https://api.fxtwitter.com';
const DEX = process.env.DEXSCREENER_BASE ?? 'https://api.dexscreener.com';
const JUP = process.env.JUPITER_BASE ?? 'https://lite-api.jup.ag';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at === -1 ? fallback : args[at + 1];
};
const WANT = Number(arg('n', '20'));
const GAP_S = Number(arg('gap', '4'));
const SPACING_S = Number(arg('spacing', '1.5'));
const COINS = (arg('coins', '') || '').split(',').filter(Boolean);
const POSTS = (arg('posts', '') || '').split(',').filter(Boolean);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// one request: what Pyrite's safe fetch would give it, with the time it took
async function ask(url, timeoutMs) {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal });
    const body = await res.text();
    return { status: res.status, body, ms: Date.now() - start, reason: null };
  } catch (error) {
    return { status: null, body: '', ms: Date.now() - start, reason: controller.signal.aborted ? 'timeout' : 'unreachable' };
  } finally {
    clearTimeout(timer);
  }
}

const parses = (res) => {
  if (res.status !== 200) return false;
  try {
    const json = JSON.parse(res.body);
    const raw = json && typeof json === 'object' && isOkCode(json) ? json.status : undefined;
    return parseFxStatus(raw) !== null && parseXUser(json.author ?? raw?.author) !== null;
  } catch {
    return false;
  }
};
const isTombstone = (res) => {
  try {
    return JSON.parse(res.body)?.status?.type === 'tombstone';
  } catch {
    return false;
  }
};
// the failures Pyrite's checkStatus asks again after (x/fetch.js readStatus)
const retryable = (res) => res.reason === 'timeout' || res.reason === 'unreachable' || (res.status !== null && res.status >= 500) || res.status === 404 || (res.status === 200 && !parses(res) && !isTombstone(res));

const log = [];
async function race(id, label, budgetMs = 4000) {
  const url = `${FX}/2/status/${id}`;
  const tries = await Promise.all([ask(url, budgetMs), ask(url, budgetMs)]);
  tries.forEach((t, i) => log.push({ id, label, request: i + 1, status: t.status, reason: t.reason, ms: t.ms, parsed: parses(t) }));
  const win = tries.find(parses);
  return { ok: win !== undefined, last: win ?? tries[0], tries };
}
const variants = {
  async single(id) {
    const t = await ask(`${FX}/2/status/${id}`, 4000);
    log.push({ id, label: 'single', request: 1, status: t.status, reason: t.reason, ms: t.ms, parsed: parses(t) });
    return { ok: parses(t), ms: t.ms };
  },
  async race(id) {
    const start = Date.now();
    const r = await race(id, 'race');
    return { ok: r.ok, ms: Date.now() - start };
  },
  async retry(id) {
    const start = Date.now();
    let r = await race(id, 'retry');
    const firstOk = r.ok;
    let retried = false;
    if (!r.ok && retryable(r.last)) {
      retried = true;
      await sleep(1000);
      r = await race(id, 'retry (second race)');
    }
    return { ok: r.ok, ms: Date.now() - start, retried, firstOk };
  },
};

// ---- finding posts
const POST_LINK = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/(?:i\/(?:web\/)?|[A-Za-z0-9_]{1,15}\/)status(?:es)?\/(\d{1,20})/i;
const idOf = (url) => (typeof url === 'string' ? POST_LINK.exec(url.trim())?.[1] ?? null : null);

async function json(url) {
  const res = await ask(url, 15000);
  try {
    return res.status === 200 ? JSON.parse(res.body) : null;
  } catch {
    return null;
  }
}
async function postsOf(coin) {
  const found = new Set();
  const jup = await json(`${JUP}/tokens/v2/search?query=${encodeURIComponent(coin)}`);
  for (const token of Array.isArray(jup) ? jup : []) if (token?.id === coin) found.add(idOf(token.twitter));
  const dex = await json(`${DEX}/tokens/v1/solana/${coin}`);
  for (const pair of Array.isArray(dex) ? dex : []) for (const s of pair?.info?.socials ?? []) found.add(idOf(s?.url));
  found.delete(null);
  return [...found];
}
async function discover(want) {
  const coins = new Map();
  const add = (mint, ids) => ids.length > 0 && !coins.has(mint) && coins.set(mint, ids[0]);
  for (const path of ['/token-profiles/latest/v1', '/token-boosts/latest/v1']) {
    const list = await json(`${DEX}${path}`);
    for (const item of Array.isArray(list) ? list : []) {
      if (item?.chainId !== 'solana' || typeof item.tokenAddress !== 'string') continue;
      add(item.tokenAddress, (item.links ?? []).map((l) => idOf(l?.url)).filter(Boolean));
    }
  }
  if (coins.size < want) {
    const recent = await json(`${JUP}/tokens/v2/recent`);
    for (const token of Array.isArray(recent) ? recent : []) if (typeof token?.id === 'string') add(token.id, [idOf(token.twitter)].filter(Boolean));
  }
  return [...coins].slice(0, want).map(([mint, id]) => ({ mint, id }));
}

// ---- run
let targets;
if (POSTS.length > 0) targets = POSTS.slice(0, WANT).map((id) => ({ mint: null, id }));
else if (COINS.length > 0) {
  targets = [];
  for (const mint of COINS) {
    const ids = await postsOf(mint);
    if (ids.length > 0) targets.push({ mint, id: ids[0] });
  }
  targets = targets.slice(0, WANT);
} else targets = await discover(WANT);
if (targets.length === 0) {
  console.error('no coin that links a post was found (no network, or none in the lists); pass --coins or --posts');
  process.exit(2);
}
console.log(`${targets.length} posts to measure, ${GAP_S}s apart`);

const names = Object.keys(variants);
const rows = [];
for (const [i, target] of targets.entries()) {
  const order = names.map((_, k) => names[(k + i) % names.length]);
  const got = {};
  for (const name of order) {
    got[name] = await variants[name](target.id);
    await sleep(SPACING_S * 1000);
  }
  const gone = names.every((name) => !got[name].ok);
  rows.push({ ...target, order, got, gone });
  console.log(`${String(i + 1).padStart(2)} ${target.id} ${names.map((n) => `${n} ${got[n].ok ? 'ok' : '--'} ${got[n].ms}ms`).join('  ')}${gone ? '  (gone: no variant read it)' : ''}`);
  await sleep(GAP_S * 1000);
}

const live = rows.filter((row) => !row.gone);
const pct = (n, of) => (of === 0 ? 'n/a' : `${((n / of) * 100).toFixed(0)}% (${n}/${of})`);
const empty = (name) => live.filter((row) => !row.got[name].ok).length;
const median = (list) => (list.length === 0 ? null : [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]);
const summary = {
  when: new Date().toISOString(),
  posts: rows.length,
  gone: rows.length - live.length,
  readable: live.length,
  emptyRate: Object.fromEntries(names.map((name) => [name, pct(empty(name), live.length)])),
  // the retry variant's own first race missed (a draw of its own) and its second race read the post
  retryTried: live.filter((row) => row.got.retry.retried).length,
  retrySaved: live.filter((row) => row.got.retry.retried && row.got.retry.ok).length,
  medianMs: Object.fromEntries(names.map((name) => [name, median(live.filter((row) => row.got[name].ok).map((row) => row.got[name].ms))])),
  requestStatuses: log.reduce((count, r) => ((count[r.reason ?? r.status] = (count[r.reason ?? r.status] ?? 0) + 1), count), {}),
};
console.log('\nposts empty (of the posts at least one variant could read; "gone" ones left out):');
for (const name of names) console.log(`  ${name.padEnd(7)} ${summary.emptyRate[name]}   median ${summary.medianMs[name] ?? '-'} ms when read`);
console.log(`  the retry variant's first race missed ${summary.retryTried} times; its second race, a second later, read ${summary.retrySaved} of them`);
console.log(`  ${summary.gone} of ${summary.posts} posts were gone (no variant read them); request answers: ${JSON.stringify(summary.requestStatuses)}`);
const out = join(root, 'test', 'out', `x-post-rate-${summary.when.slice(0, 10)}.json`);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify({ summary, rows, requests: log }, null, 1)}\n`);
console.log(`\nevery request kept in ${out.replace(`${root}/`, '')}`);
