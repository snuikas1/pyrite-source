// The launchpad check (0.3.30):
// its own button and its own answer, apart from the story and name checks. It reads what a launchpad claims on its own
// pages, finds in its site's code the programs and wallets it uses, reads those on chain (read only), and gives each
// claim a verdict: holds, doesn't hold or can't verify, each with its evidence. Read here by the background (the
// state it keeps), the panel and the popup (what they show) and Copy report.
import { isPublicKey } from './base58.js';
import { parseUsage } from './deep-protocol.js';
import { safeHttpUrl } from './deep-result.js';
import { cleanText } from './text.js';

export const CLAIM_KINDS = [
  'fees',
  'fee_split',
  'creator_rewards',
  'burn',
  'buyback',
  'liquidity',
  'anti_snipe',
  'graduation',
  'refund',
  'immutable',
  'open_source',
  'audit',
];

export const CLAIM_LABELS = {
  fees: 'fees',
  fee_split: 'where fees go',
  creator_rewards: 'creator rewards',
  burn: 'burn',
  buyback: 'buyback',
  liquidity: 'liquidity',
  anti_snipe: 'anti-snipe',
  graduation: 'graduation',
  refund: 'refund',
  immutable: 'immutable code',
  open_source: 'open source',
  audit: 'audit',
};

export const VERDICTS = ['holds', 'does_not_hold', 'cant_verify'];

export const CLAIM_LIMITS = {
  claims: 16,
  perKind: 3,
  text: 220,
  why: 160,
  evidence: 3,
  found: 4,
  audits: 3,
  flags: 3,
  flag: 120,
  summary: 200,
  name: 60,
  reason: 120,
};

// the progress shown before Claude's first lookup: the site's pages, its code, the chain, then Claude starting
export const LAUNCHPAD_PHASES = ['site', 'code', 'chain', 'claude'];

const LOADERS = ['upgradeable', 'immutable', 'loader_v4', 'native', 'unknown'];
const HOLDER_KINDS = ['wallet', 'multisig', 'governance', 'program', 'unknown'];
const VERIFIED = ['yes', 'no', 'unknown'];
const FROM = ['coin', 'known', 'code'];
const CLAIM_FROM = ['page', 'code', 'claude'];
const BY = ['code', 'claude', 'none'];
const TONES = ['green', 'amber', 'red', 'grey'];

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isCount = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isNonNegative = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const keyOrNull = (value) => (typeof value === 'string' && isPublicKey(value) ? value : null);

const chip = (raw) => {
  const url = isRecord(raw) && typeof raw.url === 'string' ? safeHttpUrl(raw.url) : null;
  return url === null ? null : { label: cleanText(raw.label, 40) || 'link ↗', url };
};

function claimOf(raw) {
  if (!isRecord(raw) || !CLAIM_KINDS.includes(raw.kind) || !VERDICTS.includes(raw.verdict)) {
    return null;
  }
  const url = typeof raw.url === 'string' ? safeHttpUrl(raw.url) : null;
  return {
    id: cleanText(raw.id, 8),
    kind: raw.kind,
    text: cleanText(raw.text, CLAIM_LIMITS.text),
    url,
    from: CLAIM_FROM.includes(raw.from) ? raw.from : 'page',
    verdict: raw.verdict,
    by: BY.includes(raw.by) ? raw.by : 'none',
    why: cleanText(raw.why, CLAIM_LIMITS.why),
    evidence: (Array.isArray(raw.evidence) ? raw.evidence : []).slice(0, CLAIM_LIMITS.evidence + 1).map(chip).filter((c) => c !== null),
    ...(VERDICTS.includes(raw.said) && raw.said !== raw.verdict && { said: raw.said }),
  };
}

