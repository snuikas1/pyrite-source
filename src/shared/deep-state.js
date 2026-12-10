import { isPublicKey } from './base58.js';
import { LOOKUP_LIMITS, parseUsage } from './deep-protocol.js';
import { parseStep, parseStoredResult } from './deep-result.js';
import { cleanText } from './text.js';

const isWholeCount = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export function parseLookups(raw) {
  if (typeof raw !== 'object' || !raw) {
    return null;
  }
  const lookups = raw;
  return isWholeCount(lookups.allowed) && isWholeCount(lookups.refused)
    ? {
        allowed: lookups.allowed,
        refused: lookups.refused,
      }
    : null;
}

// The bridge's re-ask note (0.3.0): why it asked again (`lookups`: under its floor) and which answer stands
export function parseReask(raw) {
  if (typeof raw !== 'object' || !raw || !Array.isArray(raw.why)) {
    return undefined;
  }
  const why = raw.why.filter((w) => w === 'lookups');
  return why.length === 0 || (raw.kept !== 'first' && raw.kept !== 'second')
    ? undefined
    : {
        why,
        kept: raw.kept,
      };
}

const isNonNegative = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;

// How many checks a press runs (0.3.26): 'one' (the fastest, the default), 'two' (both at once, as
// 0.3.13's vote), 'tiebreak' (one, and a second only when it disagrees with the quick take)
export const CHECK_MODES = ['one', 'two', 'tiebreak'];

export const MAX_CHECKS = 2;

const isBlank = (verdict) => verdict === 'no_proof' || verdict === 'no_story';

// two findings that do not contradict each other: the more careful one stands
const CAREFUL = {
  shady_sources: 0,
  partly_true: 1,
  true: 2,
};

// What a press's checks (in the order they ended) came to, or null when none answered:
//   outcome  'one'    one check answered (the only one, or the other failed)
//            'agree'  two answered, one verdict
//            'lean'   two answered, two verdicts that do not contradict: a check that found nothing beside one that
//                     found something leans on the finding; of true, partly true and shady the more careful stands
//            'split'  true, partly true or shady against false: no one answer stands, both are shown
//   shown    the place of the check whose answer is shown
//   verdict  that answer's verdict, 'split' for a split
export function settleChecks(checks) {
  const done = checks.map((check, at) => ({ check, at })).filter(({ check }) => check.state === 'done');
  if (done.length === 0) {
    return null;
  }
  const [a, b] = done;
  const va = a.check.result.verdict;
  if (b === undefined) {
    return { outcome: 'one', shown: a.at, verdict: va };
  }
  const vb = b.check.result.verdict;
  if (va === vb) {
    return { outcome: 'agree', shown: a.at, verdict: va };
  }
  if (isBlank(va) || isBlank(vb)) {
    // no_proof stands over no_story when both are blank
    const pick = isBlank(va) && isBlank(vb) ? (va === 'no_proof' ? a : b) : isBlank(va) ? b : a;
    return { outcome: 'lean', shown: pick.at, verdict: pick.check.result.verdict };
  }
  if (va !== 'false' && vb !== 'false') {
    const pick = CAREFUL[va] <= CAREFUL[vb] ? a : b;
    return { outcome: 'lean', shown: pick.at, verdict: pick.check.result.verdict };
  }
  return { outcome: 'split', shown: a.at, verdict: 'split' };
}

const OUTCOMES = ['one', 'agree', 'lean', 'split'];

// one check of a done state, read again; null when any part is wrong
function parseCheck(raw, checkedAt) {
  const check = typeof raw === 'object' && raw ? raw : {};
  if (!isNonNegative(check.ms)) {
    return null;
  }
  if (check.state === 'failed' && typeof check.reason === 'string') {
    return {
      state: 'failed',
      ms: check.ms,
      reason: cleanText(check.reason, 120),
    };
  }
  const result = check.state === 'done' ? parseStoredResult(check.result, checkedAt) : null;
  return result === null
    ? null
    : {
        state: 'done',
        ms: check.ms,
        result,
        use: parseUsage(check.use),
        lookups: parseLookups(check.lookups),
        ...(parseReask(check.reask) !== undefined && {
          reask: parseReask(check.reask),
        }),
      };
}

