// Runs a background build in the replay world (test/replay/env.mjs), opens page ports from tabs 1 and 2 and a popup
// port, presses the browser commands given, and prints what each port received. Usage: node hotkey-bg.mjs <background.js>
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import vm from 'node:vm';
import { createEnv } from '../../replay/env.mjs';

const script = resolve(process.argv[2]);
const env = createEnv({ clock: Date.parse('2026-10-16T10:00:00Z'), manifest: JSON.parse(readFileSync(join(dirname(script), 'manifest.json'), 'utf8')), bridgeScript: () => [] });
env.install();
const realLog = console.log;
for (const level of ['log', 'warn', 'error', 'info', 'debug']) console[level] = () => {};
vm.runInThisContext(readFileSync(script, 'utf8'), { filename: 'background.js' });
await env.settle();
const one = env.connectPage('pyrite', 1);
const two = env.connectPage('pyrite', 2);
const popup = env.connectPage('pyrite-popup');
let error = null;
try {
  env.press('deep-check', 2);
  env.press('something-else', 1);
  env.press('deep-check', 9);
} catch (e) {
  error = String(e?.message ?? e);
}
await env.settle();
two.close();
try {
  env.press('deep-check', 2);
} catch (e) {
  error ??= String(e?.message ?? e);
}
await env.settle();
realLog(JSON.stringify({ error, one: one.received, two: two.received, popup: popup.received, commands: await chrome.commands.getAll() }));
process.exit(0);
