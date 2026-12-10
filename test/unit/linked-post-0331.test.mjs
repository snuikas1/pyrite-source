// 0.3.31, the coin's linked post. The story check rests on the X post a coin links. Its read was one request, and
// fxtwitter answers a post that exists with a false 404 on some requests (each a draw of its own, 0.3.14), so a coin
// that links its post could reach the story check with the post unread. Now the read is a race of two requests, a
// failed try is made once more after a second, a post Jupiter's late answer brings is read too (0.3.29 already puts
// Jupiter's X link among the coin's links when it is on time), and a post still unread says so in the panel ("X post
// unread, press ↻"). test/replay/linked-post-0331.mjs holds the whole-scan proofs (Jupiter late, the retry inside a
// scan); these cases hold each rule on its own.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ITEM = '0.3.31';
const MINT = '3AAY6f16doTFBZ16cZ6q6poW2mF4bed8PwFCQe2Hpump';
const ID = '2112928728967709181';
const NOW = Date.UTC(2026, 11, 9, 12);

// fxtwitter's real answer for that post, as the Pablo fixture recorded it
const fixture = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'fixtures', 'replay', 'live0313-pablo-3aay.json'), 'utf8'));
const GOOD_BODY = Buffer.from(fixture.responses.find((r) => r.url === `https://api.fxtwitter.com/2/status/${ID}`).bodyBase64, 'base64').toString('utf8');

const answer = (status, body = '') => ({ ok: true, status, url: 'https://api.fxtwitter.com/', redirected: false, headers: new Headers(), body, truncated: false });
const good = () => answer(200, GOOD_BODY);
const missing = () => answer(404, '{"code":404,"message":"NOT_FOUND"}');
const failed = (reason, status = null) => ({ ok: false, reason, status, url: 'https://api.fxtwitter.com/' });

// a scan context on a virtual clock: each request is answered by `script(index)` = { res, after } (ms the answer takes);
// every request and sleep is kept
function context(script) {
  let now = 0;
  const requests = [];
  const sleeps = [];
  return {
    requests,
    sleeps,
    at: () => now,
    ctx: {
      now: () => now,
      sleep: async (ms) => {
        sleeps.push(ms);
        now += ms;
      },
      fetch: async (url, opts) => {
        const start = now;
        const index = requests.length;
        requests.push({ url, at: start, timeoutMs: opts.timeoutMs, noStore: opts.noStore === true });
        const { res, after = 0 } = script(index);
        await Promise.resolve();
        now = Math.max(now, start + after);
        return res;
      },
    },
  };
}

const status = async (t, script, fakes = {}) => {
  const { checkStatus } = await t.bundle(t.target, 'src/background/x/fetch.js', fakes);
  const k = context(script);
  const fact = await checkStatus(ID, k.ctx);
  return { fact, ...k };
};

