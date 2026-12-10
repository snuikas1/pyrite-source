// The launchpad check's chain read (0.3.30), read only: no transaction is ever built, signed or sent. For the programs a
// launchpad uses (the ones Pyrite knows it by, the one holding the coin's pool, and the ones its site's code names):
//   - who can change each program: its loader, and for an upgradeable one its upgrade key and what holds that key (one
//     wallet, a multisig, a DAO, another program) or that the key is gone and it can no longer change
//   - whether its source is verified: OtterSec's record (verify.osec.io) of a public repo whose build matches the
//     program on chain
//   - where SOL really goes in its recent trades: who gains, beside the pool, and what share of each trade
// and the plain wallets the site's code names (the fee wallets a site may pay). The public RPC (publicnode) unless the
// user saved a Helius key, as every chain read in Pyrite.
import { isPublicKey } from '../../shared/base58.js';
import { isRecord } from '../../shared/guards.js';
import { pubkeyAt, readU32, readU64 } from '../chain/bytes.js';
import { getSignatures, getTransaction, tokenBalances } from '../chain/fee-trail.js';
import { isOnCurveAddress } from '../chain/pda.js';
import { SYSTEM_PROGRAM, WSOL_MINT } from '../chain/programs.js';
import { parseAccount, rpcCall } from '../chain/rpc.js';
import { getJson } from '../web/json.js';
import {
  COMMON_PROGRAMS,
  IMMUTABLE_LOADERS,
  JITO_TIPS,
  KEY_HOLDERS,
  LOADER_V4,
  NATIVE_LOADER,
  UPGRADEABLE_LOADER,
  programName,
} from './known.js';

export const CHAIN_LIMITS = {
  // the code's addresses classified: publicnode answers 10 accounts a call, Helius 100
  addresses: 80,
  heliusAddresses: 150,
  programs: 6,
  wallets: 5,
  signatures: 25,
  trades: 12,
  atOnce: 4,
};

const CALL_MS = 5e3;

// OtterSec's verified-builds record: { is_verified, repo_url, on_chain_hash, executable_hash, ... }
export const OTTERSEC_STATUS_URL = 'https://verify.osec.io/status/';

// Accounts read with only `length` bytes of their data (0 for none: owner, lamports and executable are enough), as
// many to a call as the RPC takes (publicnode 10, Helius 100) and four calls at once, as chain/rpc.js getAccounts
// reads them: { found: Map address → account | null, failed }
export async function sliceAccounts(ctx, addresses, length, deadline) {
  const unique = [...new Set(addresses)].filter(isPublicKey);
  const found = new Map();
  let failed = null;
  const batches = [];
  const size = ctx.heliusKey ? 100 : 10;
  for (let i = 0; i < unique.length; i += size) {
    batches.push(unique.slice(i, i + size));
  }
  const readBatch = async (batch) => {
    const res = await rpcCall(
      ctx,
      ctx.heliusKey ? 'helius' : 'publicnode',
      'getMultipleAccounts',
      [batch, { encoding: 'base64', dataSlice: { offset: 0, length } }],
      deadline,
      { perCallMs: CALL_MS },
    );
    const values = res.ok && isRecord(res.value) && Array.isArray(res.value.value) && res.value.value.length === batch.length ? res.value.value : null;
    if (values === null) {
      failed ??= res.ok ? 'bad response' : res.reason;
      return;
    }
    batch.forEach((address, i) => found.set(address, values[i] === null ? null : parseAccount(values[i])));
  };
  for (let i = 0; i < batches.length; i += 4) {
    await Promise.all(batches.slice(i, i + 4).map(readBatch));
  }
  return { found, failed };
}

// An upgradeable program's account: tag 2, then the address of its program data
export function programAccount(bytes) {
  return bytes instanceof Uint8Array && bytes.length >= 36 && readU32(bytes, 0) === 2 ? pubkeyAt(bytes, 4) : null;
}

// Its program data: tag 3, the slot it was last deployed in, then its upgrade key if it still has one
export function programData(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 13 || readU32(bytes, 0) !== 3) {
    return null;
  }
  const slot = Number(readU64(bytes, 4));
  return bytes[12] === 0 ? { slot, authority: null } : bytes[12] === 1 && bytes.length >= 45 ? { slot, authority: pubkeyAt(bytes, 13) } : null;
}

// A Loader v4 program: the slot, its authority, and its status (2: finalized, never to change again)
export function loaderV4Program(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 48) {
    return null;
  }
  const status = Number(readU64(bytes, 40));
  return { slot: Number(readU64(bytes, 0)), authority: pubkeyAt(bytes, 8), finalized: status === 2 };
}

