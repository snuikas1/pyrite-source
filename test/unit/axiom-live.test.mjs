// npm run test:axiom (test/browser/axiom-live.mjs) reads the pill through a CDP tree and decides the verdict. These cases
// check its pure part on trees built the way DOM.getDocument (pierce: true) returns them: the pill inside a closed
// shadow root of pyrite-ui, its tone and title, and the verdict. Nothing here needs a browser. Item null: no src/ change.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const live = (t) => import(pathToFileURL(join(t.root, 'test', 'browser', 'axiom-live.mjs')).href);

const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const OTHER = 'BAhD3vUoHxDHWwA7D9755VAi8tyTGJerQqVw4kL76zSJ';

// CDP-shaped nodes: attributes as a flat [name, value, ...] list, text nodes with nodeValue
const el = (localName, attributes = {}, children = [], shadowRoots = []) => ({
  nodeType: 1,
  localName,
  nodeName: localName.toUpperCase(),
  attributes: Object.entries(attributes).flat(),
  children,
  shadowRoots,
});
const text = (nodeValue) => ({ nodeType: 3, nodeValue, children: [] });

// the overlay as content/overlay.js builds it: pyrite-ui's closed shadow root holds the pill and its buttons
const pillNode = (title, tone, words = 'checking…', hidden = false) =>
  el(
    'div',
    {
      class: 'pill',
      role: 'button',
      'data-tone': tone,
      title,
      'aria-label': `Pyrite: ${title}`,
      ...(hidden ? { hidden: '' } : {}),
    },
    [
      el('span', { class: 'acts' }, [el('button', { class: 'act act-deep' })]),
      el('span', { class: 'slot2' }, [el('span', { class: 'words' }, [text(words)])]),
    ],
  );
// a page whose overlay host has a closed shadow root holding the pill (or nothing, when pill is null)
const page = (pill) =>
  el('html', {}, [
    el('body', {}, [
      el(
        'pyrite-ui',
        { style: 'all: initial' },
        [],
        [{ nodeType: 11, shadowRootType: 'closed', children: pill ? [pill] : [], attributes: [] }],
      ),
    ]),
  ]);
const lightOnly = () =>
  el('html', {}, [el('body', {}, [el('div', { class: 'pill', role: 'button', 'data-tone': 'grey' })])]);

const box = (over = {}) => ({ width: 160, height: 28, display: 'block', visibility: 'visible', opacity: '1', ...over });