function programOf(raw) {
  const address = isRecord(raw) ? keyOrNull(raw.address) : null;
  if (address === null) {
    return null;
  }
  return {
    id: cleanText(raw.id, 8),
    address,
    name: typeof raw.name === 'string' && raw.name !== '' ? cleanText(raw.name, CLAIM_LIMITS.name) : null,
    from: FROM.includes(raw.from) ? raw.from : 'code',
    loader: LOADERS.includes(raw.loader) ? raw.loader : 'unknown',
    upgradeable: typeof raw.upgradeable === 'boolean' ? raw.upgradeable : null,
    authority: keyOrNull(raw.authority),
    authorityKind: HOLDER_KINDS.includes(raw.authorityKind) ? raw.authorityKind : null,
    authorityName: typeof raw.authorityName === 'string' && raw.authorityName !== '' ? cleanText(raw.authorityName, CLAIM_LIMITS.name) : null,
    verified: VERIFIED.includes(raw.verified) ? raw.verified : 'unknown',
    repo: typeof raw.repo === 'string' ? safeHttpUrl(raw.repo) : null,
    mentions: isCount(raw.mentions) ? raw.mentions : 0,
  };
}

function feesOf(raw) {
  const program = isRecord(raw) ? keyOrNull(raw.program) : null;
  if (program === null || !isCount(raw.read) || !isCount(raw.moved) || !Array.isArray(raw.recipients)) {
    return null;
  }
  const recipients = [];
  for (const r of raw.recipients.slice(0, 4)) {
    const address = isRecord(r) ? keyOrNull(r.address) : null;
    if (address !== null && isCount(r.trades) && isNonNegative(r.share)) {
      recipients.push({ address, trades: r.trades, share: r.share });
    }
  }
  return { id: cleanText(raw.id, 8), program, pool: keyOrNull(raw.pool), read: raw.read, moved: raw.moved, recipients };
}

function walletOf(raw) {
  const address = isRecord(raw) ? keyOrNull(raw.address) : null;
  return address === null ? null : { id: cleanText(raw.id, 8), address, mentions: isCount(raw.mentions) ? raw.mentions : 0, fee: raw.fee === true };
}

const list = (raw, max, read) => (Array.isArray(raw) ? raw.slice(0, max).map(read).filter((x) => x !== null) : []);

function resultOf(raw) {
  if (!isRecord(raw) || !isRecord(raw.target) || !isRecord(raw.overall) || !TONES.includes(raw.overall.tone)) {
    return null;
  }
  const t = raw.target;
  return {
    target: {
      kind: t.kind === 'coin' ? 'coin' : 'site',
      name: cleanText(t.name, CLAIM_LIMITS.name),
      url: typeof t.url === 'string' ? safeHttpUrl(t.url) : null,
      mint: keyOrNull(t.mint),
    },
    claims: list(raw.claims, CLAIM_LIMITS.claims + CLAIM_LIMITS.found, claimOf),
    programs: list(raw.programs, 8, programOf),
    fees: list(raw.fees, 2, feesOf),
    wallets: list(raw.wallets, 5, walletOf),
    audits: list(raw.audits, CLAIM_LIMITS.audits, (a) => {
      const url = isRecord(a) && typeof a.url === 'string' ? safeHttpUrl(a.url) : null;
      return url === null ? null : { name: cleanText(a.name, CLAIM_LIMITS.name), url };
    }),
    flags: (Array.isArray(raw.flags) ? raw.flags : []).slice(0, CLAIM_LIMITS.flags).map((f) => cleanText(f, CLAIM_LIMITS.flag)).filter((f) => f !== ''),
    summary: cleanText(raw.summary, CLAIM_LIMITS.summary),
    overall: {
      tone: raw.overall.tone,
      text: cleanText(raw.overall.text, 160),
      chain: isRecord(raw.overall.chain) && TONES.includes(raw.overall.chain.tone) ? { tone: raw.overall.chain.tone, text: cleanText(raw.overall.chain.text, 160) } : null,
    },
    pages: list(raw.pages, 8, (p) => {
      const url = isRecord(p) && typeof p.url === 'string' ? safeHttpUrl(p.url) : null;
      return url === null ? null : { url, status: cleanText(p.status, 40) || 'read' };
    }),
    claude: cleanText(raw.claude, CLAIM_LIMITS.reason) || 'answered',
    // why the chain read was cut short, or null
    chainFailed: typeof raw.chainFailed === 'string' && raw.chainFailed !== '' ? cleanText(raw.chainFailed, CLAIM_LIMITS.reason) : null,
  };
}

