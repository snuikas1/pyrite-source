// The world a background build runs in during a replay: a virtual clock (Date and timers; time moves only when every
// pending task has run, straight to the next timer), counted UUIDs, an in-memory chrome API, a fetch that answers
// from a recording, and a fake native bridge. Everything the build does is written to `trace`, in order.
import { createHash } from 'node:crypto';

const realSetImmediate = globalThis.setImmediate;
const realSetTimeout = globalThis.setTimeout;
const RealDate = globalThis.Date;
const FETCH_WORKER = `
const { parentPort } = require('node:worker_threads');
parentPort.on('message', async ({ n, method, url, body, headers }) => {
  const base = { method, url, ...(body === undefined ? {} : { requestBody: body }) };
  try {
    const res = await fetch(url, { method, headers, body, redirect: 'follow', signal: AbortSignal.timeout(20000) });
    const bytes = Buffer.from(await res.arrayBuffer());
    // set-cookie is dropped: a recording keeps no cookie a site handed out
    const kept = Object.fromEntries([...res.headers].filter(([name]) => name.toLowerCase() !== 'set-cookie'));
    parentPort.postMessage({ n, entry: { ...base, status: res.status, headers: kept,
      ...(res.url && res.url !== url ? { finalUrl: res.url } : {}), ...(res.redirected ? { redirected: true } : {}),
      bodyBase64: bytes.toString('base64') } });
  } catch (error) {
    parentPort.postMessage({ n, entry: { ...base, error: String(error.cause?.code ?? error.name ?? 'error') } });
  }
});`;