export const cases = [
  {
    name: 'the post is asked for twice at once, out of the HTTP cache, and the first 200 is the read',
    item: ITEM,
    run: async (t) => {
      const r = await status(t, (i) => ({ res: i === 0 ? missing() : good() }));
      t.eq([r.requests.length, r.requests.every((q) => q.noStore && q.at === 0)], [2, true], 'two requests, at once, no-store');
      t.eq([r.fact.source.status, r.fact.data?.post.id, r.sleeps], ['complete', ID, []], 'the second one answered 200: that is the read, no retry');
    },
  },
  {
    name: 'a false 404 on both requests: one more try a second later reads the post',
    item: ITEM,
    run: async (t) => {
      const r = await status(t, (i) => ({ res: i < 2 ? missing() : good() }));
      t.eq(r.sleeps, [1000], 'one pause of a second');
      t.eq(r.requests.map((q) => q.at), [0, 0, 1000, 1000], 'a second race of two after it');
      t.eq([r.fact.source.status, r.fact.data?.post.id], ['complete', ID], 'the post read on the retry');
    },
  },
  {
    name: 'still failing after the retry: unavailable with the reason, and no third try',
    item: ITEM,
    run: async (t) => {
      const r = await status(t, () => ({ res: missing() }));
      t.eq(r.requests.length, 4, 'two tries of two');
      t.eq([r.fact.source.status, r.fact.source.reason, r.fact.data], ['unavailable', 'http 404', null], 'unavailable');
    },
  },
  {
    name: 'a time-out, no answer, a 5xx and a 200 that holds no post are tried again; a rate limit, a challenge and a refused host are not',
    item: ITEM,
    run: async (t) => {
      const tries = [
        ['timeout', failed('timeout'), true],
        ['unreachable', failed('unreachable'), true],
        ['http 502', failed('http 502', 502), true],
        ['a 200 with no post', answer(200, '{"code":200,"status":null}'), true],
        ['http 429', failed('http 429', 429), false],
        ['challenge', failed('challenge', 403), false],
        ['refused host', failed('refused host'), false],
        ['a 410', answer(410, ''), false],
      ];
      for (const [what, res, retried] of tries) {
        const r = await status(t, () => ({ res }));
        t.eq(r.requests.length, retried ? 4 : 2, `${what}: ${retried ? 'tried again' : 'not tried again'}`);
      }
    },
  },
  {
    name: 'a post that is gone (fxtwitter\'s tombstone) is an answer: read once, "empty answer", no retry',
    item: ITEM,
    run: async (t) => {
      const r = await status(t, () => ({ res: answer(200, '{"code":200,"status":{"type":"tombstone"}}') }));
      t.eq([r.fact.source.status, r.fact.source.reason, r.requests.length, r.sleeps], ['unavailable', 'empty answer', 2, []], 'tombstone');
    },
  },
  {
    name: 'the retry fits the 8 s the read is given: after a 4 s time-out it has 3 s, and with the time spent there is none',
    item: ITEM,
    run: async (t) => {
      const slow = await status(t, (i) => (i < 2 ? { res: failed('timeout'), after: 4000 } : { res: good() }));
      t.eq(slow.requests.map((q) => q.timeoutMs), [4000, 4000, 3000, 3000], 'the first try 4 s, the retry what is left of 8 s after the pause');
      t.eq(slow.fact.data?.post.id, ID, 'read on the retry');
      const spent = await status(t, () => ({ res: missing(), after: 7500 }));
      t.eq([spent.requests.length, spent.sleeps], [2, []], 'no time left for a retry: none made');
    },
  },
  {
    name: 'a bad post id is refused before any request',
    item: null,
    run: async (t) => {
      const { checkStatus } = await t.bundle(t.target, 'src/background/x/fetch.js');
      const k = context(() => ({ res: good() }));
      const fact = await checkStatus('not-an-id', k.ctx);
      t.eq([fact.source.status, fact.source.reason, k.requests.length], ['unavailable', 'bad response', 0], 'refused');
    },
  },
  {
    name: 'the retry has its own switch (race-switch.js STATUS_RETRY): off, the post is one race of two and no more',
    item: ITEM,
    run: async (t) => {
      const off = await status(t, () => ({ res: missing() }), { 'src/background/x/race-switch.js': 'export const FX_RACE = true;\nexport const STATUS_RETRY = false;' });
      t.eq([off.requests.length, off.sleeps], [2, []], 'one race of two');
    },
  },
  {
    name: 'the finding "X post unread": a linked post whose read failed; not when it was read, when it is gone, or when no post is linked',
    item: ITEM,
    run: async (t) => {
      const { freeFindings } = await t.bundle(t.target, 'src/background/checks/findings.js');
      const origin = (reason) => ({ fact: 'x_status', kind: 'x', source: { status: 'unavailable', reason, fetchedAt: NOW, ttlMs: 0 }, data: null, receipts: [] });
      const input = (over) => ({
        coin: { coin: { mint: MINT, cto: false, links: [], symbol: 'PABLO', name: 'Pablo', createdAt: NOW - 36e5 }, now: NOW, ageMs: 36e5, siteDomain: null, xHandle: null },
        site: null, dns: null, domainAge: null, certs: null, page: null, siteTokens: null, xProfile: null, xTimeline: null, xTokens: null,
        xWebsite: null, origin: null, pair: null, lp: null, finalClass: null, linkedPost: { handle: 'enw1nged', id: ID },
        ...over,
      });
      const ids = (rows) => rows.map((row) => row.reason.id);
      const unread = freeFindings(input({ origin: origin('http 404') }));
      t.eq(ids(unread), ['x_post_unread'], 'a 404 after the retry');
      t.eq([unread[0].block, unread[0].colour, unread[0].key], ['x', 'none', 'finding:x_post_unread'], 'a grey X finding: never on the pill');
      t.eq(ids(freeFindings(input({ origin: origin('timeout') }))), ['x_post_unread'], 'a time-out');
      t.eq(ids(freeFindings(input({ origin: null }))), ['x_post_unread'], 'never read at all');
      t.eq(ids(freeFindings(input({ origin: origin('empty answer') }))), [], 'a post that is gone: nothing to press ↻ for');
      t.eq(ids(freeFindings(input({ origin: origin('http 404'), linkedPost: null }))), [], 'no post linked');
    },
  },
  {
    name: 'the panel says it above "show all": the line, once; not while the scan runs; the X block does not list it again',
    item: ITEM,
    run: async (t) => {
      const { panelModel } = await t.bundle(t.target, 'src/shared/panel/panel-model.js');
      const rows = [
        { key: 'site', row: 'site', slot1: { state: 'age', ageMs: 36e5 }, receipts: [] },
        { key: 'finding:x_post_unread', row: 'finding', block: 'x', colour: 'none', reason: { id: 'x_post_unread', params: {} }, receipts: [] },
        { key: 'finding:x:x_joined', row: 'finding', block: 'x', colour: 'none', reason: { id: 'x_joined', params: { at: NOW } }, receipts: [] },
      ];
      const scan = (over) => ({ address: MINT, mint: MINT, rows, ended: true, failed: false, updatedAt: NOW, ...over });
      const model = panelModel(scan(), NOW);
      t.eq(model.notice, 'X post unread, press ↻', 'the line');
      t.eq(model.blocks.find((b) => b.block === 'x').items.map((i) => i.reason), ['X joined Dec 2026'], 'the X block keeps its own findings only');
      t.eq(panelModel(scan({ ended: false }), NOW).notice, null, 'not while the scan runs');
      t.eq(panelModel(scan({ rows: rows.slice(0, 1) }), NOW).notice, null, 'not without the row');
    },
  },
  {
    name: 'the panel draws the line as a status line above the "show all" button, once, with "show all" open or shut',
    item: ITEM,
    run: async (t) => {
      const made = [];
      const fake = (tag) => {
        const node = {
          tag, className: '', textContent: '', dataset: {}, children: [], attrs: {},
          append(...kids) { this.children.push(...kids); },
          replaceChildren(...kids) { this.children = kids; },
          prepend(...kids) { this.children.unshift(...kids); },
          setAttribute(k, v) { this.attrs[k] = v; },
          addEventListener() {},
          getRootNode: () => ({ activeElement: null }),
          contains: () => false,
          querySelector: () => null,
          scrollTop: 0,
        };
        made.push(node);
        return node;
      };
      globalThis.document = { createElement: fake, createElementNS: (ns, tag) => fake(tag) };
      try {
        const { panelModel } = await t.bundle(t.target, 'src/shared/panel/panel-model.js');
        const { renderPanel, panelState } = await t.bundle(t.target, 'src/shared/panel/panel-view.js');
        const rows = [
          { key: 'site', row: 'site', slot1: { state: 'age', ageMs: 36e5 }, receipts: [] },
          { key: 'finding:x_post_unread', row: 'finding', block: 'x', colour: 'none', reason: { id: 'x_post_unread', params: {} }, receipts: [] },
        ];
        const model = panelModel({ address: MINT, mint: MINT, rows, ended: true, failed: false, updatedAt: NOW }, NOW);
        const draw = (showAll) => {
          const root = fake('div');
          const state = panelState();
          state.showAll = showAll;
          renderPanel(root, model, state, { check() {}, close() {}, redraw() {} });
          const body = root.children.find((c) => c.className === 'body');
          return body.children.map((c) => `${c.className}:${c.textContent || c.children.map((k) => k.textContent).join('|')}`);
        };
        const shut = draw(false);
        t.eq(shut.filter((line) => line.includes('X post unread')), ['status:X post unread, press ↻'], 'once, as a status line');
        t.ok(shut.findIndex((line) => line.startsWith('status:X post unread')) < shut.findIndex((line) => line.startsWith('more:')), 'above the show-all row');
        t.eq(draw(true).filter((line) => line.includes('X post unread')).length, 1, 'still once with "show all" open');
      } finally {
        delete globalThis.document;
      }
    },
  },
];
