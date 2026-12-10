// Replays fixtures through a released build (its release candidate's background.js, taken from the release's git tag
// into test/out/v0XY/) and the new one (dist/extension/background.js; npm run build first), and compares their whole
// runs byte for byte: every request, port message, bridge message (the deep request with its evidence), storage read
// and write, and the final storage. Prints SAME or DIFF per fixture; for a DIFF, which kinds of event differ and how
// many of each, and the first differing line (both runs are kept in test/out/compare/).
// Usage: node test/replay/compare.mjs [--base 0.3.2|0.3.3|0.3.4|0.3.5|0.3.6|0.3.7|0.3.8|0.3.9|0.3.10] [--news-date]
//        [--slow-timeline <ms>] [--jupiter-full <ms>] [fixture name …]
//   --base       the release to compare with (default 0.3.10, the release before this one; 0.3.10's own report compared
//                with 0.3.9, 0.3.9's with 0.3.8, 0.3.8's with 0.3.7, 0.3.7's with 0.3.6, 0.3.6's with 0.3.5, 0.3.5's with 0.3.4, 0.3.4's with 0.3.3, 0.3.3's
//                with 0.3.2)
//   --news-date  0.3.4: each fixture with deep answers, on a copy whose every answer carries a news_date. The new
//                build keeps it on its deep results (newsDate). A base before 0.3.4 never had it: those are counted and
//                taken out of the new run. A base that keeps it too (0.3.4) must match with them in, each one the copy's
//                date. Everything else must be byte-identical (the deep evidence included)
//   --slow-timeline  0.3.10: both builds run with every X timeline page answering <ms> virtual ms late (drive.mjs), so
//                the new build's links stage goes out before the timeline is in; the runs are kept as <name>.slow.*
//   --jupiter-full  0.3.10 review: both builds run with Jupiter's rate window full for <ms> virtual ms from the first
//                Jupiter request (drive.mjs), so 0.3.9's resolve waits for its coin read and the new build's moves on
//                without it; the runs are kept as <name>.jupfull.*
// Default fixtures: every one in test/fixtures/replay, istatus and narrative. Exit 0 always: it reports, the report
// explains.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
// the release candidates that were installed and released (release-candidate/SHA256SUMS at each tag)
const RELEASES = {
  '0.3.2': 'f3d02542ff896616c91cefa1fb4934785043bf36187cd3ebd36c725ad812a439',
  '0.3.3': 'ac1fe070db0dbfeef9489dbf5428c458a15054913c0a686d636a57054ee59b1b',
  '0.3.4': '4f484df9ed6cdb1135013a8e6cfd93661f646cad0018759277a207904b9956f2',
  '0.3.5': '5a8bdab09d99953effb2c1b378b5d0fed9b5690324be21b411208b25a0731c67',
  '0.3.6': '23ad9381c0c4f2334527089d0e1a6dafd92524017e75b3232feecc5a3f794db8',
  '0.3.7': 'bf9f383351195cc8da00daf481ac696e3bbe5674d59c01648a24164cb886a0e3',
  '0.3.8': '13c8c2ba30d22c3d56b50e009c9e515c41b1d54c42a3fd2e78c4652305bc34a7',
  '0.3.9': '8c6e6eba7b632a1bbbd62ec07ecc52d855bfa97ccaaaa3cb0eb9062fa6990516',
  '0.3.10': 'c63e99c4cf279624039df97c41ff7ae356f9a6b2a76b44a87509650b534867a6',
  '0.3.11': '099cc03c39739ddb3efdee26ef0c882cae871fb801c303075c79340e372b9539',
  // 0.3.13: for the vote's before pictures (test/browser/vote-shots.mjs)
  '0.3.12': 'd9e2435c1c5ec92cf7e785d84893890f3fddae3ba7ebde221e90fed41789be1d',
  // 0.3.14: the base of its speed kinds (test/replay/speed-0314.mjs)
  '0.3.13': '210e3e440813bda5f46e6a9a69bb14c6e179021e7f3ba0e8484ec623d8126ae9',
  // 0.3.17: Paper's before pictures and the Night and Dark pixel check (test/browser/paper-shots.mjs)
  '0.3.16': 'da02efe4e7f192f495057572bdea7de87463de1018d0f4fd9b4c8ad606eeb90c',
  // 0.3.18: the panel without the name box held to 0.3.17's (test/browser/name-shots.mjs)
  '0.3.17': '765fd16706998d600fa77249fe21ed16dcbe6b5a2d90d14d84fa3807cd7e405b',
  // 0.3.20: every recorded scan held to 0.3.19's whole (node test/replay/compare.mjs --base 0.3.19)
  '0.3.19': '36b291e66b15917534c29ef5a5a371099d9ec4bb2563209b4bf2f50db78fc665',
  // 0.3.21: every recorded scan held to 0.3.20's but for its two changes (test/replay/explain-0321.mjs)
  '0.3.20': '839514f6d907c917f8ae7ef6f6e6762d7a2a0544a9acfaf9e49c74e9b03b4d2a',
  // 0.3.26: every recorded scan held to 0.3.25's but for the copycat check it removed (test/replay/scan-0326.mjs)
  '0.3.25': '390babe888bc6cd27721c359f2f8e24257e215eeb1b5152f90d19a8526c9077c',
};
// where a release's candidate is when not at its tag: v0.3.13 is on e7e12b5, the commit before its candidate's
const CANDIDATE_AT = { '0.3.13': 'b0721d4' };
// the releases whose deep results keep the news date (0.3.4 on)
const KEEPS_NEWS_DATE = new Set(['0.3.4', '0.3.5', '0.3.6', '0.3.7', '0.3.8', '0.3.9', '0.3.10', '0.3.11', '0.3.12', '0.3.13']);