// What holds an upgrade key: one wallet (a key on the curve: one person can sign), a multisig or DAO Pyrite knows (by
// the program that owns the key's account, or that its own recent transaction ran), another program, or unknown
export function holderOf(address, account, ranPrograms = []) {
  if (isOnCurveAddress(address)) {
    return { kind: 'wallet', name: null };
  }
  const byOwner = account ? KEY_HOLDERS.get(account.owner) : undefined;
  if (byOwner !== undefined) {
    return byOwner;
  }
  const ran = ranPrograms.map((p) => KEY_HOLDERS.get(p)).find((h) => h !== undefined);
  if (ran !== undefined) {
    return ran;
  }
  return account?.executable ? { kind: 'program', name: programName(address) } : { kind: 'program', name: null };
}

const txKeys = (tx) => {
  const keys = isRecord(tx?.transaction) && isRecord(tx.transaction.message) ? tx.transaction.message.accountKeys : null;
  return Array.isArray(keys) ? keys.map((k) => (isRecord(k) ? { pubkey: String(k.pubkey ?? ''), signer: k.signer === true } : { pubkey: String(k), signer: false })) : [];
};

// The programs a transaction names among its accounts (each instruction's program is one of its accounts)
export const txPrograms = (tx) => txKeys(tx).map((k) => k.pubkey).filter((p) => KEY_HOLDERS.has(p));

// One trade's SOL flow: who gained SOL beside the signer and the pool (the account whose SOL moved most), as a share of
// what the pool moved. Wrapped SOL counts as SOL, credited to its owner. An account made in the same transaction (its
// rent) is left out, as are Jito's tips. Null for a failed or unreadable transaction.
export function tradeFlow(tx) {
  const meta = isRecord(tx?.meta) ? tx.meta : null;
  const keys = txKeys(tx);
  if (meta === null || (meta.err !== null && meta.err !== undefined) || !Array.isArray(meta.preBalances) || !Array.isArray(meta.postBalances) || keys.length === 0) {
    return null;
  }
  const wsolOwner = new Map();
  for (const balance of [...tokenBalances(tx, 'pre'), ...tokenBalances(tx, 'post')]) {
    if (balance.mint === WSOL_MINT && balance.owner !== null && isPublicKey(balance.owner)) {
      wsolOwner.set(balance.account, balance.owner);
    }
  }
  const signers = new Set(keys.filter((k) => k.signer).map((k) => k.pubkey));
  const delta = new Map();
  const fresh = new Set();
  keys.forEach((k, i) => {
    const pre = Number(meta.preBalances[i] ?? 0);
    const post = Number(meta.postBalances[i] ?? 0);
    const who = wsolOwner.get(k.pubkey) ?? k.pubkey;
    if (pre === 0) {
      fresh.add(k.pubkey);
      return;
    }
    if (!signers.has(who) && !signers.has(k.pubkey)) {
      delta.set(who, (delta.get(who) ?? 0) + (post - pre));
    }
  });
  let pool = null;
  let base = 0;
  for (const [who, d] of delta) {
    if (Math.abs(d) > base) {
      base = Math.abs(d);
      pool = who;
    }
  }
  const gains = new Map();
  if (base > 0) {
    for (const [who, d] of delta) {
      if (who !== pool && d > 0 && !fresh.has(who) && !JITO_TIPS.has(who) && isPublicKey(who)) {
        gains.set(who, (d / base) * 100);
      }
    }
  }
  return { moved: base > 0, pool, gains };
}

