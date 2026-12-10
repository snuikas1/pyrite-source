import { base58Encode, isPublicKey } from '../../shared/base58.js';
import { isRecord } from '../../shared/guards.js';
import { unavailableFact } from '../facts/fact.js';
import { coinSideOfPair, dexPairsByAddress } from '../services/dexscreener.js';
import { readCoin } from './coin.js';
import { createsMint, getSignatures, getTransaction, tokenBalances, txTime } from './fee-trail.js';
import { bondingCurveAddress, isOnCurveAddress } from './pda.js';
import {
  QUOTE_MINTS,
  SYSTEM_PROGRAM,
  TOKEN_2022_PROGRAM,
  TOKEN_PROGRAM,
  TOKEN_PROGRAMS,
  USD1_MINT,
  USDC_MINT,
  USDT_MINT,
  WSOL_MINT,
} from './programs.js';
import { isPumpCurveAccount, isPumpPoolAccount, parsePumpPool } from './pump.js';
import { getAccount, getAccounts, rpcCall } from './rpc.js';

function isMintAccount(account) {
  return !!account && TOKEN_PROGRAMS.has(account.owner) && account.parsed?.type === 'mint';
}

async function resolveAccount(ctx, address, deadline, perCallMs, known) {
  let account = known;
  if (account === undefined) {
    const res = await getAccount(ctx, address, 'jsonParsed', deadline, perCallMs);
    if (!res.ok) {
      return {
        kind: 'failed',
        reason: res.reason,
      };
    }
    account = res.value;
  }
  if (!account) {
    return {
      kind: 'nothing',
    };
  }
  if (isMintAccount(account)) {
    return {
      kind: 'mint',
      mint: address,
      account,
      createdAt: null,
    };
  }
  if (account.executable || account.owner === '11111111111111111111111111111111') {
    return {
      kind: 'not_coin',
    };
  }
  if (TOKEN_PROGRAMS.has(account.owner)) {
    const info = account.parsed && isRecord(account.parsed.info) ? account.parsed.info : null;
    const mint = account.parsed?.type === 'account' && typeof info?.mint === 'string' ? info.mint : null;
    return mint && !QUOTE_MINTS.has(mint)
      ? mintResult(ctx, mint, deadline, perCallMs, null)
      : {
          kind: 'not_coin',
        };
  }
  if (isPumpCurveAccount(account)) {
    return mintFromCurve(ctx, address, deadline, perCallMs);
  }
  if (isPumpPoolAccount(account) && account.bytes) {
    const pool = parsePumpPool(address, account.bytes);
    const mint =
      pool &&
      (QUOTE_MINTS.has(pool.baseMint) ? (QUOTE_MINTS.has(pool.quoteMint) ? null : pool.quoteMint) : pool.baseMint);
    if (mint) {
      return mintResult(ctx, mint, deadline, perCallMs, null);
    }
  }
  return account.bytes
    ? mintFromAccountData(ctx, address, account.owner, account.bytes, deadline, perCallMs)
    : {
        kind: 'nothing',
      };
}

async function mintResult(ctx, mint, deadline, perCallMs, createdAt) {
  const res = await getAccount(ctx, mint, 'jsonParsed', deadline, perCallMs);
  return res.ok
    ? res.value && isMintAccount(res.value)
      ? {
          kind: 'mint',
          mint,
          account: res.value,
          createdAt,
        }
      : {
          kind: 'nothing',
        }
    : {
        kind: 'failed',
        reason: res.reason,
      };
}

async function mintFromAccountData(ctx, address, owner, bytes, deadline, perCallMs) {
  const seen = new Set([address, owner]);
  const keys = [];
  for (let i = 0; i + 32 <= bytes.length; i++) {
    const slice = bytes.subarray(i, i + 32);
    let zeros = 0;
    for (const byte of slice) {
      if (byte === 0) {
        zeros++;
      }
    }
    if (zeros >= 4) {
      continue;
    }
    const key = base58Encode(slice);
    if (!seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  }
  if (keys.length === 0) {
    return {
      kind: 'nothing',
    };
  }
  const { found, failed } = await getAccounts(ctx, keys, 'jsonParsed', deadline, perCallMs);
  const mints = [];
  const heldMints = [];
  for (const key of keys) {
    const account = found.get(key);
    if (!account || !TOKEN_PROGRAMS.has(account.owner)) {
      continue;
    }
    const info = account.parsed && isRecord(account.parsed.info) ? account.parsed.info : null;
    if (account.parsed?.type === 'mint' && !QUOTE_MINTS.has(key)) {
      mints.push({
        mint: key,
        account,
        authority: typeof info?.mintAuthority === 'string' ? info.mintAuthority : null,
      });
    } else if (account.parsed?.type === 'account' && typeof info?.mint === 'string' && !QUOTE_MINTS.has(info.mint)) {
      heldMints.push(info.mint);
    }
  }
  const held = new Set(heldMints);
  const pick =
    mints.find((mint) => held.has(mint.mint)) ??
    mints.find((mint) => mint.authority === null) ??
    mints.find((mint) => mint.authority !== null && isOnCurveAddress(mint.authority)) ??
    mints[0];
  if (pick) {
    return {
      kind: 'mint',
      mint: pick.mint,
      account: pick.account,
      createdAt: null,
    };
  }
  const firstHeld = heldMints[0];
  if (firstHeld) {
    return mintResult(ctx, firstHeld, deadline, perCallMs, null);
  }
  if (failed) {
    return {
      kind: 'failed',
      reason: failed,
    };
  }
  const owned = await ownedTokenMint(ctx, address, deadline, perCallMs);
  return owned.kind === 'mint' ? mintResult(ctx, owned.mint, deadline, perCallMs, null) : owned;
}

function largestHolding(holdings) {
  return (
    holdings
      .filter((holding) => !QUOTE_MINTS.has(holding.mint))
      .sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : 0))[0]?.mint ?? null
  );
}

