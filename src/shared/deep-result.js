import { PROGRESS_KINDS } from './deep-protocol.js';
import { cleanText } from './text.js';
import { DAY_MS } from './time.js';

// 0.3.26, narrative first: the deep check's answer is
// one thing, whether the coin's story is true: the situation in a line or two, a verdict, why (for a verdict that needs
// it), the pages that hold the proof, and when the news came out. Nothing about the coin: no tie to the story, no
// scores, no tech, no red flags, no fees. This file reads Claude's answer and the answer as the session keeps it.

export function safeHttpUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  return (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.hostname === ''
    ? null
    : parsed.href;
}

export const DEEP_LIMITS = {
  summary: 200,
  why: 140,
  proof: 3,
  url: 2048,
  step: 80,
};

// true, partly_true and false are the three answers; no_proof ("No proof yet") and shady_sources ("Shady sources
// only") are the two picked in place of "unproven"; no_story is a coin with nothing to check
export const VERDICTS = ['true', 'partly_true', 'false', 'no_proof', 'shady_sources', 'no_story'];

// what a proof page is, by Claude's word: the subject's own post or page, an official page, an established outlet, or
// anything else
export const PROOF_KINDS = ['own', 'official', 'press', 'unknown'];

// a proof site registered fewer days ago than this is brand new
export const NEW_SITE_DAYS = 90;

export const hostOf = (url) => new URL(url).hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '');

// The proof pages kept: those with an http or https address the check saw (`seen`, the link guard: an address Claude
// made up gets no link), at most DEEP_LIMITS.proof, each once
function proofPages(raw, seen) {
  const out = [];
  if (!Array.isArray(raw)) {
    return out;
  }
  for (const page of raw) {
    if (out.length >= DEEP_LIMITS.proof) {
      break;
    }
    const url = typeof page === 'object' && page !== null ? page.url : null;
    const clean = typeof url === 'string' && url.length <= DEEP_LIMITS.url ? safeHttpUrl(url.trim()) : null;
    if (clean === null || !seen(clean) || out.some((kept) => kept.url === clean)) {
      continue;
    }
    out.push({
      url: clean,
      kind: PROOF_KINDS.includes(page.kind) ? page.kind : 'unknown',
      host: hostOf(clean),
    });
  }
  return out;
}

// a page that proves nothing alone: one Claude could not place, or one on a site registered days ago
const isWeak = (page) => page.kind === 'unknown' || (typeof page.ageDays === 'number' && page.ageDays < NEW_SITE_DAYS);

// The rule over Claude's verdict: false only with proof ("nothing found" was how fresh news got
// called false), true or partly true only with a proof page the check saw, and a story only unknown or brand-new sites
// carry is "Shady sources only"
export function ruledVerdict(said, proof) {
  if (said === 'false' && proof.length === 0) {
    return 'no_proof';
  }
  if (said === 'true' || said === 'partly_true') {
    return proof.length === 0 ? 'no_proof' : proof.every(isWeak) ? 'shady_sources' : said;
  }
  return said;
}

// The news date (0.3.4): when the news the story is about first came out, a day ("2025-10-20") or a month ("2025-10").
// Dropped when it is no such date, before 1990, or more than a day after the check.
const NEWS_DATE_RE = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/;

const NEWS_DATE_FIRST_YEAR = 1990;

export function parseNewsDate(raw, checkedAt) {
  if (typeof raw !== 'object' || !raw || typeof raw.date !== 'string') {
    return null;
  }
  const match = NEWS_DATE_RE.exec(raw.date.trim());
  if (match === null) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = match[3] === undefined ? 1 : Number(match[3]);
  const start = Date.UTC(year, month - 1, day);
  // a date that does not exist (Feb 30, Apr 31, day 0, month 0 or 13) rolls over into another month
  return year < NEWS_DATE_FIRST_YEAR || new Date(start).getUTCMonth() !== month - 1 || !(start - checkedAt <= DAY_MS)
    ? null
    : {
        date: match[0],
        precision: match[3] === undefined ? 'month' : 'day',
        why: cleanText(raw.why, DEEP_LIMITS.why),
      };
}

