import { makeFact, unavailableFact } from '../facts/fact.js';
import { byteAt, bytesAt, pubkeyAt, readU16, readU32, readU64 } from './bytes.js';
import { bondingCurveAddress } from './pda.js';
import { SYSTEM_PROGRAM } from './programs.js';
import { scanAccount } from './rpc.js';

const PUMP_CURVE_BUDGET_MS = 4e3;

const BONDING_CURVE_DISCRIMINATOR = [23, 183, 248, 55, 96, 216, 172, 96];

const PUMP_POOL_DISCRIMINATOR = [241, 154, 109, 4, 17, 177, 109, 188];

const FEE_SHARING_CONFIG_DISCRIMINATOR = [216, 74, 9, 0, 56, 140, 93, 75];

const SOCIAL_FEE_DISCRIMINATOR = [139, 96, 53, 17, 42, 169, 206, 150];

const DONATION_FEE_DISCRIMINATOR = [246, 197, 96, 9, 193, 30, 93, 115];

export function parseBondingCurve(address, bytes) {
  return bytes.length < 49 || !bytesAt(bytes, 0, BONDING_CURVE_DISCRIMINATOR)
    ? null
    : {
        curve: address,
        complete: byteAt(bytes, 48) !== 0,
        creator: bytes.length >= 81 ? pubkeyAt(bytes, 49) : SYSTEM_PROGRAM,
        canEditCreatorFee: bytes.length > 123 && byteAt(bytes, 123) !== 0,
      };
}

export function parsePumpPool(address, bytes) {
  return bytes.length < 243 || !bytesAt(bytes, 0, PUMP_POOL_DISCRIMINATOR)
    ? null
    : {
        pool: address,
        baseMint: pubkeyAt(bytes, 43),
        quoteMint: pubkeyAt(bytes, 75),
        lpMint: pubkeyAt(bytes, 107),
        coinCreator: pubkeyAt(bytes, 211),
        canEditCreatorFee: bytes.length > 269 && byteAt(bytes, 269) !== 0,
      };
}

export function parseFeeSharingConfig(bytes) {
  if (bytes.length < 80 || !bytesAt(bytes, 0, FEE_SHARING_CONFIG_DISCRIMINATOR)) {
    return null;
  }
  const count = readU32(bytes, 76);
  if (count > 10 || 80 + count * 34 > bytes.length) {
    return null;
  }
  const shareholders = Array.from(
    {
      length: count,
    },
    (entry, i) => ({
      address: pubkeyAt(bytes, 80 + i * 34),
      bps: readU16(bytes, 112 + i * 34),
    }),
  );
  return {
    mint: pubkeyAt(bytes, 11),
    admin: pubkeyAt(bytes, 43),
    adminRevoked: byteAt(bytes, 75) !== 0,
    active: byteAt(bytes, 10) === 1,
    shareholders,
  };
}

export function parseSocialFee(bytes) {
  if (bytes.length < 14 || !bytesAt(bytes, 0, SOCIAL_FEE_DISCRIMINATOR)) {
    return null;
  }
  const length = readU32(bytes, 10);
  if (length > 20 || 14 + length + 9 > bytes.length) {
    return null;
  }
  const end = 14 + length;
  return {
    userId: new TextDecoder().decode(bytes.subarray(14, end)),
    platform: byteAt(bytes, end),
    claimed: readU64(bytes, end + 1).toString(),
  };
}

export function parseDonationFee(bytes) {
  return bytes.length < 146 || !bytesAt(bytes, 0, DONATION_FEE_DISCRIMINATOR)
    ? null
    : {
        configId: pubkeyAt(bytes, 10),
        baseMint: pubkeyAt(bytes, 42),
        quoteMint: pubkeyAt(bytes, 74),
        donated: readU64(bytes, 138).toString(),
      };
}

export function curveFeeRecipient(bytes) {
  if (bytes.length < 115 || !bytesAt(bytes, 0, BONDING_CURVE_DISCRIMINATOR)) {
    return null;
  }
  const recipient = pubkeyAt(bytes, 83);
  return recipient === '11111111111111111111111111111111' ? null : recipient;
}

export function isPumpCurveAccount(account) {
  return (
    account?.owner === '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P' &&
    account.bytes !== null &&
    bytesAt(account.bytes, 0, BONDING_CURVE_DISCRIMINATOR)
  );
}

export function isPumpPoolAccount(account) {
  return (
    account?.owner === 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA' &&
    account.bytes !== null &&
    bytesAt(account.bytes, 0, PUMP_POOL_DISCRIMINATOR)
  );
}

export function isFeeSharingAccount(account) {
  return (
    account?.owner === 'pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ' &&
    account.bytes !== null &&
    bytesAt(account.bytes, 0, FEE_SHARING_CONFIG_DISCRIMINATOR)
  );
}

export async function checkPumpCurve(mint, ctx) {
  const deadline = ctx.now() + PUMP_CURVE_BUDGET_MS;
  const curve = await bondingCurveAddress(mint);
  const res = await scanAccount(ctx, curve, 'base64', deadline);
  if (!res.ok) {
    return unavailableFact('pump_curve', res.reason, ctx.now());
  }
  if (res.value === null) {
    return unavailableFact('pump_curve', 'empty answer', ctx.now());
  }
  const parsed =
    res.value.owner === '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P' && res.value.bytes
      ? parseBondingCurve(curve, res.value.bytes)
      : null;
  return parsed
    ? makeFact('pump_curve', parsed, ctx.now(), {
        receipts: [
          {
            template: 'solscan_account',
            address: curve,
          },
        ],
      })
    : unavailableFact('pump_curve', 'bad response', ctx.now());
}