// a release's extension folder, unpacked once from its tag's release candidate
export function releaseBuild(version) {
  const want = RELEASES[version];
  if (want === undefined) throw new Error(`no release ${version} (known: ${Object.keys(RELEASES).join(', ')})`);
  const dir = join(root, 'test', 'out', `v${version.replaceAll('.', '')}`);
  const stamp = join(dir, '.sha256');
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === want) return join(dir, 'extension');
  const zip = execFileSync('git', ['show', `${CANDIDATE_AT[version] ?? `v${version}`}:release-candidate/pyrite-trial.zip`], { cwd: root, maxBuffer: 1 << 26 });
  const sha = createHash('sha256').update(zip).digest('hex');
  if (sha !== want) throw new Error(`v${version}'s release candidate is ${sha}, not ${want}`);
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let at = zip.readUInt32LE(end + 16);
  for (let i = zip.readUInt16LE(end + 10); i > 0; i--) {
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLen = zip.readUInt16LE(at + 28);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLen);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const raw = zip.subarray(start, start + size);
    const path = join(dir, name);
    if (name.endsWith('/')) mkdirSync(path, { recursive: true });
    else {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, method === 0 ? raw : inflateRawSync(raw));
    }
    at += 46 + nameLen + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  writeFileSync(stamp, want);
  return join(dir, 'extension');
}

export const v032Build = () => releaseBuild('0.3.2');

const FIXTURE_DIRS = ['replay', 'istatus', 'narrative'].map((d) => join(root, 'test', 'fixtures', d)).filter(existsSync);