export function parseStep(kind, text) {
  const clean = cleanText(text, DEEP_LIMITS.step);
  return PROGRESS_KINDS.includes(kind) && clean !== ''
    ? {
        kind,
        text: clean,
      }
    : null;
}

// Claude's answer, read: { verdict, said?, summary, why, proof, newsDate?, caAt? }; null when it is not one.
// `said` is Claude's own verdict, kept only when the rule changed it. `caAt` is the page Claude says shows the coin's
// address, kept only when the check saw that page: the background reads the page itself before anything is shown.
export function parseStoryAnswer(output, seen, now) {
  if (typeof output !== 'object' || output === null || Array.isArray(output) || !VERDICTS.includes(output.verdict)) {
    return null;
  }
  const proof = proofPages(output.proof, seen);
  const verdict = ruledVerdict(output.verdict, proof);
  const newsDate = parseNewsDate(output.news_date, now);
  const ca =
    typeof output.coin_address_url === 'string' && output.coin_address_url.length <= DEEP_LIMITS.url
      ? safeHttpUrl(output.coin_address_url.trim())
      : null;
  return {
    verdict,
    ...(verdict !== output.verdict && {
      said: output.verdict,
    }),
    summary: cleanText(output.summary, DEEP_LIMITS.summary),
    why: cleanText(output.why, DEEP_LIMITS.why),
    proof,
    ...(newsDate !== null && {
      newsDate,
    }),
    ...(ca !== null &&
      seen(ca) && {
        caAt: ca,
      }),
  };
}

// The answer with each proof site's age (ageOf(host): days since its domain was registered, when known) and the rule
// run again over Claude's own verdict, since a "press" page on a site registered last week proves nothing
export function withAges(result, ageOf) {
  const proof = result.proof.map((page) => {
    const days = ageOf(page.host);
    return typeof days === 'number' && Number.isFinite(days) && days >= 0
      ? {
          ...page,
          ageDays: Math.floor(days),
        }
      : page;
  });
  const said = result.said ?? result.verdict;
  const verdict = ruledVerdict(said, proof);
  const { said: _, ...rest } = result;
  return {
    ...rest,
    verdict,
    ...(verdict !== said && {
      said,
    }),
    proof,
  };
}

// An answer as the session keeps it, read again (checkedAt: when the check ended); null when any part is wrong
export function parseStoredResult(raw, checkedAt) {
  if (
    typeof raw !== 'object' ||
    raw === null ||
    !VERDICTS.includes(raw.verdict) ||
    typeof raw.summary !== 'string' ||
    typeof raw.why !== 'string' ||
    !Array.isArray(raw.proof) ||
    (raw.said !== undefined && !VERDICTS.includes(raw.said))
  ) {
    return null;
  }
  const proof = [];
  for (const page of raw.proof.slice(0, DEEP_LIMITS.proof)) {
    const url = typeof page === 'object' && page !== null && typeof page.url === 'string' ? safeHttpUrl(page.url) : null;
    if (url === null || !PROOF_KINDS.includes(page.kind)) {
      return null;
    }
    proof.push({
      url,
      kind: page.kind,
      host: hostOf(url),
      ...(typeof page.ageDays === 'number' &&
        Number.isFinite(page.ageDays) &&
        page.ageDays >= 0 && {
          ageDays: Math.floor(page.ageDays),
        }),
    });
  }
  const newsDate = parseNewsDate(raw.newsDate, checkedAt);
  const ca = typeof raw.ca === 'object' && raw.ca !== null && typeof raw.ca.url === 'string' ? safeHttpUrl(raw.ca.url) : null;
  return {
    verdict: raw.verdict,
    ...(raw.said !== undefined &&
      raw.said !== raw.verdict && {
        said: raw.said,
      }),
    summary: cleanText(raw.summary, DEEP_LIMITS.summary),
    why: cleanText(raw.why, DEEP_LIMITS.why),
    proof,
    ...(newsDate !== null && {
      newsDate,
    }),
    // the page that shows the coin's address, kept only once Pyrite read the address there itself (deep/proof.js)
    ...(ca !== null && {
      ca: {
        url: ca,
        host: hostOf(ca),
      },
    }),
  };
}
