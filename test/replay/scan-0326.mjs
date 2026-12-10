// 0.3.26, narrative first: the scan itself must read a coin as 0.3.25 did, but for what 0.3.26 removed on purpose (the
// copycat check with its pictures stage, and the fee read). Every recorded fixture goes through the 0.3.25 release
// (its candidate, from the tag) and the new build (dist/extension/background.js; npm run build first), and per fixture:
//   - each scan's stages end with the same rows, the copycat and verified-name rows and the pictures stage left out
//   - each scan ends the same way (failed or not)
//   - the first deep check is given the same <evidence>, <story_evidence> and <social_posts>, to the byte
//   - the new build throws nothing, and its story check, answered in the new shape, ends as a done answer with a
//     verdict, its proof link kept, and a quick take beside it
// 0.3.31 (the coin's linked post): one row is new on purpose, "X post unread, press ↻" (x_post_unread). It is left out
// of the comparison, and checked on its own: the new build's scan has it exactly when the 0.3.25 release's deep
// evidence says the coin's linked post was not read (and not for a post that is gone, 'not read: empty answer')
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
const NEW_ROW = /x_post_unread/;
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
      stages[`${e.port} ${m.message.scanId} ${m.message.stage}`] = m.message.rows.filter((row) => !GONE_ROW.test(`${row.key} ${row.reason?.id ?? ''}`) && !NEW_ROW.test(row.key)).map(unlistedDate);
    } else if (m?.type === 'end') ends.push(`${e.port} ${m.scanId} ${m.failed}`);
  }
  return { stages, ends: ends.sort() };
}
// the scans that ended with the unread-post row as their last links stage
function unreadScans(run) {
  const last = {};
  for (const e of run.trace) {
    const m = e.kind === 'port.out' ? e.message : null;
    if (m?.type === 'stage' && m.message.stage === 'links') last[`${e.port} ${m.message.scanId}`] = m.message.rows.some((row) => NEW_ROW.test(row.key));
  }
  return Object.entries(last).filter(([, has]) => has).map(([key]) => key).sort();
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
// 0.3.31: that link is a post, which the 0.3.25 release never read, so the recording holds no fxtwitter answer for it.
// The new build asks for it (a race of two, retried once) and meets nothing recorded, so its scan shows "X post unread"
// and the evidence says so. The row is expected there, and only with those requests behind it: the post's id asked for
// and not one fxtwitter answer in the recording
const postRequests = (run, id) => run.trace.filter((e) => e.kind === 'fetch' && e.url === `https://api.fxtwitter.com/2/status/${id}`);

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
    // 0.3.31: the unread-post row, in the scans whose linked post the 0.3.25 release did not read
    const jupiterPost = /\/status\/(\d+)/.exec(JUPITER_LINK_CHANGE[name] ?? '')?.[1] ?? null;
    const wasUnread = /<linked_post [^>]*status="not read: (?!empty answer)/.test(evidence(was)?.[1] ?? '');
    const unread = unreadScans(now);
    if (jupiterPost !== null) {
      // the Jupiter post: unread in the replay, because the recording never had it, and asked for at least twice (the race)
      const asked = postRequests(now, jupiterPost);
      if (unread.length === 0) problems.push('unread-post row missing, the Jupiter post has no recorded answer');
      if (asked.length < 2 || asked.some((e) => e.answer !== 'none')) problems.push(`the Jupiter post was asked ${asked.length} times, answers: ${asked.map((e) => e.answer).join(',')}`);
      if (!/<linked_post [^>]*status="not read: /.test(evidence(now)?.[1] ?? '')) problems.push('story evidence does not say the linked post was not read');
    } else if (wasUnread !== (unread.length > 0)) problems.push(`unread-post row ${unread.length > 0 ? 'present' : 'missing'}, the linked post was ${wasUnread ? '' : 'not '}unread`);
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