// record: true fetches for real (through the environment's network) and keeps every answer in `recorded`; virtual
// time stands still while a real request is out, so a replay of the recording takes the same path.
// slow (0.3.10): [{ test(url), ms }]: the answers to the URLs a test matches come that many virtual ms late (a slow
// service, such as the X timeline the 0.3.10 links stage no longer waits for); none by default, so every other replay
// answers at once as before.
// held (0.3.10 review): { test(url), ms }: a service's rate window full, as quick browsing leaves Jupiter's: from the
// first request the test matches, every one it matches in the next <ms> virtual ms is answered 429 with an
// x-ratelimit-reset (epoch seconds) at that window's end, and takes no recorded answer; null by default.
export function createEnv({
  clock,
  responses = [],
  bridgeScript = () => [],
  manifest = {},
  record = false,
  slow = [],
  held = null,
}) {
  const trace = [];
  const log = (kind, data) => trace.push({ kind, at: now - clock, ...data });

  // --- clock and timers
  let now = clock;
  let seq = 0;
  const timers = new Map();
  class FakeDate extends RealDate {
    constructor(...args) {
      super(...(args.length === 0 ? [now] : args));
    }
    static now() {
      return now;
    }
  }
  const setTimeout = (fn, ms = 0, ...args) => {
    const id = ++seq;
    timers.set(id, { at: now + Math.max(0, Number(ms) || 0), id, fn: () => fn(...args) });
    return id;
  };
  const clearTimeout = (id) => void timers.delete(id);
  const setInterval = () => {
    throw new Error('setInterval is not faked');
  };
  let inflight = 0;
  const idle = async () => {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => realSetImmediate(r));
      while (inflight > 0) await new Promise((r) => realSetTimeout(r, 5));
    }
  };
  // runs until nothing is pending, or until `until()` holds; returns false if it gave up
  async function settle(until = () => false, maxTimers = 100000) {
    for (let n = 0; n < maxTimers; n++) {
      await idle();
      if (until()) return true;
      if (timers.size === 0) return true;
      const next = [...timers.values()].sort((a, b) => a.at - b.at || a.id - b.id)[0];
      timers.delete(next.id);
      now = Math.max(now, next.at);
      next.fn();
    }
    return false;
  }

  // --- ids
  let uuid = 0;
  const randomUUID = () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}`;

  // --- storage
  const event = (() => {
    const listeners = new Set();
    return {
      addListener: (f) => listeners.add(f),
      removeListener: (f) => listeners.delete(f),
      hasListener: (f) => listeners.has(f),
      fire: (...a) => [...listeners].forEach((f) => f(...a)),
    };
  });
  const onChanged = event();
  const clone = (v) => (v === undefined ? undefined : structuredClone(v));
  const area = (name) => {
    const data = new Map();
    const pick = (keys) => {
      if (keys === null || keys === undefined) return Object.fromEntries([...data].map(([k, v]) => [k, clone(v)]));
      if (typeof keys === 'string') keys = [keys];
      if (Array.isArray(keys)) return Object.fromEntries(keys.filter((k) => data.has(k)).map((k) => [k, clone(data.get(k))]));
      return Object.fromEntries(Object.entries(keys).map(([k, d]) => [k, data.has(k) ? clone(data.get(k)) : d]));
    };
    return {
      data,
      get: async (keys) => {
        const out = pick(keys);
        log('storage.get', { area: name, keys: keys ?? null });
        return out;
      },
      set: async (items) => {
        const changes = {};
        for (const [k, v] of Object.entries(items)) {
          changes[k] = { oldValue: clone(data.get(k)), newValue: clone(v) };
          data.set(k, clone(v));
        }
        log('storage.set', { area: name, items: clone(items) });
        onChanged.fire(changes, name);
      },
      remove: async (keys) => {
        const changes = {};
        for (const k of typeof keys === 'string' ? [keys] : keys) {
          if (data.has(k)) changes[k] = { oldValue: clone(data.get(k)) };
          data.delete(k);
        }
        log('storage.remove', { area: name, keys });
        if (Object.keys(changes).length > 0) onChanged.fire(changes, name);
      },
    };
  };
  const local = area('local');
  const session = area('session');

  // --- ports
  const portPair = (name, onOut) => {
    const msg = event();
    const disc = event();
    let open = true;
    const port = {
      name,
      sender: { id: 'hegfbajilkihmgclmnajpkhckogfplni' },
      onMessage: msg,
      onDisconnect: disc,
      postMessage: (m) => {
        if (!open) throw new Error('Attempting to use a disconnected port object');
        onOut(clone(m));
      },
      disconnect: () => {
        open = false;
      },
    };
    return { port, deliver: (m) => msg.fire(clone(m), port), close: () => ((open = false), disc.fire(port)) };
  };
  const onConnect = event();
  const onCommand = event();
  const pages = [];
  // tab: the browser tab a page port comes from (content scripts' ports carry it in sender.tab)
  const connectPage = (name, tab = null) => {
    const index = pages.length;
    const received = [];
    const pair = portPair(name, (m) => {
      received.push(m);
      log('port.out', { port: index, message: m });
    });
    if (tab !== null) pair.port.sender.tab = { id: tab };
    pages.push({ ...pair, received });
    onConnect.fire(pair.port);
    return {
      send: (m) => {
        log('port.in', { port: index, message: m });
        pair.deliver(m);
      },
      received,
      close: pair.close,
    };
  };

  // --- native bridge: replies come from bridgeScript(message, state)
  const bridge = { sent: [], port: null };
  const connectNative = (host) => {
    log('native.connect', { host });
    const pair = portPair(host, (m) => {
      bridge.sent.push(m);
      log('native.out', { message: m });
      for (const reply of bridgeScript(m, bridge)) {
        setTimeout(() => {
          log('native.in', { message: reply });
          pair.deliver(reply);
        }, reply.afterMs ?? 0);
      }
    });
    bridge.port = pair;
    return pair.port;
  };

  // --- fetch
  const served = new Map();
  const keyOf = (method, url, body) => `${method} ${url}${body === undefined ? '' : ` ${body}`}`;
  const table = new Map();
  for (const r of responses) {
    const k = keyOf(r.method ?? 'GET', r.url, r.requestBody);
    if (!table.has(k)) table.set(k, []);
    table.get(k).push(r);
  }
  const recorded = [];
  // real requests run in a worker thread, where the timers are real (Node's fetch uses the global timers)
  let worker = null;
  let ask = 0;
  const asked = new Map();
  async function fetchReal(method, url, body, init) {
    if (worker === null) {
      const { Worker } = await import('node:worker_threads');
      worker = new Worker(FETCH_WORKER, { eval: true });
      worker.unref();
      worker.on('message', ({ n, entry }) => {
        asked.get(n)(entry);
        asked.delete(n);
      });
    }
    inflight++;
    try {
      const n = ++ask;
      const entry = await new Promise((done) => {
        asked.set(n, done);
        worker.postMessage({ n, method, url, body, headers: init.headers });
      });
      recorded.push(entry);
      return entry;
    } finally {
      inflight--;
    }
  }
  let heldUntil = null;
  // 0.3.14: the fxtwitter race (src/background/x/fetch.js fxBefore) asks the same read twice at once, both out of the
  // HTTP cache (cache: 'no-store'). A recording holds one answer per read, fxtwitter's draw when it was recorded, so
  // the second of two such requests made at the same virtual moment is the same read: it gets its twin's answer (when
  // recording, its twin's real request's) and takes none of its own from the recording or the network
  const twins = new Map();
  const fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const body = init.body === undefined ? undefined : String(init.body);
    if (held !== null && !record && held.test(url) && now < (heldUntil ??= now + held.ms)) {
      log('fetch', { method, url, ...(body === undefined ? {} : { body }), answer: 429 });
      return {
        status: 429,
        url,
        redirected: false,
        type: 'basic',
        headers: new Headers({ 'x-ratelimit-reset': String(Math.ceil(heldUntil / 1000)) }),
        body: { getReader: () => ({ read: async () => ({ done: true, value: undefined }), cancel: async () => {} }) },
      };
    }
    const k = keyOf(method, url, body);
    const twin = init.cache === 'no-store' ? twins.get(k) : undefined;
    let r;
    if (twin !== undefined && twin.at === now) {
      twins.delete(k);
      r = await twin.answer;
    } else {
      const n = served.get(k) ?? 0;
      served.set(k, n + 1);
      const list = table.get(k);
      const answer = record ? fetchReal(method, url, body, init) : list?.[Math.min(n, list.length - 1)];
      if (init.cache === 'no-store') twins.set(k, { at: now, answer });
      r = record ? await answer : answer;
    }
    const lateMs = record ? 0 : (slow.find((s) => s.test(url))?.ms ?? 0);
    if (lateMs > 0) await new Promise((done) => setTimeout(done, lateMs));
    log('fetch', { method, url, ...(body === undefined ? {} : { body }), ...(init.cache === 'no-store' ? { noStore: true } : {}), answer: r === undefined ? 'none' : r.error ?? r.status });
    if (r === undefined || r.error !== undefined) throw new TypeError('fetch failed');
    const bytes = r.bodyBase64 !== undefined ? Buffer.from(r.bodyBase64, 'base64') : Buffer.from(r.body ?? '', 'utf8');
    let done = false;
    return {
      status: r.status,
      url: r.finalUrl ?? url,
      redirected: r.redirected ?? false,
      type: 'basic',
      headers: new Headers(r.headers ?? {}),
      body: {
        getReader: () => ({
          read: async () => (done ? { done: true, value: undefined } : ((done = true), { done: false, value: new Uint8Array(bytes) })),
          cancel: async () => {},
        }),
      },
    };
  };

  const chrome = {
    runtime: {
      id: 'hegfbajilkihmgclmnajpkhckogfplni',
      lastError: undefined,
      onConnect,
      onMessage: event(),
      onInstalled: event(),
      onStartup: event(),
      connectNative,
      getManifest: () => clone(manifest),
      getURL: (p) => `chrome-extension://hegfbajilkihmgclmnajpkhckogfplni/${p.replace(/^\//, '')}`,
    },
    storage: { local, session, onChanged },
    // the toolbar icon's badge (the watch trial's, 0.3.0 to 0.3.20): kept so a badge a build still sets is logged
    action: {
      setBadgeText: async (details) => log('action.badge', { text: details.text }),
      setBadgeBackgroundColor: async () => {},
    },
    // the deep-check hotkey (0.3.0): the browser fires onCommand with the active tab; press() stands in for it
    commands: { onCommand, getAll: async () => clone(Object.entries(manifest.commands ?? {}).map(([name, c]) => ({ name, description: c.description ?? '', shortcut: c.suggested_key?.default ?? '' }))) },
  };

  // A stand-in image decoder for the coin pictures (0.3.0): Node has no createImageBitmap or OffscreenCanvas.
  // It reads only the replay fixtures' test images (binary PGM: "P5", width, height, 255, one grey byte per pixel)
  // and refuses anything else, as a broken image would be; real PNG decoding is proven in Chromium
  // (test/unit/image-hash.test.mjs).
  const createImageBitmap = async (blob) => {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const head = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(Buffer.from(bytes.subarray(0, 32)).toString('latin1'));
    if (head === null) throw new Error('InvalidStateError: the image could not be decoded');
    const [w, h] = [Number(head[1]), Number(head[2])];
    return { width: w, height: h, grey: bytes.subarray(head[0].length, head[0].length + w * h), close() {} };
  };
  class OffscreenCanvas {
    constructor(width, height) {
      this.width = width;
      this.height = height;
      this.pixels = new Uint8ClampedArray(width * height * 4).fill(255);
    }
    getContext() {
      const c = this;
      return {
        fillStyle: '#000',
        fillRect: () => c.pixels.fill(255),
        drawImage: (img, x, y, w, h) => {
          for (let j = 0; j < h; j++) {
            for (let i = 0; i < w; i++) {
              const v = img.grey[Math.floor((j * img.height) / h) * img.width + Math.floor((i * img.width) / w)];
              c.pixels.set([v, v, v, 255], ((y + j) * c.width + (x + i)) * 4);
            }
          }
        },
        getImageData: (x, y, w, h) => ({ data: c.pixels.slice(0, w * h * 4) }),
      };
    }
  }

  function install() {
    Object.assign(globalThis, { Date: FakeDate, setTimeout, clearTimeout, setInterval, fetch, chrome, createImageBitmap, OffscreenCanvas });
    delete globalThis.browser;
    Object.defineProperty(globalThis.crypto, 'randomUUID', { value: randomUUID, configurable: true });
    // the same SHA-256, answered without a trip through Node's thread pool, so its timing cannot vary
    Object.defineProperty(globalThis.crypto.subtle, 'digest', {
      value: async (algorithm, bytes) => {
        if (String(algorithm.name ?? algorithm).toUpperCase() !== 'SHA-256') throw new Error(`digest ${algorithm} is not faked`);
        const out = createHash('sha256').update(new Uint8Array(bytes.buffer ?? bytes, bytes.byteOffset ?? 0, bytes.byteLength)).digest();
        return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
      },
      configurable: true,
    });
  }

  // moves the virtual clock on, as time passing between two user actions does
  const advance = (ms) => {
    now += ms;
    log('advance', { ms });
  };
  const press = (command, tab) => {
    log('command', { command, tab });
    onCommand.fire(command, { id: tab });
  };

  return { trace, install, settle, connectPage, press, advance, bridge, local, session, now: () => now, log, recorded };
}
