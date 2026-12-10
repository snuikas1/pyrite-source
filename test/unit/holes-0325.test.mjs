// 0.3.25, the holes. Four, each found by reading
// the code:
//   the dead buttons   the background keeps a scan's record with its page port; once the browser stopped the worker that
//                      port was gone, and the panel's Deep and name buttons, the pill's magnifier and the hotkey did
//                      nothing for the coin on screen (the pill could wait for good). The page now reads the coin again
//                      on a new port and sends the request at that scan's end; the hotkey reaches a tab without a port
//                      as a one-off message.
//   the stuck check    a deep check that stopped on an error stayed 'running' until the browser closed. It now ends as
//                      failed ('error'), and a side read that stops on an error counts as not read.
//   the second tab     a press for the coin whose check is running, from another page, was told nothing. It now follows
//                      the running check.
//   the full session   storage.session kept every coin's deep answer for good. It now keeps the newest 200.
const MINT = '6PoggvnwbZ283TU7ncMZaZrv5wJofnfjCrgPN78Vpump';
const OTHER = '5fWUvAaZM3NWhrp7dNVGK87fqna639LvtTRHGhpRpump';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// the page's scan controller with fakes: every port it opened (its posts, the page's side of it, and a way to close
// it), its scan ids counted from scan-1
async function controller(t) {
  const { createScanController } = await t.bundle(t.target, 'src/content/scan-controller.js');
  const ports = [];
  let ids = 0;
  const c = createScanController({
    claudeOn: async () => true,
    connect: (onMessage, onDisconnect) => {
      const port = { posts: [], postMessage: (m) => port.posts.push(m), send: onMessage, close: onDisconnect };
      ports.push(port);
      return port;
    },
    overlay: { update() {}, deepWaits() {}, deep() {}, name() {}, openPanel() {} },
    onScreen: () => true,
    failed() {},
    newId: () => `scan-${++ids}`,
    now: () => 0,
  });
  // a scan read to its end on the port it went out on
  const read = (port, scanId) => {
    port.send({ type: 'stage', message: { mint: MINT, scanId, stage: 'links', rows: [{ key: 'site', row: 'site', slot1: { state: 'no_site' }, receipts: [] }] } });
    port.send({ type: 'end', scanId, failed: false });
  };
  c.announce(MINT);
  read(ports[0], 'scan-1');
  return { c, ports, read };
}
const types = (port) => port.posts.map((p) => (p.scanId === undefined ? p.type : `${p.type} ${p.scanId}`));

// each way to ask for a check once the scan's port is gone: the coin is read again, and the request follows its end
const afterThePortWent = (press, request) => async (t) => {
  const k = await controller(t);
  k.ports[0].close();
  press(k.c);
  t.eq([k.ports.length, types(k.ports[1])], [2, ['coin scan-2']], 'the coin is read again first');
  k.read(k.ports[1], 'scan-2');
  t.eq(types(k.ports[1]), ['coin scan-2', `${request} scan-2`], 'the request, at the scan\'s end');
};

// run.js with a stand-in bridge: `deep(id)` gives each check's reply (a promise, or throws)
async function deepWith(t, deep) {
  const area = (data) => ({
    get: async (keys) => (keys === null ? structuredClone(data) : Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => k in data).map((k) => [k, structuredClone(data[k])]))),
    set: async (o) => void Object.assign(data, structuredClone(o)),
    remove: async (k) => void (Array.isArray(k) ? k : [k]).forEach((key) => delete data[key]),
  });
  const session = {};
  globalThis.chrome = { runtime: { id: 'test' }, storage: { session: area(session), local: area({}) } };
  globalThis.__holes = { deep, local: {}, cancels: [] };
  const FAKE_STATE = `
const h = globalThis.__holes;
const area = (data) => ({
  get: async (keys) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => k in data).map((k) => [k, structuredClone(data[k])])),
  set: async (o) => void Object.assign(data, structuredClone(o)),
});
export const localStore = area(h.local);
export const scanCtx = { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)), fetch: async (url) => ({ ok: false, reason: 'offline', status: null, url }), store: area({}) };
export const factStore = {};
export const bridge = {
  switchedOn: true,
  model: 'claude-sonnet-5-5',
  effort: 'high',
  models: null,
  efforts: null,
  deep: (id) => h.deep(id),
  cancel: (id) => void h.cancels.push(id),
};`;
  const m = await t.bundle(t.target, 'src/background/deep/run.js', { 'src/background/state.js': FAKE_STATE });
  return { m, session, cancels: globalThis.__holes.cancels };
}
const RECORD = { mint: MINT, ticker: 'HOLE', bundle: '<deep_check coin="solana:x">t</deep_check>', story: '' };
const answered = (t) => (id) => Promise.resolve({ type: 'deep_result', id, structured_output: t.FAKE_ANSWER, usage: null, lookups: { allowed: 6, refused: 0 } });
const listener = () => {
  const states = [];
  return { states, notify: (mint, state) => states.push(state?.state ?? null) };
};

