// npm test: every check that needs no browser. Builds dist/extension/ first.
//   1. release files: release-files/ and src/public/ hold shipped/0.2.23's files, except the ones test/changes.mjs
//      lists as changed or added by a step-2 item; dist/extension/ holds src/public/'s files unchanged
//   2. package: the zip has the 0.2.23 release zip's entries, order, file modes and methods, plus the listed new
//      files; every non-script entry holds its source's bytes
//   3. manifest: version 0.3.31 (test/changes.mjs VERSION), the same key (extension ID), permissions storage and nativeMessaging only, the same
//      hosts and content scripts
//   4. vendor/: the third-party code is the tag rebuild-0.2.23's, unchanged
//   5. unit tests (test/unit/), each case run on the new source and on 0.2.23
//   6. scan replay (0.3.26): every recorded fixture through the new build and the 0.3.25 release; the scans must match
//      but for the copycat check 0.3.26 removed (test/replay/scan-0326.mjs)
//   6b. 0.3.31: the coin's linked post, six recorded-coin variants through the new build and the 0.3.25 release
//      (test/replay/linked-post-0331.mjs); the scan replay above lets the one new row, "X post unread", differ and
//      checks it appears exactly where the 0.3.25 release left the linked post unread
//   7. 0.3.1: the live recording of a coin that links its X post as x.com/i/status/<id> (test/istatus/check.mjs)
//   8. 0.3.6: the installers (test/installer/check.mjs): the Windows -DryRun and the Mac --dry-run change nothing, the
//      login wait has a limit, the model fallback is Claude Code's own default
// 0.3.26 (narrative first) re-based the kit: the checks of the 0.2.23 rebuild, the exam, the old whole-run replay and
// the first-coin recordings covered the answer and the copycat check that release removed, and went with them.
// The static equivalence check of the rebuild (tools/rebuild/check-bundle.cjs) proved 0.2.23; since src/ changes on
// purpose in 0.3.0 it is no longer part of npm test (node tools/rebuild/check-bundle.cjs all still runs it).
// PYRITE_SHIPPED: another 0.2.23 release folder to use as the baseline (default shipped/0.2.23).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { buildExtension } from '../scripts/build.mjs';
import { writeZip, zipEntries } from '../scripts/package.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const shipped = resolve(process.env.PYRITE_SHIPPED ?? join(root, 'shipped', '0.2.23'));
const only = process.argv.slice(2);
const results = [];

async function step(name, fn) {
  if (only.length > 0 && !only.some((o) => name.startsWith(o))) return;
  let ok = false;
  let detail;
  try {
    detail = await fn();
    ok = true;
  } catch (error) {
    detail = error.message;
  }
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
}

const files = (dir) =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));

function sameBytes(from, to) {
  const list = files(from);
  const bad = list.filter((f) => !existsSync(join(to, relative(from, f))) || !readFileSync(f).equals(readFileSync(join(to, relative(from, f)))));
  if (bad.length > 0) throw new Error(`differ from ${relative(root, to)}: ${bad.map((f) => relative(root, f)).join(', ')}`);
  return list.length;
}

