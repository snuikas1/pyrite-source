// 0.3.29 (Rocky Davis, 2026-12-02): the coin's links when its own metadata file does not answer. Jupiter's coin read
// has the coin's twitter, website and telegram fields, and they are links now (services/jupiter.js jupiterLinks,
// chain/coin.js readCoin added last); and the deep check says the links could not be read, rather than that the coin
// has no site or post, when none were read (deep/story-evidence.js linkLines).
import assert from 'node:assert/strict';

const MINT = 'CPvrB2L12DcPntqDuuZ5u43BsPrWTxPszs2nR8zGD1uj';
const X_POST = 'https://x.com/bonk_inu/status/2128189560345776442';
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const SITE = 'https://rocky.example/';

// Jupiter's token search answer for the coin, with the fields given
const jupiterAnswer = (fields) => ({ id: MINT, name: 'Rocky Davis', symbol: 'Rocky', ...fields });
// ctx as the scan gives it: a fixed clock and Jupiter's answer as its search
const jupiterCtx = (token) => ({
  now: () => 1000,
  sleep: async () => {},
  fetch: async () => ({ ok: true, status: 200, headers: new Map(), body: JSON.stringify([token]), truncated: false }),
});

// the coin read's modules the unit test stands in for (the rest is the build's own): no RPC, no pump curve, no LaunchLab
// row, no DEX pairs; metadata is the given read (the mint's metadata file, as metadata.js's readTokenMetadata gives it)
const coinFakes = (meta) => ({
  'src/background/chain/rpc.js': `export { rpcFailure } from 'real:src/background/chain/rpc.js';
export const getAccount = async () => ({ ok: false, reason: 'timeout' });`,
  'src/background/chain/pda.js': 'export const bondingCurveAddress = async () => "CurveAddress";',
  'src/background/chain/pump.js': `export const curveFeeRecipient = () => null;
export const isPumpCurveAccount = () => false;
export const parseBondingCurve = () => null;`,
  'src/background/chain/resolve.js': `export const RESOLVE_CALL_MS = 5e3;
export const quoteTokens = () => [];`,
  'src/background/chain/metadata.js': `export const readTokenMetadata = async () => (${JSON.stringify(meta)});
export const fetchMetadataJson = async () => ({ json: null, reason: 'timeout' });
export const metadataFacts = () => ({ description: null, links: [] });`,
  'src/background/services/dexscreener.js': `export const dexTokens = async () => ({ ok: true, value: [] });
export const dexCommunityTakeover = async () => ({ ok: true, value: null });
export const coinSideOfPair = () => null;`,
  'src/background/services/launchlab.js': 'export const launchLabInfo = async () => ({ ok: true, value: null });',
});

export const cases = [
  {
    name: "Jupiter's twitter, website and telegram fields are the coin's links (from jupiter): http(s) only, trimmed, none twice, twitter first; no field gives []",
    item: 'jupiter-links',
    async run(t) {
      const { jupiterToken, resetJupiterGate } = await t.bundle(t.target, 'src/background/services/jupiter.js');
      // each answer is a new call: the gate's cache would give the first one again for the same coin
      const read = (token) => {
        resetJupiterGate();
        return jupiterToken(jupiterCtx(token), MINT, 1e9, 1000);
      };
      const full = await read(jupiterAnswer({ twitter: X_POST, website: X_POST, telegram: 'https://t.me/rocky' }));
      assert.deepEqual(full.value.links, [
        { url: X_POST, type: 'twitter', from: 'jupiter' },
        { url: 'https://t.me/rocky', type: 'telegram', from: 'jupiter' },
      ]);
      const site = await read(jupiterAnswer({ twitter: 'ftp://not-a-link', website: `  ${SITE}  ` }));
      assert.deepEqual(site.value.links, [{ url: SITE, type: 'website', from: 'jupiter' }]);
      const none = await read(jupiterAnswer({}));
      assert.deepEqual(none.value.links, []);
    },
  },
  {
    name: "readCoin gives Jupiter's X post as the coin's link when the metadata file did not answer, and after the metadata's links when it did",
    item: 'jupiter-links',
    async run(t) {
      const token = jupiterAnswer({ twitter: X_POST, website: X_POST });
      const found = {
        mint: MINT,
        account: { owner: TOKEN_PROGRAM, parsed: null },
        createdAt: 1000,
        pool: null,
        pair: null,
      };
      const readWith = async (meta) => {
        const { readCoin } = await t.bundle(t.target, 'src/background/chain/coin.js', coinFakes(meta));
        return (await readCoin(jupiterCtx(token), found, 1e9)).data;
      };
      const failed = await readWith({ head: null, json: null, reason: 'timeout' });
      assert.deepEqual(failed.links, [{ url: X_POST, type: 'twitter', from: 'jupiter' }]);
      assert.equal(failed.linksStatus, 'partial');
      // metadata.js's readTokenMetadata gives json as metadataFacts makes it: { description, links }
      const worked = await readWith({
        head: null,
        json: { description: null, links: [{ url: SITE, type: 'website', from: 'metadata' }] },
        reason: null,
      });
      assert.deepEqual(worked.links, [
        { url: SITE, type: 'website', from: 'metadata' },
        { url: X_POST, type: 'twitter', from: 'jupiter' },
      ]);
    },
  },
  {
    name: 'the deep evidence says the links could not be read when the coin has none and its links were not all read (the coin_links line), and does not say so when all were read',
    item: 'links-not-read',
    async run(t) {
      const { storyEvidence } = await t.bundle(t.target, 'src/background/deep/story-evidence.js');
      const coin = (linksStatus) => ({
        mint: MINT,
        launchpad: 'launchlab',
        platform: null,
        quote: null,
        links: [],
        linksStatus,
      });
      const partial = storyEvidence({ coin: coin('partial'), xHandle: null, linked: null, origin: null });
      assert.ok(
        partial.includes(
          "<coin_links>\nnot read: the coin's own link file did not answer, so the coin may link a site or post that is not shown here. Do not say the coin has no site or post; say its links could not be read.\n</coin_links>",
        ),
        partial,
      );
    },
  },
  {
    name: 'the deep evidence has no coin_links block when the coin has no links and all of them were read',
    item: null,
    async run(t) {
      const { storyEvidence } = await t.bundle(t.target, 'src/background/deep/story-evidence.js');
      const complete = storyEvidence({
        coin: { mint: MINT, launchpad: 'launchlab', platform: null, quote: null, links: [], linksStatus: 'complete' },
        xHandle: null,
        linked: null,
        origin: null,
      });
      assert.ok(!complete.includes('coin_links'), complete);
    },
  },
];
