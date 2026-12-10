// The name check (0.3.26, remade): one fast
// question, pressed on the pill with no search needed first: is the animal, figure or mascot in the coin's picture
// really called what the coin says? Its own agent with its own answer, apart from the story check: `same` (a source
// outside coin pages calls the subject by the coin's name), `different` (it has a real name, given), `unknown`, or
// `no_subject` (a picture made for the coin), with the pages that name it as links, each only when the check saw that
// address. Read here by the background (the answer) and by the pill, panel and popup (the state kept per coin).
import { isPublicKey } from './base58.js';
import { parseUsage } from './deep-protocol.js';
import { safeHttpUrl } from './deep-result.js';
import { cleanText } from './text.js';

export const NAME_LIMITS = {
  subject: 80,
  name: 60,
  why: 140,
  proof: 3,
  url: 2048,
  reason: 120,
};

export const NAME_MATCHES = ['same', 'different', 'unknown', 'no_subject'];

// the progress shown before Claude's first lookup: the picture and Yandex being read, then Claude starting
export const NAME_PHASES = ['picture', 'claude'];

// Query parts that only track who shared a link: dropped before two addresses are compared
const TRACKING_RE = /^_?(?:utm_[a-z0-9_]*|fbclid|gclid|yclid|ysclid|igshid|igsh|mibextid|ref_src|ref_url|si)$/i;

// The link guard's key (0.3.18): an address as the check saw it and as the answer copies it compare equal when they
// name the same page: http or https, the host without www., m. or mobile., twitter.com, fxtwitter's mirrors and its
// API (api.fxtwitter.com, where the bridge reads X from) as x.com, old., new. and np.reddit.com as reddit.com, no
// #part, no tracking query parts and no trailing slash; 0.3.19: a Flickr photo seen from inside an album or the
// photostream, flickr.com/photos/<user>/<id>/in/…, as the photo's own address. Null for anything that is not an http
// or https address. The bridge's linkKey is the same function; a unit test keeps them giving the same keys.
export function linkKey(raw) {
  let u;
  try {
    u = typeof raw === 'string' && raw.length <= NAME_LIMITS.url ? new URL(raw.trim()) : null;
  } catch {
    return null;
  }
  if (u === null || (u.protocol !== 'https:' && u.protocol !== 'http:') || u.hostname === '') {
    return null;
  }
  const host = u.hostname
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^(?:www|m|mobile)\./, '')
    .replace(/^(?:twitter\.com|fxtwitter\.com|api\.fxtwitter\.com|vxtwitter\.com|fixupx\.com)$/, 'x.com')
    .replace(/^(?:old|new|np)\.reddit\.com$/, 'reddit.com');
  const path = u.pathname.replace(/\/+$/, '');
  const page = host === 'flickr.com' ? path.replace(/^(\/photos\/[^/]+\/\d+)\/in(?:\/.*)?$/, '$1') : path;
  const query = [...u.searchParams]
    .filter(([key]) => !TRACKING_RE.test(key))
    .map(([key, value]) => `${key}=${value}`)
    .join('&');
  return `${host}${u.port === '' ? '' : `:${u.port}`}${page}${query === '' ? '' : `?${query}`}`;
}

const hostOf = (url) => new URL(url).hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '');

// the proof pages kept: http or https, seen by the check (the link guard), each once, NAME_LIMITS.proof at most
function proofPages(raw, seen) {
  const out = [];
  for (const page of Array.isArray(raw) ? raw : []) {
    if (out.length >= NAME_LIMITS.proof) {
      break;
    }
    const url = typeof page === 'object' && page !== null && typeof page.url === 'string' && page.url.length <= NAME_LIMITS.url ? safeHttpUrl(page.url.trim()) : null;
    if (url !== null && seen(url) && !out.some((kept) => kept.url === url)) {
      out.push({ url, host: hostOf(url) });
    }
  }
  return out;
}

