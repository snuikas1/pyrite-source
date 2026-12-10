// 0.3.1: the live recording of 索拉纳 FeSq…aaQ6 (2026-10-17), a coin whose metadata links its X post only as
// x.com/i/status/<id>. Replays it through the new build (dist/extension/background.js; npm run build first) and the
// shipped 0.2.23 one, and checks the new build reads the post by ID and gives the deep check the post and its quote,
// with the author's handle, while 0.2.23 (like 0.3.0) never reads it. Kept out of test/fixtures/replay/: that replay
// allows only the step-2 items' differences, and this coin's whole X read is new.
// Usage: node test/istatus/check.mjs; prints N/N.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const shipped = resolve(process.env.PYRITE_SHIPPED ?? join(root, 'shipped', '0.2.23'));
const fixture = join(root, 'test', 'fixtures', 'istatus', 'istatus-solana.json');
const outDir = join(root, 'test', 'out', 'istatus');
mkdirSync(outDir, { recursive: true });

function drive(name, script) {
  const out = join(outDir, `${name}.json`);
  const r = spawnSync(process.execPath, [join(root, 'test/replay/drive.mjs'), script, fixture, out], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${name}: exit ${r.status}\n${r.stderr}`);
  const run = JSON.parse(readFileSync(out, 'utf8'));
  return {
    run,
    evidence: run.trace.filter((e) => e.kind === 'native.out' && e.message?.type === 'deep').map((e) => e.message.evidence),
    statusReads: run.trace.filter((e) => e.kind === 'fetch' && e.url === 'https://api.fxtwitter.com/2/status/2111437072020197563').length,
  };
}

const checks = [];
const check = (what, cond) => {
  checks.push(cond);
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`);
};

const now = drive('new', join(root, 'dist', 'extension', 'background.js'));
const old = drive('shipped', join(shipped, 'extension', 'background.js'));

check('new: no errors', now.run.errors.length === 0);
check('new: the post is read by its ID', now.statusReads > 0);
check('new: a deep check was asked for', now.evidence.length > 0);
for (const [i, text] of now.evidence.entries()) {
  check(`new deep ${i + 1}: <linked_post> with the author's handle`, /<linked_post handle="ExampleUser5" id="2111437072020197563"/.test(text));
  check(`new deep ${i + 1}: the post's words`, text.includes('we just got the official solana chinese name?'));
  check(`new deep ${i + 1}: the quoted post's words`, text.includes('Shanghai Solana Enterprise Management Co., Ltd. has been registered'));
  check(`new deep ${i + 1}: the read-again address names the author`, text.includes('read_again_at="https://api.fxtwitter.com/ExampleUser5/status/2111437072020197563"'));
}
check('new: the author\'s profile is read', now.run.trace.some((e) => e.kind === 'fetch' && e.url.startsWith('https://api.fxtwitter.com/2/profile/ExampleUser5')));
check('shipped 0.2.23: never reads the post (the bug this fixes)', old.statusReads === 0 && old.evidence.length > 0 && old.evidence.every((t) => !t.includes('<linked_post')));

const good = checks.filter(Boolean).length;
console.log(`${good}/${checks.length}`);
process.exit(good === checks.length ? 0 : 1);
