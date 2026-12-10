// Runs a background build in the replay world (test/replay/env.mjs) and fires runtime.onInstalled with each reason the
// browser gives (install, chrome_update, shared_module_update, update), each time on a local storage that holds the
// watch trial's two keys (watchOn, watch.coins: 0.3.0 to 0.3.20) beside two keys the build keeps. Prints, per reason,
// the local keys left and the storage.remove calls made. Usage: node update-bg.mjs <background.js>
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import vm from 'node:vm';
import { createEnv } from '../../replay/env.mjs';

const script = resolve(process.argv[2]);
const env = createEnv({ clock: Date.parse('2026-10-29T10:00:00Z'), manifest: JSON.parse(readFileSync(join(dirname(script), 'manifest.json'), 'utf8')), bridgeScript: () => [] });
const LEFT = {
  watchOn: true,
  'watch.coins': { C1HQXp6Y8zHWkGNMqsHhoGt4mUqQXaCgP3ZFKxDEpump: { since: 1792700000000, alerts: [{ id: 'a1', text: 'watch: the site died' }], unseen: 1 } },
  deepThorough: false,
  scoreboard: { kept: true },
};
env.install();
const realLog = console.log;
for (const level of ['log', 'warn', 'error', 'info', 'debug']) console[level] = () => {};
vm.runInThisContext(readFileSync(script, 'utf8'), { filename: 'background.js' });
await env.settle();
const out = {};
let error = null;
for (const reason of ['install', 'chrome_update', 'shared_module_update', 'update']) {
  env.local.data.clear();
  for (const [k, v] of Object.entries(LEFT)) env.local.data.set(k, structuredClone(v));
  const from = env.trace.length;
  try {
    chrome.runtime.onInstalled.fire(reason === 'update' ? { reason, previousVersion: '0.3.20' } : { reason });
  } catch (e) {
    error ??= String(e?.message ?? e);
  }
  await env.settle();
  out[reason] = {
    left: [...env.local.data.keys()].sort(),
    removed: env.trace.slice(from).filter((e) => e.kind === 'storage.remove' && e.area === 'local').map((e) => e.keys),
  };
}
realLog(JSON.stringify({ error, ...out }));
process.exit(0);
