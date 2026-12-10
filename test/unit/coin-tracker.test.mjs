// The coin on screen follows the page address (0.3.24): on a coin page the address wins over a click, and a click
// starts a coin early only on a coinless page (Pulse).
import assert from 'node:assert/strict';

// the tracker's calls on either target: 0.2.23 takes times (ms), the new one whether the click was on a coin page
const calls = (t, tr) => ({
  url: (u, ms) => (t.target === 'new' ? tr.url(u) : tr.url(u, ms)),
  click: (coin, ms, onCoinPage) => (t.target === 'new' ? tr.click(coin, onCoinPage) : tr.click(coin, ms)),
});

const X = 'So11111111111111111111111111111111111111112';
const Y = '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2';
const Z = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

export const cases = [
  {
    name: 'a coin page opened right after a Pulse click shows that page\'s coin',
    item: '0.3.24',
    async run(t) {
      const { CoinTracker } = await t.bundle(t.target, 'src/content/coin-detect.js');
      const tr = new CoinTracker();
      const c = calls(t, tr);
      c.url(null, 0);
      c.click(X, 1000, false);
      assert.equal(c.url(Y, 2500), Y);
      assert.equal(tr.coin, Y);
    },
  },
  {
    name: 'a click on a coin page does not replace the page\'s coin',
    item: '0.3.24',
    async run(t) {
      const { CoinTracker } = await t.bundle(t.target, 'src/content/coin-detect.js');
      const tr = new CoinTracker();
      const c = calls(t, tr);
      c.url(Z, 0);
      assert.equal(c.click(X, 1000, true), null);
      assert.equal(tr.coin, Z);
    },
  },
  {
    name: 'a click on Pulse still starts that coin at once',
    item: null,
    async run(t) {
      const { CoinTracker } = await t.bundle(t.target, 'src/content/coin-detect.js');
      const tr = new CoinTracker();
      const c = calls(t, tr);
      c.url(null, 0);
      assert.equal(c.click(X, 1000, false), X);
      assert.equal(tr.coin, X);
    },
  },
  {
    name: 'a re-click after a failed scan starts it again, once',
    item: null,
    async run(t) {
      const { CoinTracker } = await t.bundle(t.target, 'src/content/coin-detect.js');
      const tr = new CoinTracker();
      const c = calls(t, tr);
      c.url(null, 0);
      c.click(X, 1000, false);
      tr.failed(X);
      assert.equal(c.click(X, 2000, false), X);
      assert.equal(c.click(X, 3000, false), null);
    },
  },
];
