// The launchpad check's verdicts (0.3.30): every claim gets one, holds, doesn't hold or can't verify, with its why and
// its evidence. Two kinds Pyrite settles from its own chain read, before Claude is asked and whatever Claude says:
//   - immutable ("can't be changed", "no admin keys"): doesn't hold when a program it runs on can still be upgraded;
//     holds when every one was read and none can
//   - open source ("verified", "open source"): holds when OtterSec matched one of its programs' build to public source
// The rest are Claude's, under the deep check's link guard: a holds or doesn't hold stands only with evidence Pyrite
// saw (one of its own chain facts by id, or an address this check read or the bridge saw come back); without that it is
// shown as can't verify, with what Claude said beside it.
import { CLAIM_KINDS, CLAIM_LIMITS, VERDICTS } from '../../shared/launchpad-state.js';
import { linkKey } from '../../shared/name-state.js';
import { safeHttpUrl } from '../../shared/deep-result.js';
import { cleanText } from '../../shared/text.js';

const short = (address) => `${address.slice(0, 4)}…${address.slice(-4)}`;

export const solscanAccount = (address) => `https://solscan.io/account/${address}`;

export const ottersecStatus = (address) => `https://verify.osec.io/status/${address}`;

// The programs a launchpad's claims are about: the ones its coin or Pyrite knows it by, else the two its code names most
export function corePrograms(programs) {
  const named = programs.filter((p) => p.from === 'coin' || p.from === 'known');
  return named.length > 0 ? named : programs.slice(0, 2);
}

const label = (p) => p.name ?? `program ${short(p.address)}`;

const holderText = (p) =>
  p.authorityKind === 'wallet'
    ? `one wallet (${short(p.authority)})`
    : p.authorityKind === 'multisig' || p.authorityKind === 'governance'
      ? (p.authorityName ?? `a ${p.authorityKind}`)
      : p.authority === null
        ? 'its upgrade key'
        : p.authorityKind === 'program'
          ? (p.authorityName ?? `a program-held key (${short(p.authority)})`)
          : `the key ${short(p.authority)}`;

// The verdicts Pyrite's chain read settles, by claim id: Map id → { verdict, by: 'code', why, evidence }
export function codeVerdicts(claims, programs) {
  const core = corePrograms(programs);
  const out = new Map();
  if (core.length === 0) {
    return out;
  }
  const changeable = core.filter((p) => p.upgradeable === true);
  const allRead = core.every((p) => p.upgradeable !== null);
  const verified = core.filter((p) => p.verified === 'yes');
  for (const claim of claims) {
    if (claim.kind === 'immutable') {
      if (changeable.length > 0) {
        const p = changeable[0];
        out.set(claim.id, {
          verdict: 'does_not_hold',
          by: 'code',
          why: cleanText(`${label(p)} can still be changed by ${holderText(p)}`, CLAIM_LIMITS.why),
          evidence: changeable.slice(0, CLAIM_LIMITS.evidence).map((c) => ({ label: label(c), url: solscanAccount(c.address) })),
        });
      } else if (allRead) {
        out.set(claim.id, {
          verdict: 'holds',
          by: 'code',
          why: cleanText(`${core.length === 1 ? label(core[0]) : `All ${core.length} of its programs`} can no longer be changed`, CLAIM_LIMITS.why),
          evidence: core.slice(0, CLAIM_LIMITS.evidence).map((c) => ({ label: label(c), url: solscanAccount(c.address) })),
        });
      }
    }
    if (claim.kind === 'open_source' && verified.length > 0) {
      const p = verified[0];
      out.set(claim.id, {
        verdict: 'holds',
        by: 'code',
        why: cleanText(`OtterSec matched ${label(p)}'s build to its public source`, CLAIM_LIMITS.why),
        evidence: [
          { label: 'OtterSec record', url: ottersecStatus(p.address) },
          ...(p.repo === null ? [] : [{ label: 'source', url: p.repo }]),
        ],
      });
    }
  }
  return out;
}

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

// Claude's structured answer, as the bridge passed it on: null when it is not the shape asked for
export function readAnswer(raw) {
  if (!isRecord(raw) || !Array.isArray(raw.claims)) {
    return null;
  }
  const evidence = (list) =>
    (Array.isArray(list) ? list : [])
      .filter(isRecord)
      .slice(0, CLAIM_LIMITS.evidence + 2)
      .map((e) => ({ fact: typeof e.fact === 'string' ? e.fact.trim() : null, url: typeof e.url === 'string' ? e.url.trim() : null }));
  const claims = raw.claims
    .filter((c) => isRecord(c) && typeof c.id === 'string' && VERDICTS.includes(c.verdict))
    .slice(0, CLAIM_LIMITS.claims + 4)
    .map((c) => ({ id: c.id.trim(), verdict: c.verdict, why: cleanText(c.why, CLAIM_LIMITS.why), evidence: evidence(c.evidence) }));
  const found = (Array.isArray(raw.found_claims) ? raw.found_claims : [])
    .filter((c) => isRecord(c) && CLAIM_KINDS.includes(c.kind) && VERDICTS.includes(c.verdict) && typeof c.url === 'string')
    .slice(0, CLAIM_LIMITS.found)
    .map((c) => ({ kind: c.kind, text: cleanText(c.text, CLAIM_LIMITS.text), url: c.url.trim(), verdict: c.verdict, why: cleanText(c.why, CLAIM_LIMITS.why), evidence: evidence(c.evidence) }))
    .filter((c) => c.text !== '');
  const audits = (Array.isArray(raw.audits) ? raw.audits : [])
    .filter((a) => isRecord(a) && typeof a.url === 'string')
    .slice(0, CLAIM_LIMITS.audits)
    .map((a) => ({ name: cleanText(a.auditor, CLAIM_LIMITS.name) || 'audit', url: a.url.trim() }));
  const flags = (Array.isArray(raw.red_flags) ? raw.red_flags : []).map((f) => cleanText(f, CLAIM_LIMITS.flag)).filter((f) => f !== '').slice(0, CLAIM_LIMITS.flags);
  return { claims, found, audits, flags, summary: cleanText(raw.summary, CLAIM_LIMITS.summary) };
}

