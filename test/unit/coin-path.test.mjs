// The coin in a link or a page address (0.3.28): Axiom moved its coin pages from /meme/<address> to
// /token/<address>?chain=sol&…, so the page address and the links to a coin take both forms. The /meme/ cases stay as
// they were: on 0.2.23 they pass, and the /token/ cases (item 0.3.28) must fail there.
import assert from 'node:assert/strict';

const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const WALLET = '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2';
const PULSE = 'https://axiom.trade/pulse';
const COIN_PAGE = `https://axiom.trade/token/${BONK}?chain=sol&chains=sol,bnb,base&pulseChains=sol,bnb,base`;

// a DOM element as coinFromPath reads it: its attributes only
const el = (attrs) => ({
  getAttribute: (name) => (name in attrs ? attrs[name] : null),
  getAttributeNames: () => Object.keys(attrs),
});

export const cases = [
  {
    name: 'a /token/ coin page with its long query string gives the coin address',
    item: '0.3.28',
    async run(t) {
      const { coinFromUrl } = await t.bundle(t.target, 'src/content/coin-detect.js');
      assert.equal(coinFromUrl(COIN_PAGE, COIN_PAGE), BONK);
    },
  },
  {
    name: 'a /token/ address with a trailing slash gives the coin address',
    item: '0.3.28',
    async run(t) {
      const { coinFromUrl } = await t.bundle(t.target, 'src/content/coin-detect.js');
      assert.equal(coinFromUrl(`/token/${BONK}/?chain=sol`, PULSE), BONK);
    },
  },
  {
    name: 'a /token/ address on another chain gives no coin',
    item: null,
    async run(t) {
      const { coinFromUrl } = await t.bundle(t.target, 'src/content/coin-detect.js');
      assert.equal(coinFromUrl(`https://axiom.trade/token/${BONK}?chain=bnb`, PULSE), null);
    },
  },
  {
    name: 'a /meme/ coin page with its query string still gives the coin address',
    item: null,
    async run(t) {
      const { coinFromUrl } = await t.bundle(t.target, 'src/content/coin-detect.js');
      assert.equal(coinFromUrl(`https://axiom.trade/meme/${BONK}?chain=sol`, PULSE), BONK);
      assert.equal(coinFromUrl(`https://axiom.trade/meme/${BONK}?chain=bnb`, PULSE), null);
    },
  },
  {
    name: 'a link to a /token/ coin in the path gives the coin',
    item: '0.3.28',
    async run(t) {
      const { coinFromPath } = await t.bundle(t.target, 'src/content/coin-detect.js');
      const link = el({ href: `/token/${BONK}?chain=sol&chains=sol,bnb,base` });
      assert.equal(coinFromPath([link], PULSE), BONK);
    },
  },
  {
    name: 'a data-* attribute with a /token/ coin address gives the coin',
    item: '0.3.28',
    async run(t) {
      const { coinFromPath } = await t.bundle(t.target, 'src/content/coin-detect.js');
      const box = el({ 'data-coin-url': `https://axiom.trade/token/${BONK}?chain=sol` });
      assert.equal(coinFromPath([box], PULSE), BONK);
    },
  },
  {
    name: 'a click on a coin page does not take a data-* key of the clicked element as the coin',
    item: '0.3.28',
    async run(t) {
      const { coinFromPath } = await t.bundle(t.target, 'src/content/coin-detect.js');
      const clicked = el({ 'data-public-key': WALLET });
      assert.equal(coinFromPath([clicked], COIN_PAGE), null);
    },
  },
  {
    name: 'a click on a /meme/ coin page does not take a data-* key of the clicked element as the coin',
    item: null,
    async run(t) {
      const { coinFromPath } = await t.bundle(t.target, 'src/content/coin-detect.js');
      const clicked = el({ 'data-public-key': WALLET });
      assert.equal(coinFromPath([clicked], `https://axiom.trade/meme/${BONK}?chain=sol`), null);
    },
  },
  {
    name: 'a click on Pulse takes a data-* key of the clicked element as the coin',
    item: null,
    async run(t) {
      const { coinFromPath } = await t.bundle(t.target, 'src/content/coin-detect.js');
      const clicked = el({ 'data-public-key': WALLET });
      assert.equal(coinFromPath([clicked], PULSE), WALLET);
    },
  },
];
