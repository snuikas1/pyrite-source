// The launchpad check (0.3.30): its own button, apart from the story and name checks. It reads the launchpad's pages for its claims,
// its front page's code for the programs and wallets it uses, those on chain (read only: nothing is ever signed or
// sent), and then has the bridge run one Claude on all of it, as the name check does. The free reads always run; with
// Claude off, every claim Pyrite did not settle itself is can't verify. One launchpad check at a time, across all tabs
// and the popup: a press meanwhile for another fails with 'launchpad busy'; one for the same is ignored.
import { parseUsage } from '../../shared/deep-protocol.js';
import { modelLabel, parseLookups } from '../../shared/deep-state.js';
import { CLAIM_LIMITS, parseLaunchpadState } from '../../shared/launchpad-state.js';
import { linkKey } from '../../shared/name-state.js';
import { DEEP_EFFORT_KEY, DEEP_MODEL_KEY, HELIUS_KEY_KEY, LAUNCHPAD_KEY_PREFIX, deepPicks, launchpadKey, offeredPicks } from '../../shared/storage.js';
import { cleanText } from '../../shared/text.js';
import { startBudget } from '../services/dns.js';
import { bridge, localStore, scanCtx } from '../state.js';
import { readChain } from './chain.js';
import { findClaims } from './claims.js';
import { readCode } from './code.js';
import { launchpadInput } from './evidence.js';
import { readPages } from './pages.js';
import { coinTarget, siteTarget } from './target.js';
import { chainLine, codeVerdicts, mergeVerdicts, ottersecStatus, overallLine, readAnswer, seenAudits, solscanAccount } from './verdicts.js';
import { browser } from 'wxt/browser';

export let runningLaunchpad = null;

const sessionStore = browser.storage.session;

// the time each free read may take: the pages, the code, the chain
export const LAUNCHPAD_BUDGETS = { site: 12e3, code: 12e3, chain: 25e3 };

// how long a coin's press waits for the scan to read the coin's launchpad
export const LAUNCHPAD_WAIT_MS = 6000;

const WAIT_POLL_MS = 100;

const STEP_KINDS = ['search', 'read'];

// the bridge stops a launchpad check at 4 minutes; one that never answers at all (a helper that ignores the message)
// is given up here a little later, so the lock is never held for good
export const LAUNCHPAD_CLAUDE_MS = 270e3;

// the coins whose launchpad check this session keeps (index.js reads them once as the worker starts), as the name
// check's: a coin among none of them is never read from storage
const kept = new Set();
let keptKnown = false;
export function keepLaunchpads(mints) {
  for (const mint of mints) {
    kept.add(mint);
  }
  keptKnown = true;
}

export async function storedLaunchpad(mint) {
  if (keptKnown && !kept.has(mint)) {
    return null;
  }
  const key = launchpadKey(mint);
  return parseLaunchpadState((await sessionStore.get(key).catch(() => ({})))[key]);
}

const short = (address) => `${address.slice(0, 4)}…${address.slice(-4)}`;

// Pyrite's chain facts as Claude cites them, by id: each is its account on Solscan
export function factLinks(chain) {
  const facts = new Map();
  for (const p of chain.programs) {
    facts.set(p.id, { label: p.name === null ? `program ${short(p.address)}` : cleanText(p.name, 40), url: solscanAccount(p.address) });
  }
  for (const f of chain.fees) {
    facts.set(f.id, { label: 'recent trades', url: solscanAccount(f.pool ?? f.program) });
  }
  for (const w of chain.wallets) {
    facts.set(w.id, { label: `wallet ${short(w.address)}`, url: solscanAccount(w.address) });
  }
  return facts;
}

