// Records a replay fixture live: runs a background build (the shipped 0.2.23 one unless --build names another) on one
// coin with real fetches (virtual clock standing still while each is out) and saves every answer to
// test/fixtures/replay/<name>.json. Set-cookie headers are not kept; recordedWith is the build's repo-relative path.
// Usage: node test/replay/record.mjs <name> <mint> [answers.json] [--build <background.js>]
//   e.g. --build dist/extension/background.js records with the new build (after npm run build), or on the PC
//   --build <app>\extension\background.js records with the installed one
// answers.json: a list of deep-check answers for the fake bridge to give (none: the deep check fails).
// Behind a proxy (as in a cloud session) set NODE_USE_ENV_PROXY=1 so Node's fetch uses HTTPS_PROXY.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2);
const at = argv.indexOf('--build');
const build = resolve(at === -1 ? join(root, 'shipped/0.2.23/extension/background.js') : argv[at + 1] ?? '');
const [name, mint, answersFile] = at === -1 ? argv : [...argv.slice(0, at), ...argv.slice(at + 2)];
if (!name || !mint || (at !== -1 && !existsSync(build))) {
  console.log('usage: node test/replay/record.mjs <name> <mint> [answers.json] [--build <background.js>]');
  process.exit(2);
}
const file = join(root, 'test', 'fixtures', 'replay', `${name}.json`);
mkdirSync(dirname(file), { recursive: true });
const clock = Math.floor(Date.now() / 60000) * 60000;
const answers = answersFile ? JSON.parse(readFileSync(answersFile, 'utf8')) : [];
writeFileSync(file, JSON.stringify({ name, mint, clock, source: 'recorded live', answers, responses: [] }, null, 1) + '\n');
const out = join(root, 'test', 'out', `record-${name}.json`);
mkdirSync(dirname(out), { recursive: true });
const r = spawnSync(process.execPath, [join(root, 'test/replay/drive.mjs'), build, file, out, '--record'], { stdio: 'inherit' });
const saved = JSON.parse(readFileSync(file, 'utf8'));
const failed = saved.responses.filter((x) => x.error !== undefined);
console.log(`${file}: ${saved.responses.length} answers recorded, ${failed.length} failed to fetch`);
process.exit(r.status ?? 1);
