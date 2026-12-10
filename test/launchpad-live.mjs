// The launchpad check's free part, live (0.3.30): reads a launchpad's pages, its front page's code and its programs on
// chain (read only: nothing is signed or sent), as the extension does, with Claude off, and prints its Copy report.
// Not part of npm test: it needs the network. Usage: node test/launchpad-live.mjs [site address]   (pump.fun by default)
// Behind a proxy, Node 22 reads HTTPS_PROXY when NODE_USE_ENV_PROXY=1 is set.
import * as lib from './unit/lib.mjs';

const url = process.argv[2] ?? 'https://pump.fun/';
const area = (data) => ({
  get: async (keys) => (keys === null ? structuredClone(data) : Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => k in data).map((k) => [k, structuredClone(data[k])]))),
  set: async (o) => void Object.assign(data, structuredClone(o)),
  remove: async () => {},
});
const session = {};
globalThis.chrome = { runtime: { id: 'live' }, storage: { session: area(session), local: area({}) } };
const FAKE_STATE = `
import { createSafeFetch } from 'real:src/background/web/safe-fetch.js';
const area = (data) => ({ get: async (keys) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => k in data).map((k) => [k, data[k]])), set: async () => {} });
export const localStore = area({});
export const scanCtx = { fetch: createSafeFetch(), now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)), store: area({}) };
export const factStore = {};
export const bridge = { switchedOn: false, launchpadOffered: null, model: null, effort: null };`;
const run = await lib.bundle('new', 'src/background/launchpad/run.js', { 'src/background/state.js': FAKE_STATE });
const { launchpadReport } = await lib.bundle('new', 'src/shared/launchpad-state.js');
const { parseLaunchpadState } = await lib.bundle('new', 'src/shared/launchpad-state.js');
const started = Date.now();
await run.runLaunchpad({ key: 'lp.tab', url }, (key, state) => {
  if (state.state === 'running') console.log(`… ${state.phase} (${Math.round((Date.now() - started) / 1000)} s)`);
});
const state = parseLaunchpadState(session['lp.tab']);
console.log(state === null ? `unreadable state: ${JSON.stringify(session['lp.tab']).slice(0, 400)}` : launchpadReport(state));