// The addresses this check saw: the pages it read, its own chain links (Solscan, OtterSec, a verified program's
// repo), and what the bridge saw Claude's searches and page reads bring back
export function seenKeys(pages, chain, bridgeSeen) {
  const urls = [
    ...pages.filter((p) => p.status === 'read' || p.status === 'app').map((p) => p.url),
    ...chain.programs.flatMap((p) => [solscanAccount(p.address), ottersecStatus(p.address), ...(p.repo === null ? [] : [p.repo])]),
    ...chain.fees.flatMap((f) => [solscanAccount(f.program), ...(f.pool === null ? [] : [solscanAccount(f.pool)]), ...f.recipients.map((r) => solscanAccount(r.address))]),
    ...chain.wallets.map((w) => solscanAccount(w.address)),
    ...(Array.isArray(bridgeSeen) ? bridgeSeen : []),
  ];
  return new Set(urls.map(linkKey).filter((key) => key !== null));
}

// The free part: pages, code and chain, each in its own time, and the claims found in them.
// `phase(name)` is told as each starts.
export async function freeReads(target, ctx, phase) {
  phase('site');
  const pages = await readPages(target, ctx, startBudget(ctx, LAUNCHPAD_BUDGETS.site));
  const front = pages[0] ?? null;
  phase('code');
  const code =
    front !== null && front.scripts.length + front.inline.length > 0
      ? await readCode(front, target.domain, ctx, startBudget(ctx, LAUNCHPAD_BUDGETS.code))
      : { addresses: new Map(), strings: [], read: [], bytes: 0, cut: null };
  phase('chain');
  const chain = await readChain(target, code, ctx, startBudget(ctx, LAUNCHPAD_BUDGETS.chain));
  // an app drawn by its scripts keeps its words in its code: those count as its front page's
  const thin = front === null || front.status !== 'read';
  const codeText = thin ? code.strings : [];
  const claims = findClaims([
    ...pages.filter((p) => p.status === 'read' || p.status === 'app').map((p) => ({ url: p.url, text: p.text, from: 'page' })),
    ...(codeText.length > 0 && front !== null ? [{ url: front.url, text: codeText.join('\n'), from: 'code' }] : []),
  ]);
  return { pages, code, chain, claims, codeText };
}

// What a launchpad check checks, from a press: a coin's record (its scan's coin_market fields) or a tab's address
export async function targetOf(job) {
  if (job.record !== undefined) {
    const record = job.record;
    // the coin's launchpad is the thing checked: wait for the scan to read it
    for (let waited = 0; (record.launchpad === null || record.launchpad === undefined) && waited < LAUNCHPAD_WAIT_MS; waited += WAIT_POLL_MS) {
      await scanCtx.sleep(WAIT_POLL_MS);
    }
    return coinTarget(record);
  }
  return siteTarget(job.url);
}

