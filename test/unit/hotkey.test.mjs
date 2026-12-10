// Item 10: the deep-check hotkey. A manifest `commands` entry (Alt+Shift+P, no new permission); the browser hands the
// command to the background with its tab, the background sends { type: 'hotkey' } to that tab's page port only, and
// the page starts the deep check as the pill's magnifier does, or only opens the panel on a coin that has one.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const MINT = '6PoggvnwbZ283TU7ncMZaZrv5wJofnfjCrgPN78Vpump';
const manifest = (t) => JSON.parse(readFileSync(t.target === 'new' ? join(t.root, 'src', 'public', 'manifest.json') : join(t.root, 'shipped', '0.2.23', 'extension', 'manifest.json'), 'utf8'));

// the page's scan controller with fakes: what it posts, and whether it asked the overlay to open the panel
async function controller(t) {
  const { createScanController } = await t.bundle(t.target, 'src/content/scan-controller.js');
  const posts = [];
  const seen = { opened: 0 };
  let receive = null;
  const c = createScanController({
    claudeOn: async () => true,
    connect: (onMessage) => ((receive = onMessage), { postMessage: (m) => posts.push(m) }),
    overlay: { update() {}, deepWaits() {}, deep() {}, openPanel: () => seen.opened++ },
    onScreen: () => true,
    failed() {},
    newId: () => 'scan-1',
    now: () => 0,
  });
  c.announce(MINT);
  const stage = { type: 'stage', message: { mint: MINT, scanId: 'scan-1', stage: 'links', rows: [{ key: 'site', row: 'site', slot1: { state: 'no_site' }, receipts: [] }] } };
  return { c, posts, seen, send: (m) => receive(m), stage, end: { type: 'end', scanId: 'scan-1', failed: false } };
}
// 0.3.26: a done state in the story check's shape (deep-state.js)
const DONE_RESULT = { verdict: 'no_story', summary: '', why: '', proof: [] };
const deepMsg = (state) => ({ type: 'deep', mint: MINT, deep: state === 'running' ? { mint: MINT, startedAt: 1, state: 'running' } : state === 'failed' ? { mint: MINT, startedAt: 1, state: 'failed', ms: 5, reason: 'timeout' } : { mint: MINT, startedAt: 1, state: 'done', ms: 5, result: DONE_RESULT, mode: 'one', outcome: 'one', shown: 0, checks: [{ state: 'done', ms: 5, result: DONE_RESULT, use: null, lookups: null }] } });

export const cases = [
  {
    name: 'the manifest names a deep-check command on Alt+Shift+P, and still only storage and nativeMessaging',
    item: 10,
    run: (t) => {
      const m = manifest(t);
      t.eq(m.commands?.['deep-check']?.suggested_key, { default: 'Alt+Shift+P' }, 'command');
      t.eq(m.permissions, ['storage', 'nativeMessaging'], 'permissions');
    },
  },
  {
    name: "the background sends the hotkey to the pressed tab's page port only",
    item: 10,
    run: (t) => {
      const bg = t.target === 'new' ? join(t.root, 'dist', 'extension', 'background.js') : join(t.root, 'shipped', '0.2.23', 'extension', 'background.js');
      const r = spawnSync(process.execPath, [join(t.root, 'test', 'unit', 'helpers', 'hotkey-bg.mjs'), bg], { encoding: 'utf8', timeout: 60000 });
      const out = JSON.parse(r.stdout.trim().split('\n').at(-1));
      t.eq([out.error, out.one, out.two, out.popup], [null, [], [{ type: 'hotkey' }], []], 'received');
      t.eq(out.commands, [{ name: 'deep-check', description: 'Deep check the coin open on axiom.trade', shortcut: 'Alt+Shift+P' }], 'commands');
    },
  },
  {
    name: 'a coin with no deep check: the hotkey starts one, as the magnifier does (sent once the coin is read)',
    item: 10,
    run: async (t) => {
      const k = await controller(t);
      k.send(k.stage);
      k.send({ type: 'hotkey' });
      t.eq(k.posts.filter((p) => p.type === 'deep'), [], 'not before the coin is read');
      k.send(k.end);
      t.eq([k.posts.filter((p) => p.type === 'deep'), k.seen.opened], [[{ type: 'deep', scanId: 'scan-1' }], 0], 'deep request');
    },
  },
  {
    name: 'a coin with an answer (done or failed), or one running: the hotkey only opens the panel',
    item: 10,
    run: async (t) => {
      for (const state of ['done', 'failed', 'running']) {
        const k = await controller(t);
        k.send(k.stage);
        k.send(k.end);
        k.send(deepMsg(state));
        k.send({ type: 'hotkey' });
        t.eq([k.posts.filter((p) => p.type === 'deep').length, k.seen.opened], [0, 1], state);
      }
    },
  },
  {
    name: 'a second press while the first waits for the coin only opens the panel',
    item: 10,
    run: async (t) => {
      const k = await controller(t);
      k.send({ type: 'hotkey' });
      k.send({ type: 'hotkey' });
      k.send(k.stage);
      k.send(k.end);
      t.eq([k.posts.filter((p) => p.type === 'deep').length, k.seen.opened], [1, 1], 'one deep request, one open');
    },
  },
  {
    name: 'the content script listens to no key for it: its only page key handler is Escape',
    item: null,
    run: (t) => {
      const src = readFileSync(join(t.baseOf(t.target), 'src', 'content', 'overlay.js'), 'utf8');
      const handlers = [...src.matchAll(/document\.addEventListener\(\s*'keydown',[\s\S]*?\n {2}\);/g)].map((m) => m[0]);
      t.eq([handlers.length, handlers.every((h) => /event\.key === 'Escape'/.test(h) && !/KeyP|'p'|'P'|altKey|shiftKey/.test(h))], [1, true], 'document key handlers');
    },
  },
];
