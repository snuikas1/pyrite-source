import { isPublicKey } from '../../shared/base58.js';
import { isRecord } from '../../shared/guards.js';
import { isValidReceipt } from '../../shared/receipts.js';
import { WEEK_MS } from '../../shared/time.js';
import { makeFact, unavailableFact } from '../facts/fact.js';
import { isOnCurveAddress, pumpAmmCreatorVault, pumpCreatorVault } from './pda.js';
import { USDC_MINT, USDT_MINT } from './programs.js';
import { getAccounts, rpcCall } from './rpc.js';

const EXCHANGE_WALLETS = new Map([
  ['5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9', 'Binance'],
  ['H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS', 'Coinbase'],
  ['2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm', 'Coinbase'],
  ['GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE', 'Coinbase'],
  ['AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2', 'Bybit'],
  ['BmFdpraQhkiDQE6SnfG5omcA1VwzqfXrwtNYBwWTymy6', 'KuCoin'],
  ['u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w', 'Gate'],
  ['ASTyfSima4LLAdDgoFGkgqoKowG1LZFDr9fAQrg7iaJZ', 'MEXC'],
  ['A77HErqtfN1hLLpvZ9pCtu66FEtM8BveoaKbbMoZ4RiR', 'Bitget'],
  ['6FEVkH17P9y8Q9aCkDdPcMDjvj7SVxrTETaYEm8f51Jy', 'Crypto.com'],
  ['AobVSwdW9BbpMdJvTqeCN4hPAmh4rHm7vwLnQ5ATSyrS', 'Crypto.com'],
]);

function exchangeName(address) {
  return EXCHANGE_WALLETS.get(address) ?? null;
}

const TOKEN_PROGRAM_NAMES = new Set(['spl-token', 'spl-token-2022']);

export async function getTransaction(ctx, provider, signature, deadline, perCallMs) {
  const res = await rpcCall(
    ctx,
    provider,
    'getTransaction',
    [
      signature,
      {
        encoding: 'jsonParsed',
        maxSupportedTransactionVersion: 1,
      },
    ],
    deadline,
    {
      perCallMs,
    },
  );
  return res.ok
    ? res.value === null
      ? {
          ok: true,
          value: null,
        }
      : isRecord(res.value)
        ? {
            ok: true,
            value: res.value,
          }
        : {
            ok: false,
            reason: 'bad response',
          }
    : res;
}

export async function getSignatures(ctx, provider, address, deadline, opts) {
  const params = {
    limit: opts.limit,
  };
  if (opts.before) {
    params.before = opts.before;
  }
  const res = await rpcCall(ctx, provider, 'getSignaturesForAddress', [address, params], deadline, {
    perCallMs: opts.perCallMs,
  });
  if (!res.ok) {
    return res;
  }
  if (!Array.isArray(res.value)) {
    return {
      ok: false,
      reason: 'bad response',
    };
  }
  const list = [];
  for (const item of res.value) {
    if (!isRecord(item) || typeof item.signature !== 'string') {
      return {
        ok: false,
        reason: 'bad response',
      };
    }
    list.push({
      signature: item.signature,
      blockTime: typeof item.blockTime === 'number' ? item.blockTime : null,
      failed: item.err !== null && item.err !== undefined,
    });
  }
  return {
    ok: true,
    value: list,
  };
}

async function forEachLimited(items, limit, start, each) {
  const started = [];
  let running = 0;
  let max = items.length;
  const pump = () => {
    while (running < limit && started.length < max) {
      running++;
      const promise = start(items[started.length]);
      started.push(promise);
      const done = () => {
        running--;
        pump();
      };
      promise.then(done, done);
    }
  };
  try {
    for (let i = 0; i < items.length; i++) {
      pump();
      each(await started[i], items[i]);
    }
  } finally {
    max = 0;
  }
}

const TX_CONCURRENCY = 5;

async function readTransactions(ctx, provider, signatures, deadline, take, miss) {
  await forEachLimited(
    signatures,
    TX_CONCURRENCY,
    (signature) => getTransaction(ctx, provider, signature.signature, deadline),
    (res, signature) => {
      if (!res.ok) {
        miss(res.reason);
        return;
      }
      if (!res.value) {
        miss(provider === 'publicnode' ? 'history limit' : 'bad response');
        return;
      }
      take(res.value, signature);
    },
  );
}

