// Builds the replay fixtures in test/fixtures/replay/. They are NOT live recordings: this session's network policy
// refused every coin service (see docs/REBUILD-REPORT.md; test/replay/record.mjs records real ones where the network
// allows). What is real: the GTAVI dexscreener pairs, site page and X profile (test/data/), Brakko's X post
// (test/data/brakko/post.json), the Solaneese and Waldo post texts and coin details (test/data/*/evidence.xml) and the
// deep-check answers (test/results-0.2.20-2026-10-16.json, the vault's 0.2.20 runs). Everything else (RPC accounts,
// RDAP, DNS, metadata files, launchpad rows) is written here by hand in each service's answer format, and the
// variants change some answers on purpose to reach other branches of the free checks. The replay compares the two
// builds with each other, so the answers need to be well-formed, not true.
// Usage: node test/replay/fixtures.mjs
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleWithFakes } from '../lib/bundle.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const data = (f) => readFileSync(join(root, 'test', 'data', f), 'utf8');
const results = JSON.parse(readFileSync(join(root, 'test', 'results-0.2.20-2026-10-16.json'), 'utf8'));
const answer = (k) => results[k].answer;
const pda = await bundleWithFakes('fixture-pda', 'src/background/chain/pda.js');

const RPC = 'https://solana-rpc.publicnode.com/';
const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const META = 'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s';
const PUMP = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';
const PUMP_AMM = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
const SYSTEM = '11111111111111111111111111111111';
const WSOL = 'So11111111111111111111111111111111111111112';
const SLOT = { slot: 371000000 };
const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function base58Bytes(s) {
  let n = 0n;
  for (const c of s) n = n * 58n + BigInt(BASE58.indexOf(c));
  const out = new Uint8Array(32);
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(n & 255n);
    n >>= 8n;
  }
  return out;
}
function base58(bytes) {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = '';
  while (n > 0n) {
    out = BASE58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = '1' + out;
  }
  return out;
}
// a made-up key: 32 bytes from a hash, so it is valid and nobody's real one
const madeUpKey = (seed) => base58(createHash('sha256').update(`pyrite replay ${seed}`).digest());
// a made-up wallet: a made-up key that is on the ed25519 curve, as a wallet's is (half of all hashes are)
function madeUpWallet(seed) {
  for (let i = 0; ; i++) {
    const key = madeUpKey(`${seed} ${i}`);
    if (pda.isOnCurveAddress(key)) return key;
  }
}

