// 0.3.31, the coin's linked post. The story check rests on the X post a coin links, and a scan could end without it:
//   - Jupiter lists the coin's X link (its `twitter` field) and the scan never took it, so a coin whose Dexscreener
//     profile and metadata read gave none had no post to read;
//   - Jupiter's coin read can land after resolve moved on (its rate window full), and the early coin has none of it;
//   - the post's read was one request, and fxtwitter's false 404 left it unread.
// Each case is a recorded coin (test/fixtures/replay/live0313-pablo-3aay.json, whose post enw1nged/2112928728967709181
// the metadata links) changed in one way, driven through the new build (dist/extension/background.js; npm run build
// first) and the 0.3.25 release, and the deep check's own story evidence read. The 0.3.25 release is the proof that
// each case fails without the change. Usage: node test/replay/linked-post-0331.mjs; prints N/N.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { releaseBuild } from './compare.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outDir = join(root, 'test', 'out', 'linked-post-0331');
mkdirSync(outDir, { recursive: true });
const source = JSON.parse(readFileSync(join(root, 'test', 'fixtures', 'replay', 'live0313-pablo-3aay.json'), 'utf8'));
const POST = 'https://api.fxtwitter.com/2/status/2112928728967709181';
const POST_LINK = 'https://x.com/enw1nged/status/2112928728967709181';
const ACCOUNT_LINK = 'https://x.com/enw1nged';
const base = join(releaseBuild('0.3.25'), 'background.js');
const next = join(root, 'dist', 'extension', 'background.js');

const decode = (r) => Buffer.from(r.bodyBase64, 'base64').toString('utf8');
const encode = (text) => Buffer.from(text, 'utf8').toString('base64');

// the metadata's X link: removed (null), or replaced
function metadataLink(link) {
  return (responses) =>
    responses.map((r) => {
      if (!r.url.startsWith('https://metadata.j7tracker.io/') || r.bodyBase64 === undefined) return r;
      const json = JSON.parse(decode(r));
      if (link === null) delete json.twitter;
      else json.twitter = link;
      return { ...r, bodyBase64: encode(JSON.stringify(json)) };
    });
}
// Jupiter's X link for the coin: removed (null), or replaced
function jupiterLink(link) {
  return (responses) =>
    responses.map((r) => {
      if (r.url !== `https://lite-api.jup.ag/tokens/v2/search?query=${source.mint}` || r.bodyBase64 === undefined) return r;
      const list = JSON.parse(decode(r));
      for (const token of list) {
        if (token.id !== source.mint) continue;
        if (link === null) delete token.twitter;
        else token.twitter = link;
      }
      return { ...r, bodyBase64: encode(JSON.stringify(list)) };
    });
}
// the post's answers: the first `fails` reads answer a false 404, the rest the recorded post
function postAnswers(fails) {
  return (responses) => {
    const at = responses.findIndex((r) => r.url === POST);
    const good = responses[at];
    const rest = responses.filter((r) => r.url !== POST);
    const bad = { method: 'GET', url: POST, status: 404, headers: { 'content-type': 'application/json' }, bodyBase64: encode('{"code":404,"message":"NOT_FOUND"}') };
    return [...rest, ...Array.from({ length: fails }, () => bad), good];
  };
}
const changed = (...edits) => ({ ...source, responses: edits.reduce((list, edit) => edit(list), source.responses) });

function drive(name, tag, script, fixture, flags = []) {
  const file = join(outDir, `${name}.json`);
  writeFileSync(file, JSON.stringify(fixture));
  const out = join(outDir, `${name}.${tag}.json`);
  const r = spawnSync(process.execPath, [join(root, 'test/replay/drive.mjs'), script, file, out, '--story-answer', ...flags], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${name} ${tag}: exit ${r.status}\n${r.stderr}`);
  const run = JSON.parse(readFileSync(out, 'utf8'));
  const deep = run.trace.find((e) => e.kind === 'native.out' && e.message?.type === 'deep');
  const story = /<story_evidence[\s\S]*?<\/story_evidence>/.exec(deep?.message.evidence ?? '')?.[0] ?? '';
  const lastLinks = (port) => run.trace.filter((e) => e.kind === 'port.out' && e.port === port && e.message?.type === 'stage' && e.message.message.stage === 'links').at(-1)?.message.message.rows ?? [];
  return {
    run,
    story,
    read: story.includes('<linked_post ') && !/<linked_post [^>]*status="not read/.test(story),
    notRead: /<linked_post [^>]*status="(not read[^"]*)"/.exec(story)?.[1] ?? null,
    unreadRow: lastLinks(0).some((row) => row.key === 'finding:x_post_unread'),
    postRequests: run.trace.filter((e) => e.kind === 'fetch' && e.url === POST && e.at < 20000).length,
    // when the first scan first asked for the post (virtual ms), null when it never did
    postAt: run.trace.find((e) => e.kind === 'fetch' && e.url === POST)?.at ?? null,
    jupiterLink: story.includes('(listed in jupiter)'),
  };
}

let good = 0;
let total = 0;
const check = (what, cond) => {
  total++;
  if (cond) good++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`);
};

