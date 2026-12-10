import { isPublicKey } from '../../shared/base58.js';
import { isRecord } from '../../shared/guards.js';
import { isValidReceipt } from '../../shared/receipts.js';
import { makeFact, unavailableFact } from '../facts/fact.js';
import { isOnCurveAddress } from './pda.js';
import { TOKEN_PROGRAMS } from './programs.js';
import { getAccounts } from './rpc.js';

const ACCOUNTS_MS = 4e3;

function classifyAccount(address, account) {
  const base = {
    address,
    kind: 'missing',
    supply: null,
    decimals: null,
  };
  if (!account) {
    return base;
  }
  if (account.executable) {
    return {
      ...base,
      kind: 'program',
    };
  }
  if (TOKEN_PROGRAMS.has(account.owner)) {
    const parsed = account.parsed;
    const info = parsed && isRecord(parsed.info) ? parsed.info : null;
    return parsed?.type === 'mint'
      ? {
          ...base,
          kind: 'mint',
          supply: typeof info?.supply === 'string' ? info.supply : null,
          decimals: typeof info?.decimals === 'number' ? info.decimals : null,
        }
      : parsed?.type === 'account' && info && typeof info.mint === 'string' && typeof info.owner === 'string'
        ? {
            ...base,
            kind: 'token_account',
          }
        : {
            ...base,
            kind: 'program_owned',
          };
  }
  return {
    ...base,
    kind:
      account.owner === '11111111111111111111111111111111' && isOnCurveAddress(address) ? 'wallet' : 'program_owned',
  };
}

export async function classifyAccounts(addresses, ctx) {
  const deadline = ctx.now() + ACCOUNTS_MS;
  const unique = [...new Set(addresses)];
  const keys = unique.filter(isPublicKey);
  const { found, failed } =
    keys.length > 0
      ? await getAccounts(ctx, keys, 'jsonParsed', deadline)
      : {
          found: new Map(),
          failed: null,
        };
  const now = ctx.now();
  const accounts = unique
    .filter((address) => !isPublicKey(address) || found.has(address))
    .map((address) => classifyAccount(address, found.get(address) ?? null));
  if (failed && accounts.length === 0) {
    return unavailableFact('accounts', failed, now);
  }
  const receipts = accounts
    .map((account) => ({
      template: 'solscan_account',
      address: account.address,
    }))
    .filter(isValidReceipt);
  return makeFact(
    'accounts',
    {
      accounts,
    },
    now,
    failed
      ? {
          partial: failed,
          receipts,
        }
      : {
          receipts,
        },
  );
}