function isWindowCapped(page) {
  return page.listed.length >= page.limit && page.window.length === page.listed.filter((sig) => !sig.failed).length;
}

function reachedFrom(page) {
  const lastTime = page.listed.at(-1)?.blockTime ?? null;
  return page.listed.length < page.limit || (lastTime !== null && page.from !== null && lastTime * 1e3 < page.from);
}

async function scanSignatures(ctx, provider, address, deadline, opts) {
  const res = await getSignatures(ctx, provider, address, deadline, {
    limit: opts.limit,
  });
  if (!res.ok) {
    opts.miss(res.reason);
    return null;
  }
  const from = opts.from;
  const window = res.value.filter(
    (sig) => !sig.failed && (from === null || sig.blockTime === null || sig.blockTime * 1e3 >= from),
  );
  const page = {
    listed: res.value,
    window,
    from,
    limit: opts.limit,
  };
  if (opts.capped(page)) {
    opts.miss('capped');
  }
  await readTransactions(ctx, provider, opts.pick(window), deadline, opts.take, opts.miss);
  return page;
}

function txMessage(tx) {
  const transaction = tx.transaction;
  return isRecord(transaction) && isRecord(transaction.message) ? transaction.message : null;
}

function txMeta(tx) {
  return isRecord(tx.meta) ? tx.meta : null;
}

function accountKeys(tx) {
  const keys = txMessage(tx)?.accountKeys;
  return Array.isArray(keys)
    ? keys.map((key) =>
        isRecord(key)
          ? {
              pubkey: String(key.pubkey ?? ''),
              signer: key.signer === true,
            }
          : {
              pubkey: String(key),
              signer: false,
            },
      )
    : [];
}

function txFailed(tx) {
  const meta = txMeta(tx);
  return meta !== null && meta.err !== null && meta.err !== undefined;
}

export function txTime(tx) {
  return typeof tx.blockTime === 'number' ? tx.blockTime * 1e3 : null;
}

function instructions(tx) {
  const out = [];
  const add = (ix, top) => {
    if (!isRecord(ix)) {
      return;
    }
    const parsed = isRecord(ix.parsed) ? ix.parsed : null;
    out.push({
      top,
      program: typeof ix.program === 'string' ? ix.program : null,
      programId: typeof ix.programId === 'string' ? ix.programId : null,
      type: parsed && typeof parsed.type === 'string' ? parsed.type : null,
      info: parsed && isRecord(parsed.info) ? parsed.info : {},
    });
  };
  const list = txMessage(tx)?.instructions;
  if (Array.isArray(list)) {
    for (const ix of list) {
      add(ix, true);
    }
  }
  const inner = txMeta(tx)?.innerInstructions;
  if (Array.isArray(inner)) {
    for (const group of inner) {
      if (isRecord(group) && Array.isArray(group.instructions)) {
        for (const ix of group.instructions) {
          add(ix, false);
        }
      }
    }
  }
  return out;
}

export function createsMint(tx, mint) {
  return instructions(tx).some(
    (ix) => (ix.type === 'initializeMint' || ix.type === 'initializeMint2') && ix.info.mint === mint,
  );
}

export function tokenBalances(tx, when) {
  const keys = accountKeys(tx);
  const list = txMeta(tx)?.[when === 'pre' ? 'preTokenBalances' : 'postTokenBalances'];
  if (!Array.isArray(list)) {
    return [];
  }
  const out = [];
  for (const balance of list) {
    if (!isRecord(balance) || typeof balance.accountIndex !== 'number' || typeof balance.mint !== 'string') {
      continue;
    }
    const amount =
      isRecord(balance.uiTokenAmount) && typeof balance.uiTokenAmount.amount === 'string'
        ? BigInt(balance.uiTokenAmount.amount)
        : 0n;
    out.push({
      account: keys[balance.accountIndex]?.pubkey ?? '',
      mint: balance.mint,
      owner: typeof balance.owner === 'string' ? balance.owner : null,
      amount,
    });
  }
  return out;
}