// Claude's answer, read: { match, subject, realName, why, proof, guess? }; null when it is not one. The rule: `same`
// and `different` stand only on a proof page the check saw; without one the answer is `unknown`, and the name Claude
// gave is kept as its guess. `different` needs a real name.
export function parseNameAnswer(output, seen) {
  if (typeof output !== 'object' || output === null || Array.isArray(output) || !NAME_MATCHES.includes(output.match)) {
    return null;
  }
  const proof = proofPages(output.proof, seen);
  const realName = cleanText(output.real_name, NAME_LIMITS.name);
  const said = output.match === 'different' && realName === '' ? 'unknown' : output.match;
  const firm = said === 'same' || said === 'different';
  const match = firm && proof.length === 0 ? 'unknown' : said;
  return {
    match,
    subject: cleanText(output.subject, NAME_LIMITS.subject),
    realName: match === 'same' || match === 'different' ? realName : '',
    why: cleanText(output.why, NAME_LIMITS.why),
    proof,
    ...(firm &&
      match === 'unknown' && {
        guess: {
          match: said,
          name: realName,
        },
      }),
  };
}

// an answer as the state keeps it, read again; null when any part is wrong
function storedAnswer(raw) {
  if (typeof raw !== 'object' || raw === null || !NAME_MATCHES.includes(raw.match) || !Array.isArray(raw.proof)) {
    return null;
  }
  const proof = [];
  for (const page of raw.proof.slice(0, NAME_LIMITS.proof)) {
    const url = typeof page === 'object' && page !== null && typeof page.url === 'string' ? safeHttpUrl(page.url) : null;
    if (url === null) {
      return null;
    }
    proof.push({ url, host: hostOf(url) });
  }
  const guess = typeof raw.guess === 'object' && raw.guess !== null && (raw.guess.match === 'same' || raw.guess.match === 'different') ? raw.guess : null;
  return {
    match: raw.match,
    subject: cleanText(raw.subject, NAME_LIMITS.subject),
    realName: cleanText(raw.realName, NAME_LIMITS.name),
    why: cleanText(raw.why, NAME_LIMITS.why),
    proof,
    ...(guess !== null && {
      guess: {
        match: guess.match,
        name: cleanText(guess.name, NAME_LIMITS.name),
      },
    }),
  };
}

const isNonNegative = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;

const STEP_KINDS = ['search', 'read'];

const isWholeCount = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
function nameLookups(raw) {
  return typeof raw === 'object' && raw !== null && isWholeCount(raw.allowed) && isWholeCount(raw.refused)
    ? {
        allowed: raw.allowed,
        refused: raw.refused,
      }
    : null;
}

// One coin's name check as the session keeps it (`name.<mint>`):
//   running  { mint, startedAt, ran?, state, phase, step }   phase: NAME_PHASES; step: Claude's last lookup or null
//   failed   { mint, startedAt, ran?, state, ms, reason }
//   done     { mint, startedAt, ran?, state, ms, coin, result, yandex, lookups, use }   coin: the name checked
// `yandex` is 'answered' or why Yandex did not answer; null when any part is wrong.
export function parseNameState(raw) {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const rec = raw;
  if (typeof rec.mint !== 'string' || !isPublicKey(rec.mint) || !isNonNegative(rec.startedAt)) {
    return null;
  }
  const base = {
    mint: rec.mint,
    startedAt: rec.startedAt,
  };
  if (typeof rec.ran === 'string' && rec.ran !== '') {
    base.ran = cleanText(rec.ran, 40);
  }
  if (rec.state === 'running') {
    const step = typeof rec.step === 'object' && rec.step !== null ? rec.step : null;
    const stepText = step === null ? '' : cleanText(step.text, 100);
    if (!NAME_PHASES.includes(rec.phase) || (rec.step !== null && (step === null || !STEP_KINDS.includes(step.kind) || stepText === ''))) {
      return null;
    }
    return {
      ...base,
      state: 'running',
      phase: rec.phase,
      step:
        step === null
          ? null
          : {
              kind: step.kind,
              text: stepText,
            },
    };
  }
  if (!isNonNegative(rec.ms)) {
    return null;
  }
  if (rec.state === 'failed') {
    return typeof rec.reason === 'string'
      ? {
          ...base,
          state: 'failed',
          ms: rec.ms,
          reason: cleanText(rec.reason, NAME_LIMITS.reason),
        }
      : null;
  }
  const result = rec.state === 'done' && typeof rec.yandex === 'string' ? storedAnswer(rec.result) : null;
  if (result === null) {
    return null;
  }
  return {
    ...base,
    state: 'done',
    ms: rec.ms,
    coin: cleanText(rec.coin, NAME_LIMITS.name),
    result,
    yandex: cleanText(rec.yandex, 40) || 'answered',
    lookups: nameLookups(rec.lookups),
    use: parseUsage(rec.use),
  };
}