const median = (list) => {
  const sorted = [...list].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

// Many trades' flows: how many were read and moved SOL, and who gained in at least two of them, with their median share
// (a percent, two decimals), most trades first, at most four
export function feeFlows(txs) {
  const flows = txs.map(tradeFlow).filter((f) => f !== null);
  const shares = new Map();
  for (const flow of flows) {
    for (const [who, share] of flow.gains) {
      shares.set(who, [...(shares.get(who) ?? []), share]);
    }
  }
  const recipients = [...shares]
    .filter(([, list]) => list.length >= 2)
    .map(([address, list]) => ({ address, trades: list.length, share: Math.round(median(list) * 100) / 100 }))
    .sort((a, b) => b.trades - a.trades || a.share - b.share)
    .slice(0, 4);
  return { read: flows.length, moved: flows.filter((f) => f.moved).length, recipients };
}

// OtterSec's record of one program: 'yes' (a public repo whose build matches the program on chain) with that repo,
// 'no' (no matching verified build on record), 'unknown' (not answered)
export async function verifiedSource(ctx, address, deadline) {
  const res = await getJson(ctx, `${OTTERSEC_STATUS_URL}${address}`, deadline, { perCallMs: CALL_MS });
  if (!res.ok) {
    return { verified: 'unknown', repo: null };
  }
  const json = res.value.json;
  if (res.value.status === 404 || (isRecord(json) && json.is_verified === false)) {
    return { verified: 'no', repo: null };
  }
  return isRecord(json) && json.is_verified === true
    ? { verified: 'yes', repo: typeof json.repo_url === 'string' && /^https:\/\//.test(json.repo_url) ? json.repo_url : null }
    : { verified: 'unknown', repo: null };
}

const provider = (ctx) => (ctx.heliusKey ? 'helius' : 'publicnode');

// the programs an off-curve key's newest transaction ran: how a multisig's vault (a plain account) is told apart
async function keyRan(ctx, address, deadline) {
  const sigs = await getSignatures(ctx, provider(ctx), address, deadline, { limit: 3, perCallMs: CALL_MS });
  const sig = sigs.ok ? sigs.value.find((s) => !s.failed) : undefined;
  if (sig === undefined) {
    return [];
  }
  const tx = await getTransaction(ctx, provider(ctx), sig.signature, deadline, CALL_MS);
  return tx.ok && tx.value !== null ? txPrograms(tx.value) : [];
}

// Who can change each program: [{ address, loader, upgradeable, authority, authorityKind, authorityName, slot }]
async function readUpgrades(ctx, programs, accounts, deadline) {
  const out = new Map();
  const dataOf = new Map();
  for (const address of programs) {
    const account = accounts.get(address) ?? null;
    const base = { loader: 'unknown', upgradeable: null, authority: null, authorityKind: null, authorityName: null };
    if (account === null) {
      out.set(address, base);
    } else if (account.owner === UPGRADEABLE_LOADER) {
      out.set(address, { ...base, loader: 'upgradeable' });
    } else if (IMMUTABLE_LOADERS.has(account.owner)) {
      out.set(address, { ...base, loader: 'immutable', upgradeable: false });
    } else if (account.owner === NATIVE_LOADER) {
      out.set(address, { ...base, loader: 'native', upgradeable: false });
    } else if (account.owner === LOADER_V4) {
      out.set(address, { ...base, loader: 'loader_v4' });
    } else {
      out.set(address, base);
    }
  }
  const upgradeable = programs.filter((a) => out.get(a).loader === 'upgradeable');
  const v4 = programs.filter((a) => out.get(a).loader === 'loader_v4');
  const heads = await sliceAccounts(ctx, [...upgradeable, ...v4], 48, deadline);
  for (const address of upgradeable) {
    const data = programAccount(heads.found.get(address)?.bytes ?? null);
    if (data !== null) {
      dataOf.set(address, data);
    }
  }
  const datas = await sliceAccounts(ctx, [...dataOf.values()], 45, deadline);
  const keyOf = new Map();
  for (const address of upgradeable) {
    const pd = dataOf.has(address) ? programData(datas.found.get(dataOf.get(address))?.bytes ?? null) : null;
    if (pd !== null) {
      out.set(address, { ...out.get(address), upgradeable: pd.authority !== null, authority: pd.authority });
      if (pd.authority !== null) {
        keyOf.set(address, pd.authority);
      }
    }
  }
  for (const address of v4) {
    const st = loaderV4Program(heads.found.get(address)?.bytes ?? null);
    if (st !== null) {
      out.set(address, { ...out.get(address), upgradeable: !st.finalized, authority: st.finalized ? null : st.authority });
      if (!st.finalized) {
        keyOf.set(address, st.authority);
      }
    }
  }
  const keys = [...new Set(keyOf.values())];
  const keyAccounts = await sliceAccounts(ctx, keys, 0, deadline);
  const holders = new Map();
  await Promise.all(
    keys.map(async (key) => {
      const account = keyAccounts.found.get(key) ?? null;
      const known = holderOf(key, account);
      // an off-curve key no known holder owns: what its newest transaction ran tells a multisig's vault
      const ran = known.kind === 'program' && known.name === null ? await keyRan(ctx, key, deadline) : [];
      holders.set(key, holderOf(key, account, ran));
    }),
  );
  for (const [address, key] of keyOf) {
    const holder = holders.get(key);
    out.set(address, { ...out.get(address), authorityKind: holder.kind, authorityName: holder.name });
  }
  return out;
}

// The recent trades of one program (or the coin's pool): up to CHAIN_LIMITS.trades of its newest successful ones
async function readFees(ctx, address, deadline) {
  const sigs = await getSignatures(ctx, provider(ctx), address, deadline, { limit: CHAIN_LIMITS.signatures, perCallMs: CALL_MS });
  if (!sigs.ok) {
    return null;
  }
  const picked = sigs.value.filter((s) => !s.failed).slice(0, CHAIN_LIMITS.trades);
  const txs = [];
  for (let i = 0; i < picked.length; i += CHAIN_LIMITS.atOnce) {
    const answers = await Promise.all(picked.slice(i, i + CHAIN_LIMITS.atOnce).map((s) => getTransaction(ctx, provider(ctx), s.signature, deadline, CALL_MS)));
    for (const tx of answers) {
      if (tx.ok && tx.value !== null) {
        txs.push(tx.value);
      }
    }
  }
  return { address, ...feeFlows(txs) };
}

// The chain read for one target:
//   target  { programs: [the programs Pyrite knows its launchpad by], coinPrograms: [the coin's own launch program],
//           coin: { mint, pool } | null }
//   code    { addresses: Map address → { mentions, fee } } (the site's code, or an empty Map)
// → { programs: [...], fees: [...], wallets: [...], failed } (see launchpad-state.js for the shapes)
export async function readChain(target, code, ctx, budget) {
  const deadline = ctx.now() + budget.left();
  const coinMint = target.coin?.mint ?? null;
  const pool = target.coin?.pool ?? null;
  const fromCode = [...code.addresses]
    .filter(([address]) => address !== coinMint && !COMMON_PROGRAMS.has(address))
    .sort((a, b) => b[1].mentions - a[1].mentions)
    .slice(0, ctx.heliusKey ? CHAIN_LIMITS.heliusAddresses : CHAIN_LIMITS.addresses);
  const coinPrograms = target.coinPrograms ?? [];
  const first = await sliceAccounts(ctx, [...coinPrograms, ...target.programs, ...(pool === null ? [] : [pool]), ...fromCode.map(([a]) => a)], 0, deadline);
  const accounts = first.found;
  // the program that holds the coin's pool (its account's owner) is the coin's own launch program
  const poolOwner = pool === null ? null : (accounts.get(pool)?.owner ?? null);
  const listed = new Map();
  const add = (address, from, mentions = 0) => {
    if (!listed.has(address) && !COMMON_PROGRAMS.has(address) && listed.size < CHAIN_LIMITS.programs) {
      listed.set(address, { from, mentions });
    }
  };
  if (poolOwner !== null && poolOwner !== SYSTEM_PROGRAM && isPublicKey(poolOwner)) {
    add(poolOwner, 'coin');
  }
  for (const address of coinPrograms) {
    add(address, 'coin');
  }
  for (const address of target.programs) {
    add(address, 'known');
  }
  // Solana's own built-in programs (owned by the native loader) are never a launchpad's
  for (const [address, seen] of fromCode) {
    if (accounts.get(address)?.executable === true && accounts.get(address).owner !== NATIVE_LOADER) {
      add(address, 'code', seen.mentions);
    }
  }
  for (const [address, seen] of fromCode) {
    if (listed.has(address)) {
      listed.get(address).mentions = seen.mentions;
    }
  }
  const addresses = [...listed.keys()];
  // the program accounts not yet read (the pool's owner)
  const missing = addresses.filter((a) => !accounts.has(a));
  if (missing.length > 0) {
    const more = await sliceAccounts(ctx, missing, 0, deadline);
    for (const [a, account] of more.found) {
      accounts.set(a, account);
    }
  }
  const [upgrades, sources] = await Promise.all([
    readUpgrades(ctx, addresses, accounts, deadline),
    Promise.all(addresses.map((address) => verifiedSource(ctx, address, deadline))),
  ]);
  const programs = addresses.map((address, i) => ({
    id: `p${i + 1}`,
    address,
    name: programName(address),
    from: listed.get(address).from,
    ...upgrades.get(address),
    verified: sources[i].verified,
    repo: sources[i].repo,
    mentions: listed.get(address).mentions,
  }));
  // the fee flow: the coin's own pool when it has one, else the launchpad's first program
  const feeTarget = pool ?? addresses[0] ?? null;
  const flow = feeTarget === null ? null : await readFees(ctx, feeTarget, deadline);
  const fees = flow === null ? [] : [{ id: 'f1', program: feeTarget === pool ? (poolOwner ?? feeTarget) : feeTarget, pool: feeTarget === pool ? pool : null, read: flow.read, moved: flow.moved, recipients: flow.recipients }];
  // the plain wallets the code names, those beside a fee word first
  const wallets = fromCode
    .filter(([address]) => {
      const account = accounts.get(address);
      return account !== undefined && account !== null && account.owner === SYSTEM_PROGRAM && !account.executable && isOnCurveAddress(address);
    })
    .sort((a, b) => Number(b[1].fee) - Number(a[1].fee) || b[1].mentions - a[1].mentions)
    .slice(0, CHAIN_LIMITS.wallets)
    .map(([address, seen], i) => ({ id: `w${i + 1}`, address, mentions: seen.mentions, fee: seen.fee }));
  return { programs, fees, wallets, failed: first.failed ?? (flow === null && feeTarget !== null ? 'its recent trades could not be read' : null) };
}
