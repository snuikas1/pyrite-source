// Builds the replay fixture 0.3.11's review item needs, derived from the live recording of 索拉纳 FeSq…aaQ6
// (test/fixtures/istatus/istatus-solana.json, a coin that links its X post only as x.com/i/status/<id>). Not a live
// recording: compare.mjs replays it through two builds and compares them with each other, so the answers need to be
// well-formed, not true.
//   istatus-jupname  the coin's name and ticker given only by Jupiter's coin read (blanked in the mint's token
//                    metadata, its metadata file and Dexscreener's pair and token answers), and the linked post's
//                    author made the coin's account by its timeline (an own post with the coin's address, added to the
//                    timeline's first page, which now answers both scans). With Jupiter's rate window held full
//                    (compare.mjs --jupiter-full), resolve moves on without the name and ticker while the X read
//                    decides whether the author is the coin's account: the final rows and the deep evidence must
//                    still be 0.3.9's, which waited for the read.
// Usage: node test/replay/fixtures-0.3.11.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = join(root, 'test', 'fixtures', 'istatus');
const from = JSON.parse(readFileSync(join(dir, 'istatus-solana.json'), 'utf8'));
const COIN = 'FeSqDFg1vMsB7dsWXE3UWURwUVksJArWWWynnhgiaaQ6';
const TIMELINE = 'https://api.fxtwitter.com/2/profile/ExampleUser5/statuses';
const bodyOf = (r) => JSON.parse(Buffer.from(r.bodyBase64, 'base64').toString('utf8'));
const withBody = (r, body) => ({ ...r, bodyBase64: Buffer.from(JSON.stringify(body), 'utf8').toString('base64') });
// blanks the coin's name and ticker wherever an answer gives them for the coin (a token-metadata extension, a
// Dexscreener baseToken); returns how many
function blank(v) {
  let n = 0;
  const walk = (x) => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x !== null && typeof x === 'object') {
      if ((x.mint === COIN || x.address === COIN) && typeof x.name === 'string' && typeof x.symbol === 'string') {
        x.name = '';
        x.symbol = '';
        n++;
      }
      Object.values(x).forEach(walk);
    }
  };
  walk(v);
  return n;
}

const page = from.responses.find((r) => r.url === TIMELINE && r.status === 200);
const timeline = bodyOf(page);
const author = timeline.results[0].author;
const text = `CA ${COIN}`;
timeline.results.unshift({
  type: 'status',
  url: 'https://x.com/ExampleUser5/status/2111494000000000000',
  id: '2111494000000000000',
  text,
  raw_text: { text, display_text_range: [0, text.length], facets: [] },
  author,
  replies: 0,
  reposts: 0,
  likes: 0,
  bookmarks: 0,
  quotes: 0,
  embed_card: 'tweet',
  created_at: 'Sat Oct 17 16:25:00 +0000 2026',
  created_timestamp: Date.parse('2026-10-17T16:25:00Z') / 1000,
  possibly_sensitive: false,
  views: 10,
  is_note_tweet: false,
  community_note: null,
  lang: 'en',
  replying_to: null,
  media: {},
  provider: 'twitter',
  reposted_by: null,
});

let blanked = 0;
const responses = from.responses.map((r) => {
  if (r.url === TIMELINE) return withBody({ ...page }, timeline);
  const dex = /^https:\/\/api\.dexscreener\.com\/(?:latest\/dex\/pairs\/solana\/|tokens\/v1\/solana\/)/.test(r.url);
  const rpc = r.url === 'https://solana-rpc.publicnode.com/' && r.status === 200;
  if (dex || rpc) {
    const body = bodyOf(r);
    const n = blank(body);
    blanked += n;
    return n === 0 ? r : withBody(r, body);
  }
  if (r.url === 'https://md.sdfgsdfsdf.uk/metadata/oJmy256x') {
    blanked++;
    return withBody(r, { ...bodyOf(r), name: '', symbol: '' });
  }
  return r;
});
const f = {
  name: 'istatus-jupname',
  mint: from.mint,
  clock: from.clock,
  source:
    "derived from istatus-solana: the coin's name and ticker only in Jupiter's coin read; an own post with the coin's address added to the post author's timeline, which answers both scans",
  answers: from.answers,
  responses,
  recordedWith: from.recordedWith,
};
writeFileSync(join(dir, `${f.name}.json`), `${JSON.stringify(f, null, 1)}\n`);
console.log(
  `wrote ${f.name}: ${blanked} name and ticker answers blanked, ${responses.filter((r) => r.url === TIMELINE).length} timeline answers with the own post`,
);
