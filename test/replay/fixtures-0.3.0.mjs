// Builds the replay fixtures the 0.3.0 items need, each derived from a fixture test/replay/fixtures.mjs made (or a
// live one) with the answers an item reaches added or changed by hand. Like those, they are not live recordings: the
// replay compares the two builds with each other, so the answers need to be well-formed, not true.
// Usage: node test/replay/fixtures-0.3.0.mjs
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = join(root, 'test', 'fixtures', 'replay');
const load = (name) => JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8'));
const save = (f) => writeFileSync(join(dir, `${f.name}.json`), `${JSON.stringify(f, null, 1)}\n`);
const json = (url, body, opts = {}) => ({ method: 'GET', url, status: 200, headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body), ...opts });
const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
// a made-up key: 32 bytes from a hash, valid and nobody's (as test/replay/fixtures.mjs makes them)
function madeUpKey(seed) {
  const bytes = createHash('sha256').update(`pyrite replay ${seed}`).digest();
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = '';
  while (n > 0n) {
    out = BASE58[Number(n % 58n)] + out;
    n /= 58n;
  }
  return out;
}
const WSOL = 'So11111111111111111111111111111111111111112';
// a Dexscreener pair as its search answers it
const dexPair = (mint, name, symbol, createdIso, image) => ({
  chainId: 'solana',
  dexId: 'pumpfun',
  url: `https://dexscreener.com/solana/${mint.toLowerCase()}`,
  pairAddress: madeUpKey(`pair ${mint}`),
  baseToken: { address: mint, name, symbol },
  quoteToken: { address: WSOL, name: 'Wrapped SOL', symbol: 'SOL' },
  priceUsd: '0.0000123',
  liquidity: { usd: 12345 },
  pairCreatedAt: Date.parse(createdIso),
  info: image === null ? {} : { imageUrl: image },
});

// a test image (binary PGM, 32×32 grey): a picture made from a seed, with `noise` pixels nudged by one level
function image(url, seed, noise = 0) {
  const w = 32;
  const px = Buffer.alloc(w * w);
  for (let i = 0; i < px.length; i++) px[i] = createHash('sha256').update(`${seed} ${Math.floor(i / 64)}`).digest()[i % 32];
  for (let i = 0; i < noise; i++) px[i * 97 % px.length] ^= 1;
  return { method: 'GET', url, status: 200, headers: { 'content-type': 'image/png' }, bodyBase64: Buffer.concat([Buffer.from(`P5 ${w} ${w} 255\n`, 'latin1'), px]).toString('base64') };
}

// replaces the body of the one answer whose URL `url` matches (exactly one must)
function editBody(f, url, edit) {
  const hits = f.responses.filter((r) => r.url === url);
  if (hits.length !== 1) throw new Error(`${f.name}: ${hits.length} answers for ${url}`);
  hits[0].body = edit(hits[0].body);
}

