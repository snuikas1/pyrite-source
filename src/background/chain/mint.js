import { isRecord } from '../../shared/guards.js';
import { hasData, makeFact, unavailableFact } from '../facts/fact.js';
import { rpcCall, scanAccount } from './rpc.js';

export function isNft(mint) {
  return mint.supply === '1' && mint.decimals === 0;
}

export function lpMintsOf(lpFact) {
  return lpFact !== null && hasData(lpFact)
    ? lpFact.data.pools.map((pool) => pool.lpMint).filter((mint) => mint !== null)
    : null;
}

const MINT_MS = 4e3;

function parseMint(mint, account) {
  if (
    !account ||
    (account.owner !== 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' &&
      account.owner !== 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb')
  ) {
    return null;
  }
  const parsed = account.parsed;
  if (!parsed || parsed.type !== 'mint' || !isRecord(parsed.info)) {
    return null;
  }
  const info = parsed.info;
  if (typeof info.supply !== 'string' || typeof info.decimals !== 'number') {
    return null;
  }
  const fee = transferFee(info.extensions);
  const readableFee = fee === 'unreadable' ? null : fee;
  return {
    info: {
      mint,
      program: account.owner === 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' ? 'spl' : 'token2022',
      supply: info.supply,
      decimals: info.decimals,
      mintAuthority: typeof info.mintAuthority === 'string' ? info.mintAuthority : null,
      freezeAuthority: typeof info.freezeAuthority === 'string' ? info.freezeAuthority : null,
      transferFeeBps: readableFee ? readableFee.newer.bps : null,
    },
    fee,
  };
}

function transferFee(extensions) {
  if (extensions == null) {
    return null;
  }
  if (!Array.isArray(extensions)) {
    return 'unreadable';
  }
  const ext = extensions.find((candidate) => isRecord(candidate) && candidate.extension === 'transferFeeConfig');
  if (ext === undefined) {
    return null;
  }
  if (!isRecord(ext) || !isRecord(ext.state)) {
    return 'unreadable';
  }
  const state = ext.state;
  const read = (fee) => {
    if (!isRecord(fee) || typeof fee.transferFeeBasisPoints !== 'number') {
      return null;
    }
    const hasMax = typeof fee.maximumFee === 'number' || typeof fee.maximumFee === 'string';
    const epoch =
      typeof fee.epoch === 'number' || (typeof fee.epoch === 'string' && /^\d+$/.test(fee.epoch))
        ? BigInt(fee.epoch)
        : null;
    return !hasMax || epoch === null
      ? null
      : {
          epoch,
          bps: fee.transferFeeBasisPoints,
        };
  };
  const older = read(state.olderTransferFee);
  const newer = read(state.newerTransferFee);
  return !older || !newer
    ? 'unreadable'
    : {
        older,
        newer,
      };
}

function feeAt(fee, epoch) {
  return epoch >= fee.newer.epoch ? fee.newer : fee.older;
}

export async function checkMint(mint, ctx) {
  const deadline = ctx.now() + MINT_MS;
  const res = await scanAccount(ctx, mint, 'jsonParsed', deadline);
  if (!res.ok) {
    return unavailableFact('mint', res.reason, ctx.now());
  }
  if (res.value === null) {
    return unavailableFact('mint', 'empty answer', ctx.now());
  }
  const parsed = parseMint(mint, res.value);
  if (!parsed || parsed.fee === 'unreadable') {
    return unavailableFact('mint', 'bad response', ctx.now());
  }
  const receipts = [
    {
      template: 'solscan_account',
      address: mint,
    },
  ];
  if (!parsed.fee || parsed.fee.older.bps === parsed.fee.newer.bps) {
    return makeFact('mint', parsed.info, ctx.now(), {
      receipts,
    });
  }
  const epochRes = await rpcCall(ctx, 'publicnode', 'getEpochInfo', [], deadline);
  const epoch =
    epochRes.ok && isRecord(epochRes.value) && typeof epochRes.value.epoch === 'number'
      ? BigInt(epochRes.value.epoch)
      : null;
  if (epoch === null) {
    return makeFact('mint', parsed.info, ctx.now(), {
      partial: epochRes.ok ? 'bad response' : epochRes.reason,
      receipts,
    });
  }
  const fee = feeAt(parsed.fee, epoch);
  return makeFact(
    'mint',
    {
      ...parsed.info,
      transferFeeBps: fee.bps,
    },
    ctx.now(),
    {
      receipts,
    },
  );
}