// --- answer shapes
const json = (url, body, opts = {}) => ({ method: 'GET', url, status: 200, headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body), ...opts });
const html = (url, body, opts = {}) => ({ method: 'GET', url, status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body, ...opts });
const notFound = (url) => ({ method: 'GET', url, status: 404, headers: { 'content-type': 'text/html' }, body: 'Not found' });
const rpc = (method, params, result) => ({
  method: 'POST',
  url: RPC,
  requestBody: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  status: 200,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, result }),
});
const HELIUS_KEY = 'replay-test-key'; // not a real key: the replay answers every Helius call itself
const helius = (method, params, result) => ({ ...rpc(method, params, result), url: `https://mainnet.helius-rpc.com/?api-key=${HELIUS_KEY}` });
const PUMP_FEES = 'pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const SPL_TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
// a pump.fun fee-sharing config: discriminator, active flag, mint, admin, admin-revoked flag, shareholders
function feeConfigBytes(mint, admin, revoked, holders) {
  const b = Buffer.alloc(80 + holders.length * 34);
  Buffer.from([216, 74, 9, 0, 56, 140, 93, 75]).copy(b, 0);
  b[10] = 1;
  Buffer.from(base58Bytes(mint)).copy(b, 11);
  Buffer.from(base58Bytes(admin)).copy(b, 43);
  b[75] = revoked ? 1 : 0;
  b.writeUInt32LE(holders.length, 76);
  holders.forEach(([address, bps], i) => {
    Buffer.from(base58Bytes(address)).copy(b, 80 + i * 34);
    b.writeUInt16LE(bps, 112 + i * 34);
  });
  return b;
}
// pump.fun's donation relay account for one coin: discriminator, config id, base and quote mint, lamports paid out
function donationBytes(configId, mint, donated) {
  const b = Buffer.alloc(146);
  Buffer.from([246, 197, 96, 9, 193, 30, 93, 115]).copy(b, 0);
  Buffer.from(base58Bytes(configId)).copy(b, 10);
  Buffer.from(base58Bytes(mint)).copy(b, 42);
  Buffer.from(base58Bytes(WSOL)).copy(b, 74);
  b.writeBigUInt64LE(donated, 138);
  return b;
}
// a jsonParsed transaction with the given instructions and token balances
const tx = (blockTime, keys, instructions, pre = [], post = []) => ({
  blockTime,
  slot: 371000000,
  meta: { err: null, fee: 5000, innerInstructions: [], preTokenBalances: pre, postTokenBalances: post },
  transaction: { signatures: [], message: { accountKeys: keys.map((pubkey, i) => ({ pubkey, signer: i === 0, writable: true })), instructions } },
});
const solTransfer = (source, destination, lamports) => ({ program: 'system', programId: SYSTEM, parsed: { type: 'transfer', info: { source, destination, lamports } } });
const account = (owner, bytes, lamports = 5616720) => ({ owner, lamports, executable: false, rentEpoch: 18446744073709551615, space: bytes.length, data: [Buffer.from(bytes).toString('base64'), 'base64'] });
const parsedMint = ({ supply = '1000000000000000', decimals = 6, mintAuthority = null, freezeAuthority = null } = {}) => ({
  owner: TOKEN, lamports: 1461600, executable: false, rentEpoch: 18446744073709551615, space: 82,
  data: { program: 'spl-token', space: 82, parsed: { type: 'mint', info: { decimals, freezeAuthority, isInitialized: true, mintAuthority, supply } } },
});
const systemAccount = (lamports) => ({ owner: SYSTEM, lamports, executable: false, rentEpoch: 18446744073709551615, space: 0, data: ['', 'base64'] });
const one = (address, value, encoding) => rpc('getAccountInfo', [address, { encoding }], { context: SLOT, value });
const many = (addresses, values, encoding = 'base64') => rpc('getMultipleAccounts', [addresses, { encoding }], { context: SLOT, value: values });

// Metaplex metadata: key 4, update authority, mint, then name/symbol/uri padded as the program stores them
function metaplexBytes(mint, name, symbol, uri) {
  const str = (text, pad) => {
    const b = Buffer.alloc(4 + pad);
    b.writeUInt32LE(pad, 0);
    Buffer.from(text, 'utf8').copy(b, 4);
    return b;
  };
  return Buffer.concat([Buffer.from([4]), Buffer.from(base58Bytes('TSLvdd1pWpHVjahSpsvCXUbgwsL3JAcvokwaKt1eokM')), Buffer.from(base58Bytes(mint)), str(name, 32), str(symbol, 10), str(uri, 200), Buffer.alloc(80)]);
}
// pump.fun bonding curve: discriminator, five reserves, complete flag, creator, then newer fields as zeros
function curveBytes(creator, complete) {
  const b = Buffer.alloc(151);
  Buffer.from([23, 183, 248, 55, 96, 216, 172, 96]).copy(b, 0);
  b[48] = complete ? 1 : 0;
  Buffer.from(base58Bytes(creator)).copy(b, 49);
  return b;
}
// PumpSwap pool: discriminator, then base, quote and LP mints and the coin's creator at their offsets
function poolBytes(mint, creator) {
  const b = Buffer.alloc(301);
  Buffer.from([241, 154, 109, 4, 17, 177, 109, 188]).copy(b, 0);
  Buffer.from(base58Bytes(mint)).copy(b, 43);
  Buffer.from(base58Bytes(WSOL)).copy(b, 75);
  Buffer.from(base58Bytes(madeUpKey(`lp ${mint}`))).copy(b, 107);
  Buffer.from(base58Bytes(creator)).copy(b, 211);
  return b;
}

// X answers in fxtwitter's v2 shapes
const xUser = (user) => ({ ...user, statuses: user.statuses ?? user.tweets ?? 0, about_account: user.about_account ?? { based_in: null, username_changes: { count: 0, last_changed_at: null } } });
const xStatus = (tweet) => ({ type: 'status', ...tweet });