async function ownedTokenMint(ctx, owner, deadline, perCallMs) {
  if (!ctx.heliusKey) {
    return {
      kind: 'nothing',
    };
  }
  const results = await Promise.all(
    [TOKEN_PROGRAM, TOKEN_2022_PROGRAM].map((program) =>
      rpcCall(
        ctx,
        'helius',
        'getTokenAccountsByOwner',
        [
          owner,
          {
            programId: program,
          },
          {
            encoding: 'jsonParsed',
          },
        ],
        deadline,
        {
          perCallMs,
        },
      ),
    ),
  );
  const holdings = [];
  for (const res of results) {
    if (!res.ok) {
      return {
        kind: 'failed',
        reason: res.reason,
      };
    }
    const list = isRecord(res.value) && Array.isArray(res.value.value) ? res.value.value : null;
    if (!list) {
      return {
        kind: 'failed',
        reason: 'bad response',
      };
    }
    for (const item of list) {
      const parsed =
        isRecord(item) && isRecord(item.account) && isRecord(item.account.data) && isRecord(item.account.data.parsed)
          ? item.account.data.parsed
          : null;
      const info = parsed && isRecord(parsed.info) ? parsed.info : null;
      const amount =
        info && isRecord(info.tokenAmount) && typeof info.tokenAmount.amount === 'string'
          ? BigInt(info.tokenAmount.amount)
          : null;
      if (typeof info?.mint === 'string' && amount !== null) {
        holdings.push({
          mint: info.mint,
          amount,
        });
      }
    }
  }
  const mint = largestHolding(holdings);
  return mint
    ? {
        kind: 'mint',
        mint,
      }
    : {
        kind: 'nothing',
      };
}

async function mintFromCurve(ctx, curve, deadline, perCallMs) {
  if (ctx.heliusKey) {
    const owned = await ownedTokenMint(ctx, curve, deadline, perCallMs);
    if (owned.kind === 'mint' && (await bondingCurveAddress(owned.mint)) === curve) {
      return mintResult(ctx, owned.mint, deadline, perCallMs, await firstActivityAt(ctx, curve, deadline, perCallMs));
    }
  }
  const signatures = await getSignatures(ctx, 'publicnode', curve, deadline, {
    limit: 1e3,
    perCallMs,
  });
  if (!signatures.ok) {
    return {
      kind: 'failed',
      reason: signatures.reason,
    };
  }
  const first =
    signatures.value.length > 0 && signatures.value.length < 1e3
      ? signatures.value[signatures.value.length - 1]
      : undefined;
  if (!first) {
    return {
      kind: 'nothing',
    };
  }
  const tx = await getTransaction(ctx, 'publicnode', first.signature, deadline, perCallMs);
  if (!tx.ok) {
    return {
      kind: 'failed',
      reason: tx.reason,
    };
  }
  if (!tx.value) {
    return {
      kind: 'nothing',
    };
  }
  for (const balance of tokenBalances(tx.value, 'post')) {
    if (
      !(balance.owner !== curve || QUOTE_MINTS.has(balance.mint)) &&
      (await bondingCurveAddress(balance.mint)) === curve
    ) {
      return mintResult(
        ctx,
        balance.mint,
        deadline,
        perCallMs,
        createsMint(tx.value, balance.mint) ? txTime(tx.value) : null,
      );
    }
  }
  return {
    kind: 'nothing',
  };
}

async function firstActivityAt(ctx, address, deadline, perCallMs) {
  const res = await getSignatures(ctx, 'helius', address, deadline, {
    limit: 1e3,
    perCallMs,
  });
  if (!res.ok || res.value.length === 0 || res.value.length >= 1e3) {
    return null;
  }
  const time = res.value[res.value.length - 1]?.blockTime;
  return typeof time === 'number' ? time * 1e3 : null;
}