const STEP_KINDS = ['search', 'read'];

// One launchpad check as the session keeps it (`lp.<mint>` for a coin's, `lp.tab` for the popup's open tab):
//   running  { startedAt, ran?, target, state, phase, step }   phase: LAUNCHPAD_PHASES; step: Claude's last lookup or null
//   failed   { startedAt, ran?, target, state, ms, reason }
//   done     { startedAt, ran?, target, state, ms, result, lookups, use }
// `target` is { kind, name, url? }; null when any part is wrong.
export function parseLaunchpadState(raw) {
  if (!isRecord(raw) || !isNonNegative(raw.startedAt) || !isRecord(raw.target)) {
    return null;
  }
  const base = {
    startedAt: raw.startedAt,
    target: {
      kind: raw.target.kind === 'coin' ? 'coin' : 'site',
      name: cleanText(raw.target.name, CLAIM_LIMITS.name),
      url: typeof raw.target.url === 'string' ? safeHttpUrl(raw.target.url) : null,
    },
    ...(typeof raw.ran === 'string' && raw.ran !== '' && { ran: cleanText(raw.ran, 40) }),
  };
  if (raw.state === 'running') {
    const step = isRecord(raw.step) ? raw.step : null;
    const text = step === null ? '' : cleanText(step.text, 100);
    if (!LAUNCHPAD_PHASES.includes(raw.phase) || (raw.step !== null && (step === null || !STEP_KINDS.includes(step.kind) || text === ''))) {
      return null;
    }
    return { ...base, state: 'running', phase: raw.phase, step: step === null ? null : { kind: step.kind, text } };
  }
  if (!isNonNegative(raw.ms)) {
    return null;
  }
  if (raw.state === 'failed') {
    return typeof raw.reason === 'string' ? { ...base, state: 'failed', ms: raw.ms, reason: cleanText(raw.reason, CLAIM_LIMITS.reason) } : null;
  }
  const result = raw.state === 'done' ? resultOf(raw.result) : null;
  if (result === null) {
    return null;
  }
  const lookups = isRecord(raw.lookups) && isCount(raw.lookups.allowed) && isCount(raw.lookups.refused) ? { allowed: raw.lookups.allowed, refused: raw.lookups.refused } : null;
  return { ...base, state: 'done', ms: raw.ms, result, lookups, use: parseUsage(raw.use) };
}

export const VERDICT_WORDS = {
  holds: 'holds',
  does_not_hold: "doesn't hold",
  cant_verify: "can't verify",
};

const short = (address) => `${address.slice(0, 4)}…${address.slice(-4)}`;

// a program as one line: its name or address, who can change it and whether its source is verified
export function programLine(p) {
  const label = p.name === null ? `program ${short(p.address)}` : `${p.name} (${short(p.address)})`;
  const change =
    p.upgradeable === false
      ? p.loader === 'native'
        ? "part of Solana itself"
        : "can't be changed"
      : p.upgradeable === true
        ? p.authorityKind === 'wallet'
          ? `can be changed by one wallet (${short(p.authority)})`
          : p.authorityKind === 'multisig' || p.authorityKind === 'governance'
            ? `can be changed by a ${p.authorityName ?? p.authorityKind}`
            : p.authorityKind === 'program' && p.authority !== null
              ? `can be changed by ${p.authorityName ?? `a program-held key (${short(p.authority)})`}`
              : p.authority !== null
                ? `can be changed by ${short(p.authority)}`
                : 'can be changed'
        : 'not read';
  const source = p.verified === 'yes' ? 'source verified' : p.verified === 'no' ? 'source not verified' : 'source unknown';
  return `${label}: ${change}; ${source}`;
}