function balanceChange(tx, owner, mint) {
  const total = (when) =>
    tokenBalances(tx, when)
      .filter((balance) => balance.owner === owner && balance.mint === mint)
      .reduce((sum, balance) => sum + balance.amount, 0n);
  return total('post') - total('pre');
}

function tokenMintsOf(tx, owner, skip = new Set()) {
  return new Set(
    [...tokenBalances(tx, 'pre'), ...tokenBalances(tx, 'post')]
      .filter(
        (balance) =>
          balance.owner === owner &&
          balance.mint !== 'So11111111111111111111111111111111111111112' &&
          !skip.has(balance.mint),
      )
      .map((balance) => balance.mint),
  );
}

function tradesTokens(tx, owner, mints = tokenMintsOf(tx, owner)) {
  return [...mints].some((mint) => balanceChange(tx, owner, mint) !== 0n);
}

function toBigInt(value) {
  return (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) ||
    (typeof value === 'string' && /^\d{1,20}$/.test(value))
    ? BigInt(value)
    : 0n;
}

function ixAmount(info) {
  return typeof info.amount === 'string'
    ? info.amount
    : isRecord(info.tokenAmount) && typeof info.tokenAmount.amount === 'string'
      ? info.tokenAmount.amount
      : null;
}

function tokenTransfers(tx) {
  const out = [];
  if (txFailed(tx)) {
    return out;
  }
  const byAccount = new Map();
  for (const balance of [...tokenBalances(tx, 'pre'), ...tokenBalances(tx, 'post')]) {
    byAccount.set(balance.account, balance);
  }
  for (const ix of instructions(tx)) {
    if (!ix.program || !TOKEN_PROGRAM_NAMES.has(ix.program)) {
      continue;
    }
    const info = ix.info;
    const amount = ixAmount(info);
    const authority =
      typeof info.authority === 'string'
        ? info.authority
        : typeof info.multisigAuthority === 'string'
          ? info.multisigAuthority
          : null;
    if (
      (ix.type === 'transfer' || ix.type === 'transferChecked') &&
      typeof info.source === 'string' &&
      typeof info.destination === 'string' &&
      amount !== null
    ) {
      const source = byAccount.get(info.source);
      const destination = byAccount.get(info.destination);
      const mint = typeof info.mint === 'string' ? info.mint : (source?.mint ?? destination?.mint ?? null);
      if (!mint) {
        continue;
      }
      out.push({
        mint,
        from: source?.owner ?? authority ?? info.source,
        to: destination?.owner ?? info.destination,
        amount,
      });
    }
  }
  return out;
}

const TRAIL_BUDGET_MS = 15e3;

const TRAIL_SIGNATURES = 100;

const TRAIL_TRANSACTIONS = 40;

const TRAIL_WALLETS = 3;

const STABLE_MINTS = new Set([USDC_MINT, USDT_MINT]);

const TRAIL_HOPS = 3;

const TRAIL_MC = 50;

const TRAIL_NC = 10;

const TIP_ACCOUNTS = new Set([
  '96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5',
  'HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe',
  'Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY',
  'ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1zt6iGPaS49',
  'DfXygSm4jCyNCybVYYK6DwvWqjKee8pbDmJGcLWNDXjh',
  'ADuUkR4vqLUMWXxW9gh6D6L8pMSawimctcNZ5pGwDcEt',
  'DttWaMuVvTiduZRnguLF7jNxTgiMBZ1hyAumKUiL2KRL',
  '3AVi9Tg9Uo68tJfuvoKvqKNWKkC5wPdSSdeBnizKZ6jT',
  '62qc2CNXwrYqQScmEdiZFFAnJR262PxWEuNQtxfafNgV',
  '7VtfL8fvgNfhz17qKRMjzQEXgbdpnHHHQRh54R9jP2RJ',
  '7hTckgnGnLQR6sdH7YkqFTAA7VwTfYFaZ6EhEsU3saCX',
  '9rPYyANsfQZw3DnDmKE3YCQF5E8oD89UXoHn9JFEhJUz',
  'AVmoTthdrX6tKt4nDjco2D775W2YK3sDhxPcMmzUAmTY',
  'CebN5WGQ4jvEPvsVU4EoHEpgzq1VV7AbicfhtW4xC9iM',
  'FWsW1xNtWscwNmKv6wVsU1iTzRN6wmmk3MjxRP5tT7hz',
  'G5UZAVbAf46s7cKWoyKu8kYTip9DGTpbLZ2qa9Aq69dP',
]);

