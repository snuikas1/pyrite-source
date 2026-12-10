import { QUICK_EFFORT, QUICK_LOOKUPS, parseUsage } from '../../shared/deep-protocol.js';
import { parseStep, parseStoryAnswer, withAges } from '../../shared/deep-result.js';
import { modelLabel, parseDeepState, parseLookups, parseReask, settleChecks } from '../../shared/deep-state.js';
import { linkKey } from '../../shared/name-state.js';
import {
  DEEP_CHECKS_KEY,
  DEEP_EFFORT_KEY,
  DEEP_MODEL_KEY,
  DEEP_OPTION_KEYS,
  checksMode,
  deepKey,
  deepOptions,
  deepPicks,
  lookupLimit,
  offeredPicks,
} from '../../shared/storage.js';
import { bridge, localStore, scanCtx } from '../state.js';
import { evidenceHash, keepDeep } from './history.js';
import { keepCoin } from '../kept.js';
import { logVerdict } from '../scoreboard.js';
import { scoreboardTick } from '../scoreboard-tick.js';
import { addressShown, proofAges } from './proof.js';
import { deepCheckInput, inputLinks } from './request.js';
import { browser } from 'wxt/browser';

// One deep check at a time, across all tabs and the popup: a request for another coin meanwhile fails with
// 'deep busy'; one for the same coin follows the running one.
// 0.3.26, narrative first: a press asks one thing, whether the coin's story is true. It runs
//   - a quick take: the same question with QUICK_LOOKUPS lookups at low effort, shown as soon as it is in and replaced
//     by the checked answer;
//   - the check itself, and by the popup's Checks setting (deep-state.js CHECK_MODES) a second one: never ('one', the
//     default), at once ('two'), or only when the first check's verdict is not the quick take's ('tiebreak').
// Each is a bridge check of its own (`<id>-1`, `<id>-2`, `<id>-q`). What two checks come to is settleChecks'.
export let runningDeep = null;

export const sessionStore = browser.storage.session;

export async function storedDeep(mint) {
  return parseDeepState((await sessionStore.get(deepKey(mint)).catch(() => ({})))[deepKey(mint)]);
}

// how long a tiebreak waits for a quick take that is slower than the check itself
const QUICK_WAIT_MS = 15_000;