// Claude's evidence as chips: a fact id becomes the chain read's own link for it, a URL stands only when this check
// saw it. `facts`: Map id → { label, url }; `isSeen(url)`
function chips(list, facts, isSeen) {
  const out = [];
  for (const e of list) {
    const fact = e.fact !== null ? facts.get(e.fact) : undefined;
    const url = fact === undefined && e.url !== null ? safeHttpUrl(e.url) : null;
    const chip = fact !== undefined ? fact : url !== null && isSeen(url) ? { label: chipLabel(url), url } : null;
    if (chip !== null && !out.some((c) => linkKey(c.url) === linkKey(chip.url))) {
      out.push(chip);
    }
  }
  return out.slice(0, CLAIM_LIMITS.evidence);
}

function chipLabel(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '').slice(0, 40);
  } catch {
    return 'link ↗';
  }
}

// a verdict Claude gave: holds and doesn't hold need evidence Pyrite saw, else it is shown as can't verify
function guarded(verdict, why, evidence) {
  if (verdict !== 'cant_verify' && evidence.length === 0) {
    return { verdict: 'cant_verify', by: 'none', why: why === '' ? 'No evidence Pyrite saw' : why, evidence, said: verdict };
  }
  return { verdict, by: verdict === 'cant_verify' && why === '' ? 'none' : 'claude', why, evidence };
}

// The final claims: each found claim with Pyrite's settled verdict, else Claude's (guarded), else can't verify; then
// the claims Claude found on pages this check saw (guarded the same way). `answer` null: Claude was not asked or did not
// answer, so every claim Pyrite did not settle is can't verify.
export function mergeVerdicts(claims, settled, answer, facts, isSeen) {
  const byId = new Map((answer?.claims ?? []).map((c) => [c.id, c]));
  const out = claims.map((claim) => {
    const own = settled.get(claim.id);
    if (own !== undefined) {
      return { ...claim, ...own };
    }
    const said = byId.get(claim.id);
    if (said === undefined) {
      return { ...claim, verdict: 'cant_verify', by: 'none', why: answer === null ? 'Not checked: Claude was not asked' : 'Claude gave no verdict', evidence: [] };
    }
    return { ...claim, ...guarded(said.verdict, said.why, chips(said.evidence, facts, isSeen)) };
  });
  const known = new Set(out.map((c) => c.text.toLowerCase()));
  let n = out.length;
  for (const f of answer?.found ?? []) {
    const url = safeHttpUrl(f.url);
    if (url === null || !isSeen(url) || known.has(f.text.toLowerCase())) {
      continue;
    }
    known.add(f.text.toLowerCase());
    n += 1;
    out.push({ id: `c${n}`, kind: f.kind, text: f.text, url, from: 'claude', ...guarded(f.verdict, f.why, chips(f.evidence, facts, isSeen)) });
  }
  return out;
}

// Audits Claude named, each on a page this check saw
export function seenAudits(answer, isSeen) {
  return (answer?.audits ?? [])
    .map((a) => ({ name: a.name, url: safeHttpUrl(a.url) }))
    .filter((a) => a.url !== null && isSeen(a.url));
}

// One line for all the claims: "6 claims: 2 hold, 1 doesn't, 3 can't be verified", red when any doesn't hold, green
// when every one holds, grey otherwise
export function overallLine(claims) {
  if (claims.length === 0) {
    return { tone: 'grey', text: 'No claims found on its pages' };
  }
  const count = (v) => claims.filter((c) => c.verdict === v).length;
  const holds = count('holds');
  const not = count('does_not_hold');
  const cant = count('cant_verify');
  const parts = [
    ...(holds > 0 ? [`${holds} ${holds === 1 ? 'holds' : 'hold'}`] : []),
    ...(not > 0 ? [`${not} ${not === 1 ? "doesn't" : "don't"}`] : []),
    ...(cant > 0 ? [`${cant} can't be verified`] : []),
  ];
  return {
    tone: not > 0 ? 'red' : holds === claims.length ? 'green' : 'grey',
    text: `${claims.length} ${claims.length === 1 ? 'claim' : 'claims'}: ${parts.join(', ')}`,
  };
}

// One line for who can change its programs: red when one wallet can, amber for a multisig, a DAO or another key, green
// when none can; null when none was read
export function chainLine(programs) {
  const core = corePrograms(programs).filter((p) => p.upgradeable !== null);
  if (core.length === 0) {
    return null;
  }
  const wallet = core.find((p) => p.upgradeable === true && p.authorityKind === 'wallet');
  if (wallet !== undefined) {
    return { tone: 'red', text: `${label(wallet)} can be changed by one wallet` };
  }
  const other = core.find((p) => p.upgradeable === true);
  if (other !== undefined) {
    return { tone: 'amber', text: `${label(other)} can be changed by ${holderText(other)}` };
  }
  return { tone: 'green', text: core.length === 1 ? `${label(core[0])} can no longer be changed` : `Its ${core.length} programs can no longer be changed` };
}