export const cases = [
  {
    name: "the scan's port gone: the panel's Deep button reads the coin again and starts the check at its end",
    item: '0.3.25',
    run: afterThePortWent((c) => c.deep(), 'deep'),
  },
  {
    name: "the scan's port gone: the pill's magnifier does the same",
    item: '0.3.25',
    run: afterThePortWent((c) => c.pillDeep(), 'deep'),
  },
  {
    name: "the scan's port gone: the hotkey, sent as a one-off message, does the same",
    item: '0.3.25',
    run: afterThePortWent((c) => c.hotkey(), 'deep'),
  },
  {
    name: "the scan's port gone: the name button reads the coin again and starts the name check at its end",
    item: '0.3.25',
    run: afterThePortWent((c) => c.name(), 'name'),
  },
  {
    name: "a new port the tick opened is not the scan's: a press on it reads the coin again, never asks with the old scan",
    item: '0.3.25',
    run: async (t) => {
      const k = await controller(t);
      k.ports[0].close();
      k.c.tick();
      k.c.deep();
      t.eq(types(k.ports[1]), ['tick', 'coin scan-2'], 'on the new port');
      k.read(k.ports[1], 'scan-2');
      t.eq(types(k.ports[1]).at(-1), 'deep scan-2', 'the request');
    },
  },
  {
    name: 'the new scan failing leaves no press waiting',
    item: '0.3.25',
    run: async (t) => {
      for (const press of [(c) => c.deep(), (c) => c.name()]) {
        const k = await controller(t);
        k.ports[0].close();
        press(k.c);
        k.ports[1].send({ type: 'end', scanId: 'scan-2', failed: true });
        t.eq(types(k.ports[1]), ['coin scan-2'], 'nothing asked of a failed scan');
      }
    },
  },
  {
    name: "with the scan's port open a press goes out at once, on that port, and reads nothing again",
    item: null,
    run: async (t) => {
      const k = await controller(t);
      k.c.deep();
      t.eq([k.ports.length, types(k.ports[0])], [1, ['coin scan-1', 'deep scan-1']], 'posts');
    },
  },
  {
    name: 'a deep check that stops on an error ends as failed, its checks cancelled, and the next press runs',
    item: '0.3.25',
    run: async (t) => {
      let broken = true;
      const h = await deepWith(t, (id) => {
        if (broken) throw new Error('the port is gone');
        return answered(t)(id);
      });
      const one = listener();
      await h.m.runDeep(RECORD, one.notify);
      const state = h.session[`deep.${MINT}`];
      t.eq([state.state, state.reason, one.states.at(-1), h.m.runningDeep, h.cancels.length], ['failed', 'error', 'failed', null, 2], 'the failed check');
      broken = false;
      const two = listener();
      await h.m.runDeep(RECORD, two.notify);
      t.eq([h.session[`deep.${MINT}`].state, two.states.at(-1)], ['done', 'done'], 'the next press');
    },
  },
  {
    name: 'a side read that stops on an error counts as not read: the check still answers',
    item: '0.3.25',
    run: async (t) => {
      const h = await deepWith(t, answered(t));
      const boom = () => Promise.reject(new Error('read failed'));
      const one = listener();
      await h.m.runDeep({ ...RECORD, extras: { fees: boom, social: boom, copycats: boom, firsts: boom, names: [] } }, one.notify);
      t.eq([h.session[`deep.${MINT}`].state, one.states.at(-1)], ['done', 'done'], 'state');
    },
  },
  {
    name: 'a press from another page for the coin whose check is running follows it: told the running state, then the answer',
    item: '0.3.25',
    run: async (t) => {
      const replies = [];
      const h = await deepWith(t, (id) => new Promise((resolve) => replies.push(() => resolve({ type: 'deep_result', id, structured_output: t.FAKE_ANSWER, usage: null, lookups: { allowed: 6, refused: 0 } }))));
      const one = listener();
      const two = listener();
      const first = h.m.runDeep(RECORD, one.notify);
      await sleep(20);
      await h.m.runDeep(RECORD, two.notify);
      await sleep(20);
      t.eq(two.states, ['running'], 'told the state as it stands');
      for (const reply of replies) reply();
      await first;
      t.eq([one.states.at(-1), two.states.at(-1), replies.length], ['done', 'done', 2], 'both told the answer, of one press (its check and its quick take)');
    },
  },
  {
    name: "the session keeps the newest coins' deep answers: one pushed off the list is removed, one answered again moves to its end",
    item: '0.3.25',
    run: async (t) => {
      const { keepCoin, KEPT_KEY, KEPT_MAX } = await t.bundle(t.target, 'src/background/kept.js');
      const data = { 'deep.a': 1, 'deep.b': 2, 'deep.c': 3, 'name.a': 9 };
      const store = {
        get: async (key) => (key in data ? { [key]: structuredClone(data[key]) } : {}),
        set: async (o) => void Object.assign(data, structuredClone(o)),
        remove: async (keys) => void keys.forEach((key) => delete data[key]),
      };
      const keyOf = (mint) => `deep.${mint}`;
      for (const mint of ['a', 'b', 'c']) await keepCoin(store, 'deep', keyOf, mint, 2);
      t.eq([data[KEPT_KEY], Object.keys(data).filter((k) => k !== KEPT_KEY).sort()], [{ deep: ['b', 'c'] }, ['deep.b', 'deep.c', 'name.a']], 'the oldest pushed off');
      await keepCoin(store, 'deep', keyOf, 'b', 2);
      t.eq([data[KEPT_KEY], Object.keys(data).filter((k) => k !== KEPT_KEY).sort(), KEPT_MAX], [{ deep: ['c', 'b'] }, ['deep.b', 'deep.c', 'name.a'], 200], 'answered again: at the end, nothing removed');
    },
  },
  {
    name: 'a finished deep check puts its coin on that list; a running one does not',
    item: '0.3.25',
    run: async (t) => {
      const h = await deepWith(t, answered(t));
      await h.m.runDeep(RECORD, () => {});
      await h.m.runDeep({ ...RECORD, mint: OTHER }, () => {});
      await sleep(30);
      t.eq(h.session.kept, { deep: [MINT, OTHER] }, 'the list');
    },
  },
];