export async function checkFeeTrail(coin, wallets, creator, ctx) {
  const now = ctx.now();
  if (!ctx.heliusKey) {
    return unavailableFact('fee_trail', 'no key', now);
  }
  const deadline = now + TRAIL_BUDGET_MS;
  const createdAt = coin.lateBirth ? null : coin.createdAt;
  const since = createdAt !== null && createdAt > now - 6048e5 ? 'launch' : '7d';
  const from = since === 'launch' ? createdAt : now - WEEK_MS;
  const picked = [...new Set(wallets.filter(isPublicKey))].slice(0, TRAIL_WALLETS);
  if (picked.length === 0) {
    return unavailableFact('fee_trail', 'empty answer', now);
  }
  const vaults = new Set(
    await Promise.all([creator, ...picked].flatMap((owner) => [pumpCreatorVault(owner), pumpAmmCreatorVault(owner)])),
  );
  const trail = {
    wallets: picked,
    from,
    since,
    scanned: 0,
    whole: wallets.length <= TRAIL_WALLETS,
    moved: [],
    kept: null,
    hopsCut: false,
  };
  let partial = trail.whole ? null : 'capped';
  const miss = (reason) => {
    partial ??= reason;
    trail.whole = false;
  };
  const own = new Set(picked);
  let anyRead = false;
  for (const wallet of picked) {
    if (
      (await scanSignatures(ctx, 'helius', wallet, deadline, {
        limit: TRAIL_SIGNATURES,
        from,
        pick: (window) => window.slice(0, TRAIL_TRANSACTIONS),
        miss,
        capped: (page) => !reachedFrom(page) || page.window.length > TRAIL_TRANSACTIONS,
        take: (tx, signature) => {
          trail.scanned++;
          recordOutflows(coin, wallet, signature.signature, tx, own, vaults, trail);
        },
      })) !== null
    ) {
      anyRead = true;
    }
  }
  if (!anyRead) {
    return unavailableFact('fee_trail', partial ?? 'empty answer', ctx.now());
  }
  const accounts = await getAccounts(ctx, picked, 'jsonParsed', deadline);
  if (!accounts.failed) {
    trail.kept = picked.reduce((sum, wallet) => sum + BigInt(accounts.found.get(wallet)?.lamports ?? 0), 0n).toString();
  }
  await followHops(trail, deadline, ctx);
  const receipts = picked
    .map((wallet) => ({
      template: 'solscan_account',
      address: wallet,
    }))
    .filter(isValidReceipt);
  return makeFact(
    'fee_trail',
    trail,
    ctx.now(),
    partial === null
      ? {
          receipts,
        }
      : {
          partial,
          receipts,
        },
  );
}

