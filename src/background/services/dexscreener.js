import { isRecord } from '../../shared/guards.js';
import { QUOTE_MINTS } from '../chain/programs.js';
import { getJson } from '../web/json.js';

const DEXSCREENER_API = 'https://api.dexscreener.com';

export function parseDexPair(raw) {
  if (!isRecord(raw) || raw.chainId !== 'solana' || typeof raw.pairAddress !== 'string') {
    return null;
  }
  const base = isRecord(raw.baseToken) ? raw.baseToken : {};
  const quote = isRecord(raw.quoteToken) ? raw.quoteToken : {};
  if (typeof base.address !== 'string' || typeof quote.address !== 'string') {
    return null;
  }
  const liquidity = isRecord(raw.liquidity) ? Number(raw.liquidity.usd) : 0;
  return {
    pairAddress: raw.pairAddress,
    baseMint: base.address,
    quoteMint: quote.address,
    baseName: String(base.name ?? ''),
    baseSymbol: String(base.symbol ?? ''),
    quoteName: String(quote.name ?? ''),
    quoteSymbol: String(quote.symbol ?? ''),
    createdAt: typeof raw.pairCreatedAt === 'number' ? raw.pairCreatedAt : null,
    liquidityUsd: Number.isFinite(liquidity) ? liquidity : 0,
    links: dexLinks(raw.info),
  };
}

function dexLinks(info) {
  const links = [];
  if (!isRecord(info)) {
    return links;
  }
  const add = (type, url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url) && !links.some((link) => link.url === url)) {
      links.push({
        url,
        type,
        from: 'dexscreener',
      });
    }
  };
  for (const site of Array.isArray(info.websites) ? info.websites : []) {
    if (isRecord(site)) {
      add('website', site.url);
    }
  }
  for (const social of Array.isArray(info.socials) ? info.socials : []) {
    if (!isRecord(social)) {
      continue;
    }
    const type = String(social.type ?? social.platform ?? '').toLowerCase();
    add(
      type === 'twitter' || type === 'x'
        ? 'twitter'
        : type === 'telegram'
          ? 'telegram'
          : type === 'discord'
            ? 'discord'
            : 'other',
      social.url,
    );
  }
  return links;
}

export function coinSideOfPair(pair) {
  return QUOTE_MINTS.has(pair.baseMint)
    ? QUOTE_MINTS.has(pair.quoteMint)
      ? null
      : {
          mint: pair.quoteMint,
          name: pair.quoteName,
          symbol: pair.quoteSymbol,
        }
    : {
        mint: pair.baseMint,
        name: pair.baseName,
        symbol: pair.baseSymbol,
      };
}

export async function dexPairsByAddress(ctx, address, deadline, perCallMs) {
  const res = await getJson(ctx, `${DEXSCREENER_API}/latest/dex/pairs/solana/${address}`, deadline, {
    perCallMs,
  });
  if (!res.ok) {
    return res;
  }
  const json = res.value.json;
  return res.value.status === 200
    ? !isRecord(json) || (json.pairs !== null && json.pairs !== undefined && !Array.isArray(json.pairs))
      ? {
          ok: false,
          reason: 'bad response',
        }
      : {
          ok: true,
          value: (Array.isArray(json.pairs) ? json.pairs : []).map(parseDexPair).filter((pair) => pair !== null),
        }
    : {
        ok: false,
        reason: `http ${res.value.status}`,
      };
}

export async function dexTokens(ctx, mint, deadline, perCallMs) {
  const res = await getJson(ctx, `${DEXSCREENER_API}/tokens/v1/solana/${mint}`, deadline, {
    perCallMs,
  });
  return res.ok
    ? res.value.status === 200
      ? Array.isArray(res.value.json)
        ? {
            ok: true,
            value: res.value.json
              .map(parseDexPair)
              .filter((pair) => pair !== null && (pair.baseMint === mint || pair.quoteMint === mint)),
          }
        : {
            ok: false,
            reason: 'bad response',
          }
      : {
          ok: false,
          reason: `http ${res.value.status}`,
        }
    : res;
}

export async function dexTokenPairs(ctx, mint, deadline, perCallMs) {
  const res = await getJson(ctx, `${DEXSCREENER_API}/token-pairs/v1/solana/${mint}`, deadline, {
    perCallMs,
  });
  return res.ok
    ? res.value.status === 200
      ? Array.isArray(res.value.json)
        ? {
            ok: true,
            value: res.value.json
              .map(parseDexPair)
              .filter((pair) => pair !== null && (pair.baseMint === mint || pair.quoteMint === mint)),
          }
        : {
            ok: false,
            reason: 'bad response',
          }
      : {
          ok: false,
          reason: `http ${res.value.status}`,
        }
    : res;
}

// Dexscreener's search (0.3.0, the copycat check): the pairs whose token name, ticker or address matches `query`,
// with each pair's token image. Dexscreener answers at most 30 pairs.
export const DEX_SEARCH_MAX = 30;

export async function dexSearch(ctx, query, deadline, perCallMs) {
  const res = await getJson(ctx, `${DEXSCREENER_API}/latest/dex/search?q=${encodeURIComponent(query)}`, deadline, {
    perCallMs,
  });
  if (!res.ok) {
    return res;
  }
  const json = res.value.json;
  if (res.value.status !== 200) {
    return {
      ok: false,
      reason: `http ${res.value.status}`,
    };
  }
  if (!isRecord(json) || (json.pairs !== null && json.pairs !== undefined && !Array.isArray(json.pairs))) {
    return {
      ok: false,
      reason: 'bad response',
    };
  }
  return {
    ok: true,
    value: (Array.isArray(json.pairs) ? json.pairs : [])
      .map((raw) => {
        const pair = parseDexPair(raw);
        const image = isRecord(raw?.info) && typeof raw.info.imageUrl === 'string' ? raw.info.imageUrl : null;
        return pair === null
          ? null
          : {
              ...pair,
              imageUrl: image,
            };
      })
      .filter((pair) => pair !== null),
  };
}

export async function dexCommunityTakeover(ctx, mint, deadline, perCallMs) {
  const res = await getJson(ctx, `${DEXSCREENER_API}/orders/v1/solana/${mint}`, deadline, {
    perCallMs,
  });
  if (!res.ok) {
    return res;
  }
  if (res.value.status !== 200) {
    return {
      ok: false,
      reason: `http ${res.value.status}`,
    };
  }
  const json = res.value.json;
  const orders = Array.isArray(json) ? json : isRecord(json) && Array.isArray(json.orders) ? json.orders : null;
  return orders
    ? {
        ok: true,
        value: orders.some(
          (order) => isRecord(order) && order.type === 'communityTakeover' && order.status === 'approved',
        ),
      }
    : {
        ok: false,
        reason: 'bad response',
      };
}
