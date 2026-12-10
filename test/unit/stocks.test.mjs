// 0.3.6, item 17 (the maintainer's notes: "the stock list is frozen", 1,187 tokens fetched 2026-10-01). scripts/stocks.mjs (npm
// run stocks) rebuilds it from each issuer's own public page; test/fixtures/stocks/ holds real excerpts of those pages
// as fetched on 2026-10-18. Also the short-symbol collisions: a real token whose 2-3 letter symbol is a Backpack or
// xStocks ticker showed a red "fake" pair; now such a match also needs its name to pose as the stock.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// the target's own script (0.2.23 has none, so these cases fail there, as a new item's must)
const stocks = (t) => import(pathToFileURL(join(t.baseOf(t.target), 'scripts', 'stocks.mjs')).href);
const fixture = (t, name) => readFileSync(join(t.root, 'test', 'fixtures', 'stocks', name), 'utf8');
const pairsOf = (t) => t.bundle(t.target, 'src/background/checks/pairs.js');

export const cases = [
  {
    name: "the parsers read each issuer's own page: xStocks' products, Sunrise's Backpack Securities tokens, PreStocks' products, Zenrock's zenZEC",
    item: '0.3.6',
    run: async (t) => {
      const { PARSERS } = await stocks(t);
      t.eq(PARSERS.xStocks(fixture(t, 'xstocks.txt')).map((s) => [s.symbol, s.mint, s.company]), [['TSCO.GBx', 'XsuvquK96tF2uby3f6KaTCcAVTZtv6MUkdbzhPYQ1Zr', 'Tesco'], ['TSLAx', 'XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB', 'Tesla'], ['TTEKx', 'XsTfmEKfTedkMBNHacwmSutBG6dU8xGf5ycZemMNVf9', 'Tetra Tech']], 'xStocks');
      t.eq(PARSERS['Backpack Securities'](fixture(t, 'sunrise.txt')).map((s) => [s.symbol, s.mint, s.name]), [['AMC', 'AMC1qwR9KhiyrQBRPrxnfo4JfMeMZqEBvt5tgTytNNoc', 'AMC Entertainment - Backpack Securities'], ['GPRO', 'GPRR2u6NS5yBQHWGauoJ9HXgjrTH8dDsrBfTV5zAYvDH', 'GoPro - Backpack Securities']], 'Backpack');
      t.eq(PARSERS.PreStocks(fixture(t, 'prestocks.txt')).map((s) => [s.symbol, s.mint]), [['OURA', 'Pre9atBqkocK1QngFy7Q7zvyQictEFpXdLi6bZ2qnYy'], ['POLYMARKET', 'Pre8AREmFPtoJFT8mQSXQLh56cwJmM7CFDRuoGBZiUP']], 'PreStocks');
      t.eq(PARSERS.Zenrock(fixture(t, 'zenrock.txt')), [{ mint: 'JDt9rRGaieF6aN1cJkXFeUmsy7ZE4yY3CZb8tVMXVroS', symbol: 'zenZEC', name: 'Zenrock ZEC', company: 'Zcash' }], 'Zenrock');
      t.eq([PARSERS.xStocks('<html>moved</html>'), PARSERS.Zenrock('')], [[], []], 'a page with nothing on it');
    },
  },
  {
    name: 'rebuild: added, removed and re-minted; an issuer that could not be fetched keeps its old entries; the order and the encoding round-trip',
    item: '0.3.6',
    run: async (t) => {
      const { rebuild, readList, encodeList } = await stocks(t);
      const old = [
        { mint: 'AMC1qwR9KhiyrQBRPrxnfo4JfMeMZqEBvt5tgTytNNoc', symbol: 'AMC', name: 'AMC Entertainment - Backpack Securities', company: 'AMC Entertainment', issuer: 'Backpack Securities', sourceUrl: 'https://sunrise.xyz/', fetchedAt: 'x' },
        { mint: 'XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB', symbol: 'TSLAx', name: 'Tesla xStock', company: 'Tesla', issuer: 'xStocks', sourceUrl: 'https://xstocks.fi/us/products', fetchedAt: 'x' },
        { mint: 'XsuvquK96tF2uby3f6KaTCcAVTZtv6MUkdbzhPYQ1Zr', symbol: 'GONEx', name: 'Gone xStock', company: 'Gone', issuer: 'xStocks', sourceUrl: 'https://xstocks.fi/us/products', fetchedAt: 'x' },
      ];
      const fresh = {
        'Backpack Securities': null,
        xStocks: [
          { mint: 'XsTfmEKfTedkMBNHacwmSutBG6dU8xGf5ycZemMNVf9', symbol: 'TSLAx', name: 'Tesla xStock', company: 'Tesla' },
          { mint: 'Xs7Dude9fBWENN3Vi25cwQmAF5BXR2zXrFMgPjKWmSS', symbol: 'ACGLx', name: 'Arch Capital xStock', company: 'Arch Capital' },
          { mint: 'not-a-mint', symbol: 'BADx', name: 'Bad', company: 'Bad' },
        ],
      };
      const r = rebuild(old, fresh, '2026-10-18T00:00:00.000Z');
      t.eq(r.kept, ['Backpack Securities'], 'kept');
      t.eq(r.list.map((s) => `${s.issuer} ${s.symbol}`), ['Backpack Securities AMC', 'xStocks ACGLx', 'xStocks TSLAx'], 'list, in order');
      t.eq([r.diff.added.map((s) => s.symbol), r.diff.removed.map((s) => s.symbol), r.diff.reminted], [['ACGLx'], ['GONEx'], [{ issuer: 'xStocks', symbol: 'TSLAx', from: 'XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB', to: 'XsTfmEKfTedkMBNHacwmSutBG6dU8xGf5ycZemMNVf9' }]], 'diff');
      const { line, list } = readList();
      t.eq(encodeList(list), line, 'round trip of the committed list');
    },
  },
  {
    // 0.3.9: rebuilt again on 2026-10-19, one token added: Backpack Securities' UVXY
    // 0.3.27: rebuilt on 2026-11-28; Backpack Securities' list moved to app.sunrise.xyz (78 to 93 tokens)
    // 0.3.30: rebuilt on 2026-12-09, 105 added (Backpack Securities 93 to 195, PreStocks 13 to 16), none removed or re-minted
    name: 'the committed list: rebuilt on 2026-12-09, 1,732 tokens (xStocks 1,520, Backpack Securities 195, PreStocks 16, Zenrock 1), every mint valid and once',
    item: '0.3.6',
    run: async (t) => {
      const { readList, isMint } = await stocks(t);
      const { list } = readList(readFileSync(join(t.baseOf(t.target), 'src/background/checks/pairs.js'), 'utf8'));
      const by = {};
      for (const s of list) by[s.issuer] = (by[s.issuer] ?? 0) + 1;
      t.eq([list.length, by], [1732, { 'Backpack Securities': 195, PreStocks: 16, xStocks: 1520, Zenrock: 1 }], 'counts');
      t.ok(list.every((s) => isMint(s.mint) && s.fetchedAt.startsWith('2026-12-09')) && new Set(list.map((s) => s.mint)).size === list.length, 'mints');
      t.eq(list.filter((s) => s.symbol === 'UVXY').map((s) => [s.issuer, s.mint]), [['Backpack Securities', 'UVXY4ojmAMTaPwUmrRmcuxWHjMHCbz3BxX2RBMzjYKx']], "0.3.9: Backpack's UVXY");
    },
  },
  {
    name: "a short symbol (3 characters or fewer) is a fake only when the token's name poses as the stock too; a longer one stays enough",
    item: '0.3.6',
    run: async (t) => {
      const { pairFindings } = await pairsOf(t);
      const fake = (symbol, name) => {
        const rows = pairFindings({ facts: [{ token: { mint: '2znGFgRoNPpP3Ce57pL3qgKe4epG78YBfxEchJWapump', symbol, name: '', from: 'pair' }, listed: null, onchain: { symbol, name }, failed: null }], list: { date: '2026-10-18', bySymbol: (s) => ({ bot: [{ symbol: 'BOT', company: 'RoboStrategy', name: 'RoboStrategy - Backpack Securities', issuer: 'Backpack Securities' }], amc: [{ symbol: 'AMC', company: 'AMC Entertainment', name: 'AMC Entertainment - Backpack Securities', issuer: 'Backpack Securities' }], mu: [{ symbol: 'MU', company: 'Micron Technology', name: 'Micron Technology - Backpack Securities', issuer: 'Backpack Securities' }], ax: [{ symbol: 'Ax', company: 'Agilent Technologies', name: 'Agilent Technologies xStock', issuer: 'xStocks' }], tslax: [{ symbol: 'TSLAx', company: 'Tesla', name: 'Tesla xStock', issuer: 'xStocks' }], arm: [{ symbol: 'ARM', company: 'Arm Holdings', name: 'Arm Holdings - Backpack Securities', issuer: 'Backpack Securities' }] })[s.toLowerCase()] ?? [] } });
        return rows[0]?.colour === 'red';
      };
      t.eq([fake('BOT', 'Botify'), fake('MU', 'Mu Coin'), fake('Ax', 'Axie Infinity'), fake('BOT', '')], [false, false, false, false], 'unrelated tokens');
      t.eq([fake('BOT', 'RoboStrategy - Backpack Securities'), fake('AMC', 'AMC'), fake('MU', 'Micron'), fake('Ax', 'Agilent xStock'), fake('BOT', 'Tokenized BOT')], [true, true, true, true, true], 'fakes');
      t.eq([fake('TSLAx', 'Tesla'), fake('TSLAx', 'Anything at all')], [true, true], 'a longer symbol');
      t.eq([fake('ARM', 'Arm Wrestling'), fake('ARM', 'Arm'), fake('ARM', 'Arm Holdings'), fake('ARM', 'ARM Stock')], [false, true, true, true], '0.3.27: "Arm Wrestling" is not Arm Holdings; every word of the name must be the company\'s');
    },
  },
];