// One launchpad check. `job`: { key, record } for a coin (its panel's or the popup's) or { key, url } for the site in
// the popup's open tab; `notify(key, state)` is told each state as it is written to the session under `key`.
export async function runLaunchpad(job, notify) {
  const key = job.key;
  if (runningLaunchpad !== null && runningLaunchpad.key === key) {
    return;
  }
  // the lock is taken at the press, before the wait for the coin's launchpad, so two presses never both run
  const busy = runningLaunchpad !== null;
  const id = `lp-${crypto.randomUUID()}`;
  if (!busy) {
    runningLaunchpad = { key, id };
  }
  const startedAt = Date.now();
  const picked = await targetOf(job).catch(() => ({ ok: false, reason: 'the check stopped on an error' }));
  const target = picked.ok ? picked.target : null;
  const head = {
    startedAt,
    ran: modelLabel(bridge.model, bridge.effort),
    target: target === null ? { kind: job.record !== undefined ? 'coin' : 'site', name: '', url: null } : { kind: target.kind, name: target.name, url: target.url },
  };
  const refusal = busy ? 'launchpad busy' : picked.ok ? null : picked.reason;
  if (key.startsWith(LAUNCHPAD_KEY_PREFIX) && key !== `${LAUNCHPAD_KEY_PREFIX}tab`) {
    kept.add(key.slice(LAUNCHPAD_KEY_PREFIX.length));
  }
  let writes = Promise.resolve();
  const publish = (state) => {
    const write = writes.then(async () => {
      await sessionStore.set({ [key]: state }).catch(() => {});
      try {
        notify(key, state);
      } catch {}
    });
    writes = write.catch(() => {});
    return write;
  };
  if (refusal !== null) {
    if (!busy) {
      runningLaunchpad = null;
    }
    const failedState = { ...head, state: 'failed', ms: 0, reason: refusal };
    // a refused press leaves a saved answer as it was: the page is told, the session keeps the answer
    const previous = parseLaunchpadState((await sessionStore.get(key).catch(() => ({})))[key]);
    return previous === null || previous.state === 'failed' ? publish(failedState) : notify(key, failedState);
  }
  const running = (phase, step = null) => ({ ...head, state: 'running', phase, step });
  let finalState;
  try {
    const stored = await localStore.get([HELIUS_KEY_KEY, DEEP_MODEL_KEY, DEEP_EFFORT_KEY]).catch(() => ({}));
    const heliusKey = stored[HELIUS_KEY_KEY];
    const ctx = { ...scanCtx, heliusKey: typeof heliusKey === 'string' && heliusKey !== '' ? heliusKey : null };
    const free = await freeReads(target, ctx, (phase) => void publish(running(phase)));
    const settled = codeVerdicts(free.claims, free.chain.programs);
    // Claude's part, when the bridge is on and offers it
    let answer = null;
    let claude = 'off';
    let reply = null;
    if (bridge.switchedOn && bridge.launchpadOffered !== false) {
      const picks = offeredPicks(deepPicks(stored), bridge);
      head.ran = modelLabel(picks.model ?? bridge.model, picks.effort ?? bridge.effort);
      await publish(running('claude'));
      const stream = {
        step: (kind, text) => {
          const clean = cleanText(text, 100);
          if (STEP_KINDS.includes(kind) && clean !== '') {
            void publish(running('claude', { kind, text: clean }));
          }
        },
      };
      const input = launchpadInput({ target, pages: free.pages, claims: free.claims, settled, chain: free.chain, codeText: free.codeText });
      let timer = null;
      reply = await Promise.race([
        bridge.launchpad(id, input, stream, picks),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve({ type: 'failed', id, reason: 'timeout' }), LAUNCHPAD_CLAUDE_MS);
        }),
      ]);
      clearTimeout(timer);
      if (reply.type === 'launchpad_result') {
        answer = readAnswer(reply.structured_output);
        claude = answer === null ? 'unreadable' : 'answered';
      } else {
        claude = cleanText(reply.reason, CLAIM_LIMITS.reason) || 'failed';
      }
    } else if (bridge.switchedOn) {
      claude = 'unavailable';
    }
    const seen = seenKeys(free.pages, free.chain, reply?.seen);
    const isSeen = (url) => seen.has(linkKey(url));
    const claims = mergeVerdicts(free.claims, settled, answer, factLinks(free.chain), isSeen);
    finalState = {
      ...head,
      state: 'done',
      ms: Date.now() - startedAt,
      result: {
        target: { kind: target.kind, name: target.name, url: target.url, mint: target.coin?.mint ?? null },
        claims,
        programs: free.chain.programs,
        fees: free.chain.fees,
        wallets: free.chain.wallets,
        audits: seenAudits(answer, isSeen),
        flags: answer?.flags ?? [],
        summary: answer?.summary ?? '',
        overall: { ...overallLine(claims), chain: chainLine(free.chain.programs) },
        pages: free.pages.map((p) => ({ url: p.url, status: p.status })),
        chainFailed: free.chain.failed,
        claude,
      },
      lookups: reply?.type === 'launchpad_result' ? parseLookups(reply.lookups) : null,
      use: reply?.type === 'launchpad_result' ? parseUsage(reply.usage) : null,
    };
  } catch {
    finalState = { ...head, state: 'failed', ms: Date.now() - startedAt, reason: 'the check stopped on an error' };
  } finally {
    runningLaunchpad = null;
  }
  await publish(finalState);
}
