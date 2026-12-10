// The launchpad check (0.3.30): what Pyrite already knows about launchpads and Solana programs, so a check can name
// what it finds. Only addresses Pyrite's own code already uses (chain/programs.js) or that are Solana's own well-known
// programs are named; everything else found in a site's code is shown by its address alone.
import {
  ASSOCIATED_TOKEN_PROGRAM,
  FEE_SHARE_PROGRAM,
  LAUNCHLAB_PROGRAM,
  METADATA_PROGRAM,
  METEORA_DAMM_V2_PROGRAM,
  METEORA_DBC_PROGRAM,
  PUMP_AMM_PROGRAM,
  PUMP_FEES_PROGRAM,
  PUMP_PROGRAM,
  SYSTEM_PROGRAM,
  TOKEN_2022_PROGRAM,
  TOKEN_PROGRAM,
} from '../chain/programs.js';

// the loaders a program account can be owned by
export const UPGRADEABLE_LOADER = 'BPFLoaderUpgradeab1e11111111111111111111111';
export const LOADER_V4 = 'LoaderV411111111111111111111111111111111111';
export const IMMUTABLE_LOADERS = new Set(['BPFLoader2111111111111111111111111111111111', 'BPFLoader1111111111111111111111111111111111']);
export const NATIVE_LOADER = 'NativeLoader1111111111111111111111111111111';

// Who can hold a program's upgrade key: a multisig or a DAO program (each checked on chain and on OtterSec's record of
// its source on 2026-12-09: Squads v4 (Squads-Protocol/v4), Squads v3 (squads-protocol/squads-mpl), SPL Governance)
export const KEY_HOLDERS = new Map([
  ['SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf', { kind: 'multisig', name: 'Squads v4 multisig' }],
  ['SMPLecH534NA9acpos4G6x7uf3LWbCAwZQE9e8ZekMu', { kind: 'multisig', name: 'Squads v3 multisig' }],
  ['GovER5Lthms3bLBqWub97yVrMmEogzX7xNjdXpPPCVZw', { kind: 'governance', name: 'SPL Governance (a DAO)' }],
]);

// Launch programs Pyrite already reads (chain/programs.js), by name
export const LAUNCH_PROGRAMS = new Map([
  [PUMP_PROGRAM, 'pump.fun bonding curve'],
  [PUMP_AMM_PROGRAM, 'PumpSwap'],
  [PUMP_FEES_PROGRAM, 'pump.fun fees'],
  [LAUNCHLAB_PROGRAM, 'Raydium LaunchLab'],
  [METEORA_DBC_PROGRAM, 'Meteora Dynamic Bonding Curve'],
  [METEORA_DAMM_V2_PROGRAM, 'Meteora DAMM v2'],
  [FEE_SHARE_PROGRAM, 'a fee-share program'],
]);

// Solana's own programs, sysvars and the big shared exchanges: in any site's code, never the launchpad's own
export const COMMON_PROGRAMS = new Map([
  [SYSTEM_PROGRAM, 'System Program'],
  [TOKEN_PROGRAM, 'Token Program'],
  [TOKEN_2022_PROGRAM, 'Token-2022'],
  [ASSOCIATED_TOKEN_PROGRAM, 'Associated Token Account'],
  [METADATA_PROGRAM, 'Metaplex Token Metadata'],
  ['ComputeBudget111111111111111111111111111111', 'Compute Budget'],
  ['MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', 'Memo'],
  ['Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo', 'Memo (v1)'],
  ['AddressLookupTab1e1111111111111111111111111', 'Address Lookup Table'],
  ['Stake11111111111111111111111111111111111111', 'Stake'],
  ['Vote111111111111111111111111111111111111111', 'Vote'],
  ['SysvarRent111111111111111111111111111111111', 'Rent sysvar'],
  ['SysvarC1ock11111111111111111111111111111111', 'Clock sysvar'],
  ['Sysvar1nstructions1111111111111111111111111', 'Instructions sysvar'],
  [UPGRADEABLE_LOADER, 'Upgradeable Loader'],
  [LOADER_V4, 'Loader v4'],
  [NATIVE_LOADER, 'Native Loader'],
  ['BPFLoader2111111111111111111111111111111111', 'BPF Loader 2'],
  ['BPFLoader1111111111111111111111111111111111', 'BPF Loader'],
  ['JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', 'Jupiter aggregator'],
  ['675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8', 'Raydium AMM v4'],
  ['CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C', 'Raydium CPMM'],
  ['CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK', 'Raydium CLMM'],
  ['whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc', 'Orca Whirlpools'],
  ['LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo', 'Meteora DLMM'],
  ['Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB', 'Meteora pools'],
  ...[...KEY_HOLDERS].map(([address, holder]) => [address, holder.name]),
]);

export const programName = (address) => LAUNCH_PROGRAMS.get(address) ?? COMMON_PROGRAMS.get(address) ?? null;

// The launchpads whose site and programs Pyrite knows: a site on one of these hosts (or under it) is checked against
// these programs, whether or not its code names them. `site` is where a coin's launchpad is read from.
export const KNOWN_LAUNCHPADS = [
  { hosts: ['pump.fun'], name: 'pump.fun', site: 'https://pump.fun/', programs: [PUMP_PROGRAM, PUMP_AMM_PROGRAM, PUMP_FEES_PROGRAM] },
  { hosts: ['bonk.fun', 'letsbonk.fun'], name: 'bonk.fun', site: 'https://bonk.fun/', programs: [LAUNCHLAB_PROGRAM] },
  { hosts: ['raydium.io'], name: 'Raydium LaunchLab', site: 'https://raydium.io/launchpad/', programs: [LAUNCHLAB_PROGRAM] },
  { hosts: ['meteora.ag'], name: 'Meteora', site: 'https://www.meteora.ag/', programs: [METEORA_DBC_PROGRAM, METEORA_DAMM_V2_PROGRAM] },
];

export function knownLaunchpad(host) {
  const clean = host.toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
  return KNOWN_LAUNCHPADS.find((pad) => pad.hosts.some((h) => clean === h || clean.endsWith(`.${h}`))) ?? null;
}

// Jito's eight tip accounts: a trade's tip to the block builder, never a launchpad's fee (left out of the fee flow)
export const JITO_TIPS = new Set([
  '96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5',
  'HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe',
  'Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY',
  'ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1zt6iGPaS49',
  'DfXygSm4jCyNCybVYYK6DwvWqjKee8pbDmJGcLWNDXjh',
  'ADuUkR4vqLUMWXxW9gh6D6L8pMSawimctcNZ5pGwDcEt',
  'DttWaMuVvTiduZRnguLF7jNxTgiMBZ1hyAumKUiL2KRL',
  '3AVi9Tg9Uo68tJfuvoKvqKNWKkC5wPdSSdeBnizKZ6jT',
]);