// 1. Jupiter is the only source of the X link, and answers in time
{
  const f = changed(metadataLink(null));
  const was = drive('jupiter-only', 'base', base, f);
  const now = drive('jupiter-only', 'new', next, f);
  check('Jupiter\'s X link is the only one, Jupiter in time: the new build reads the post at once', now.read && now.jupiterLink && now.postAt === 0);
  check('  ...and the 0.3.25 release has no post to read (the bug)', !was.read && !was.story.includes('<linked_post'));
  check('  ...no unread-post row, no errors', !now.unreadRow && now.run.errors.length === 0);
}
// 2. the same, with Jupiter's coin read landing after resolve moved on
{
  const f = changed(metadataLink(null));
  const was = drive('jupiter-late', 'base', base, f, ['--jupiter-full', '4000']);
  const now = drive('jupiter-late', 'new', next, f, ['--jupiter-full', '4000']);
  check('Jupiter\'s X link is the only one, Jupiter late: the new build reads the post once it lands (4.25 s)', now.read && now.jupiterLink && now.postAt === 4250);
  check('  ...and the 0.3.25 release has no post to read', !was.read && !was.story.includes('<linked_post'));
  check('  ...no errors', now.run.errors.length === 0);
}
// 3. the coin links its account; the post it rests on is only in Jupiter's answer, which is late
{
  const f = changed(metadataLink(ACCOUNT_LINK));
  const was = drive('account-then-post', 'base', base, f, ['--jupiter-full', '4000']);
  const now = drive('account-then-post', 'new', next, f, ['--jupiter-full', '4000']);
  check('an account linked, the post only in Jupiter\'s late answer: the new build reads the post too (4.25 s)', now.read && now.jupiterLink && now.postAt === 4250);
  check('  ...the 0.3.25 release reads the account but never the post', !was.read && !was.story.includes('<linked_post'));
  const accountReads = now.run.trace.filter((e) => e.kind === 'fetch' && e.url.startsWith('https://api.fxtwitter.com/2/profile/enw1nged?about_account=true') && e.at < 20000 && e.noStore).length;
  check('  ...the account is read once (two requests of one race), not again for the late post', accountReads === 2);
}
// 4. a false 404 on the post's first read: the retry reads it
{
  const f = changed(postAnswers(1));
  const was = drive('false-404', 'base', base, f);
  const now = drive('false-404', 'new', next, f);
  check('a false 404 on the first try: the retry reads the post', now.read && !now.unreadRow);
  check('  ...the 0.3.25 release leaves it unread', !was.read && was.notRead === 'not read: http 404');
  check('  ...4 requests in all: a race of two, then another of two', now.postRequests === 4);
}
// 5. the post stays unread after the retry: the panel says so
{
  const f = changed(postAnswers(1000));
  const now = drive('still-404', 'new', next, f);
  check('a post that stays 404: unread in the story evidence, and the panel row is there', now.notRead === 'not read: http 404' && now.unreadRow);
  check('  ...asked twice, not more: 4 requests in the scan', now.postRequests === 4);
}
// 6. a coin that links no post has no unread-post row
{
  const f = changed(metadataLink(ACCOUNT_LINK), jupiterLink(ACCOUNT_LINK));
  const now = drive('account-only', 'new', next, f);
  check('a coin that links only an account: no unread-post row, no post asked for', !now.unreadRow && now.postRequests === 0);
}

console.log(`${good}/${total}`);
process.exit(good === total ? 0 : 1);