export const cases = [
  {
    name: 'the extension ID from the manifest key is the one the tests use (hegf…, src/public/manifest.json)',
    item: null,
    run: async (t) => {
      const { extensionId } = await live(t);
      const key = JSON.parse(readFileSync(join(t.root, 'src', 'public', 'manifest.json'), 'utf8')).key;
      t.eq(extensionId(key), 'hegfbajilkihmgclmnajpkhckogfplni', 'ID');
    },
  },
  {
    name: 'the short address matches the pill title (reasons.js:12): first four, an ellipsis, last four',
    item: null,
    run: async (t) => {
      const { shortMint } = await live(t);
      t.eq(shortMint(BONK), 'DezX…B263', 'short');
      t.eq(shortMint('short'), 'short', 'a short string stays as it is');
    },
  },
  {
    name: 'findPill finds the pill in the closed shadow root of pyrite-ui, and not a look-alike outside it',
    item: null,
    run: async (t) => {
      const { findPill, pillReading } = await live(t);
      const found = findPill(page(pillNode('checking…: DezX…B263', 'checking')));
      t.eq(found.hosts, 1, 'hosts');
      t.eq(found.pill?.localName, 'div', 'pill element');
      t.eq(pillReading(found.pill).tone, 'checking', 'tone');
      t.eq(findPill(lightOnly()), { hosts: 0, pill: null }, 'a pill outside pyrite-ui is not the overlay');
      t.eq(findPill(page(null)), { hosts: 1, pill: null }, 'a host with no pill');
    },
  },
  {
    name: 'the pill reading keeps its title, label, hidden flag and text',
    item: null,
    run: async (t) => {
      const { findPill, pillReading } = await live(t);
      const reading = pillReading(
        findPill(page(pillNode('check failed: DezX…B263', 'error', 'check failed', true))).pill,
      );
      t.eq(
        reading,
        {
          tone: 'error',
          title: 'check failed: DezX…B263',
          label: 'Pyrite: check failed: DezX…B263',
          hidden: true,
          text: 'check failed',
        },
        'reading',
      );
    },
  },
  {
    name: 'the tone gives the ended state: checking, failed (error), red and amber verdicts, clear (grey)',
    item: null,
    run: async (t) => {
      const { pillState } = await live(t);
      t.eq(
        ['checking', 'error', 'red', 'amber', 'grey', ''].map(pillState),
        ['checking', 'failed', 'red', 'amber', 'clear', 'unknown'],
        'states',
      );
    },
  },
  {
    name: 'the pill names this coin only with its short address; another coin or a wallet is refused',
    item: null,
    run: async (t) => {
      const { namesCoin, pillReading } = await live(t);
      t.eq(namesCoin(pillReading(pillNode(`checking…: DezX…B263`, 'checking')), BONK), true, 'this coin');
      t.eq(namesCoin(pillReading(pillNode(`checking…: BAhD…zSJ`, 'checking')), BONK), false, 'another coin');
      t.eq(namesCoin(pillReading(pillNode(`clear: 58oQ…o2`, 'grey')), BONK), false, 'a wallet');
    },
  },
  {
    name: 'a pill is visible when it is not hidden and drawn; hidden, empty, display:none or transparent is not',
    item: null,
    run: async (t) => {
      const { isVisible, pillReading, findPill } = await live(t);
      const shown = pillReading(findPill(page(pillNode('Pyrite: DezX…B263', 'grey'))).pill);
      const hiddenPill = pillReading(findPill(page(pillNode('Pyrite: DezX…B263', 'grey', 'checking…', true))).pill);
      t.eq(
        [
          isVisible(shown, box()),
          isVisible(shown, box({ width: 0 })),
          isVisible(shown, box({ display: 'none' })),
          isVisible(shown, box({ visibility: 'hidden' })),
          isVisible(shown, box({ opacity: '0' })),
          isVisible(hiddenPill, box()),
        ],
        [true, false, false, false, false, false],
        'visible',
      );
    },
  },
  {
    name: 'the verdict passes an ended, visible pill that names the coin, and fails the rest with a reason',
    item: null,
    run: async (t) => {
      const { verdict, pillReading, findPill } = await live(t);
      const reading = (title, tone) => pillReading(findPill(page(pillNode(title, tone))).pill);
      const clear = reading(`Pyrite: DezX…B263`, 'grey');
      t.eq(verdict({ reading: clear, visible: true }, BONK).pass, true, 'clear, visible');
      t.eq(
        verdict({ reading: reading(`✕ x: DezX…B263`, 'red'), visible: true }, BONK).state,
        'red',
        'red verdict passes as an ended state',
      );
      const failed = verdict({ reading: reading(`check failed: DezX…B263`, 'error'), visible: true }, BONK);
      t.eq([failed.pass, failed.state], [false, 'failed'], 'the error tone ends the check but fails the coin');
      t.eq(
        verdict({ reading: reading(`checking…: DezX…B263`, 'checking'), visible: true }, BONK),
        { pass: false, state: 'checking', reason: 'no ended state at the time limit (tone "checking")' },
        'still checking',
      );
      t.eq(verdict({ reading: clear, visible: false }, BONK).pass, false, 'not visible');
      t.eq(verdict({ reading: reading(`Pyrite: BAhD…zSJ`, 'grey'), visible: true }, BONK).pass, false, 'another coin');
      t.eq(
        verdict({ reading: null, visible: false, error: null }, BONK),
        { pass: false, state: 'none', reason: 'no pill on the page' },
        'no pill',
      );
      t.eq(verdict({ reading: null, visible: false, challenge: true }, BONK).state, 'challenge', 'Cloudflare');
    },
  },
  {
    name: "Cloudflare's challenge page is told by its title or its challenge address",
    item: null,
    run: async (t) => {
      const { isChallenge } = await live(t);
      t.eq(
        [
          isChallenge('Just a moment...', 'https://axiom.trade/token/x'),
          isChallenge('Attention Required! | Cloudflare', 'https://axiom.trade/token/x'),
          isChallenge('DezX | Axiom', 'https://axiom.trade/token/x?__cf_chl_rt_tk=1'),
          isChallenge('DezX | Axiom', 'https://axiom.trade/token/x'),
        ],
        [true, true, true, false],
        'challenge',
      );
    },
  },
  {
    name: 'the default coins are Solana addresses, and the BONK mint is the one test/unit/coin-path.test.mjs uses',
    item: null,
    run: async (t) => {
      const { COINS } = await live(t);
      const { isPublicKey } = await import(pathToFileURL(join(t.root, 'src', 'shared', 'base58.js')).href);
      t.eq(COINS.length, 3, 'three coins');
      t.eq(COINS.every(isPublicKey), true, 'Solana addresses');
      t.eq(COINS[0], BONK, 'BONK');
      t.eq(COINS[1], OTHER, 'waldo');
    },
  },
];