const NOT_PAIR_MINTS = new Set([SYSTEM_PROGRAM, WSOL_MINT, USDC_MINT, USDT_MINT, USD1_MINT]);

const MAX_PAIR_TOKENS = 4;

export function quoteTokens(coin) {
  const out = [];
  const add = (mint, symbol, name, from) => {
    if (mint === coin.mint || NOT_PAIR_MINTS.has(mint) || !isPublicKey(mint)) {
      return;
    }
    const existing = out.find((token) => token.mint === mint);
    if (existing) {
      if (existing.symbol === '') {
        existing.symbol = symbol;
      }
      if (existing.name === '') {
        existing.name = name;
      }
      return;
    }
    if (out.length < MAX_PAIR_TOKENS) {
      out.push({
        mint,
        symbol,
        name,
        from,
      });
    }
  };
  if (coin.curveQuote !== null) {
    add(coin.curveQuote, '', '', 'curve');
  }
  if (coin.launchlab !== null) {
    add(coin.launchlab.mint, coin.launchlab.symbol, coin.launchlab.name, 'launchlab');
  }
  for (const pair of coin.pairs) {
    if (pair.baseMint === coin.mint) {
      add(pair.quoteMint, pair.quoteSymbol, pair.quoteName, 'pair');
    } else if (pair.quoteMint === coin.mint) {
      add(pair.baseMint, pair.baseSymbol, pair.baseName, 'pair');
    }
  }
  return out;
}

const RESOLVE_BUDGET_MS = 9e4;

export const RESOLVE_CALL_MS = 5e3;

const RESOLVE_BACKOFF_MS = [1e3, 2e3, 4e3, 8e3, 12e3];

// onEarly (0.3.10 review): the coin before Jupiter's coin read is in, when resolve moves on without it (chain/coin.js)
export async function resolveCoin(address, ctx, onWaiting, onEarly) {
  const clean = address.trim();
  if (!isPublicKey(clean)) {
    return unavailableFact('coin', 'not a coin', ctx.now());
  }
  const deadline = ctx.now() + RESOLVE_BUDGET_MS;
  let lastFailure = null;
  for (let attempt = 0; ; attempt++) {
    const found = await findMint(ctx, clean, deadline);
    if (found.kind === 'mint') {
      return readCoin(ctx, found, deadline, onEarly);
    }
    if (found.kind === 'not_coin') {
      return unavailableFact('coin', 'not a coin', ctx.now());
    }
    lastFailure = found.kind === 'failed' ? found.reason : null;
    if (attempt === 0) {
      onWaiting?.();
    }
    const left = deadline - ctx.now();
    if (
      left <= 0 ||
      (await ctx.sleep(Math.min(RESOLVE_BACKOFF_MS[Math.min(attempt, RESOLVE_BACKOFF_MS.length - 1)], left)),
      deadline - ctx.now() <= 0)
    ) {
      break;
    }
  }
  return unavailableFact('coin', lastFailure ?? 'not indexed', ctx.now());
}

async function findMint(ctx, address, deadline) {
  const [pairs, account] = await Promise.all([
    dexPairsByAddress(ctx, address, deadline, RESOLVE_CALL_MS),
    getAccount(ctx, address, 'jsonParsed', deadline, RESOLVE_CALL_MS),
  ]);
  if (account.ok && account.value) {
    const info = account.value;
    if (TOKEN_PROGRAMS.has(info.owner) && info.parsed?.type === 'mint') {
      return {
        kind: 'mint',
        mint: address,
        account: info,
        createdAt: null,
        pool: null,
      };
    }
    if (info.executable || info.owner === '11111111111111111111111111111111') {
      return {
        kind: 'not_coin',
      };
    }
  }
  const pair = pairs.ok ? pairs.value.find((candidate) => candidate.pairAddress === address) : undefined;
  const coinSide = pair ? coinSideOfPair(pair) : null;
  if (coinSide) {
    return {
      kind: 'mint',
      mint: coinSide.mint,
      account: null,
      createdAt: null,
      pool: address,
      pair,
    };
  }
  if (!account.ok) {
    return {
      kind: 'failed',
      reason: account.reason,
    };
  }
  if (!account.value) {
    return pairs.ok
      ? {
          kind: 'nothing',
        }
      : {
          kind: 'failed',
          reason: pairs.reason,
        };
  }
  const resolved = await resolveAccount(ctx, address, deadline, RESOLVE_CALL_MS, account.value);
  return resolved.kind === 'mint'
    ? {
        ...resolved,
        pool: TOKEN_PROGRAMS.has(account.value.owner) ? null : address,
      }
    : resolved.kind === 'nothing' && !pairs.ok
      ? {
          kind: 'failed',
          reason: pairs.reason,
        }
      : resolved;
}