export function feesLine(f) {
  if (f.moved === 0) {
    return `Fees seen: no SOL moved in the ${f.read} recent trades read`;
  }
  const small = f.recipients.filter((r) => r.share < 50);
  if (small.length === 0) {
    return `Fees seen: SOL moved in ${f.moved} of ${f.read} recent trades, none paid to a fee wallet (fees may stay in the pool until claimed)`;
  }
  return `Fees seen in ${f.moved} of ${f.read} recent trades: ${small.map((r) => `${r.share}% to ${short(r.address)} (${r.trades}×)`).join(', ')}`;
}

// Copy report: the check as plain text, every claim with its verdict, why and evidence
export function launchpadReport(state, now = new Date()) {
  if (state === null) {
    return 'Pyrite launchpad check: none yet';
  }
  const lines = [`Pyrite launchpad check ${now.toISOString()}`, `Checked: ${state.target.name}${state.target.url ? ` (${state.target.url})` : ''}`];
  if (state.state === 'running') {
    lines.push(`Still running (${state.phase})`);
    return lines.join('\n');
  }
  if (state.state === 'failed') {
    lines.push(`Stopped: ${state.reason}`);
    return lines.join('\n');
  }
  const r = state.result;
  lines.push(`Overall: ${r.overall.text}`);
  if (r.overall.chain !== null) {
    lines.push(`Chain: ${r.overall.chain.text}`);
  }
  if (r.summary !== '') {
    lines.push(`Claude: ${r.summary}`);
  }
  lines.push('', 'Claims:');
  if (r.claims.length === 0) {
    lines.push('  none found');
  }
  for (const c of r.claims) {
    lines.push(`  [${VERDICT_WORDS[c.verdict]}] (${CLAIM_LABELS[c.kind]}) "${c.text}"${c.url ? ` (${c.url})` : ''}`);
    if (c.why !== '') {
      lines.push(`      why: ${c.why}${c.by === 'code' ? ' (Pyrite read it on chain)' : ''}`);
    }
    for (const e of c.evidence) {
      lines.push(`      evidence: ${e.url}`);
    }
    if (c.said !== undefined) {
      lines.push(`      Claude said ${VERDICT_WORDS[c.said]} but gave no evidence Pyrite saw`);
    }
  }
  if (r.programs.length > 0) {
    lines.push('', 'Programs:');
    for (const p of r.programs) {
      lines.push(`  ${programLine(p)} [${p.address}]${p.repo ? ` repo ${p.repo}` : ''}`);
    }
  }
  for (const f of r.fees) {
    lines.push('', `${feesLine(f)} [program ${f.program}]`);
    for (const rcp of f.recipients) {
      lines.push(`  ${rcp.address}: ${rcp.share}% median, in ${rcp.trades} trades`);
    }
  }
  if (r.wallets.length > 0) {
    lines.push('', `Wallets in the site's code: ${r.wallets.map((w) => `${w.address} (${w.mentions}×)`).join(', ')}`);
  }
  if (r.audits.length > 0) {
    lines.push('', `Audits: ${r.audits.map((a) => `${a.name} ${a.url}`).join('; ')}`);
  }
  if (r.flags.length > 0) {
    lines.push('', `Red flags: ${r.flags.join('; ')}`);
  }
  lines.push('', `Pages read: ${r.pages.map((p) => `${p.url} (${p.status})`).join(', ') || 'none'}`);
  if (r.chainFailed !== null) {
    lines.push(`Chain read cut short: ${r.chainFailed}`);
  }
  lines.push(`Claude: ${r.claude}${state.lookups ? `, ${state.lookups.allowed} web lookups` : ''}${state.ran ? `, ${state.ran}` : ''}; ${Math.round(state.ms / 1000)} s`);
  return lines.join('\n');
}
