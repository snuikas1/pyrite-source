import { isRecord } from '../../shared/guards.js';
import { rpcFailure } from '../chain/rpc.js';

// 0.3.6 (item 16): one gate for every call to Jupiter's lite API, the coin read's (jupiterToken) and the copycat
// check's (jupiterSearch). Measured from a test PC on 2026-10-18: the API counts calls in x-ratelimit-current up to 5,
// then answers 429 until x-ratelimit-reset (epoch seconds), a window about 10 s from its first call; quick scans one
// after the other spent it and turned the impersonation check "unknown".
//   throttle  at most JUPITER_RATE.calls calls in any JUPITER_RATE.windowMs, across every scan and tab (a call that
//             would wait past its deadline is not made: "Jupiter rate limit")
//   cache     an answer kept JUPITER_CACHE_MS per query, so the popup's read of the coin on the page asks nothing again
//   429       its x-ratelimit-reset (as the server's clock reads it, against its date header) holds every call until
//             then, and the call is made once more when its deadline still leaves room; with no reset header, a second
//             (0.3.3's wait)
// 0.3.10: a scan the user has left (stoppableCtx's isCurrent false) takes no slot: its call is not made, as its fetch
// would not have been. And resolve waits for Jupiter at most JUPITER_RESOLVE_MS (jupiterTokenSoon); the read itself
// waits for its slot as 0.3.9's did, and the scan makes its rows again once it lands.
export const JUPITER_RATE = { calls: 5, windowMs: 10500 };
export const JUPITER_CACHE_MS = 60000;
export const JUPITER_RETRY_MS = 1e3;
const JUPITER_RETRY_LEFT_MS = 1e3;
const JUPITER_MAX_WAIT_MS = 15000;
const JUPITER_RATE_LIMIT = 'Jupiter rate limit';
const SEARCH_URL = 'https://lite-api.jup.ag/tokens/v2/search?query=';

const gate = { sent: [], blockedUntil: 0, cache: new Map() };

// a fresh gate (tests)
export function resetJupiterGate() {
  gate.sent = [];
  gate.blockedUntil = 0;
  gate.cache = new Map();
}

// a call taken now (0), or how long to wait for one (Infinity when it would come too late for the deadline, which
// leaves the call a second). Synchronous, so a call with a free slot goes out in the same turn as before the gate.
function takeCall(ctx, deadline) {
  const now = ctx.now();
  gate.sent = gate.sent.filter((at) => now - at < JUPITER_RATE.windowMs);
  const free = Math.max(gate.blockedUntil, gate.sent.length < JUPITER_RATE.calls ? now : gate.sent[0] + JUPITER_RATE.windowMs);
  if (free <= now) {
    gate.sent.push(now);
    return 0;
  }
  return free > deadline - JUPITER_RETRY_LEFT_MS ? Infinity : free - now;
}

// how long a 429 asks to wait: its x-ratelimit-reset against the server's own date, else null
export function resetWaitMs(headers, now) {
  const get = (name) => (typeof headers?.get === 'function' ? headers.get(name) : null);
  const reset = Number(get('x-ratelimit-reset'));
  if (!Number.isFinite(reset) || reset <= 0) {
    return null;
  }
  const serverNow = Date.parse(get('date') ?? '');
  return Math.min(Math.max(reset * 1000 - (Number.isFinite(serverNow) ? serverNow : now) + 250, 0), JUPITER_MAX_WAIT_MS);
}

