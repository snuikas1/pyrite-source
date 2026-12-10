// 0.3.26, narrative first. The deep check answers one
// thing, whether the coin's story is true (true, partly true, false only with proof, no proof yet, shady sources
// only), with its proof pages as links Pyrite saw, their sites' ages, a quick take first and a Checks setting (one,
// two, tiebreak). The first-coin check and the fee read are gone, the pill carries no finding text, the name check asks
// whether the picture's subject is really called what the coin says, and the helper's port reconnects by itself.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const MINT = '6PoggvnwbZ283TU7ncMZaZrv5wJofnfjCrgPN78Vpump';
const NOW = Date.UTC(2026, 10, 27, 15);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PRESS = 'https://www.reuters.com/world/zoo-names-giraffe-pump';
const BLOG = 'https://pumpnews.example/giraffe';
const answer = (over = {}) => ({ proof: [{ url: PRESS, kind: 'press' }], verdict: 'true', why: '', summary: 'A zoo named its giraffe Pump; the zoo confirms it.', news_date: { date: '2026-11-27', why: 'The zoo posted it today.' }, coin_address_url: null, ...over });
const all = () => true;
const ITEM = '0.3.26';

const area = (data) => ({
  get: async (keys) => (keys === null ? structuredClone(data) : Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => k in data).map((k) => [k, structuredClone(data[k])]))),
  set: async (o) => void Object.assign(data, structuredClone(o)),
  remove: async (k) => void (Array.isArray(k) ? k : [k]).forEach((key) => delete data[key]),
});

// run.js with a stand-in bridge. deep(id, input, lookups, picks) gives each bridge check's reply; local: storage.local
async function deepWith(t, deep, local = {}, fetch = async (url) => ({ ok: false, reason: 'offline', status: null, url })) {
  const session = {};
  globalThis.chrome = { runtime: { id: 'test' }, storage: { session: area(session), local: area(local) } };
  globalThis.__n26 = { deep, local, cancels: [], fetch };
  const FAKE_STATE = `
const h = globalThis.__n26;
const area = (data) => ({
  get: async (keys) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => k in data).map((k) => [k, structuredClone(data[k])])),
  set: async (o) => void Object.assign(data, structuredClone(o)),
});
export const localStore = area(h.local);
export const scanCtx = { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)), fetch: (url, opts) => h.fetch(url, opts), store: area({}) };
export const factStore = {};
export const bridge = {
  switchedOn: true,
  model: 'claude-sonnet-5-5',
  effort: 'high',
  models: ['claude-sonnet-5-5'],
  efforts: ['low', 'high'],
  deep: (id, input, lookups, stream, picks) => h.deep(id, input, lookups, picks, stream),
  cancel: (id) => void h.cancels.push(id),
};`;
  const m = await t.bundle(t.target, 'src/background/deep/run.js', { 'src/background/state.js': FAKE_STATE });
  return { m, session, local, cancels: globalThis.__n26.cancels };
}
const RECORD = { mint: MINT, ticker: 'PUMP', bundle: `<evidence>\nthe zoo: ${PRESS}\n</evidence>`, story: '', extras: { social: async () => null, own: { site: 'examplegiraf.fun', x: 'examplegiraf' } } };
const reply = (id, output, more = {}) => ({ type: 'deep_result', id, structured_output: output, usage: null, lookups: { allowed: 6, refused: 0 }, ...more });
const kind = (id) => (id.endsWith('-q') ? 'quick' : id.endsWith('-2') ? 'check2' : 'check1');