function recordOutflows(coin, wallet, signature, tx, own, vaults, trail) {
  if (txFailed(tx)) {
    return;
  }
  const at = txTime(tx);
  if (
    (at !== null && at < trail.from) ||
    createsMint(tx, coin.mint) ||
    tradesTokens(tx, wallet, tokenMintsOf(tx, wallet, STABLE_MINTS))
  ) {
    return;
  }
  const add = (to, asset, amount) => {
    const existing = trail.moved.find((move) => move.signature === signature && move.to === to && move.asset === asset);
    if (existing) {
      existing.amount = (BigInt(existing.amount) + amount).toString();
    } else {
      trail.moved.push({
        to,
        asset,
        amount: amount.toString(),
        signature,
        at,
        exchange: exchangeName(to),
        via: null,
      });
    }
  };
  for (const transfer of tokenTransfers(tx)) {
    const amount = BigInt(transfer.amount);
    if (!(
      transfer.from !== wallet ||
      amount <= 0n ||
      transfer.to === wallet ||
      own.has(transfer.to) ||
      !isPublicKey(transfer.to)
    )) {
      if (STABLE_MINTS.has(transfer.mint)) {
        add(transfer.to, 'usd', amount);
      } else if (transfer.mint === 'So11111111111111111111111111111111111111112') {
        add(transfer.to, 'sol', amount);
      }
    }
  }
  const tokenAccounts = new Set(
    [...tokenBalances(tx, 'pre'), ...tokenBalances(tx, 'post')].map((balance) => balance.account),
  );
  for (const ix of instructions(tx)) {
    if (ix.program !== 'system' || ix.type !== 'transfer') {
      continue;
    }
    const { source, destination } = ix.info;
    const lamports = toBigInt(ix.info.lamports);
    if (!(
      source !== wallet ||
      typeof destination !== 'string' ||
      !isPublicKey(destination) ||
      lamports < 10000n ||
      destination === wallet ||
      own.has(destination) ||
      vaults.has(destination) ||
      TIP_ACCOUNTS.has(destination) ||
      tokenAccounts.has(destination)
    )) {
      add(destination, 'sol', lamports);
    }
  }
}

async function followHops(trail, deadline, ctx) {
  const byTarget = new Map();
  for (const move of trail.moved) {
    if (move.exchange !== null || !isOnCurveAddress(move.to)) {
      continue;
    }
    const total = byTarget.get(move.to) ?? {
      sol: 0n,
      usd: 0n,
      first: null,
    };
    if (move.asset === 'sol') {
      total.sol += BigInt(move.amount);
    } else {
      total.usd += BigInt(move.amount);
    }
    if (move.at !== null && (total.first === null || move.at < total.first)) {
      total.first = move.at;
    }
    byTarget.set(move.to, total);
  }
  const value = (total) => Number(total.sol) / 1e9 + Number(total.usd) / 1e6 / 100;
  const ranked = [...byTarget].sort((a, b) => value(b[1]) - value(a[1]));
  if (ranked.length > TRAIL_HOPS) {
    trail.hopsCut = true;
  }
  for (const [address, total] of ranked.slice(0, TRAIL_HOPS)) {
    const sent = new Map();
    const add = (exchange, asset, amount) => {
      const entry = sent.get(exchange) ?? {
        sol: 0n,
        usd: 0n,
      };
      entry[asset] += amount;
      sent.set(exchange, entry);
    };
    if (
      (await scanSignatures(ctx, 'helius', address, deadline, {
        limit: TRAIL_MC,
        from: total.first,
        miss: () => {
          trail.hopsCut = true;
        },
        pick: (window) => window.slice(-10).reverse(),
        capped: (page) => page.window.length > TRAIL_NC || isWindowCapped(page),
        take: (tx) => {
          if (!txFailed(tx)) {
            for (const ix of instructions(tx)) {
              const exchange =
                ix.program === 'system' &&
                ix.type === 'transfer' &&
                ix.info.source === address &&
                typeof ix.info.destination === 'string'
                  ? exchangeName(ix.info.destination)
                  : null;
              if (exchange !== null) {
                add(exchange, 'sol', toBigInt(ix.info.lamports));
              }
            }
            for (const transfer of tokenTransfers(tx)) {
              const exchange = transfer.from === address ? exchangeName(transfer.to) : null;
              if (
                exchange !== null &&
                (STABLE_MINTS.has(transfer.mint) || transfer.mint === 'So11111111111111111111111111111111111111112')
              ) {
                add(
                  exchange,
                  transfer.mint === 'So11111111111111111111111111111111111111112' ? 'sol' : 'usd',
                  BigInt(transfer.amount),
                );
              }
            }
          }
        },
      })) !== null
    ) {
      for (const asset of ['sol', 'usd']) {
        const amount = total[asset];
        if (amount <= 0n) {
          continue;
        }
        const match = [...sent].find(([, sums]) => sums[asset] * 100n >= amount * BigInt(90));
        if (match) {
          for (const move of trail.moved) {
            if (move.to === address && move.asset === asset && move.exchange === null) {
              move.exchange = match[0];
              move.via = address;
            }
          }
        }
      }
    }
  }
}