// waitBy: the latest a call may wait for its slot until (the deadline); the call itself may still run to the deadline,
// so a late answer is kept in the cache. waiting (0.3.10 review): told when the call is to wait, and until when
async function jupiterFetch(ctx, url, deadline, perCallMs, waitBy, waiting) {
  while (true) {
    // 0.3.10: a scan the user has left asks nothing, so it takes no slot (its fetch would only give 'timeout')
    if (ctx.isCurrent?.() === false) {
      return { res: rpcFailure('timeout'), wait: null };
    }
    const wait = takeCall(ctx, waitBy);
    if (wait === 0) {
      break;
    }
    if (wait === Infinity) {
      return { res: rpcFailure(JUPITER_RATE_LIMIT), wait: null };
    }
    waiting?.(ctx.now() + wait, JUPITER_RATE_LIMIT);
    await ctx.sleep(wait);
  }
  const left = deadline - ctx.now();
  if (left <= 0) {
    return { res: rpcFailure('timeout'), wait: null };
  }
  const raw = await ctx.fetch(url, { timeoutMs: Math.min(left, perCallMs ?? left) });
  if (raw.status === 429) {
    const wait = resetWaitMs(raw.headers, ctx.now());
    gate.blockedUntil = Math.max(gate.blockedUntil, ctx.now() + (wait ?? JUPITER_RETRY_MS));
    return { res: rpcFailure('http 429'), wait: wait ?? JUPITER_RETRY_MS };
  }
  if (!raw.ok) {
    return { res: rpcFailure(raw.reason), wait: null };
  }
  if (raw.status !== 200) {
    return { res: { ok: true, value: { status: raw.status, json: null } }, wait: null };
  }
  if (raw.truncated) {
    return { res: rpcFailure('capped'), wait: null };
  }
  try {
    return { res: { ok: true, value: { status: raw.status, json: JSON.parse(raw.body) } }, wait: null };
  } catch {
    return { res: rpcFailure('bad response'), wait: null };
  }
}

// Jupiter's token search, through the gate: { ok, value: { status, json } } as getJson gives it, or a failure
async function jupiterGet(ctx, query, deadline, perCallMs, waitBy = deadline, waiting = null) {
  const url = `${SEARCH_URL}${encodeURIComponent(query)}`;
  const hit = gate.cache.get(url);
  if (hit !== undefined && ctx.now() - hit.at >= 0 && ctx.now() - hit.at < JUPITER_CACHE_MS) {
    return hit.res;
  }
  let { res, wait } = await jupiterFetch(ctx, url, deadline, perCallMs, waitBy, waiting);
  if (wait !== null) {
    waiting?.(ctx.now() + wait, res.reason);
  }
  if (wait !== null && waitBy - ctx.now() >= wait + JUPITER_RETRY_LEFT_MS) {
    await ctx.sleep(wait);
    ({ res } = await jupiterFetch(ctx, url, deadline, perCallMs, waitBy, waiting));
  }
  if (res.ok && res.value.status === 200) {
    gate.cache.set(url, { at: ctx.now(), res });
  }
  return res;
}

// 0.3.10: how long resolve waits for Jupiter's coin read. Measured on 0.3.9 (its speed profile: 11 scans of 10 real
// coins): every one of the 30 Jupiter calls answered within 1.22 s (the 11 coin reads in 72-332 ms, median about 80
// ms), while a wait for the gate stalled the pill 2.5-13 s under quick browsing. 1.5 s covers every measured answer
// with room to spare.
export const JUPITER_RESOLVE_MS = 1500;

// Jupiter's coin read for resolve (0.3.10 review): `read` is 0.3.9's read, which waits for its slot to the deadline
// (while the scan is current), and `soon` what resolve waits for: the read's answer if it lands within withinMs, else
// what 0.3.10's read gave when it gave up ('timeout' past withinMs; 'Jupiter rate limit' as soon as its slot, or 'http
// 429' as soon as its retry, would come later than withinMs leaves room for). `landed()`: the read's answer once it is
// in ({ res }), else null.
export function jupiterTokenSoon(ctx, mint, deadline, perCallMs, withinMs) {
  const soonBy = Math.min(deadline, ctx.now() + withinMs);
  let give;
  let fail;
  const soon = new Promise((resolve, reject) => {
    give = resolve;
    fail = reject;
  });
  let landed = null;
  const read = jupiterToken(ctx, mint, deadline, perCallMs, deadline, (until, why) => {
    if (until > soonBy - JUPITER_RETRY_LEFT_MS) {
      give(rpcFailure(why));
    }
  });
  read.then(
    (res) => (landed = { res }),
    () => {},
  );
  read.then(give, fail);
  const timer = setTimeout(() => give(rpcFailure('timeout')), withinMs);
  soon.finally(() => clearTimeout(timer)).catch(() => {});
  return { soon, read, landed: () => landed };
}

// 0.3.29: the coin's own links as Jupiter has them (its twitter, website and telegram fields), in the shape the coin's
// link list takes (from 'jupiter'). Only http(s) addresses, none twice, twitter first: a website that is the coin's X
// post is kept as its twitter link. A coin Jupiter gives no link for has []. Rocky Davis (2026-12-02): metadata and
// LaunchLab had no link, and Jupiter had the coin's X post.
function jupiterLinks(token) {
  const links = [];
  for (const type of ['twitter', 'website', 'telegram']) {
    const url = typeof token[type] === 'string' ? token[type].trim() : '';
    if (/^https?:\/\//i.test(url) && !links.some((link) => link.url === url)) {
      links.push({
        url,
        type,
        from: 'jupiter',
      });
    }
  }
  return links;
}