// A pump.fun coin as the services describe it. Every answer can be replaced or dropped through `change`.
async function pumpCoin(c) {
  const curve = await pda.bondingCurveAddress(c.mint);
  const pool = await pda.pumpSwapPoolAddress(c.mint);
  const meta = await pda.metadataAddress(c.mint);
  const mintInfo = parsedMint(c.mintInfo);
  const r = {
    dexPairs: json(`https://api.dexscreener.com/latest/dex/pairs/solana/${c.mint}`, { schemaVersion: '1.0.0', pairs: null, pair: null }),
    mint: one(c.mint, mintInfo, 'jsonParsed'),
    dexTokens: json(`https://api.dexscreener.com/tokens/v1/solana/${c.mint}`, c.dexTokens ?? []),
    orders: json(`https://api.dexscreener.com/orders/v1/solana/${c.mint}`, c.orders ?? []),
    launchlab: json(`https://launch-mint-v1.raydium.io/get/by/mints?ids=${c.mint}`, { id: 'a1', success: true, data: { rows: [] } }),
    jupiter: json(`https://lite-api.jup.ag/tokens/v2/search?query=${c.mint}`, [{ id: c.mint, name: c.name, symbol: c.symbol, launchpad: 'pump.fun', ...(c.graduated ? { firstPool: { id: pool, createdAt: c.poolAt } } : {}), organicScore: 12.4, organicScoreLabel: 'low', stats1h: { numTraders: 812, numOrganicBuyers: 14 } }]),
    curve: one(curve, account(PUMP, curveBytes(c.creator, c.graduated), 1231920), 'base64'),
    metadata: one(meta, account(META, metaplexBytes(c.mint, c.name, c.symbol, `https://ipfs.io/ipfs/${c.cid}`)), 'base64'),
    metadataJson: json(`https://pump.mypinata.cloud/ipfs/${c.cid}`, { name: c.name, symbol: c.symbol, description: c.description, image: `https://ipfs.io/ipfs/${c.cid}img`, showName: true, createdOn: 'https://pump.fun', ...c.links }),
    raydiumPools: json(`https://api-v3.raydium.io/pools/info/mint?mint1=${c.mint}&poolType=all&poolSortField=default&sortType=desc&pageSize=100&page=1`, { id: 'r1', success: true, data: { count: 0, data: [], hasNextPage: false } }),
    pool: many([pool], [c.graduated ? account(PUMP_AMM, poolBytes(c.mint, c.creator)) : null]),
    curvePool: many([curve, pool], [account(PUMP, curveBytes(c.creator, c.graduated), 1231920), c.graduated ? account(PUMP_AMM, poolBytes(c.mint, c.creator)) : null]),
    poolCurve: many([pool, curve], [c.graduated ? account(PUMP_AMM, poolBytes(c.mint, c.creator)) : null, account(PUMP, curveBytes(c.creator, c.graduated), 1231920)]),
    mintAgain: many([c.mint], [mintInfo], 'jsonParsed'),
    quoteAndMint: many([WSOL, c.mint], [parsedMint({ supply: '0', decimals: 9 }), mintInfo], 'jsonParsed'),
    creator: many([c.creator], [systemAccount(84211773)]),
  };
  for (const [k, v] of Object.entries(c.change ?? {})) {
    if (v === null) delete r[k];
    else r[k] = v;
  }
  return [...Object.values(r), ...(c.extra ?? [])];
}

