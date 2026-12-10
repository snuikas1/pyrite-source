import { isRecord } from '../../shared/guards.js';
import { isValidReceipt } from '../../shared/receipts.js';
import { makeFact, unavailableFact } from '../facts/fact.js';
import { getJson } from '../web/json.js';
import { pubkeyAt } from './bytes.js';
import { pumpSwapPoolAddress } from './pda.js';
import { METEORA_PROGRAMS } from './programs.js';
import { isPumpPoolAccount, parsePumpPool } from './pump.js';
import { getAccounts } from './rpc.js';

const LP_MS = 5e3;

const CPMM_POOL_SIZE = 637;

const AMM_POOL_SIZE = 752;

function poolProgram(programId) {
  return programId === 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA'
    ? 'pumpswap'
    : programId === '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8'
      ? 'raydium_amm'
      : programId === 'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C'
        ? 'raydium_cpmm'
        : programId === 'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK'
          ? 'raydium_clmm'
          : METEORA_PROGRAMS.includes(programId)
            ? 'meteora'
            : 'other';
}

async function raydiumPools(ctx, mint, deadline) {
  const res = await getJson(
    ctx,
    `https://api-v3.raydium.io/pools/info/mint?mint1=${mint}&poolType=all&poolSortField=default&sortType=desc&pageSize=100&page=1`,
    deadline,
  );
  if (!res.ok) {
    return res;
  }
  const json = res.value.json;
  const rows =
    isRecord(json) && json.success === true && isRecord(json.data) && Array.isArray(json.data.data)
      ? json.data.data
      : null;
  if (!rows) {
    return {
      ok: false,
      reason: res.value.status === 200 ? 'bad response' : `http ${res.value.status}`,
    };
  }
  const pools = [];
  for (const row of rows) {
    if (!isRecord(row) || typeof row.id !== 'string' || typeof row.programId !== 'string') {
      continue;
    }
    const program = poolProgram(row.programId);
    const lpMint = isRecord(row.lpMint) && typeof row.lpMint.address === 'string' ? row.lpMint.address : null;
    pools.push({
      pool: row.id,
      program,
      lpMint: program === 'raydium_clmm' ? null : lpMint,
    });
  }
  return {
    ok: true,
    pools,
  };
}

function parseRaydiumPool(account) {
  const bytes = account.bytes;
  return bytes
    ? account.owner === 'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C' && bytes.length === CPMM_POOL_SIZE
      ? {
          lpMint: pubkeyAt(bytes, 136),
          mints: [pubkeyAt(bytes, 168), pubkeyAt(bytes, 200)],
        }
      : account.owner === '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8' && bytes.length === AMM_POOL_SIZE
        ? {
            lpMint: pubkeyAt(bytes, 464),
            mints: [pubkeyAt(bytes, 400), pubkeyAt(bytes, 432)],
          }
        : null
    : null;
}

export async function checkLp(coin, ctx) {
  const deadline = ctx.now() + LP_MS;
  const partials = [];
  const pumpPool =
    coin.launchpad === 'pump' || coin.launchpad === 'unknown' ? await pumpSwapPoolAddress(coin.mint) : null;
  const candidates = [...new Set([...(pumpPool ? [pumpPool] : []), ...(coin.pool ? [coin.pool] : [])])];
  const [raydium, accounts] = await Promise.all([
    raydiumPools(ctx, coin.mint, deadline),
    getAccounts(ctx, candidates, 'base64', deadline),
  ]);
  if (!raydium.ok) {
    partials.push(raydium.reason);
  }
  if (accounts.failed) {
    partials.push(accounts.failed);
  }
  if (!raydium.ok && (accounts.failed || candidates.length === 0)) {
    return unavailableFact('lp', raydium.reason, ctx.now());
  }
  const listed = raydium.ok ? raydium.pools : [];
  const pools = [];
  const pumpPools = [];
  const rayPools = [];
  for (const address of candidates) {
    const account = accounts.found.get(address);
    if (!account || listed.some((pool) => pool.pool === address)) {
      continue;
    }
    const ray = parseRaydiumPool(account);
    if (isPumpPoolAccount(account) && account.bytes) {
      const pump = parsePumpPool(address, account.bytes);
      if (pump && (pump.baseMint === coin.mint || pump.quoteMint === coin.mint)) {
        pumpPools.push({
          pool: pump.pool,
          program: 'pumpswap',
          lpMint: pump.lpMint,
        });
      }
    } else if (ray && ray.mints.includes(coin.mint)) {
      rayPools.push({
        pool: address,
        program: poolProgram(account.owner),
        lpMint: ray.lpMint,
      });
    } else if (account.owner !== '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P') {
      pools.push({
        pool: address,
        program: poolProgram(account.owner),
        lpMint: null,
      });
    }
  }
  pools.push(...pumpPools, ...listed, ...rayPools);
  const receipts = pools
    .map((pool) => ({
      template: 'solscan_account',
      address: pool.pool,
    }))
    .filter(isValidReceipt);
  return makeFact(
    'lp',
    {
      pools,
    },
    ctx.now(),
    partials.length
      ? {
          partial: partials[0],
          receipts,
        }
      : {
          receipts,
        },
  );
}