export const cases = [
  {
    name: 'false stands only on a proof page the check saw; with none it is "no proof yet", and what Claude said is kept',
    item: ITEM,
    run: async (t) => {
      const { parseStoryAnswer } = await t.bundle(t.target, 'src/shared/deep-result.js');
      const bare = parseStoryAnswer(answer({ verdict: 'false', proof: [] }), all, NOW);
      t.eq([bare.verdict, bare.said], ['no_proof', 'false'], 'no proof');
      const unseen = parseStoryAnswer(answer({ verdict: 'false' }), () => false, NOW);
      t.eq([unseen.verdict, unseen.proof], ['no_proof', []], 'a made-up address is no proof');
      const proven = parseStoryAnswer(answer({ verdict: 'false' }), all, NOW);
      t.eq([proven.verdict, proven.said, proven.proof.map((p) => p.host)], ['false', undefined, ['reuters.com']], 'proven');
    },
  },
  {
    name: 'true and partly true need a seen proof page; a story only unknown sites carry is "shady sources only"',
    item: ITEM,
    run: async (t) => {
      const { parseStoryAnswer } = await t.bundle(t.target, 'src/shared/deep-result.js');
      t.eq(parseStoryAnswer(answer(), () => false, NOW).verdict, 'no_proof', 'true, unseen proof');
      t.eq(parseStoryAnswer(answer({ verdict: 'partly_true', proof: [] }), all, NOW).verdict, 'no_proof', 'partly, no proof');
      const shady = parseStoryAnswer(answer({ proof: [{ url: BLOG, kind: 'unknown' }] }), all, NOW);
      t.eq([shady.verdict, shady.said], ['shady_sources', 'true'], 'unknown sites only');
      t.eq(parseStoryAnswer(answer({ proof: [{ url: BLOG, kind: 'unknown' }, { url: PRESS, kind: 'press' }] }), all, NOW).verdict, 'true', 'one solid page is enough');
      t.eq(parseStoryAnswer(answer({ verdict: 'no_story', proof: [] }), all, NOW).verdict, 'no_story', 'no story');
      t.eq(parseStoryAnswer(answer({ verdict: 'holds_up' }), all, NOW), null, 'an old verdict is no answer');
    },
  },
  {
    name: 'the proof list: at most three pages, each once, http(s) only; the news date and the address page ride along',
    item: ITEM,
    run: async (t) => {
      const { parseStoryAnswer } = await t.bundle(t.target, 'src/shared/deep-result.js');
      const urls = [PRESS, PRESS, 'javascript:alert(1)', 'https://a.example/1', 'https://b.example/2', 'https://c.example/3'];
      const got = parseStoryAnswer(answer({ proof: urls.map((url) => ({ url, kind: 'press' })), coin_address_url: 'https://a.example/1' }), all, NOW);
      t.eq(got.proof.map((p) => p.url), [PRESS, 'https://a.example/1', 'https://b.example/2'], 'proof');
      t.eq([got.newsDate.date, got.caAt], ['2026-11-27', 'https://a.example/1'], 'date and address page');
      t.eq(parseStoryAnswer(answer({ coin_address_url: 'https://a.example/1' }), (url) => url === PRESS, NOW).caAt, undefined, 'an unseen address page is dropped');
    },
  },
  {
    name: 'a "press" page on a site registered days ago proves nothing: with the site ages the rule runs again',
    item: ITEM,
    run: async (t) => {
      const { parseStoryAnswer, withAges, parseStoredResult } = await t.bundle(t.target, 'src/shared/deep-result.js');
      const got = parseStoryAnswer(answer({ proof: [{ url: BLOG, kind: 'press' }] }), all, NOW);
      t.eq(got.verdict, 'true', 'before the ages');
      const young = withAges(got, () => 5.4);
      t.eq([young.verdict, young.said, young.proof[0].ageDays], ['shady_sources', 'true', 5], 'a 5-day-old site');
      const old = withAges(got, () => 4000);
      t.eq([old.verdict, old.said], ['true', undefined], 'an old site');
      t.eq(withAges(got, () => undefined).verdict, 'true', 'age unknown: Claude\'s kind stands');
      const stored = parseStoredResult({ ...young, ca: { url: PRESS } }, NOW);
      t.eq([stored.verdict, stored.said, stored.proof[0].ageDays, stored.ca.host], ['shady_sources', 'true', 5, 'reuters.com'], 'kept and read again');
    },
  },
  {
    name: 'what two checks come to: agree, the more careful of two findings, a finding over a blank, a split only against false',
    item: ITEM,
    run: async (t) => {
      const { settleChecks } = await t.bundle(t.target, 'src/shared/deep-state.js');
      const done = (verdict) => ({ state: 'done', ms: 1, result: { verdict } });
      const failed = { state: 'failed', ms: 1, reason: 'timeout' };
      const settle = (...checks) => {
        const s = settleChecks(checks);
        return s === null ? null : [s.outcome, s.verdict, s.shown];
      };
      t.eq(settle(done('true')), ['one', 'true', 0], 'one');
      t.eq(settle(failed, done('false')), ['one', 'false', 1], 'the other failed');
      t.eq(settle(failed, failed), null, 'none');
      t.eq(settle(done('true'), done('true')), ['agree', 'true', 0], 'agree');
      t.eq(settle(done('no_proof'), done('true')), ['lean', 'true', 1], 'nothing found beside a finding');
      t.eq(settle(done('false'), done('no_proof')), ['lean', 'false', 0], 'a proven false beside nothing found');
      t.eq(settle(done('true'), done('partly_true')), ['lean', 'partly_true', 1], 'true and partly');
      t.eq(settle(done('shady_sources'), done('true')), ['lean', 'shady_sources', 0], 'shady and true');
      t.eq(settle(done('no_story'), done('no_proof')), ['lean', 'no_proof', 1], 'two blanks');
      t.eq(settle(done('true'), done('false')), ['split', 'split', 0], 'true against false');
      t.eq(settle(done('false'), done('partly_true')), ['split', 'split', 0], 'false against partly');
    },
  },
  {
    name: "the check's input: the coin, the time now, the lookup limit and the mode; no claims, fees or copycat block",
    item: ITEM,
    run: async (t) => {
      const { deepCheckInput, inputLinks } = await t.bundle(t.target, 'src/background/deep/request.js');
      const input = deepCheckInput(MINT, `<evidence>\nsee ${PRESS}, and https://x.com/zoo/status/123?s=20&amp;t=ab.\n</evidence>`, '<story_evidence>s</story_evidence>', { lookups: 12, mode: 'check', social: '<social_posts>p</social_posts>', now: NOW });
      t.ok(input.startsWith(`<deep_check coin="solana:${MINT}" today="2026-11-27T15:00:00Z" lookup_limit="12" mode="check">`), input.slice(0, 140));
      t.ok(input.includes('<story_evidence>s</story_evidence>') && input.includes('<social_posts>p</social_posts>'), 'the story evidence and the social pages');
      t.ok(!/<claims>|onchain_fees|<copycats|<fees/.test(input), 'no coin blocks');
      t.ok(deepCheckInput(MINT, '<evidence>e</evidence>', '', { lookups: 4, mode: 'quick', social: null, now: NOW }).includes('lookup_limit="4" mode="quick"'), 'quick');
      t.eq(inputLinks(input), [PRESS, 'https://x.com/zoo/status/123?s=20&t=ab'], 'its links, as written');
    },
  },
  {
    name: 'one press, Checks on 1: one check and a quick take at 4 lookups and low effort; the checked answer is kept with the quick one',
    item: ITEM,
    run: async (t) => {
      const calls = [];
      const h = await deepWith(t, async (id, input, lookups, picks) => {
        calls.push([kind(id), lookups, picks.effort, /mode="(\w+)"/.exec(input)[1]]);
        if (!id.endsWith('-q')) await sleep(15);
        return reply(id, answer(id.endsWith('-q') ? { summary: 'quick' } : {}));
      });
      const states = [];
      await h.m.runDeep(RECORD, (mint, state) => states.push(state));
      const state = h.session[`deep.${MINT}`];
      t.eq(calls, [['check1', 24, null, 'check'], ['quick', 4, 'low', 'quick']], 'the bridge checks, in order');
      t.eq([state.state, state.mode, state.outcome, state.checks.length, state.result.verdict, state.quick.result.summary], ['done', 'one', 'one', 1, 'true', 'quick'], 'the state');
      const { parseDeepState } = await t.bundle(t.target, 'src/shared/deep-state.js');
      t.ok(parseDeepState(state) !== null, 'the state reads back');
      t.eq(h.local.scoreboard.map((e) => [e.verdict, e.verdicts]), [['true', ['true']]], 'the scoreboard');
    },
  },
  {
    name: 'the quick take shows while the check still runs, marked as quick, and the checked answer replaces it',
    item: ITEM,
    run: async (t) => {
      let finish;
      const h = await deepWith(t, (id) => (id.endsWith('-q') ? Promise.resolve(reply(id, answer({ verdict: 'no_proof', proof: [] }))) : new Promise((resolve) => (finish = () => resolve(reply(id, answer()))))));
      const { pillDeep, deepView } = await t.bundle(t.target, 'src/shared/panel/deep-view-model.js');
      const { parseDeepState } = await t.bundle(t.target, 'src/shared/deep-state.js');
      const run = h.m.runDeep(RECORD, () => {});
      run.catch(() => {});
      await sleep(40);
      const mid = parseDeepState(h.session[`deep.${MINT}`]);
      t.eq([mid.state, mid.quick.result.verdict], ['running', 'no_proof'], 'running, with the quick take');
      t.eq(pillDeep(mid, false, false).word.text, 'Quick: No proof yet', 'the pill');
      const view = deepView(mid, Date.now(), true).section;
      t.eq([view.note, view.quick.label, view.quick.answer.text], ['Still checking…', 'Quick take', 'No proof yet'], 'the panel');
      finish();
      await run;
      const end = parseDeepState(h.session[`deep.${MINT}`]);
      t.eq([end.state, end.result.verdict, pillDeep(end, false, false).word.text], ['done', 'true', 'True'], 'the checked answer');
    },
  },
  {
    name: 'Checks on 2: two checks at once; true against false is a split, both answers kept',
    item: ITEM,
    run: async (t) => {
      const calls = [];
      const h = await deepWith(
        t,
        async (id) => {
          calls.push(kind(id));
          return reply(id, answer(id.endsWith('-2') ? { verdict: 'false' } : {}));
        },
        { deepChecks: 'two' },
      );
      await h.m.runDeep(RECORD, () => {});
      const state = h.session[`deep.${MINT}`];
      t.eq(calls, ['check1', 'quick', 'check2'], 'the bridge checks, in order');
      t.eq([state.mode, state.outcome, state.checks.map((c) => c.result.verdict).sort()], ['two', 'split', ['false', 'true']], 'the state');
      const { deepView, pillDeep } = await t.bundle(t.target, 'src/shared/panel/deep-view-model.js');
      const { parseDeepState } = await t.bundle(t.target, 'src/shared/deep-state.js');
      const parsed = parseDeepState(state);
      t.eq([pillDeep(parsed, false, false).word.text, deepView(parsed, Date.now(), true).section.split.length], ['Checks disagree', 2], 'the view');
      t.eq(h.local.scoreboard[0].verdict, 'split', 'the scoreboard');
    },
  },
  {
    name: 'Checks on 1 + tiebreak: a second check only when the first check is not the quick take\'s verdict',
    item: ITEM,
    run: async (t) => {
      for (const [quick, want] of [
        ['true', ['check1', 'quick']],
        ['no_proof', ['check1', 'quick', 'check2']],
      ]) {
        const calls = [];
        const h = await deepWith(
          t,
          async (id) => {
            calls.push(kind(id));
            if (!id.endsWith('-q')) await sleep(15);
            return reply(id, answer(id.endsWith('-q') ? { verdict: quick, proof: quick === 'true' ? [{ url: PRESS, kind: 'press' }] : [] } : {}));
          },
          { deepChecks: 'tiebreak' },
        );
        await h.m.runDeep(RECORD, () => {});
        const state = h.session[`deep.${MINT}`];
        t.eq([calls, state.mode, state.checks.length, state.outcome], [want, 'tiebreak', want.length - 1, want.length === 3 ? 'agree' : 'one'], `quick take ${quick}`);
      }
    },
  },
  {
    name: "the link guard: a proof address counts when the input carries it or the bridge saw it; Claude's own invention gets no link",
    item: ITEM,
    run: async (t) => {
      const seenUrl = 'https://zoo.example/news/pump';
      const h = await deepWith(t, async (id) =>
        reply(id, answer({ proof: [{ url: seenUrl, kind: 'own' }, { url: 'https://made-up.example/x', kind: 'press' }, { url: 'https://reuters.com/world/zoo-names-giraffe-pump/', kind: 'press' }] }), { seen: [seenUrl] }),
      );
      await h.m.runDeep(RECORD, () => {});
      t.eq(h.session[`deep.${MINT}`].result.proof.map((p) => p.url), [seenUrl, 'https://reuters.com/world/zoo-names-giraffe-pump/'], 'the proof kept');
    },
  },
  {
    name: 'cancelling a press stops its check and its quick take, and the answer from before comes back',
    item: ITEM,
    run: async (t) => {
      let go = true;
      const pending = [];
      const h = await deepWith(t, (id) => (go ? Promise.resolve(reply(id, answer())) : new Promise((resolve) => pending.push([id, resolve]))));
      await h.m.runDeep(RECORD, () => {});
      go = false;
      const run = h.m.runDeep(RECORD, () => {});
      run.catch(() => {});
      await sleep(30);
      h.m.cancelDeep(MINT);
      for (const [id, resolve] of pending) resolve({ type: 'failed', id, reason: 'cancelled' });
      await run;
      t.eq([h.cancels.map(kind).sort(), h.session[`deep.${MINT}`].state, h.session[`deep.${MINT}`].result.verdict], [['check1', 'quick'], 'done', 'true'], 'cancelled');
    },
  },
  {
    name: 'a proof site\'s age is read from its registration (RDAP), platforms are skipped, and a slow read is not waited for',
    item: ITEM,
    run: async (t) => {
      const { proofAges, siteAge } = await t.bundle(t.target, 'src/background/deep/proof.js');
      const asked = [];
      const ctx = {
        now: () => NOW,
        sleep,
        store: area({}),
        fetch: async (url) => {
          asked.push(url);
          if (url === 'https://data.iana.org/rdap/dns.json') return { ok: true, status: 200, url, body: JSON.stringify({ services: [[['news', 'com'], ['https://rdap.test/']]] }) };
          if (url === 'https://rdap.test/domain/pumpdaily.news') return { ok: true, status: 200, url, body: JSON.stringify({ events: [{ eventAction: 'registration', eventDate: new Date(NOW - 6 * 86400000).toISOString() }] }) };
          if (url === 'https://rdap.test/domain/slow.com') {
            await sleep(300);
            return { ok: true, status: 200, url, body: JSON.stringify({ events: [{ eventAction: 'registration', eventDate: '2001-01-01T00:00:00Z' }] }) };
          }
          return { ok: false, reason: 'offline', status: null, url };
        },
      };
      t.eq(Math.floor(await siteAge(ctx, 'www.pumpdaily.news')), 6, 'six days');
      t.eq(await siteAge(ctx, 'x.com'), null, 'a platform');
      const ageOf = await proofAges(ctx, [{ host: 'pumpdaily.news' }, { host: 'slow.com' }, { host: 'youtube.com' }], 60);
      t.eq([Math.floor(ageOf('pumpdaily.news')), ageOf('slow.com'), ageOf('youtube.com')], [6, undefined, undefined], 'the ages in time');
      t.ok(!asked.some((url) => /x\.com|youtube/.test(url)), 'no platform asked');
    },
  },
  {
    name: "the coin's address line: only when Pyrite reads the address on the page itself; never a listing, the coin's own site or its own X",
    item: ITEM,
    run: async (t) => {
      const { addressShown } = await t.bundle(t.target, 'src/background/deep/proof.js');
      const asked = [];
      const pages = {
        'https://zoo.example/news/pump': `<p>Our giraffe's coin: ${MINT}</p>`,
        'https://zoo.example/other': '<p>no address here</p>',
        'https://api.fxtwitter.com/zoo/status/1234567890': JSON.stringify({ tweet: { text: `CA ${MINT}`, author: { screen_name: 'zoo' } } }),
        'https://api.fxtwitter.com/i/status/1234567891': JSON.stringify({ tweet: { text: `CA ${MINT}`, author: { screen_name: 'ExampleGiraf' } } }),
      };
      const ctx = { fetch: async (url) => (asked.push(url), url in pages ? { ok: true, status: 200, url, body: pages[url] } : { ok: false, reason: 'offline', status: null, url }) };
      const own = { site: 'examplegiraf.fun', x: 'examplegiraf' };
      t.eq(await addressShown(ctx, 'https://zoo.example/news/pump', MINT, own), { url: 'https://zoo.example/news/pump', host: 'zoo.example' }, 'on the page');
      t.eq(await addressShown(ctx, 'https://zoo.example/other', MINT, own), null, 'not on the page');
      t.eq((await addressShown(ctx, 'https://x.com/zoo/status/1234567890', MINT, own))?.host, 'x.com', "the subject's own post, read through fxtwitter");
      t.eq(await addressShown(ctx, 'https://x.com/i/status/1234567891', MINT, own), null, "the coin's own post under an /i/ address");
      const before = asked.length;
      for (const url of [`https://dexscreener.com/solana/${MINT}`, `https://pump.fun/coin/${MINT}`, 'https://www.examplegiraf.fun/', 'https://x.com/ExampleGiraf/status/1234567892']) {
        t.eq(await addressShown(ctx, url, MINT, own), null, url);
      }
      t.eq(asked.length, before, 'none of those is even read');
    },
  },
  {
    name: 'the view: the verdict, the situation, why, the proof as links with a new site marked, the news date, and the address line',
    item: ITEM,
    run: async (t) => {
      const { deepView, VERDICT_VIEW } = await t.bundle(t.target, 'src/shared/panel/deep-view-model.js');
      const { parseDeepState } = await t.bundle(t.target, 'src/shared/deep-state.js');
      t.eq(Object.fromEntries(Object.entries(VERDICT_VIEW).map(([k, v]) => [k, v.text])), { true: 'True', partly_true: 'Partly true', false: 'False', no_proof: 'No proof yet', shady_sources: 'Shady sources only', no_story: 'No story to check', split: 'Checks disagree' }, 'the words');
      const result = { verdict: 'shady_sources', said: 'true', summary: 'A site says a zoo named its giraffe Pump.', why: '', proof: [{ url: BLOG, kind: 'press', host: 'pumpnews.example', ageDays: 5 }], newsDate: { date: '2026-11-27', precision: 'day', why: 'the site' }, ca: { url: PRESS, host: 'reuters.com' } };
      const check = { state: 'done', ms: 9000, result, use: null, lookups: { allowed: 7, refused: 0 } };
      const deep = parseDeepState({ mint: MINT, ticker: 'PUMP', startedAt: NOW, ran: 'Sonnet 5.5 · high', state: 'done', ms: 9000, result, mode: 'one', outcome: 'one', shown: 0, checks: [check], limit: 24, use: null, lookups: { allowed: 7, refused: 0 } });
      const s = deepView(deep, NOW + 9000, true).section;
      t.eq([s.answer.text, s.summary, s.why], ['Shady sources only', 'A site says a zoo named its giraffe Pump.', 'Only unknown or brand-new sites carry it.'], 'the head');
      t.eq(s.proof, [{ label: 'pumpnews.example ↗', url: BLOG, title: 'a news outlet; site registered 5d ago', note: 'new site: 5d old' }], 'the proof');
      t.eq([s.ca.chip.url, s.newsDate.tone, s.foot], [PRESS, 'green', 'Sonnet 5.5 · 9 s'], 'the address line, the news date and the foot');
      t.ok(!JSON.stringify(s).match(/red flag|tied to the story|Coin \d|fees/i), 'nothing about the coin');
    },
  },
  {
    name: 'the pill carries no finding text: only "checking…" or "check failed" beside its buttons',
    item: ITEM,
    run: async (t) => {
      const { pillView, panelModel } = await t.bundle(t.target, 'src/shared/panel/panel-model.js');
      const rows = [
        { key: 'site', row: 'site', slot1: { state: 'age', ageMs: 3600000 }, receipts: [] },
        { key: 'finding:other_ca', row: 'finding', block: 'site', colour: 'red', reason: { id: 'other_ca_on_site', params: {} }, receipts: [] },
      ];
      const scan = (over) => ({ address: MINT, mint: MINT, rows, ended: true, failed: false, updatedAt: NOW, ...over });
      t.eq([pillView(scan()).slot2, pillView(scan()).tone], ['', 'grey'], 'read: no text');
      t.eq(pillView(scan({ ended: false })).slot2, 'checking…', 'reading');
      t.eq(panelModel(scan(), NOW).items.map((i) => i.reason), ["site shows another token's address"], 'the finding is still in the panel');
    },
  },
  {
    name: 'the scan reads nothing about other coins or fees: no copycat check, no pictures stage, no fee read',
    item: ITEM,
    run: (t) => {
      const src = readFileSync(join(t.baseOf(t.target), 'src/background/scan/run-scan.js'), 'utf8');
      t.ok(!/checkCopycats|copycatFindings|comparePictures|readFees|stage\('pictures'/.test(src), 'run-scan.js still names them');
    },
  },
  {
    name: 'the name check: "same" and "different" stand only on a proof page the check saw; without one it is a guess',
    item: ITEM,
    run: async (t) => {
      const { parseNameAnswer } = await t.bundle(t.target, 'src/shared/name-state.js');
      const zoo = 'https://zoo.example/pesto';
      const out = (over) => ({ subject: 'a king penguin chick at Sea Life Melbourne', proof: [{ url: zoo }], match: 'different', real_name: 'Pesto', why: 'The aquarium calls him Pesto.', ...over });
      const got = parseNameAnswer(out(), all);
      t.eq([got.match, got.realName, got.proof], ['different', 'Pesto', [{ url: zoo, host: 'zoo.example' }]], 'different, proven');
      const guess = parseNameAnswer(out(), () => false);
      t.eq([guess.match, guess.realName, guess.guess], ['unknown', '', { match: 'different', name: 'Pesto' }], 'unproven: a guess');
      t.eq(parseNameAnswer(out({ match: 'same' }), all).match, 'same', 'same');
      t.eq(parseNameAnswer(out({ real_name: '' }), all).match, 'unknown', 'different with no name');
      t.eq(parseNameAnswer(out({ match: 'no_subject', proof: [] }), all).match, 'no_subject', 'made for the coin');
      t.eq(parseNameAnswer(out({ match: 'first' }), all), null, 'an old answer is none');
    },
  },
  {
    name: "the name check's words on the pill and in the panel, and its 10 lookups",
    item: ITEM,
    run: async (t) => {
      const { nameView, pillName } = await t.bundle(t.target, 'src/shared/panel/name-view-model.js');
      const { parseNameState } = await t.bundle(t.target, 'src/shared/name-state.js');
      const { NAME_LOOKUP_LIMIT, nameCheckInput } = await t.bundle(t.target, 'src/background/name/request.js');
      const state = (result) => parseNameState({ mint: MINT, startedAt: NOW, state: 'done', ms: 21000, coin: 'Pingu', result, yandex: 'answered', lookups: { allowed: 5, refused: 0 }, use: null });
      const diff = state({ match: 'different', subject: 'a king penguin chick', realName: 'Pesto', why: 'The aquarium calls him Pesto.', proof: [{ url: 'https://zoo.example/pesto' }] });
      t.eq([pillName(diff, true).chip.text, nameView(diff, NOW, true).answer.text, nameView(diff, NOW, true).detail, nameView(diff, NOW, true).chips[0].label], ['real: Pesto', 'Real name: Pesto', 'Not "Pingu".', 'zoo.example ↗'], 'different');
      const same = state({ match: 'same', subject: 'a pygmy hippo', realName: 'Moo Deng', why: '', proof: [{ url: 'https://zoo.example/moodeng' }] });
      t.eq([pillName(same, true).chip.text, pillName(same, true).chip.tone, nameView(same, NOW, true).answer.text], ['name ✓', 'green', 'Name is real'], 'same');
      t.eq([pillName(null, true).show, pillName(null, true).chip, pillName(null, false).disabled], [true, null, true], 'the button before a press');
      t.eq([NAME_LOOKUP_LIMIT, nameCheckInput({ status: 'failed', reason: 'timeout' }, { name: 'Pingu', ticker: 'PINGU' }).input.includes('lookup_limit="10"')], [10, true], 'ten lookups');
    },
  },
  {
    name: 'the name check waits for the coin\'s name, then asks with it; pressed with no search before',
    item: ITEM,
    run: async (t) => {
      const session = {};
      globalThis.chrome = { runtime: { id: 'test' }, storage: { session: area(session), local: area({}) } };
      const asked = [];
      globalThis.__n26name = { asked };
      const FAKE_STATE = `
const h = globalThis.__n26name;
export const localStore = { get: async () => ({}) };
export const scanCtx = { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
export const bridge = {
  switchedOn: true, nameOffered: true, model: 'claude-sonnet-5-5', effort: 'high', models: null, efforts: null,
  name: async (id, text, image) => {
    h.asked.push([text, image.media_type]);
    return { type: 'name_result', id, structured_output: { subject: 'a penguin', proof: [{ url: 'https://zoo.example/pesto' }], match: 'different', real_name: 'Pesto', why: 'w' }, seen: ['https://zoo.example/pesto'], lookups: { allowed: 3, refused: 0 }, usage: null };
  },
};`;
      const m = await t.bundle(t.target, 'src/background/name/run.js', {
        'src/background/state.js': FAKE_STATE,
        'src/background/name/picture.js': "export const axiomPicture = (mint) => 'https://cdn.example/' + mint + '.webp'; export const readPicture = async (ctx, url) => ({ url, type: 'image/webp', data: 'AAAA' });",
        'src/background/name/yandex.js': "export const YANDEX_LIMITS = { matches: 10, url: 2048, title: 200, description: 300, tag: 60 }; export const readYandex = async () => ({ status: 'failed', reason: 'timeout' });",
      });
      const record = { mint: MINT, name: null, ticker: null };
      const states = [];
      const run = m.runName(record, (mint, state) => states.push(state.state));
      run.catch(() => {});
      await sleep(150);
      t.eq(asked.length, 0, 'nothing asked before the name is known');
      record.name = 'Pingu';
      record.ticker = 'PINGU';
      await run;
      const state = session[`name.${MINT}`];
      t.ok(asked[0][0].includes('<coin name="Pingu" ticker="PINGU"/>'), asked[0][0].slice(0, 120));
      t.eq([state.state, state.coin, state.result.match, state.result.realName, states.at(-1)], ['done', 'Pingu', 'different', 'Pesto', 'done'], 'the answer');
    },
  },
  {
    name: 'the helper reconnects by itself: after a drop while on, the port is opened again after 5 s, 30 s and 2 min, three times at most',
    item: ITEM,
    run: async (t) => {
      const { BridgeClient } = await t.bundle(t.target, 'src/background/bridge/client.js');
      const ports = [];
      const timers = [];
      const open = () => {
        const port = { posts: [], postMessage: (m) => port.posts.push(m.type), onMessage: { addListener: (f) => (port.say = f) }, onDisconnect: { addListener: (f) => (port.drop = f) } };
        ports.push(port);
        return port;
      };
      const c = new BridgeClient(open, () => null, () => {}, (run, ms) => (timers.push({ run, ms }), timers.length));
      c.on();
      ports[0].drop();
      t.eq([c.state, timers.map((x) => x.ms)], ['error', [5000]], 'a retry is set');
      timers[0].run();
      t.eq([ports.length, ports[1].posts], [2, ['on']], 'the port is opened again');
      ports[1].drop();
      timers[1].run();
      ports[2].drop();
      timers[2].run();
      ports[3].drop();
      t.eq(timers.map((x) => x.ms), [5000, 30000, 120000], 'three retries, no fourth');
      c.on();
      ports[4].say({ type: 'state', state: 'ready', detail: null });
      ports[4].drop();
      t.eq(timers.at(-1).ms, 5000, 'a helper that answered starts the count again');
      c.off();
      const n = timers.length;
      c.on();
      c.off();
      ports.at(-1).drop();
      t.eq(timers.length, n, 'no retry once switched off');
    },
  },
  {
    name: 'the bridge: the quick take is a deep check of 4 lookups at low effort; its floors ask again only a real check',
    item: ITEM,
    run: async (t) => {
      const b = await t.bridge(t.target);
      const shared = await t.bundle(t.target, 'src/shared/deep-protocol.js');
      t.eq([b.QUICK_LOOKUPS, b.QUICK_EFFORT], [shared.QUICK_LOOKUPS, shared.QUICK_EFFORT], 'the same on both sides');
      const msg = (lookups) => b.parseIn({ type: 'deep', id: 'a', evidence: '<deep_check>e</deep_check>', lookups });
      t.eq([msg(4).type, msg(12).type, msg(24).type, msg(5).type], ['deep', 'deep', 'deep', 'refused'], 'the lookups a deep message may ask');
      t.eq(b.reaskNeed({ verdict: 'no_proof' }, 1, 4), null, 'a quick take is never asked again');
      t.ok(b.reaskNeed({ verdict: 'no_proof' }, 1, 24)?.short === true, 'nothing found after one lookup: asked again');
      t.eq([b.reaskNeed({ verdict: 'no_proof' }, 6, 24), b.reaskNeed({ verdict: 'no_story' }, 0, 24)], [null, null], 'enough lookups, or no story');
      const seen = new Set([b.linkKey(PRESS), b.linkKey('https://zoo.example/ca')]);
      t.eq(b.seenIn({ proof: [{ url: PRESS }, { url: 'https://made-up.example/' }], coin_address_url: 'https://zoo.example/ca' }, seen), [PRESS, 'https://zoo.example/ca'], "the answer's addresses the bridge saw");
      const ext = await t.bundle(t.target, 'src/shared/name-state.js');
      for (const url of [PRESS, 'https://twitter.com/zoo/status/1?s=20', 'https://old.reddit.com/r/x/comments/1/', 'http://m.example.com/a#b']) t.eq(ext.linkKey(url), b.linkKey(url), `linkKey ${url}`);
    },
  },
  {
    name: 'through the real bridge: a story check answers in the new shape, with the addresses it saw beside it',
    item: ITEM,
    run: async (t) => {
      const lookups = [{ tool: 'WebSearch', input: { query: 'zoo giraffe Pump' }, results: [{ title: 'Zoo names giraffe Pump', url: PRESS }] }, { tool: 'WebSearch', input: { query: 'giraffe named Pump zoo' } }];
      const r = await t.deepThroughBridge(t.target, { turns: [{ lookups, answer: answer() }] }, { evidence: '<deep_check coin="solana:x" lookup_limit="24" mode="check">test</deep_check>' });
      t.eq([r.end.type, r.end.structured_output?.verdict, r.end.seen, r.end.lookups], ['deep_result', 'true', [PRESS], { allowed: 2, refused: 0 }], 'the result');
      const quick = await t.deepThroughBridge(t.target, { turns: [{ lookups: [], answer: answer({ verdict: 'no_proof', proof: [] }) }] }, { lookups: 4 });
      t.eq([quick.end.type, quick.end.structured_output?.verdict, quick.end.reask], ['deep_result', 'no_proof', undefined], 'a quick take: answered, never asked again');
    },
  },
  {
    name: 'the prompts and schemas: six verdicts, false only with proof, a quick mode; the name check asks whether the name is real',
    item: ITEM,
    run: (t) => {
      const file = (name) => readFileSync(t.releaseFile(t.target, `utils/claude/${name}`), 'utf8');
      const schema = JSON.parse(file('deep-schema.json'));
      t.eq([schema.required, schema.properties.verdict.enum], [['proof', 'verdict', 'why', 'summary', 'news_date', 'coin_address_url'], ['true', 'partly_true', 'false', 'no_proof', 'shady_sources', 'no_story']], 'the story schema');
      const prompt = file('deep-system-prompt.md');
      t.ok(prompt.includes('Never call a story false because you found nothing') && prompt.includes('In `quick` mode') && !/red flag|story_link|tech score/i.test(prompt), 'the story prompt');
      t.eq(JSON.parse(file('name-schema.json')).properties.match.enum, ['same', 'different', 'unknown', 'no_subject'], 'the name schema');
      t.ok(file('name-system-prompt.md').includes('really called what the coin says'), 'the name prompt');
    },
  },
  {
    name: 'the scoreboard report speaks the new verdicts, and keeps the old entries under their old words',
    item: ITEM,
    run: async (t) => {
      const { scoreboardLines } = await t.bundle(t.target, 'src/shared/scoreboard-report.js');
      const e = (verdict) => ({ mint: MINT, at: NOW, verdict, p0: { usd: 1 }, p1h: { usd: 2 }, p24h: null });
      const lines = scoreboardLines([e('no_proof'), e('shady_sources'), e('true'), e('holds_up')]).join('\n');
      t.ok(/No proof yet \(1\)/.test(lines) && /Shady sources only \(1\)/.test(lines) && /True \(1\)/.test(lines) && /Story checks out \(before 0\.3\.26\) \(1\)/.test(lines), lines);
      t.ok(!/first of its wave|later copy/.test(lines), 'no first-or-copy split');
    },
  },
];
