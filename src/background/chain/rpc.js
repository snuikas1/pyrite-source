import { isRecord } from '../../shared/guards.js';
import { base64Bytes } from './bytes.js';

const PUBLIC_RPC_URL = 'https://solana-rpc.publicnode.com';

const HELIUS_RPC_URL = 'https://mainnet.helius-rpc.com/?api-key=';

export function rpcFailure(reason) {
  return {
    ok: false,
    reason,
  };
}

export async function rpcCall(ctx, provider, method, params, deadline, opts = {}) {
  const left = deadline - ctx.now();
  if (left <= 0) {
    return rpcFailure('timeout');
  }
  let url = PUBLIC_RPC_URL;
  if (provider === 'helius') {
    if (!ctx.heliusKey) {
      return rpcFailure('no key');
    }
    url = HELIUS_RPC_URL + encodeURIComponent(ctx.heliusKey);
  }
  const res = await ctx.fetch(url, {
    timeoutMs: Math.min(left, opts.perCallMs ?? left),
    json: {
      jsonrpc: '2.0',
      id: 1,
      method,
      params,
    },
    ...(opts.maxBytes
      ? {
          maxBytes: opts.maxBytes,
        }
      : {}),
  });
  if (!res.ok) {
    return rpcFailure(res.reason);
  }
  if (res.status !== 200) {
    return rpcFailure(`http ${res.status}`);
  }
  if (res.truncated) {
    return rpcFailure('capped');
  }
  let json;
  try {
    json = JSON.parse(res.body, keepBigIntegers);
  } catch {
    return rpcFailure('bad response');
  }
  return isRecord(json)
    ? isRecord(json.error)
      ? rpcFailure(rpcErrorReason(json.error))
      : 'result' in json
        ? {
            ok: true,
            value: json.result,
          }
        : rpcFailure('bad response')
    : rpcFailure('bad response');
}

// JSON.parse reviver: an integer past Number.MAX_SAFE_INTEGER (token supplies, amounts) is kept as its digits,
// read from the source text, instead of being rounded.
function keepBigIntegers(key, value, context) {
  if (typeof value !== 'number' || Number.isSafeInteger(value)) {
    return value;
  }
  const source = context?.source;
  return source !== undefined && /^\d+$/.test(source) ? source : value;
}

function rpcErrorReason(error) {
  const code = typeof error.code === 'number' ? error.code : 0;
  const message = typeof error.message === 'string' ? error.message : '';
  return code === -32001 ||
    code === -32011 ||
    code === -32007 ||
    code === -32009 ||
    /history is not available|long-term storage|cleaned up/i.test(message)
    ? 'history limit'
    : code === 429 || code === -32429 || /rate limit|too many requests/i.test(message)
      ? 'http 429'
      : /personal token|request blocked|forbidden/i.test(message)
        ? 'http 403'
        : 'bad response';
}

export function parseAccount(raw) {
  if (!isRecord(raw) || typeof raw.owner !== 'string') {
    return null;
  }
  const data = raw.data;
  let bytes = null;
  let parsed = null;
  if (Array.isArray(data) && typeof data[0] === 'string' && data[1] === 'base64') {
    bytes = base64Bytes(data[0]);
  } else if (isRecord(data) && isRecord(data.parsed)) {
    parsed = data.parsed;
  }
  return {
    owner: raw.owner,
    lamports: Number(raw.lamports ?? 0),
    executable: raw.executable === true,
    bytes,
    parsed,
  };
}

const accountKey = (address, encoding) => `${encoding} ${address}`;

// 0.3.10: a scan reads the coin's mint and pump curve once. Every account read (getAccountInfo) the scan makes is kept
// in its ctx.accounts (a Map run-scan.js makes per scan), and checkMint and checkPumpCurve take resolve's answer from
// there instead of asking publicnode again. Only an answer to the same request (same address and encoding) is used.
export async function scanAccount(ctx, address, encoding, deadline, perCallMs) {
  return ctx.accounts?.get(accountKey(address, encoding)) ?? getAccount(ctx, address, encoding, deadline, perCallMs);
}

export async function getAccount(ctx, address, encoding, deadline, perCallMs) {
  const res = await readAccount(ctx, address, encoding, deadline, perCallMs);
  if (res.ok) {
    ctx.accounts?.set(accountKey(address, encoding), res);
  }
  return res;
}

async function readAccount(ctx, address, encoding, deadline, perCallMs) {
  const res = await rpcCall(
    ctx,
    'publicnode',
    'getAccountInfo',
    [
      address,
      {
        encoding,
      },
    ],
    deadline,
    {
      perCallMs,
    },
  );
  if (!res.ok) {
    return res;
  }
  if (!isRecord(res.value) || !('value' in res.value)) {
    return rpcFailure('bad response');
  }
  if (res.value.value === null) {
    return {
      ok: true,
      value: null,
    };
  }
  const account = parseAccount(res.value.value);
  return account
    ? {
        ok: true,
        value: account,
      }
    : rpcFailure('bad response');
}

export async function getAccounts(ctx, addresses, encoding, deadline, perCallMs) {
  const unique = [...new Set(addresses)];
  const batches = [];
  for (let i = 0; i < unique.length; i += 10) {
    batches.push(unique.slice(i, i + 10));
  }
  const found = new Map();
  let failed = null;
  const readBatch = async (batch) => {
    const res = await rpcCall(
      ctx,
      'publicnode',
      'getMultipleAccounts',
      [
        batch,
        {
          encoding,
        },
      ],
      deadline,
      {
        perCallMs,
      },
    );
    const values =
      res.ok && isRecord(res.value) && Array.isArray(res.value.value) && res.value.value.length === batch.length
        ? res.value.value
        : null;
    const parsed = values?.map((value) => (value === null ? null : parseAccount(value)));
    if (!values || !parsed || parsed.some((account, i) => account === null && values[i] !== null)) {
      failed ??= res.ok ? 'bad response' : res.reason;
      return;
    }
    batch.forEach((address, i) => found.set(address, parsed[i] ?? null));
  };
  for (let i = 0; i < batches.length; i += 4) {
    await Promise.all(batches.slice(i, i + 4).map(readBatch));
  }
  return {
    found,
    failed,
  };
}