// the quick take (0.3.26): the first glance's answer and when it came, shown until the checked answer replaces it
function parseQuick(raw, checkedAt) {
  if (typeof raw !== 'object' || raw === null || !isNonNegative(raw.ms)) {
    return null;
  }
  const result = parseStoredResult(raw.result, checkedAt);
  return result === null
    ? null
    : {
        ms: raw.ms,
        result,
      };
}

export function modelLabel(model, effort) {
  if (model === null) {
    return;
  }
  const match = /^claude-([a-z]+)-(\d+)-(\d+)$/.exec(model);
  const [, family = '', major, minor] = match ?? [];
  const name = match === null ? model : `${family.charAt(0).toUpperCase()}${family.slice(1)} ${major}.${minor}`;
  return effort === null ? name : `${name} · ${effort}`;
}

// One coin's deep check as the session keeps it (`deep.<mint>`):
//   running  { mint, ticker, startedAt, ran?, state, step?, quick?, second? }   step: the last lookup; quick: the quick
//            take once it is in; second: the tiebreak's second check is running
//   failed   { mint, ticker, startedAt, ran?, state, ms, reason }
//   done     { mint, ticker, startedAt, ran?, state, ms, result, mode, outcome, shown, checks, quick?, limit?, use,
//            lookups, reask? }   result: the answer shown; checks: every check as it ended; quick: the quick take
// null when any part is wrong.
export function parseDeepState(raw) {
  if (typeof raw !== 'object' || !raw) {
    return null;
  }
  const rec = raw;
  if (typeof rec.mint !== 'string' || !isPublicKey(rec.mint) || !isNonNegative(rec.startedAt)) {
    return null;
  }
  const base = {
    mint: rec.mint,
    ticker: typeof rec.ticker === 'string' ? cleanText(rec.ticker, 20) : null,
    startedAt: rec.startedAt,
  };
  if (typeof rec.ran === 'string' && rec.ran !== '') {
    base.ran = cleanText(rec.ran, 40);
  }
  if (rec.state === 'running') {
    const step = rec.step === undefined || rec.step === null ? null : parseStep(rec.step?.kind, rec.step?.text);
    if (rec.step !== undefined && rec.step !== null && step === null) {
      return null;
    }
    const quick = rec.quick === undefined ? undefined : parseQuick(rec.quick, rec.startedAt + (rec.quick?.ms ?? 0));
    if (quick === null) {
      return null;
    }
    return {
      ...base,
      state: 'running',
      ...(step !== null && {
        step,
      }),
      ...(quick !== undefined && {
        quick,
      }),
      ...(rec.second === true && {
        second: true,
      }),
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
          reason: cleanText(rec.reason, 120),
        }
      : null;
  }
  if (rec.state !== 'done' || !Array.isArray(rec.checks) || rec.checks.length < 1 || rec.checks.length > MAX_CHECKS) {
    return null;
  }
  const checkedAt = rec.startedAt + rec.ms;
  const checks = rec.checks.map((check) => parseCheck(check, checkedAt));
  if (checks.some((check) => check === null)) {
    return null;
  }
  const settled = settleChecks(checks);
  const result = parseStoredResult(rec.result, checkedAt);
  if (settled === null || result === null || settled.outcome !== rec.outcome || settled.shown !== rec.shown || !OUTCOMES.includes(rec.outcome)) {
    return null;
  }
  const quick = rec.quick === undefined ? undefined : parseQuick(rec.quick, checkedAt);
  if (quick === null) {
    return null;
  }
  return {
    ...base,
    state: 'done',
    ms: rec.ms,
    result,
    mode: CHECK_MODES.includes(rec.mode) ? rec.mode : 'one',
    outcome: settled.outcome,
    shown: settled.shown,
    checks,
    ...(quick !== undefined && {
      quick,
    }),
    ...(LOOKUP_LIMITS.includes(rec.limit) && {
      limit: rec.limit,
    }),
    use: parseUsage(rec.use),
    lookups: parseLookups(rec.lookups),
    ...(parseReask(rec.reask) !== undefined && {
      reask: parseReask(rec.reask),
    }),
  };
}
