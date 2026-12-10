import { parseUsage } from '../../shared/deep-protocol.js';
import { modelLabel, parseLookups } from '../../shared/deep-state.js';
import { linkKey, parseNameAnswer, parseNameState } from '../../shared/name-state.js';
import { DEEP_EFFORT_KEY, DEEP_MODEL_KEY, deepPicks, nameKey, offeredPicks } from '../../shared/storage.js';
import { cleanText } from '../../shared/text.js';
import { bridge, localStore, scanCtx } from '../state.js';
import { axiomPicture, readPicture } from './picture.js';
import { nameCheckInput } from './request.js';
import { readYandex } from './yandex.js';
import { browser } from 'wxt/browser';

// The name check (0.3.26, remade): pressed on the pill (or in the panel) with no search needed first, it reads the
// coin's picture (Axiom's own copy) and asks Yandex's reverse image search about it, then has the bridge run one
// Claude on the picture, Yandex's findings and the coin's name: is the picture's subject really called that? One name
// check at a time, across all tabs and the popup, apart from the story check's lock: a press for another coin
// meanwhile fails with 'name busy'; one for the same coin is ignored. It never touches the story check.
export let runningName = null;

const sessionStore = browser.storage.session;

// The coins whose name check this session keeps: read once as the worker starts (index.js), and each check's coin
// added as it writes. A coin among none of them is never read from storage, so the page's coins cost no read each;
// until that first read is in, or when it failed, every coin is read.
const kept = new Set();
let keptKnown = false;
export function keepNames(mints) {
  for (const mint of mints) {
    kept.add(mint);
  }
  keptKnown = true;
}

export async function storedName(mint) {
  if (keptKnown && !kept.has(mint)) {
    return null;
  }
  return parseNameState((await sessionStore.get(nameKey(mint)).catch(() => ({})))[nameKey(mint)]);
}

const STEP_KINDS = ['search', 'read'];

// how long a press waits for the scan to learn the coin's name (the press can come before the coin is read)
export const NAME_WAIT_MS = 6000;

const NAME_POLL_MS = 100;

const known = (record) => (typeof record.name === 'string' && record.name !== '') || (typeof record.ticker === 'string' && record.ticker !== '');

export async function runName(record, notify) {
  // the coin's name is the thing checked: wait for the scan to read it (it comes with the coin's first stage, which
  // also settles its address)
  for (let waited = 0; !known(record) && waited < NAME_WAIT_MS; waited += NAME_POLL_MS) {
    await scanCtx.sleep(NAME_POLL_MS);
  }
  const mint = record.mint;
  if (runningName !== null && runningName.mint === mint) {
    return;
  }
  const base = {
    mint,
    startedAt: Date.now(),
    ran: modelLabel(bridge.model, bridge.effort),
  };
  // a bridge that offers no name check (its name files missing) is never asked
  const refusal =
    runningName !== null ? 'name busy' : !bridge.switchedOn ? 'off' : bridge.nameOffered === false ? 'name unavailable' : !known(record) ? 'no name' : null;
  const id = `name-${crypto.randomUUID()}`;
  if (refusal === null) {
    runningName = {
      mint,
      id,
    };
  }
  const previous = await storedName(mint);
  let writes = Promise.resolve();
  const publish = (state) => {
    kept.add(mint);
    const write = writes.then(async () => {
      await sessionStore
        .set({
          [nameKey(mint)]: state,
        })
        .catch(() => {});
      try {
        notify(mint, state);
      } catch {}
    });
    writes = write.catch(() => {});
    return write;
  };
  if (refusal !== null) {
    const failedState = {
      ...base,
      state: 'failed',
      ms: 0,
      reason: refusal,
    };
    // a refused press leaves a saved answer as it was: the page is told, the session keeps the answer
    return previous === null || previous.state === 'failed' ? publish(failedState) : notify(mint, failedState);
  }
  const running = (phase, step = null) => ({
    ...base,
    state: 'running',
    phase,
    step,
  });
  const failed = (reason) => ({
    ...base,
    state: 'failed',
    ms: Date.now() - base.startedAt,
    reason,
  });
  let finalState;
  try {
    await publish(running('picture'));
    // the popup's Model and Effort picks, the story check's own, as far as the bridge offers them
    const stored = await localStore.get([DEEP_MODEL_KEY, DEEP_EFFORT_KEY]).catch(() => ({}));
    const picks = offeredPicks(deepPicks(stored), bridge);
    base.ran = modelLabel(picks.model ?? bridge.model, picks.effort ?? bridge.effort);
    const axiom = axiomPicture(mint);
    const [picture, yandex] = await Promise.all([readPicture(scanCtx, axiom), readYandex(scanCtx, axiom)]);
    if (picture === null) {
      finalState = failed('no picture');
    } else {
      const coin = { name: record.name, ticker: record.ticker };
      const { input, sent } = nameCheckInput(yandex, coin);
      await publish(running('claude'));
      const stream = {
        step: (kind, text) => {
          const clean = cleanText(text, 100);
          if (STEP_KINDS.includes(kind) && clean !== '') {
            void publish(running('claude', { kind, text: clean }));
          }
        },
      };
      const reply = await bridge.name(id, input, { media_type: picture.type, data: picture.data }, stream, picks);
      if (reply.type !== 'name_result') {
        finalState = failed(reply.reason);
      } else {
        // the link guard: an address is seen when it is one of the Yandex matches sent, or the bridge saw it come back
        // from a search or from a page read (its `seen`, the answer's addresses it saw)
        const seen = new Set([...sent, ...(Array.isArray(reply.seen) ? reply.seen : [])].map(linkKey).filter((key) => key !== null));
        const result = parseNameAnswer(reply.structured_output, (url) => seen.has(linkKey(url)));
        finalState =
          result === null
            ? failed('unreadable')
            : {
                ...base,
                state: 'done',
                ms: Date.now() - base.startedAt,
                coin: cleanText(record.name || record.ticker || '', 60),
                result,
                yandex: yandex.status === 'answered' ? 'answered' : yandex.reason,
                lookups: parseLookups(reply.lookups),
                use: parseUsage(reply.usage),
              };
      }
    }
  } catch {
    finalState = failed('unreadable');
  } finally {
    runningName = null;
  }
  await publish(finalState);
}