// a zip's central directory: name, unix mode, method, data
function readZip(file) {
  const buf = readFileSync(file);
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const out = [];
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const mode = buf.readUInt32LE(at + 38) >>> 16;
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    out.push({ name, mode: `0o${mode.toString(8)}`, method: method === 0 ? 'store' : 'deflate', data: method === 0 ? raw : inflateRawSync(raw) });
    at += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function run(file, args = [], cwd = root) {
  const r = spawnSync(process.execPath, [file, ...args], { cwd, encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
const score = (r) => {
  const last = r.out.trim().split('\n').at(-1);
  const m = /^(\d+)\/(\d+)$/.exec(last);
  if (!m || r.code !== 0 || m[1] !== m[2]) throw new Error(`${last} (exit ${r.code})${r.err ? ` ${r.err.trim().split('\n').at(-1)}` : ''}`);
  return `${m[1]}/${m[2]} pass`;
};

await step('build', async () => relative(root, await buildExtension()));

const { CHANGED, ADDED, VERSION, PERMISSIONS } = await import('./changes.mjs');
// where each release path comes from in this repo
const sourceOf = (name) => (name.startsWith('extension/') ? join(root, 'src', 'public', name.slice('extension/'.length)) : join(root, 'release-files', name));

await step('release files', () => {
  const list = [
    ...files(join(root, 'release-files')).map((f) => relative(join(root, 'release-files'), f)),
    ...files(join(root, 'src', 'public')).map((f) => `extension/${relative(join(root, 'src', 'public'), f)}`),
  ].map((f) => f.split('\\').join('/'));
  const bad = [];
  let same = 0;
  for (const name of list) {
    const old = join(shipped, name);
    const mine = readFileSync(sourceOf(name));
    if (!existsSync(old)) {
      if (!(name in ADDED)) bad.push(`${name}: new, not listed in test/changes.mjs ADDED`);
    } else if (mine.equals(readFileSync(old))) {
      if (name in CHANGED) bad.push(`${name}: listed as changed but identical to 0.2.23`);
      else same++;
    } else if (!(name in CHANGED)) bad.push(`${name}: differs from 0.2.23, not listed in test/changes.mjs CHANGED`);
  }
  for (const name of [...Object.keys(CHANGED), ...Object.keys(ADDED)]) if (!list.includes(name)) bad.push(`${name}: listed but missing`);
  if (bad.length > 0) throw new Error(bad.join('; '));
  const k = sameBytes(join(root, 'src', 'public'), join(root, 'dist', 'extension'));
  return `${same} files identical to 0.2.23; changed on purpose: ${Object.entries(CHANGED).map(([f, why]) => `${f} (${why})`).join(', ') || 'none'}; added: ${Object.entries(ADDED).map(([f, why]) => `${f} (${why})`).join(', ') || 'none'}; ${k} src/public files copied unchanged into dist/extension/`;
});

await step('package', () => {
  const out = join(root, 'test', 'out', 'pyrite-trial.zip');
  writeZip(zipEntries(), out);
  const got = readZip(out);
  const want = JSON.parse(readFileSync(join(root, 'test', 'fixtures', 'release-0.2.23-zip-entries.json'), 'utf8')).entries;
  const key = (e) => `${e.name} ${e.mode} ${e.method}`;
  // the 0.2.23 entries, in their order, with only listed files (and the folders that hold them) between them
  const added = got.filter((e) => !want.some((w) => w.name === e.name));
  const unlisted = added.filter((e) => !(e.name in ADDED) && !(e.name.endsWith('/') && Object.keys(ADDED).some((a) => a.startsWith(e.name))));
  if (unlisted.length > 0) throw new Error(`entries not in 0.2.23 and not listed: ${unlisted.map((e) => e.name).join(', ')}`);
  const kept = got.filter((e) => want.some((w) => w.name === e.name)).map(key).join('\n');
  if (kept !== want.map(key).join('\n')) throw new Error(`0.2.23 entries differ:\n${kept}\n---\n${want.map(key).join('\n')}`);
  const scripts = [];
  for (const e of got.filter((x) => !x.name.endsWith('/'))) {
    if (e.name.endsWith('.js')) scripts.push(e.name);
    else if (!readFileSync(sourceOf(e.name)).equals(e.data)) throw new Error(`${e.name} differs from its source`);
  }
  return `${got.length} entries: the release zip's ${want.length} with the same names, order, modes and methods${added.length ? `, plus ${added.map((e) => e.name).join(', ')}` : ''}; non-script files identical to their sources; ${scripts.length} scripts built`;
});

await step('manifest', () => {
  const m = JSON.parse(readFileSync(join(root, 'dist', 'extension', 'manifest.json'), 'utf8'));
  const old = JSON.parse(readFileSync(join(shipped, 'extension', 'manifest.json'), 'utf8'));
  const same = (k) => JSON.stringify(m[k]) === JSON.stringify(old[k]);
  if (m.version !== VERSION) throw new Error(`version ${m.version}, want ${VERSION}`);
  if (JSON.stringify(m.permissions) !== JSON.stringify(PERMISSIONS)) throw new Error(`permissions ${JSON.stringify(m.permissions)}`);
  for (const k of ['key', 'host_permissions', 'content_scripts', 'background', 'manifest_version', 'optional_permissions']) if (!same(k)) throw new Error(`${k} changed`);
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  if (pkg.version !== VERSION) throw new Error(`package.json version ${pkg.version}`);
  const extra = Object.keys(m).filter((k) => !(k in old));
  return `version ${m.version}, same key, permissions ${m.permissions.join(' and ')} only, same hosts and content scripts${extra.length ? `; new keys: ${extra.join(', ')}` : ''}`;
});

await step('vendor', () => {
  const r = spawnSync('git', ['diff', '--quiet', 'rebuild-0.2.23', '--', 'vendor'], { cwd: root });
  if (r.status !== 0) throw new Error(`vendor/ differs from rebuild-0.2.23 (git exit ${r.status})`);
  return `${files(join(root, 'vendor')).length} files unchanged since rebuild-0.2.23`;
});

// 0.3.14: the unit runner's whole output kept (test/out/unit-items.txt) and its FAIL lines in the step's detail, so a
// failing case's name is not lost to the summary's last line
await step('unit items', () => {
  const r = run(join(root, 'test/unit/run.mjs'));
  mkdirSync(join(root, 'test', 'out'), { recursive: true });
  writeFileSync(join(root, 'test', 'out', 'unit-items.txt'), `${r.out}${r.err ? `\n--- stderr\n${r.err}` : ''}`);
  try {
    return score(r);
  } catch (error) {
    const fails = r.out.split('\n').filter((l) => /^(FAIL |  new FAIL |  0\.2\.23 )/.test(l));
    throw new Error(`${error.message}${fails.map((l) => `\n  ${l.trim()}`).join('')}`);
  }
});
// 0.3.26: every recorded scan through the new build and the 0.3.25 release: the same rows, ends and deep evidence but
// for the copycat check 0.3.26 removed, and the story check answering in its new shape (test/replay/scan-0326.mjs)
await step('scan replay', () => score(run(join(root, 'test/replay/scan-0326.mjs'))));
// 0.3.31: the coin's linked post: Jupiter's X link (in time and late), the post's race and retry, and the panel's
// "X post unread" row, each through the new build and the 0.3.25 release (test/replay/linked-post-0331.mjs)
await step('linked post replay', () => score(run(join(root, 'test/replay/linked-post-0331.mjs'))));
await step('x i/status link', () => score(run(join(root, 'test/istatus/check.mjs'))));
// 0.3.6 (items 7, 8, 9): the installers' dry runs, login wait and model fallback, run without installing anything
await step('installers', () => score(run(join(root, 'test/installer/check.mjs'))));

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks pass`);
process.exit(failed.length > 0 ? 1 : 0);
