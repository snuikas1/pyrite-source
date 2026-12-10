// The verdict scoreboard (0.3.0, Idea Menu UX 3): a private log of Pyrite's own calls, never advice. Each deep
// verdict is logged locally with the coin's price at the verdict, 1 hour and 24 hours later; Copy report shows how
// each verdict turned out. the conditions: no plan use (no Claude call), no effect on Pyrite's speed: price
// lookups run only while no scan and no deep check runs, a few per tick, and the log is one bounded local write (the
// last SCOREBOARD_MAX entries).
//
// Prices: Dexscreener's token endpoint, live, when the mark is due and Pyrite is idle within the mark's tolerance;
// past that (Edge was closed, or Pyrite stayed busy), GeckoTerminal's keyless pool OHLCV gives the price at the mark;
// if that fails too the mark is "missed".
//
// 0.3.7: the vamp-risk line is gone, and with it the log's vamp levels: the entries a vamp
// line made alone (Claude off, no verdict) are dropped when the log is read, and the 24-hour lows only the levels
// needed are no longer asked for.
import { isRecord } from '../shared/guards.js';
import { DAY_MS, HOUR_MS } from '../shared/time.js';

const MINUTE_MS = 60 * 1000;
import { getJson } from './web/json.js';

export const SCOREBOARD_KEY = 'scoreboard';

export const SCOREBOARD_MAX = 500;

export const MARKS = [
  { key: 'p0', after: 0, tolerance: 10 * MINUTE_MS },
  { key: 'p1h', after: HOUR_MS, tolerance: 15 * MINUTE_MS },
  { key: 'p24h', after: DAY_MS, tolerance: HOUR_MS },
];

// price lookups per tick, and each one's time
const LOOKUPS_PER_TICK = 6;
const PRICE_MS = 5e3;

export const DEX_PRICE_URL = (mint) => `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(mint)}`;
export const GECKO_OHLCV_URL = (pool, timeframe, aggregate, before, limit) =>
  `https://api.geckoterminal.com/api/v2/networks/solana/pools/${encodeURIComponent(pool)}/ohlcv/${timeframe}?aggregate=${aggregate}&before_timestamp=${Math.floor(before / 1000)}&limit=${limit}&currency=usd`;

export function parseScoreboard(raw) {
  return Array.isArray(raw) ? raw.filter((e) => isRecord(e) && typeof e.mint === 'string' && typeof e.at === 'number' && typeof e.verdict === 'string') : [];
}

let queue = Promise.resolve();

// every change to the log goes through one queue, so two writers never lose each other's entry
function change(store, edit) {
  queue = queue
    .then(async () => {
      const log = parseScoreboard((await store.get(SCOREBOARD_KEY))[SCOREBOARD_KEY]);
      const next = await edit(log);
      if (next !== null) {
        await store.set({ [SCOREBOARD_KEY]: next.slice(-SCOREBOARD_MAX) });
      }
    })
    .catch(() => {});
  return queue;
}

// a deep verdict: a new entry (0.3.8: with its wave tag). 0.3.13: with the story verdict of each of the vote's checks
// that answered, so a split (verdict 'split') keeps both
export function logVerdict(store, { mint, ticker, story, coin, at, verdicts, wave }) {
  return change(store, (log) => [...log, { mint, ticker: ticker ?? null, at, verdict: story, coin: coin ?? null, ...(verdicts !== undefined && { verdicts }), ...(wave !== undefined && { wave }), pool: null, p0: null, p1h: null, p24h: null }]);
}

const num = (x) => {
  const n = typeof x === 'string' ? Number(x) : x;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
};

// the coin's price now and its most liquid pool, from Dexscreener
export async function livePrice(ctx, mint) {
  const res = await getJson(ctx, DEX_PRICE_URL(mint), ctx.now() + PRICE_MS);
  if (!res.ok || res.value.status !== 200 || !isRecord(res.value.json) || !Array.isArray(res.value.json.pairs)) {
    return null;
  }
  const pairs = res.value.json.pairs.filter((p) => isRecord(p) && p.chainId === 'solana' && isRecord(p.baseToken) && p.baseToken.address === mint && num(p.priceUsd) !== null);
  const top = pairs.sort((a, b) => (num(b.liquidity?.usd) ?? 0) - (num(a.liquidity?.usd) ?? 0))[0];
  return top === undefined ? null : { usd: num(top.priceUsd), pool: typeof top.pairAddress === 'string' ? top.pairAddress : null };
}

// the pool's candles before `before` from GeckoTerminal: [[seconds, open, high, low, close, volume], …]
async function candles(ctx, pool, timeframe, aggregate, before, limit) {
  const res = await getJson(ctx, GECKO_OHLCV_URL(pool, timeframe, aggregate, before, limit), ctx.now() + PRICE_MS);
  const list = res.ok && res.value.status === 200 ? res.value.json?.data?.attributes?.ohlcv_list : null;
  return Array.isArray(list) ? list.filter((c) => Array.isArray(c) && c.length >= 5 && c.slice(0, 5).every((v) => Number.isFinite(Number(v)))).map((c) => c.map(Number)) : null;
}

// the price at a past moment: the close of the 15-minute candle that holds it
export async function pastPrice(ctx, pool, at) {
  const list = await candles(ctx, pool, 'minute', 15, at + 15 * MINUTE_MS, 1);
  const c = list?.[0];
  return c !== undefined && c[0] * 1000 <= at + 15 * MINUTE_MS && at - c[0] * 1000 <= HOUR_MS && num(c[4]) !== null ? num(c[4]) : null;
}

// One tick: the marks that are due, a few at a time, each only while `idle()` holds (no scan, no deep check).
export async function priceTick(ctx, store, idle) {
  if (!idle()) {
    return 0;
  }
  const log = parseScoreboard((await store.get(SCOREBOARD_KEY).catch(() => ({})))[SCOREBOARD_KEY]);
  const now = ctx.now();
  const due = [];
  for (const e of log) {
    for (const mark of MARKS) {
      if (e[mark.key] === null && now >= e.at + mark.after) {
        due.push({ mint: e.mint, at: e.at, mark });
      }
    }
  }
  const results = [];
  let lookups = 0;
  for (const job of due) {
    if (lookups >= LOOKUPS_PER_TICK || !idle()) {
      break;
    }
    const markAt = job.at + job.mark.after;
    const entry = log.find((e) => e.mint === job.mint && e.at === job.at);
    let value = null;
    let pool = entry.pool;
    if (now - markAt <= job.mark.tolerance) {
      lookups++;
      const live = await livePrice(ctx, job.mint);
      if (live !== null) {
        value = { usd: live.usd, at: now, source: 'dexscreener' };
        pool ??= live.pool;
      }
    }
    if (value === null && now - markAt > job.mark.tolerance) {
      if (pool === null) {
        lookups++;
        pool = (await livePrice(ctx, job.mint))?.pool ?? null;
      }
      if (pool !== null && idle()) {
        lookups++;
        const usd = await pastPrice(ctx, pool, markAt);
        value = usd === null ? { missed: true } : { usd, at: markAt, source: 'geckoterminal' };
      } else if (pool === null) {
        value = { missed: true };
      }
    }
    if (value !== null) {
      results.push({ mint: job.mint, at: job.at, key: job.mark.key, value, pool });
    }
  }
  if (results.length > 0) {
    await change(store, (fresh) => {
      for (const r of results) {
        const e = fresh.find((x) => x.mint === r.mint && x.at === r.at);
        if (e === undefined) continue;
        e[r.key] ??= r.value;
        e.pool ??= r.pool;
      }
      return fresh;
    });
  }
  return results.length;
}