export async function runDeep(record, notify) {
  const mint = record.mint;
  const base = {
    mint,
    ticker: record.ticker,
    startedAt: Date.now(),
    ran: modelLabel(bridge.model, bridge.effort),
  };
  const evidence = record.bundle;
  if (runningDeep !== null && runningDeep.mint === mint) {
    // 0.3.25: a press for the coin whose check is running, from another page: that page follows the check from here on
    runningDeep.follow(notify);
    return;
  }
  const refusal =
    runningDeep === null ? (bridge.switchedOn ? (evidence === null ? 'no evidence' : null) : 'off') : 'deep busy';
  const id = `deep-${crypto.randomUUID()}`;
  const job = {
    mint,
    id,
    // every bridge check started so far, for the cancel
    ids: [],
    cancelled: false,
    // the pages told of each state (0.3.25: the one that pressed, and any that pressed while it ran)
    notifies: [notify],
    follow: () => {},
  };
  if (refusal === null) {
    runningDeep = job;
  }
  const previous = await storedDeep(mint);
  let writes = Promise.resolve();
  const tell = (to, state) => {
    try {
      to(mint, state);
    } catch {}
  };
  const publish = (state) => {
    const write = writes.then(async () => {
      await (
        state === null
          ? sessionStore.remove(deepKey(mint))
          : sessionStore.set({
              [deepKey(mint)]: state,
            })
      ).catch(() => {});
      // 0.3.25: an answer that is in counts among the coins the session keeps (kept.js)
      if (state !== null && state.state !== 'running') {
        void keepCoin(sessionStore, 'deep', deepKey, mint);
      }
      for (const to of job.notifies) {
        tell(to, state);
      }
    });
    writes = write.catch(() => {});
    return write;
  };
  // a page that joins: told the state as it stands, in turn with the writes, so no later state reaches it first
  job.follow = (to) => {
    if (job.notifies.includes(to)) {
      return;
    }
    job.notifies.push(to);
    writes = writes
      .then(async () => {
        const state = await storedDeep(mint);
        if (state !== null) {
          tell(to, state);
        }
      })
      .catch(() => {});
  };
  if (refusal !== null || evidence === null) {
    const failedState = {
      ...base,
      state: 'failed',
      ms: 0,
      reason: refusal ?? 'no evidence',
    };
    return previous === null || previous.state === 'failed' ? publish(failedState) : notify(mint, failedState);
  }
  await publish({
    ...base,
    state: 'running',
  });
  // the running state's parts: the last lookup of the check followed, the quick take (or, in a tiebreak, the first
  // check's answer) and whether a second check runs after the first
  let step = null;
  let quick = null;
  let second = false;
  // 0.3.25: the check stopped on an error or is over: nothing running is shown after its last state
  let stopped = false;
  const publishLive = () => {
    if (stopped || job.cancelled) {
      return;
    }
    void publish({
      ...base,
      state: 'running',
      ...(step !== null && {
        step,
      }),
      ...(quick !== null && {
        quick,
      }),
      ...(second && {
        second: true,
      }),
    });
  };
  // the checks as they ended, in that order: { check, byBridge }, `check` as the state keeps it, `byBridge` when the
  // bridge's own reply failed it (not an answer that could not be read)
  const ended = [];
  let input = '';
  let limit = 24;
  let mode = 'one';
  let picks = {
    model: null,
    effort: null,
  };
  try {
    const stored = await localStore
      .get([...Object.values(DEEP_OPTION_KEYS), DEEP_MODEL_KEY, DEEP_EFFORT_KEY, DEEP_CHECKS_KEY])
      .catch(() => ({}));
    const options = deepOptions(stored);
    mode = checksMode(stored[DEEP_CHECKS_KEY]);
    // the popup's Model and Effort picks (0.3.2), as far as the bridge offers them; the rest runs on its defaults
    picks = offeredPicks(deepPicks(stored), bridge);
    const ran = modelLabel(picks.model ?? bridge.model, picks.effort ?? bridge.effort);
    if (ran !== base.ran) {
      base.ran = ran;
      publishLive();
    }
    const extras = record.extras;
    // 0.3.25: a side read that stops on an error counts as not read, never as a failed check
    let social = null;
    try {
      social = extras ? await extras.social() : null;
    } catch {}
    limit = lookupLimit(options);
    const now = Date.now();
    input = deepCheckInput(mint, evidence, record.story ?? '', { lookups: limit, mode: 'check', social, now });
    const quickInput = deepCheckInput(mint, evidence, record.story ?? '', { lookups: QUICK_LOOKUPS, mode: 'quick', social, now });
    // the link guard: an address is seen when the input carries it, or the bridge saw it come back from a search or a
    // page read (its `seen`, the answer's addresses it saw)
    const inputKeys = inputLinks(input)
      .map(linkKey)
      .filter((key) => key !== null);
    const seenBy = (reply) => {
      const keys = new Set([...inputKeys, ...(Array.isArray(reply.seen) ? reply.seen.map(linkKey).filter((key) => key !== null) : [])]);
      return (url) => keys.has(linkKey(url));
    };
    // an answer read, then checked by Pyrite itself: its proof sites' ages (the rule runs again with them) and the
    // page said to show the coin's address (kept only when that page really does)
    const readAnswer = async (reply) => {
      const parsed = parseStoryAnswer(reply.structured_output, seenBy(reply), Date.now());
      if (parsed === null) {
        return null;
      }
      const { caAt, ...answer } = parsed;
      const [ageOf, ca] = await Promise.all([
        proofAges(scanCtx, answer.proof).catch(() => () => undefined),
        caAt === undefined ? null : addressShown(scanCtx, caAt, mint, extras?.own ?? {}).catch(() => null),
      ]);
      return {
        ...withAges(answer, ageOf),
        ...(ca !== null && {
          ca,
        }),
      };
    };
    const failedCheck = (reason, byBridge) => ({
      check: {
        state: 'failed',
        ms: Date.now() - base.startedAt,
        reason,
      },
      byBridge,
    });
    // which check the running state follows: the first still running
    const over = [false, false];
    let followed = 0;
    const runCheck = async (i) => {
      const one = `${id}-${i + 1}`;
      job.ids.push(one);
      const stream = {
        step: (kind, text) => {
          const parsed = parseStep(kind, text);
          if (parsed !== null && i === followed) {
            step = parsed;
            publishLive();
          }
        },
        item: () => {},
      };
      // a bridge that throws (its port gone) stops the whole press as an error; an answer that cannot be read fails
      // only this check
      const reply = job.cancelled ? { type: 'failed', id: one, reason: 'cancelled' } : await bridge.deep(one, input, limit, stream, picks);
      let out;
      try {
        if (reply.type !== 'deep_result') {
          out = failedCheck(reply.reason, true);
        } else {
          const result = await readAnswer(reply);
          const reask = parseReask(reply.reask);
          out =
            result === null
              ? failedCheck('unreadable', false)
              : {
                  check: {
                    state: 'done',
                    ms: Date.now() - base.startedAt,
                    result,
                    use: parseUsage(reply.usage),
                    lookups: parseLookups(reply.lookups),
                    ...(reask !== undefined && {
                      reask,
                    }),
                  },
                  byBridge: false,
                };
        }
      } catch {
        // 0.3.25: an answer whose reading stops on an error is an unreadable one, and the other check's stands
        out = failedCheck('unreadable', false);
      }
      over[i] = true;
      ended.push(out);
      if (i === followed && !over[1 - i]) {
        followed = 1 - i;
      }
      return out;
    };
    const first = runCheck(0);
    first.catch(() => {});
    // the quick take: its own bridge check, on the check's model at low effort. One that fails is simply not shown.
    const quickId = `${id}-q`;
    job.ids.push(quickId);
    const quickTake = (async () => {
      try {
        const reply = await bridge.deep(quickId, quickInput, QUICK_LOOKUPS, undefined, { model: picks.model, effort: bridge.efforts?.includes(QUICK_EFFORT) ? QUICK_EFFORT : null });
        if (reply.type !== 'deep_result') {
          return null;
        }
        const result = await readAnswer(reply);
        if (result === null) {
          return null;
        }
        const taken = {
          ms: Date.now() - base.startedAt,
          result,
        };
        // shown only while no check has answered
        if (!ended.some(({ check }) => check.state === 'done')) {
          quick = taken;
          publishLive();
        }
        return taken;
      } catch {
        return null;
      }
    })();
    const both = mode === 'two' ? runCheck(1) : null;
    both?.catch(() => {});
    const firstOut = await first;
    let quickKept = null;
    if (both !== null) {
      // the first check's answer stands in for the quick take while the other still runs
      if (firstOut.check.state === 'done' && !over[1]) {
        quick = { ms: firstOut.check.ms, result: firstOut.check.result };
        second = true;
        step = null;
        publishLive();
      }
      await both;
    } else if (mode === 'tiebreak' && firstOut.check.state === 'done' && !job.cancelled) {
      const taken = await Promise.race([quickTake, scanCtx.sleep(QUICK_WAIT_MS).then(() => null)]);
      if (taken !== null && taken.result.verdict !== firstOut.check.result.verdict) {
        quick = { ms: firstOut.check.ms, result: firstOut.check.result };
        second = true;
        step = null;
        followed = 1;
        publishLive();
        await runCheck(1);
      }
    }
    // the quick take as it came, kept beside the answer when it is in by now; one still out is stopped
    quickKept = await Promise.race([quickTake, Promise.resolve(undefined)]);
    if (quickKept === undefined) {
      quickKept = null;
      try {
        bridge.cancel(quickId);
      } catch {}
    }
    quick = quickKept;
  } catch {
    // 0.3.25: a check that stops on an error ends as failed, never left running
    stopped = true;
    for (const one of job.ids) {
      try {
        bridge.cancel(one);
      } catch {}
    }
    return publish({
      ...base,
      state: 'failed',
      ms: Date.now() - base.startedAt,
      reason: 'error',
    });
  } finally {
    runningDeep = null;
  }
  stopped = true;
  const ms = Date.now() - base.startedAt;
  // cancelled: the state from before the press comes back
  if (job.cancelled || ended.some(({ check, byBridge }) => byBridge && check.reason === 'cancelled')) {
    return publish(previous);
  }
  const checks = ended.map(({ check }) => check);
  const settled = settleChecks(checks);
  const shown = settled === null ? undefined : checks[settled.shown];
  const finalState =
    shown === undefined
      ? {
          ...base,
          state: 'failed',
          ms,
          // the first failure that is not the bridge refusing a second check
          reason: (checks.find((check) => check.reason !== 'deep busy') ?? checks[0]).reason,
        }
      : {
          ...base,
          state: 'done',
          ms,
          result: shown.result,
          mode,
          outcome: settled.outcome,
          shown: settled.shown,
          checks,
          ...(quick !== null && {
            quick,
          }),
          limit,
          use: shown.use,
          lookups: shown.lookups,
          ...(shown.reask !== undefined && {
            reask: shown.reask,
          }),
        };
  await publish(finalState);
  // the verdict scoreboard (0.3.0): the verdict logged locally; its prices come later, when Pyrite is idle. A split is
  // logged as 'split', and every answered check's verdict is kept beside it
  if (finalState.state === 'done') {
    const verdicts = checks.filter((check) => check.state === 'done').map((check) => check.result.verdict);
    await logVerdict(localStore, { mint, ticker: record.ticker, story: settled.verdict, coin: null, at: Date.now(), verdicts });
  }
  // a check the bridge failed starts no scoreboard tick, one that ended any other way does
  if (!ended.every(({ check, byBridge }) => check.state === 'failed' && byBridge)) {
    void scoreboardTick();
  }
  // every press kept on disk with each check's answer, so a later flip can be read back (history.js)
  await keepDeep(localStore, {
    mint,
    ticker: record.ticker,
    startedAt: base.startedAt,
    at: base.startedAt + ms,
    ms,
    ...(base.ran !== undefined && {
      ran: base.ran,
    }),
    picks: {
      lookups: limit,
      model: picks.model,
      effort: picks.effort,
      checks: mode,
    },
    evidence: await evidenceHash(input),
    outcome: settled?.outcome ?? 'failed',
    ...(quick !== null && {
      quick: {
        ms: quick.ms,
        verdict: quick.result.verdict,
      },
    }),
    checks,
  });
}

export function cancelDeep(mint) {
  if (runningDeep?.mint === mint) {
    runningDeep.cancelled = true;
    for (const id of runningDeep.ids) {
      bridge.cancel(id);
    }
  }
}