// The creator wallet's fee trail (Helius): 5 SOL to a middle wallet that sends 4.95 SOL on to Coinbase, and 250 USDC
// straight to Binance. The exchange wallets are the ones Pyrite knows; the other wallets are made up.
function feeTrail(dev) {
  const hop = madeUpWallet('gtavi hop');
  const t = Date.parse('2026-10-16T09:00:00Z') / 1000;
  const devUsdc = madeUpKey('dev usdc account');
  const binanceUsdc = madeUpKey('binance usdc account');
  const BINANCE = '5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9';
  const COINBASE = 'H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS';
  const getTx = (sig, value) => helius('getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 }], value);
  return [
    helius('getSignaturesForAddress', [dev, { limit: 100 }], [
      { signature: 'replaySig2', blockTime: t + 600, err: null, slot: 371000002 },
      { signature: 'replaySig1', blockTime: t, err: null, slot: 371000001 },
    ]),
    getTx('replaySig1', tx(t, [dev, hop, SYSTEM], [solTransfer(dev, hop, 5000000000)])),
    getTx('replaySig2', tx(t + 600, [dev, devUsdc, binanceUsdc, SPL_TOKEN],
      [{ program: 'spl-token', programId: SPL_TOKEN, parsed: { type: 'transferChecked', info: { source: devUsdc, destination: binanceUsdc, mint: USDC, authority: dev, tokenAmount: { amount: '250000000', decimals: 6, uiAmount: 250 } } } }],
      [{ accountIndex: 1, mint: USDC, owner: dev, uiTokenAmount: { amount: '300000000', decimals: 6 } }, { accountIndex: 2, mint: USDC, owner: BINANCE, uiTokenAmount: { amount: '0', decimals: 6 } }],
      [{ accountIndex: 1, mint: USDC, owner: dev, uiTokenAmount: { amount: '50000000', decimals: 6 } }, { accountIndex: 2, mint: USDC, owner: BINANCE, uiTokenAmount: { amount: '250000000', decimals: 6 } }])),
    many([dev], [systemAccount(84211773)], 'jsonParsed'),
    helius('getSignaturesForAddress', [hop, { limit: 50 }], [{ signature: 'replaySig3', blockTime: t + 1200, err: null, slot: 371000003 }]),
    getTx('replaySig3', tx(t + 1200, [hop, COINBASE, SYSTEM], [solTransfer(hop, COINBASE, 4950000000)])),
  ];
}

const fixtures = [];
const add = (f) => fixtures.push({ clock: Date.parse('2026-10-16T10:00:00Z'), answers: [], storage: { local: {} }, ...f });

// 1. GTAVI AudaCity: graduated to PumpSwap; real dexscreener pairs, site page and X profile from the vault
const GTAVI = '6PoggvnwbZ283TU7ncMZaZrv5wJofnfjCrgPN78Vpump';
const BRAKKO = '57gpuoDBZhMbiQpgaVsmXUiparTuKQKVTekcVMArpump';
const gtaviUser = JSON.parse(data('xuser.json')).user;
const gtavi = {
  mint: GTAVI, name: 'GTAVI AudaCity', symbol: 'DACITY', cid: 'bafkreigtaviaudacitymetadatajson', graduated: true, poolAt: '2026-10-15T14:39:54Z',
  creator: madeUpWallet('gtavi dev'), dexTokens: JSON.parse(data('dex.json')),
  description: `There's a meme coin in GTA 6 called "Dacity Coin" in the new leak.`,
  links: { twitter: 'https://x.com/ExampleCoinPg', telegram: 'https://t.me/ExampleCoinPg', website: 'https://examplecoinpg.site' },
  extra: [
    html('https://examplecoinpg.site/', data('site.html')),
    many([WSOL, GTAVI, BRAKKO], [parsedMint({ supply: '0', decimals: 9 }), parsedMint(), parsedMint()], 'jsonParsed'),
    notFound('https://examplecoinpg.site/config.js'),
    // the site's own script was not kept in the vault; this stand-in has the kinds of strings Pyrite reads in scripts
    { method: 'GET', url: 'https://examplecoinpg.site/script.js', status: 200, headers: { 'content-type': 'application/javascript' },
      body: `const CONTRACT = "${GTAVI}";\nconst LINKS = { x: "https://x.com/ExampleCoinPg", tg: "https://t.me/ExampleCoinPg", chart: "https://dexscreener.com/solana/${GTAVI}" };\nconst OLD = "57gpuoDBZhMbiQpgaVsmXUiparTuKQKVTekcVMArpump";\ndocument.querySelectorAll("[data-ca]").forEach((el) => { el.textContent = CONTRACT; });\nfetch("https://api.dexscreener.com/latest/dex/tokens/" + CONTRACT).catch(() => {});\n` },
    json('https://dns.google/resolve?name=examplecoinpg.site&type=A', { Status: 0, TC: false, RD: true, RA: true, AD: false, CD: false, Question: [{ name: 'examplecoinpg.site.', type: 1 }], Answer: [{ name: 'examplecoinpg.site.', type: 1, TTL: 300, data: '76.76.21.21' }] }),
    json('https://data.iana.org/rdap/dns.json', { version: '1.0', publication: '2026-10-01T00:00:00Z', services: [[['site', 'website', 'store'], ['https://rdap.centralnic.com/site/']], [['com', 'net'], ['https://rdap.verisign.com/com/v1/']]] }),
    json('https://rdap.centralnic.com/site/domain/examplecoinpg.site', { objectClassName: 'domain', ldhName: 'examplecoinpg.site', events: [{ eventAction: 'registration', eventDate: '2026-10-15T09:12:44.0Z' }, { eventAction: 'expiration', eventDate: '2027-10-15T23:59:59.0Z' }] }),
    json('https://api.fxtwitter.com/2/profile/ExampleCoinPg?about_account=true', { code: 200, message: 'OK', user: xUser(gtaviUser) }),
    json('https://api.fxtwitter.com/2/profile/ExampleCoinPg/statuses', {
      code: 200,
      results: [
        xStatus({ id: '2110741002203840512', text: `GTAVI AudaCity\n\n${GTAVI}`, raw_text: { text: '', facets: [] }, created_timestamp: 1792076700, author: { screen_name: 'ExampleCoinPg', id: gtaviUser.id } }),
        xStatus({ id: '2110740121882341376', text: `There's a meme coin in GTA 6 called "Dacity Coin" in the new leak.`, raw_text: { text: '', facets: [] }, created_timestamp: 1792076490, author: { screen_name: 'ExampleCoinPg', id: gtaviUser.id }, media: { all: [{ type: 'photo', altText: '' }] } }),
      ],
      cursor: { bottom: null },
    }),
    html('https://t.me/s/ExampleCoinPg', '<!DOCTYPE html><html><head><title>Telegram: Contact @ExampleCoinPg</title></head><body>GTAVI AudaCity</body></html>', { finalUrl: 'https://t.me/ExampleCoinPg', redirected: true }),
  ],
};
add({ name: 'gtavi', mint: GTAVI, source: 'vault answers + hand-written chain answers', answers: [answer('solaneese-1'), answer('solaneese-2')], responses: await pumpCoin(gtavi) });

// 2. the same coin with answers changed to raise flags: an old domain bought again, the X account renamed, a
// community takeover, mint and freeze authority kept, a Helius key and both deep-check options on
add({
  name: 'gtavi-flags',
  mint: GTAVI,
  source: 'variant of gtavi with answers changed on purpose',
  answers: [answer('waldo-1')],
  storage: { local: { heliusKey: HELIUS_KEY, deepThorough: true, deepFees: true, botVolume: true } },
  responses: await pumpCoin({
    ...gtavi,
    mintInfo: { mintAuthority: madeUpKey('gtavi mint authority'), freezeAuthority: madeUpKey('gtavi freeze authority') },
    orders: [{ type: 'communityTakeover', status: 'approved', paymentTimestamp: 1792080000000 }],
    extra: [
      ...feeTrail(gtavi.creator),
      json('https://api.certspotter.com/v1/issuances?domain=examplecoinpg.site&include_subdomains=true&expand=dns_names', [
        { id: '9001', dns_names: ['examplecoinpg.site', 'www.examplecoinpg.site'], not_before: '2026-10-15T09:20:00Z', not_after: '2027-01-13T09:19:59Z' },
        { id: '9002', dns_names: ['other.example'], not_before: '2020-01-01T00:00:00Z', not_after: '2027-01-01T00:00:00Z' },
      ]),
      ...gtavi.extra.map((r) =>
      r.url === 'https://rdap.centralnic.com/site/domain/examplecoinpg.site'
        ? json(r.url, { objectClassName: 'domain', ldhName: 'examplecoinpg.site', events: [{ eventAction: 'registration', eventDate: '2019-03-02T11:00:00.0Z' }, { eventAction: 'last changed', eventDate: '2026-10-14T08:00:00.0Z' }] })
        : r.url === 'https://api.fxtwitter.com/2/profile/ExampleCoinPg?about_account=true'
          ? json(r.url, { code: 200, message: 'OK', user: xUser({ ...gtaviUser, followers: 18200, joined: 'Mon Mar 04 10:00:00 +0000 2019', about_account: { based_in: 'Nigeria', username_changes: { count: 4, last_changed_at: '2026-10-15T12:00:00.000Z' } } }) })
          : r,
      ),
    ],
  }),
});

// 3. Brakko: graduated; its only link is an X post (real, from the vault)
const brakkoPost = JSON.parse(data('brakko/post.json')).tweet;
add({
  name: 'brakko',
  mint: BRAKKO,
  source: 'vault X post + hand-written chain answers; the bridge fails the deep check',
  answers: [],
  responses: await pumpCoin({
    mint: BRAKKO, name: 'Brakko', symbol: 'Brakko', cid: 'bafkreibrakkometadatajson', graduated: true, poolAt: '2026-10-15T18:02:10Z',
    creator: madeUpKey('brakko dev'), description: '', links: { twitter: 'https://x.com/ExampleUser/status/2110782617175851206' },
    extra: [
      json('https://api.fxtwitter.com/2/status/2110782617175851206', { code: 200, message: 'OK', status: xStatus(brakkoPost), author: xUser({ ...brakkoPost.author, statuses: 5120 }) }),
      notFound('https://github.com/ExampleUser/Brakko'),
    ],
  }),
});

// 4. Solaneese: still on its pump.fun curve; its description is the X post's link (post text from the vault)
const SOLANEESE = '2znGFgRoNPpP3Ce57pL3qgKe4epG78YBfxEchJWapump';
add({
  name: 'solaneese',
  mint: SOLANEESE,
  source: 'vault post text and coin details + hand-written answers',
  answers: [answer('solaneese-1'), answer('solaneese-2')],
  responses: await pumpCoin({
    mint: SOLANEESE, name: '索拉纳', symbol: 'Solaneese', cid: 'bafkreisolaneesemetadatajson', graduated: false,
    creator: madeUpKey('solaneese dev'), description: 'https://x.com/ExampleUser2/status/2110540120793211150?s=46', links: {},
    extra: [
      json('https://api.fxtwitter.com/2/status/2110540120793211150', {
        code: 200, message: 'OK',
        status: xStatus({ id: '2110540120793211150', text: `HELLO?? SOLANA IS REBRANDING TO A NEW NAME IN CHINA??\n\nThey are literally calling it "Solala" instead of SOLANA SINCE ASIANS CAN'T PRONOUCE IT\n\nhttps://www.bitget.com/news/detail/12560605023578`, raw_text: { text: '', facets: [{ type: 'url', original: 'https://t.co/abc', replacement: 'https://www.bitget.com/news/detail/12560605023578' }] }, created_timestamp: 1792028151, author: { screen_name: 'ExampleUser2', id: '1453210987654321000' } }),
        author: xUser({ screen_name: 'ExampleUser2', id: '1453210987654321000', name: 'jnc', followers: 40210, following: 812, statuses: 22014, joined: 'Tue Oct 26 09:00:00 +0000 2021', description: 'quant' }),
      }),
    ],
  }),
});

// 5. Waldo: a Raydium LaunchLab coin on StonkFun, quoted in STONK; its link is an X reply (text from the vault)
const WALDO = 'BAhD3vUoHxDHWwA7D9755VAi8tyTGJerQqVw4kL76zSJ';
const STONK = madeUpKey('stonk mint');
const LAUNCHLAB = 'LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj';
const USD1 = 'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB';
const STONKFUN = madeUpKey('stonkfun platform');
const WALDO_DEV = madeUpWallet('waldo dev');
const WALDO_POOL = await pda.launchLabPoolAddress(WALDO, STONK);
// a LaunchLab pool (429 bytes): discriminator, then platform, base and quote mint and creator at their offsets
function launchLabPoolBytes(platform, mint, quote, creator) {
  const b = Buffer.alloc(429);
  Buffer.from([247, 237, 227, 245, 215, 195, 222, 70]).copy(b, 0);
  Buffer.from(base58Bytes(platform)).copy(b, 173);
  Buffer.from(base58Bytes(mint)).copy(b, 205);
  Buffer.from(base58Bytes(quote)).copy(b, 237);
  Buffer.from(base58Bytes(creator)).copy(b, 333);
  return b;
}
// a LaunchLab platform config: three fee scales that sum to 1,000,000, and the creator fee rate
function launchLabPlatformBytes(creatorScale, creatorFeeRate) {
  const b = Buffer.alloc(800);
  Buffer.from([160, 78, 128, 0, 248, 83, 230, 160]).copy(b, 0);
  b.writeBigUInt64LE(1000000n - creatorScale - 250000n, 80);
  b.writeBigUInt64LE(creatorScale, 88);
  b.writeBigUInt64LE(250000n, 96);
  b.writeBigUInt64LE(creatorFeeRate, 720);
  return b;
}
const waldoPool = account(LAUNCHLAB, launchLabPoolBytes(STONKFUN, WALDO, STONK, WALDO_DEV));
add({
  name: 'waldo',
  mint: WALDO,
  source: 'vault post text and coin details + hand-written launchpad and chain answers',
  answers: [answer('waldo-1'), answer('waldo-2')],
  storage: { local: { deepFees: true } },
  responses: [
    json(`https://api.dexscreener.com/latest/dex/pairs/solana/${WALDO}`, { schemaVersion: '1.0.0', pairs: null, pair: null }),
    one(WALDO, parsedMint(), 'jsonParsed'),
    json(`https://launch-mint-v1.raydium.io/get/by/mints?ids=${WALDO}`, { id: 'a2', success: true, data: { rows: [{
      mint: WALDO, name: 'Waldo', symbol: 'Waldo', createAt: Date.parse('2026-10-15T19:40:00Z'), description: 'The Stonkfun Waldo',
      metadataUrl: 'https://launch-mint-v1.raydium.io/metadata/waldo.json', poolId: WALDO_POOL,
      twitter: 'https://x.com/ExampleUser3/status/2110824765661270247', website: '', telegram: '',
      mintB: { address: STONK, symbol: 'STONK', name: 'Stonk' }, platformInfo: { name: 'StonkFun', web: 'https://stonk.fun' },
    }] } }),
    json(`https://api.dexscreener.com/tokens/v1/solana/${WALDO}`, []),
    json(`https://api.dexscreener.com/token-pairs/v1/solana/${WALDO}`, []),
    json(`https://api-v3.raydium.io/pools/info/mint?mint1=${WALDO}&poolType=all&poolSortField=default&sortType=desc&pageSize=100&page=1`, { id: 'r2', success: true, data: { count: 0, data: [], hasNextPage: false } }),
    json('https://launch-mint-v1.raydium.io/metadata/waldo.json', { name: 'Waldo', symbol: 'Waldo', description: 'The Stonkfun Waldo', image: 'https://launch-mint-v1.raydium.io/img/waldo.png', twitter: 'https://x.com/ExampleUser3/status/2110824765661270247' }),
    one(await pda.metadataAddress(WALDO), account(META, metaplexBytes(WALDO, 'Waldo', 'Waldo', 'https://launch-mint-v1.raydium.io/metadata/waldo.json')), 'base64'),
    many([WALDO_POOL], [waldoPool]),
    many([await pda.launchLabPoolAddress(WALDO, WSOL), await pda.launchLabPoolAddress(WALDO, USD1), await pda.feeShareConfigAddress(WALDO, WSOL), WALDO_POOL], [null, null, null, waldoPool]),
    many([STONKFUN, WALDO_DEV], [account(LAUNCHLAB, launchLabPlatformBytes(250000n, 1000n), 6000000), systemAccount(512000000)]),
    json(`https://api.dexscreener.com/orders/v1/solana/${WALDO}`, []),
    json(`https://lite-api.jup.ag/tokens/v2/search?query=${WALDO}`, [{ id: WALDO, name: 'Waldo', symbol: 'Waldo', launchpad: 'stonk.fun' }]),
    json('https://api.fxtwitter.com/2/status/2110824765661270247', {
      code: 200, message: 'OK',
      status: xStatus({ id: '2110824765661270247', text: "@lacrimecat @LaunchOnSF We've have one already) you'll be seeing Waldo more often as Stonkfun's AI assistant, tutorial guide, and across our visuals\nTake a look at my portfolio https://electra.questova.art/work/stonkfun-waldo-mascot-brand-identity", raw_text: { text: '', facets: [] }, created_timestamp: 1792094816, replying_to: { screen_name: 'lacrimecat' }, author: { screen_name: 'ExampleUser3', id: '1600000000000000001' },
        quote: { type: 'status', id: '2110820000000000000', text: '@ExampleUser3 @LaunchOnSF When is Stonkfun getting its official mascot or is there one already?? @LaunchOnSF @ExampleUser3', author: { screen_name: 'lacrimecat', id: '1600000000000000002' } } }),
      author: xUser({ screen_name: 'ExampleUser3', id: '1600000000000000001', name: 'Electra', followers: 1200, following: 300, statuses: 2400, joined: 'Sat Jan 07 12:00:00 +0000 2023', description: 'designer' }),
    }),
  ],
});

// 6. a donation coin, after the vault's Fiona evidence (test/data/charity/fiona-cincinnati.xml): no site and no X,
// creator fees locked to pump.fun's donation relay, 0.84 SOL paid out, 0.12 SOL waiting, the charity per donate.gg
const FIONA = madeUpKey('charity coin');
const FEE_CONFIG = madeUpKey('fiona fee config');
const DONATION_ID = madeUpKey('fiona donation config id');
const DONATION_PDA = await pda.donationFeePda(FIONA, DONATION_ID);
add({
  name: 'charity',
  mint: FIONA,
  source: 'after the vault Fiona evidence; hand-written chain and donate.gg answers',
  answers: [answer('fiona-cincinnati-1'), answer('fiona-cincinnati-2')],
  storage: { local: { deepFees: true } },
  responses: await pumpCoin({
    mint: FIONA, name: 'FIONA', symbol: 'FIONA', cid: 'bafkreifionametadatajson', graduated: false, creator: FEE_CONFIG,
    description: "Fiona the hippo, the Cincinnati Zoo's famous hippo. All creator fees are donated to Fiona's zoo.", links: {},
    change: { creator: many([FEE_CONFIG], [account(PUMP_FEES, feeConfigBytes(FIONA, SYSTEM, true, [[DONATION_PDA, 10000]]), 2039280)]) },
    extra: [
      many([DONATION_PDA], [account(PUMP_FEES, donationBytes(DONATION_ID, FIONA, 840000000n), 1900000)]),
      many([await pda.pumpCreatorVault(FEE_CONFIG), await pda.pumpAmmCreatorVaultAta(FEE_CONFIG)], [systemAccount(120890880), null], 'jsonParsed'),
      rpc('getMinimumBalanceForRentExemption', [0], 890880),
      json(`https://www.donate.gg/api/v1/101/tokens/${FIONA}`, { token: FIONA, activeConfig: { charities: [{ name: 'Cincinnati Zoo & Botanical Garden', status: 'VERIFIED' }] } }),
    ],
  }),
});

// 7. a wallet, not a coin
const WALLET = madeUpKey('a wallet');
add({
  name: 'wallet',
  mint: WALLET,
  source: 'hand-written: the address is a wallet',
  responses: [json(`https://api.dexscreener.com/latest/dex/pairs/solana/${WALLET}`, { schemaVersion: '1.0.0', pairs: null, pair: null }), one(WALLET, { ...systemAccount(2000000000), data: ['', 'base64'] }, 'jsonParsed')],
});

// 8. every service down
add({ name: 'down', mint: BRAKKO, source: 'every service down', answers: [answer('fiona-cincinnati-1')], responses: [] });

mkdirSync(join(root, 'test', 'fixtures', 'replay'), { recursive: true });
for (const f of fixtures) writeFileSync(join(root, 'test', 'fixtures', 'replay', `${f.name}.json`), JSON.stringify(f, null, 1) + '\n');
console.log(`${fixtures.length} fixtures written`);