// item 2: a coin whose token description links a TikTok video. 0.2.23 reads it through TikTok's oEmbed and puts it
// in <tiktok_videos>; 0.3.0 reads no TikTok at all.
{
  const f = { ...load('solaneese'), name: 'tiktok', source: 'derived from solaneese: a TikTok video link added to the token description, with its oEmbed answer' };
  f.responses = structuredClone(f.responses);
  const video = `${(1792100000n << 32n) | 4242n}`;
  const url = `https://www.tiktok.com/@solfan/video/${video}`;
  editBody(f, 'https://pump.mypinata.cloud/ipfs/bafkreisolaneesemetadatajson', (body) => {
    const meta = JSON.parse(body);
    meta.description = `${meta.description} ${url}`;
    return JSON.stringify(meta);
  });
  f.responses.push(json(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`, { type: 'video', version: '1.0', title: 'Solana gets a Chinese name 索拉拉 #solana', author_name: 'Sol Fan', author_unique_id: 'solfan', author_url: 'https://www.tiktok.com/@solfan', embed_product_id: video, provider_name: 'TikTok' }));
  save(f);
}
// item 8: a coin with copies. Solaneese (launched 2026-10-15T21:57:04Z here) with three other coins named Solaneese
// in the last 24 hours (one before it), an older one with its Chinese name, a coin with another name (not a copy),
// and a verified token on Jupiter with the same ticker: copy #2 of 4, the first an older coin, and a verified
// token's name.
{
  const f = { ...load('solaneese'), name: 'copycats', source: 'derived from solaneese: Dexscreener search and Jupiter search answers with copies and a verified token of the same ticker added; a first-pool time given' };
  f.responses = structuredClone(f.responses);
  editBody(f, `https://lite-api.jup.ag/tokens/v2/search?query=${f.mint}`, (body) => {
    const list = JSON.parse(body);
    list[0].firstPool = { id: madeUpKey('solaneese first pool'), createdAt: '2026-10-15T21:57:04Z' };
    return JSON.stringify(list);
  });
  const img = (n) => `https://dd.dexscreener.com/ds-data/tokens/solana/copy-${n}.png`;
  // the coin's own picture and the copies': test images (see test/replay/env.mjs); copy 1 is the coin's own
  // picture, copy 4 the same picture with a little noise, copy 2 another picture
  const own = 'https://dd.dexscreener.com/ds-data/tokens/solana/solaneese.png';
  f.responses.push(image(own, 'solaneese'), image(img(1), 'solaneese'), image(img(2), 'another picture'), image(img(4), 'solaneese', 3));
  const c = (n) => madeUpKey(`solaneese copy ${n}`);
  const bySymbol = [
    dexPair(c(1), '索拉纳', 'Solaneese', '2026-10-15T21:40:00Z', img(1)),
    dexPair(c(2), 'Solaneese', 'SOLANEESE', '2026-10-15T23:10:00Z', img(2)),
    dexPair(c(3), 'solaneese coin', 'Solaneese', '2026-10-16T08:30:00Z', null),
    dexPair(madeUpKey('another coin'), 'Solana Cat', 'SOLCAT', '2026-10-16T09:00:00Z', img(9)),
  ];
  const byName = [dexPair(c(4), '索拉纳', 'SLN', '2026-10-14T12:00:00Z', img(4)), dexPair(f.mint, '索拉纳', 'Solaneese', '2026-10-15T21:57:04Z', own)];
  f.responses.push(json('https://api.dexscreener.com/latest/dex/search?q=Solaneese', { schemaVersion: '1.0.0', pairs: bySymbol }));
  f.responses.push(json(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent('索拉纳')}`, { schemaVersion: '1.0.0', pairs: byName }));
  f.responses.push(json('https://lite-api.jup.ag/tokens/v2/search?query=Solaneese', [
    { id: madeUpKey('verified solaneese'), name: 'Solaneese Official', symbol: 'SOLANEESE', isVerified: true, tags: ['verified', 'strict'] },
    { id: f.mint, name: '索拉纳', symbol: 'Solaneese', isVerified: false, tags: [] },
  ]));
  save(f);
}
// item 9: WALDO with its real mint time. The hand-made waldo fixture rounds the LaunchLab launch to 19:40; the coin
// was minted at 20:07:04 UTC, 8 s after the designer's reply it links (20:06:56), by an unrelated wallet.
{
  const f = { ...load('waldo'), name: 'waldo-vamp', source: "derived from waldo: the LaunchLab launch time set to the real 20:07:04 UTC, 8 s after the linked reply" };
  f.responses = structuredClone(f.responses);
  editBody(f, `https://launch-mint-v1.raydium.io/get/by/mints?ids=${f.mint}`, (body) => body.replace('"createAt":1792093200000', `"createAt":${Date.parse('2026-10-15T20:07:04Z')}`));
  save(f);
}
// item 12: the verdict scoreboard's first price. GTA VI with Dexscreener's token-price answer: after the deep check,
// with no scan and no deep check running, the price at the verdict is logged.
{
  const f = { ...load('gtavi'), name: 'scoreboard', source: "derived from gtavi: Dexscreener's token-price answer added (the scoreboard's price at the verdict)" };
  f.responses = structuredClone(f.responses);
  f.responses.push(json(`https://api.dexscreener.com/latest/dex/tokens/${f.mint}`, { schemaVersion: '1.0.0', pairs: [{ ...dexPair(f.mint, 'GTAVI AudaCity', 'DACITY', '2026-10-15T12:00:00Z', null), priceUsd: '0.0004210', liquidity: { usd: 51234 } }] }));
  save(f);
}
// item 13: the watch trial. GTA VI watched after its checks; at the next look (five minutes on) its site no longer
// answers: an alert "the site died", the badge, the page told. The site's main page answers three times (page scan,
// popup re-read, the watch's first look) and fails on the fourth. 0.3.21 removed the trial: the fixture stays, and the
// new build now answers its watch messages as 0.2.23 does, with nothing (no look, no badge, no watch keys).
{
  const f = { ...load('gtavi'), name: 'watch-site-dies', watch: true, source: "derived from gtavi: watched after the popup's re-read; the site's main page fails on its fourth request" };
  f.responses = structuredClone(f.responses);
  const i = f.responses.findIndex((r) => r.url === 'https://examplecoinpg.site/');
  const page = f.responses[i];
  f.responses.splice(i, 1, page, page, page, { method: 'GET', url: page.url, error: 'ECONNREFUSED' });
  save(f);
}
console.log('wrote the 0.3.0 fixtures');
