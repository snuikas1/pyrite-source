// 0.3.26, narrative first: the scan itself must read a coin as 0.3.25 did, but for what 0.3.26 removed on purpose (the
// copycat check with its pictures stage, and the fee read). Every recorded fixture goes through the 0.3.25 release
// (its candidate, from the tag) and the new build (dist/extension/background.js; npm run build first), and per fixture:
//   - each scan's stages end with the same rows, the copycat and verified-name rows and the pictures stage left out
//   - each scan ends the same way (failed or not)
//   - the first deep check is given the same <evidence>, <story_evidence> and <social_posts>, to the byte
//   - the new build throws nothing, and its story check, answered in the new shape, ends as a done answer with a
//     verdict, its proof link kept, and a quick take beside it
// Usage: node test/replay/scan-0326.mjs [fixture name …]; prints N/N.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { releaseBuild } from './compare.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = join(root, 'test', 'fixtures', 'replay');
const outDir = join(root, 'test', 'out', 'scan-0326');
mkdirSync(outDir, { recursive: true });
const only = process.argv.slice(2);
const names = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).filter((n) => only.length === 0 || only.includes(n)).sort();
const base = join(releaseBuild('0.3.25'), 'background.js');
const next = join(root, 'dist', 'extension', 'background.js');

function drive(name, tag, script, flags = []) {
  const out = join(outDir, `${name}.${tag}.json`);
  const r = spawnSync(process.execPath, [join(root, 'test/replay/drive.mjs'), script, join(dir, `${name}.json`), out, ...flags], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${name} ${tag}: exit ${r.status}\n${r.stderr}`);
  return JSON.parse(readFileSync(out, 'utf8'));
}

const GONE_ROW = /copycat|impersonat/;
const LIST_DATE_ROW = /^pair_(unlisted|fake)$/;
// a pair row's stock-list date blanked (0.3.27 refreshed the list; see the header)
const unlistedDate = (row) => (LIST_DATE_ROW.test(row.reason?.id ?? '') && row.reason.params ? { ...row, reason: { ...row.reason, params: { ...row.reason.params, date: '' } } } : row);
// what a run's scans came to: per port, scan and stage the last rows (without the removed check's), and each scan's end
function scans(run) {
  const stages = {};
  const ends = [];
  for (const e of run.trace) {
    if (e.kind !== 'port.out') continue;
    const m = e.message;
    if (m?.type === 'stage' && m.message.stage !== 'pictures') {
      stages[`${e.port} ${m.message.scanId} ${m.message.stage}`] = m.message.rows.filter((row) => !GONE_ROW.test(`${row.key} ${row.reason?.id ?? ''}`)).map(unlistedDate);
    } else if (m?.type === 'end') ends.push(`${e.port} ${m.scanId} ${m.failed}`);
  }
  return { stages, ends: ends.sort() };
}
const block = (text, tag) => new RegExp(`<${tag}[ >][\\s\\S]*?</${tag}>`).exec(text ?? '')?.[0] ?? null;
const evidence = (run) => {
  const first = run.trace.find((e) => e.kind === 'native.out' && e.message?.type === 'deep')?.message.evidence;
  return first === undefined ? null : ['evidence', 'story_evidence', 'social_posts'].map((tag) => block(first, tag));
};
// 0.3.29 (Rocky Davis): the coin's metadata file did not answer, and Jupiter's coin read has its X post. The coin now
// has that link (services/jupiter.js), so its story evidence gains it, and nothing else changes: the expected change,
// by fixture (the link's text as the story evidence gives it)
const JUPITER_LINK_CHANGE = {
  'rocky-davis': 'twitter https://x.com/bonk_inu/status/2128189560345776442 (listed in jupiter)',
};

let good = 0;
for (const name of names) {
  const problems = [];
  try {
    const was = drive(name, 'base', base);
    const now = drive(name, 'new', next, ['--story-answer']);
    const a = scans(was);
    const b = scans(now);
    for (const key of new Set([...Object.keys(a.stages), ...Object.keys(b.stages)])) {
      if (JSON.stringify(a.stages[key] ?? []) !== JSON.stringify(b.stages[key] ?? [])) problems.push(`stage ${key} differs`);
    }
    if (JSON.stringify(a.ends) !== JSON.stringify(b.ends)) problems.push(`ends differ: ${a.ends} / ${b.ends}`);
    const [ea, eb] = [evidence(was), evidence(now)];
    const jupiterLink = JUPITER_LINK_CHANGE[name];
    if (jupiterLink !== undefined && ea !== null && eb !== null) {
      // 0.3.29: only the story evidence may differ, and it must give the Jupiter link as a coin_links line
      if (ea[0] !== eb[0] || ea[2] !== eb[2]) problems.push('deep evidence differs outside story_evidence');
      const linkLine = `<coin_links>\n${jupiterLink}\n</coin_links>`;
      if (!eb[1]?.includes(linkLine)) problems.push(`story_evidence lacks the Jupiter link: ${eb[1]?.slice(0, 300)}`);
    } else if (JSON.stringify(ea) !== JSON.stringify(eb)) problems.push(`deep evidence differs (${ea === null ? 'none before' : eb === null ? 'none now' : ['evidence', 'story_evidence', 'social_posts'].filter((_, i) => ea[i] !== eb[i]).join(', ')})`);
    if (now.errors.length > 0) problems.push(`new build errors: ${now.errors.join('; ').slice(0, 300)}`);
    const thrown = now.trace.filter((e) => e.kind === 'console.error' || e.kind === 'console.warn').map((e) => e.text);
    if (thrown.length > 0) problems.push(`new build logged: ${thrown.join('; ').slice(0, 300)}`);
    if (eb !== null) {
      const deeps = Object.entries(now.storage.session).filter(([key]) => key.startsWith('deep.')).map(([, value]) => value);
      const done = deeps.find((d) => d.state === 'done');
      if (done === undefined) problems.push(`no done story check (${deeps.map((d) => `${d.state} ${d.reason ?? ''}`).join(', ') || 'none kept'})`);
      else if (done.result.verdict !== 'true' || done.result.proof[0]?.url !== 'https://example.com/story' || done.quick?.result.verdict !== 'true') problems.push(`story answer: ${JSON.stringify(done).slice(0, 300)}`);
    }
  } catch (error) {
    problems.push(String(error.message).slice(0, 400));
  }
  if (problems.length === 0) good++;
  console.log(`${problems.length === 0 ? 'ok  ' : 'FAIL'} ${name}${problems.map((p) => `\n     ${p}`).join('')}`);
}
console.log(`${good}/${names.length}`);
process.exit(good === names.length && names.length > 0 ? 0 : 1);