export async function jupiterToken(ctx, mint, deadline, perCallMs, waitBy = deadline, waiting = null) {
  const res = await jupiterGet(ctx, mint, deadline, perCallMs, waitBy, waiting);
  if (!res.ok) {
    return res;
  }
  if (res.value.status !== 200) {
    return {
      ok: false,
      reason: `http ${res.value.status}`,
    };
  }
  if (!Array.isArray(res.value.json)) {
    return {
      ok: false,
      reason: 'bad response',
    };
  }
  const token = res.value.json.find((candidate) => isRecord(candidate) && candidate.id === mint);
  if (!isRecord(token)) {
    return {
      ok: true,
      value: null,
    };
  }
  const text = (value) => (typeof value === 'string' && value ? value : undefined);
  const firstPool = isRecord(token.firstPool) ? token.firstPool : null;
  return {
    ok: true,
    value: {
      id: mint,
      name: text(token.name),
      symbol: text(token.symbol),
      launchpad: text(token.launchpad),
      links: jupiterLinks(token),
      ...(firstPool
        ? {
            firstPool: {
              id: text(firstPool.id),
              createdAt: text(firstPool.createdAt),
            },
          }
        : {}),
      ...organicScore(token),
    },
  };
}

// Jupiter's token search answers at most 20 tokens (0.3.3: every query for a common name, WALDO, Waldo, pepe, dog and
// SOL, came back with exactly 20 on 2026-10-18): a full answer may leave older coins out.
export const JUPITER_SEARCH_MAX = 20;

const isoMs = (value) => {
  const ms = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(ms) && ms > 0 ? ms : null;
};

// Jupiter's token search by name or ticker (0.3.0, the impersonation check): each token found, and whether Jupiter
// marks it verified (`isVerified`, or the `verified` tag). 0.3.3 (the copycat check's first coin): also its launch
// time (`createdAt`, its first pool's), its picture (`icon`) and its first pool's address.
export async function jupiterSearch(ctx, query, deadline, perCallMs) {
  const res = await jupiterGet(ctx, query, deadline, perCallMs);
  if (!res.ok) {
    return res;
  }
  if (res.value.status !== 200) {
    return {
      ok: false,
      reason: `http ${res.value.status}`,
    };
  }
  if (!Array.isArray(res.value.json)) {
    return {
      ok: false,
      reason: 'bad response',
    };
  }
  return {
    ok: true,
    value: res.value.json
      .filter((token) => isRecord(token) && typeof token.id === 'string')
      .map((token) => {
        const pool = isRecord(token.firstPool) ? token.firstPool : null;
        return {
          id: token.id,
          name: typeof token.name === 'string' ? token.name : '',
          symbol: typeof token.symbol === 'string' ? token.symbol : '',
          verified: token.isVerified === true || (Array.isArray(token.tags) && token.tags.includes('verified')),
          createdAt: isoMs(token.createdAt),
          firstPool: pool === null ? null : { id: typeof pool.id === 'string' ? pool.id : null, createdAt: isoMs(pool.createdAt) },
          icon: typeof token.icon === 'string' && token.icon !== '' ? token.icon : null,
        };
      }),
  };
}

function organicScore(token) {
  const score = token.organicScore;
  if (typeof score !== 'number' || !Number.isFinite(score)) {
    return {};
  }
  const window = isRecord(token.stats1h) ? '1h' : isRecord(token.stats24h) ? '24h' : null;
  const stats = window === null ? {} : token[`stats${window}`];
  const stat = (key) => {
    const value = stats[key];
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
  };
  const label =
    typeof token.organicScoreLabel === 'string' && /^[a-z]{1,12}$/i.test(token.organicScoreLabel)
      ? token.organicScoreLabel.toLowerCase()
      : null;
  return {
    organic: {
      score: Math.min(Math.max(score, 0), 100),
      label,
      window,
      traders: Math.round(stat('numTraders')),
      organicBuyers: Math.round(stat('numOrganicBuyers')),
    },
  };
}
