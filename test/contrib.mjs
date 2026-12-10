// npm run test:contrib: the checks a contributor can run on a plain clone, with no recorded fixtures, no 0.2.23
// baseline and no Windows. It builds the extension, runs every unit case on the current source, and runs the replays
// and the installer dry-runs where this checkout has what they need. A step that cannot run here is SKIP, not FAIL.
// The maintainer's release checks (zip layout, baseline comparisons) stay in `npm test` (test/run-all.mjs).
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildExtension } from '../scripts/build.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const results = [];

function report(name, status, detail) {
  results.push({ name, status });
  console.log(`${status} ${name}: ${detail}`);
}

function run(file, args = []) {
  const r = spawnSync(process.execPath, [file, ...args], { cwd: root, encoding: 'utf8' });
  return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '' };
}

// a script that prints "n/n" as its last line and exits 0 passes; its last line says what it found
function scored(name, file, args = []) {
  const r = run(join(root, file), args);
  const last = r.out.trim().split('\n').at(-1);
  const m = /^(\d+)\/(\d+)$/.exec(last);
  if (r.code === 0 && m && m[1] === m[2]) return report(name, 'PASS', `${m[1]}/${m[2]} pass`);
  const fails = r.out.split('\n').filter((l) => /^(FAIL |  new FAIL |FAIL\s)/.test(l)).slice(0, 8);
  report(name, 'FAIL', `${last} (exit ${r.code})${r.err ? ` ${r.err.trim().split('\n').at(-1)}` : ''}${fails.map((l) => `\n  ${l.trim()}`).join('')}`);
}

try {
  report('build', 'PASS', relative(root, await buildExtension()));
} catch (error) {
  report('build', 'FAIL', error.message);
}

scored('unit cases (current source)', 'test/unit/run.mjs', ['--new-only']);

const recorded = existsSync(join(root, 'test', 'fixtures', 'replay'));
// the replays also read the release tag v0.3.25 from git, so a clone without tags (or without .git) skips them
const hasTag = spawnSync('git', ['rev-parse', '--verify', '--quiet', 'v0.3.25^{commit}'], { cwd: root }).status === 0;
for (const [name, file] of [
  ['scan replay', 'test/replay/scan-0326.mjs'],
  ['linked post replay', 'test/replay/linked-post-0331.mjs'],
  ['x i/status link', 'test/istatus/check.mjs'],
]) {
  if (!recorded) report(name, 'SKIP', 'needs the recorded fixtures in test/fixtures/, which this checkout does not have');
  else if (!hasTag) report(name, 'SKIP', 'needs the release tag v0.3.25 (git fetch --tags)');
  else scored(name, file);
}

const inst = run(join(root, 'test/installer/check.mjs'));
const instLast = inst.out.trim().split('\n').at(-1);
if (/^skipped/.test(instLast)) report('installers', 'SKIP', instLast.replace(/^skipped:\s*/, ''));
else scored('installers', 'test/installer/check.mjs');

const failed = results.filter((r) => r.status === 'FAIL');
const skipped = results.filter((r) => r.status === 'SKIP');
console.log(`\n${results.length - failed.length - skipped.length} passed, ${skipped.length} skipped, ${failed.length} failed`);
process.exit(failed.length > 0 ? 1 : 0);
