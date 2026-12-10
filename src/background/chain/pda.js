import { base58Decode, base58Encode } from '../../shared/base58.js';
import {
  ASSOCIATED_TOKEN_PROGRAM,
  FEE_SHARE_PROGRAM,
  LAUNCHLAB_PROGRAM,
  METADATA_PROGRAM,
  METEORA_DAMM_V2_PROGRAM,
  PUMP_AMM_PROGRAM,
  PUMP_FEES_PROGRAM,
  PUMP_PROGRAM,
  TOKEN_PROGRAM,
  WSOL_MINT,
} from './programs.js';

const ED25519_P = (1n << 255n) - 19n;

const ED25519_D = (-121665n * invMod(121666n)) % ED25519_P;

function modP(x) {
  const r = x % ED25519_P;
  return r < 0n ? r + ED25519_P : r;
}

function powMod(base, exp) {
  let result = 1n;
  for (base = modP(base); exp > 0n;) {
    if (exp & 1n) {
      result = (result * base) % ED25519_P;
    }
    base = (base * base) % ED25519_P;
    exp >>= 1n;
  }
  return result;
}

function invMod(x) {
  return powMod(x, ED25519_P - 2n);
}

function isOnCurve(bytes) {
  if (bytes.length !== 32) {
    return false;
  }
  let y = 0n;
  for (let i = 31; i >= 0; i--) {
    const byte = bytes[i];
    y = (y << 8n) + BigInt(i === 31 ? byte & 127 : byte);
  }
  if (y >= ED25519_P) {
    return false;
  }
  const y2 = (y * y) % ED25519_P;
  const x2 = (modP(y2 - 1n) * invMod(modP(ED25519_D * y2 + 1n))) % ED25519_P;
  return x2 === 0n || powMod(x2, (ED25519_P - 1n) / 2n) === 1n;
}

export function isOnCurveAddress(address) {
  try {
    return isOnCurve(base58Decode(address));
  } catch {
    return false;
  }
}

const UTF8 = new TextEncoder();

const PDA_MARKER = UTF8.encode('ProgramDerivedAddress');

async function findProgramAddress(seeds, program) {
  const programBytes = base58Decode(program);
  for (let bump = 255; bump >= 0; bump--) {
    const hash = new Uint8Array(
      await crypto.subtle.digest('SHA-256', concatBytes([...seeds, Uint8Array.of(bump), programBytes, PDA_MARKER])),
    );
    if (!isOnCurve(hash)) {
      return base58Encode(hash);
    }
  }
  throw Error('no program address');
}

function concatBytes(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

const keyBytes = (address) => base58Decode(address);

export function bondingCurveAddress(mint) {
  return findProgramAddress([UTF8.encode('bonding-curve'), keyBytes(mint)], PUMP_PROGRAM);
}

export async function pumpSwapPoolAddress(mint, quote = WSOL_MINT) {
  const authority = await findProgramAddress([UTF8.encode('pool-authority'), keyBytes(mint)], PUMP_PROGRAM);
  return findProgramAddress(
    [UTF8.encode('pool'), Uint8Array.of(0, 0), keyBytes(authority), keyBytes(mint), keyBytes(quote)],
    PUMP_AMM_PROGRAM,
  );
}

export function pumpCreatorVault(creator) {
  return findProgramAddress([UTF8.encode('creator-vault'), keyBytes(creator)], PUMP_PROGRAM);
}

export function pumpAmmCreatorVault(creator) {
  return findProgramAddress([UTF8.encode('creator_vault'), keyBytes(creator)], PUMP_AMM_PROGRAM);
}

export async function pumpAmmCreatorVaultAta(creator) {
  return findProgramAddress(
    [keyBytes(await pumpAmmCreatorVault(creator)), keyBytes(TOKEN_PROGRAM), keyBytes(WSOL_MINT)],
    ASSOCIATED_TOKEN_PROGRAM,
  );
}

export function socialFeePda(id, platform) {
  return findProgramAddress(
    [UTF8.encode('social-fee-pda'), UTF8.encode(id), Uint8Array.of(platform)],
    PUMP_FEES_PROGRAM,
  );
}

export function donationFeePda(a, b) {
  return findProgramAddress([UTF8.encode('donation-fee-pda'), keyBytes(a), keyBytes(b)], PUMP_FEES_PROGRAM);
}

export function metadataAddress(mint) {
  return findProgramAddress([UTF8.encode('metadata'), keyBytes(METADATA_PROGRAM), keyBytes(mint)], METADATA_PROGRAM);
}

export function launchLabPoolAddress(mintA, mintB) {
  return findProgramAddress([UTF8.encode('pool'), keyBytes(mintA), keyBytes(mintB)], LAUNCHLAB_PROGRAM);
}

export function feeShareConfigAddress(a, b) {
  return findProgramAddress([UTF8.encode('fee_share_config'), keyBytes(a), keyBytes(b)], FEE_SHARE_PROGRAM);
}

export function feeShareAuthorityAddress(a, b) {
  return findProgramAddress([UTF8.encode('fee_share_authority'), keyBytes(a), keyBytes(b)], FEE_SHARE_PROGRAM);
}

export function dammPositionAddress(nftMint) {
  return findProgramAddress([UTF8.encode('position'), keyBytes(nftMint)], METEORA_DAMM_V2_PROGRAM);
}

export function dammPositionNftAccount(nftMint) {
  return findProgramAddress([UTF8.encode('position_nft_account'), keyBytes(nftMint)], METEORA_DAMM_V2_PROGRAM);
}