function drive(script, fixture, out, flags = []) {
  const r = spawnSync(process.execPath, [join(root, 'test/replay/drive.mjs'), script, fixture, out, ...flags], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${fixture}: exit ${r.status}\n${r.stderr}`);
  const { build: _, fixture: __, ...rest } = JSON.parse(readFileSync(out, 'utf8'));
  return rest;
}

// an event's kind for the summary: port messages by type (and stage), storage writes by key
function kindOf(e) {
  if (e.kind === 'port.out') return `port.out ${e.message?.type}${e.message?.type === 'stage' ? ` ${e.message.message?.stage}` : ''}`;
  if (e.kind === 'storage.set') return `storage.set ${e.area} ${Object.keys(e.items).join(',')}`;
  if (e.kind === 'fetch') return `fetch ${new URL(e.url).host}`;
  return e.kind;
}

export function compareRuns(a, b) {
  const sa = JSON.stringify(a, null, 1);
  const sb = JSON.stringify(b, null, 1);
  if (sa === sb) return null;
  const counts = new Map();
  const bucket = (run) => {
    const m = new Map();
    for (const e of run.trace) {
      const k = kindOf(e);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(JSON.stringify({ ...e, at: undefined }));
    }
    return m;
  };
  const ka = bucket(a);
  const kb = bucket(b);
  for (const k of new Set([...ka.keys(), ...kb.keys()])) {
    const x = ka.get(k) ?? [];
    const y = kb.get(k) ?? [];
    let n = Math.abs(x.length - y.length);
    for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) n++;
    if (n > 0) counts.set(k, `${n} (${x.length} → ${y.length})`);
  }
  for (const area of ['local', 'session']) {
    const keys = new Set([...Object.keys(a.storage?.[area] ?? {}), ...Object.keys(b.storage?.[area] ?? {})]);
    for (const key of keys) {
      if (JSON.stringify(a.storage?.[area]?.[key]) !== JSON.stringify(b.storage?.[area]?.[key])) counts.set(`final ${area} ${key}`, 'differs');
    }
  }
  const x = sa.split('\n');
  const y = sb.split('\n');
  const i = x.findIndex((line, k) => line !== y[k]);
  return { counts, line: i + 1, was: x[i], now: y[i] };
}

// 0.3.4: the news date every answer of a --news-date copy carries, and how the new build keeps it
export const NEWS_DATE = { date: '2025-10-20', why: 'Replay: the news date every answer of this copy carries.' };
const KEPT = { date: '2025-10-20', precision: 'day', why: NEWS_DATE.why };

// takes `newsDate` off every deep result (an object with facts and redFlags) in a run (or only counts them, with
// remove false); returns how many, and how many of them were not the date the copy's answers carry
export function dropNewsDates(run, remove = true) {
  let n = 0;
  let other = 0;
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === 'object') {
      if ('newsDate' in v && Array.isArray(v.facts) && Array.isArray(v.redFlags)) {
        if (JSON.stringify(v.newsDate) !== JSON.stringify(KEPT)) other++;
        if (remove) delete v.newsDate;
        n++;
      }
      Object.values(v).forEach(walk);
    }
  };
  walk(run);
  return { n, other };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--base');
  const base = at === -1 ? '0.3.10' : args[at + 1];
  const newsDate = args.includes('--news-date');
  const slowAt = args.indexOf('--slow-timeline');
  const fullAt = args.indexOf('--jupiter-full');
  const slowFlags = [
    ...(slowAt === -1 ? [] : ['--slow-timeline', args[slowAt + 1]]),
    ...(fullAt === -1 ? [] : ['--jupiter-full', args[fullAt + 1]]),
  ];
  const only = args.filter(
    (x, i) => !x.startsWith('--') && !['--base', '--slow-timeline', '--jupiter-full'].includes(args[i - 1]),
  );
  const old = join(releaseBuild(base), 'background.js');
  const now = join(root, 'dist', 'extension', 'background.js');
  const outDir = join(root, 'test', 'out', 'compare');
  mkdirSync(outDir, { recursive: true });
  const tag = `v${base.replaceAll('.', '')}`;
  let same = 0;
  let total = 0;
  let deepRequests = 0;
  for (const dir of FIXTURE_DIRS) {
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
      const name = f.replace(/\.json$/, '');
      if (only.length > 0 && !only.includes(name)) continue;
      let file = join(dir, f);
      if (newsDate) {
        const fx = JSON.parse(readFileSync(file, 'utf8'));
        if (!Array.isArray(fx.answers) || fx.answers.length === 0) continue;
        file = join(outDir, `${name}.news-date.json`);
        writeFileSync(file, JSON.stringify({ ...fx, answers: fx.answers.map((a) => ({ ...a, news_date: NEWS_DATE })) }));
      }
      total++;
      const label = `${name}${newsDate ? '.news-date' : ''}${slowAt === -1 ? '' : '.slow'}${fullAt === -1 ? '' : '.jupfull'}`;
      const a = drive(old, file, join(outDir, `${label}.${tag}.json`), slowFlags);
      const b = drive(now, file, join(outDir, `${label}.new.json`), slowFlags);
      const kept = KEEPS_NEWS_DATE.has(base);
      const dropped = newsDate ? dropNewsDates(b, !kept) : { n: 0, other: 0 };
      const baseDates = newsDate && kept ? dropNewsDates(structuredClone(a), false) : null;
      const deeps = b.trace.filter((e) => e.kind === 'native.out' && e.message?.type === 'deep').length;
      deepRequests += deeps;
      const d = compareRuns(a, b);
      const note = newsDate ? ` (${dropped.n} news dates ${kept ? `in the new run's deep results, ${baseDates.n} in ${base}'s, compared as they are` : "taken out of the new run's deep results"}${dropped.other ? `, ${dropped.other} NOT the copy's date` : ''}; ${deeps} deep requests${deeps === 0 ? ': no deep check ran, so nothing to date' : ''})` : '';
      // a run with a deep check must show the copy's news date, and only it; one without has none to show
      if (d === null && (!newsDate || (dropped.other === 0 && (dropped.n > 0) === (deeps > 0)))) {
        same++;
        console.log(`SAME ${label}${note}`);
      } else if (d === null) {
        console.log(`DIFF ${label}${note}: the news date was not kept as given`);
      } else {
        console.log(`DIFF ${label}${note}: ${[...d.counts].map(([k, v]) => `${k} ${v}`).join('; ')}\n  first at line ${d.line}\n  ${base}: ${d.was?.slice(0, 240)}\n  new:   ${d.now?.slice(0, 240)}`);
      }
    }
  }
  console.log(`${deepRequests} deep requests in the new runs`);
  console.log(`${same}/${total} byte-identical to ${base}${newsDate && !KEEPS_NEWS_DATE.has(base) ? ', once the news dates are taken out of the new runs' : newsDate ? ', the news dates included' : ''}`);
}
