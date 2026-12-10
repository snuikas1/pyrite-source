// npm run stocks (0.3.6, item 17): rebuilds the tokenized-stock list the pair check reads (src/background/checks/
// pairs.js, STOCK_TOKENS) from each issuer's own public source, and prints what changed: the mints added, removed and
// re-minted (a symbol whose mint changed: the new mint would read as a fake against the old list). Run it before every
// release. An issuer whose source cannot be fetched or read keeps its old entries, and the script says so.
//   node scripts/stocks.mjs            fetch, print the diff, write pairs.js
//   node scripts/stocks.mjs --dry      fetch and print the diff, write nothing
//   node scripts/stocks.mjs --json F   also write the diff as JSON to F
// The sources (measured 2026-10-18):
//   xStocks              https://xstocks.fi/us/products: the page embeds every product, {"slug","name","symbol",
//                        "iconUrl","addresses":{…,"solana":"Xs…"}}
//   Backpack Securities  https://app.sunrise.xyz/ (moved from sunrise.xyz, 0.3.27): the page embeds its token list (React's escaped JSON), each
//                        {"id":"sunrise|solana|<mint>",…,"tokenSymbol","tokenName":"<company> - Backpack Securities"}
//   PreStocks            https://prestocks.com/products: the page embeds each product, {"symbol","name",…,"splMint"}
//   Zenrock              https://app.zenrocklabs.io: one token, zenZEC, whose mint the app's own script names
//                        (NEXT_PUBLIC_ZENZEC_SOLANA_MINT_ADDRESS)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PAIRS = join(root, 'src', 'background', 'checks', 'pairs.js');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36 Edg/155.0.0.0';
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

// a Solana address: base58, 32 bytes
export function isMint(text) {
  if (typeof text !== 'string' || text.length < 32 || text.length > 44) return false;
  let v = 0n;
  for (const ch of text) {
    const d = B58.indexOf(ch);
    if (d < 0) return false;
    v = v * 58n + BigInt(d);
  }
  let bytes = 0;
  while (v > 0n) {
    bytes++;
    v >>= 8n;
  }
  for (const ch of text) {
    if (ch !== '1') break;
    bytes++;
  }
  return bytes === 32;
}

// JSON's \u escapes (one backslash, or two inside React's flight data) and the HTML entities a page may carry
const decode = (s) =>
  s
    .replace(/\\+u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"');
// React's flight data writes JSON inside a JS string: \" for a quote
const unescapeFlight = (html) => html.replace(/\\"/g, '"');

// each parser: the page's text → [{ mint, symbol, name, company }]
export const PARSERS = {
  xStocks(html) {
    const out = [];
    for (const m of html.matchAll(/\{"slug":"[^"]*","name":"([^"]*)","symbol":"([^"]+)","iconUrl":(?:"[^"]*"|null),"addresses":\{([^}]*)\}\}/g)) {
      const solana = /"solana":"([^"]+)"/.exec(m[3])?.[1];
      if (solana) out.push({ mint: solana, symbol: m[2], name: decode(m[1]), company: decode(m[1]).replace(/\s+xStock$/, '') });
    }
    return out;
  },
  'Backpack Securities'(html) {
    const out = [];
    for (const m of unescapeFlight(html).matchAll(/"id":"sunrise\|solana\|([1-9A-HJ-NP-Za-km-z]{32,44})"[^{}]*?"tokenSymbol":"([^"]+)","tokenName":"([^"]*?) - Backpack Securities"/g)) {
      out.push({ mint: m[1], symbol: m[2], name: `${decode(m[3])} - Backpack Securities`, company: decode(m[3]) });
    }
    return out;
  },
  PreStocks(html) {
    const out = [];
    for (const m of unescapeFlight(html).matchAll(/\{"symbol":"([^"]+)","name":"([^"]+)","route":[^{}]*?"splMint":"([1-9A-HJ-NP-Za-km-z]{32,44})"/g)) {
      out.push({ mint: m[3], symbol: m[1], name: decode(m[2]), company: decode(m[2]) });
    }
    return out;
  },
  Zenrock(script) {
    const mint = /NEXT_PUBLIC_ZENZEC_SOLANA_MINT_ADDRESS:\w+\("([1-9A-HJ-NP-Za-km-z]{32,44})"/.exec(script)?.[1];
    return mint ? [{ mint, symbol: 'zenZEC', name: 'Zenrock ZEC', company: 'Zcash' }] : [];
  },
};

const SOURCES = {
  xStocks: 'https://xstocks.fi/us/products',
  'Backpack Securities': 'https://app.sunrise.xyz/',
  PreStocks: 'https://prestocks.com/products',
  Zenrock: 'https://app.zenrocklabs.io',
};

async function get(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`http ${res.status}`);
  return res.text();
}

// Zenrock's mint sits in one of its app's scripts
async function zenrockText(url) {
  const html = await get(url);
  for (const path of [...new Set([...html.matchAll(/src="(\/_next\/static\/chunks\/[^"]+\.js)"/g)].map((m) => m[1]))]) {
    const js = await get(new URL(path, url).href);
    if (/NEXT_PUBLIC_ZENZEC_SOLANA_MINT_ADDRESS/.test(js)) return js;
  }
  return '';
}

export function readList(source = readFileSync(PAIRS, 'utf8')) {
  const line = source.split('\n').find((l) => l.startsWith("  '[{"));
  if (line === undefined) throw new Error('no STOCK_TOKENS line in pairs.js');
  return { line, list: JSON.parse(line.trim().replace(/,$/, '').slice(1, -1).replace(/\\'/g, "'").replace(/\\\\/g, '\\')) };
}

export const encodeList = (list) => `  '${JSON.stringify(list).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}',`;

const order = (a, b) => a.issuer.localeCompare(b.issuer) || a.symbol.localeCompare(b.symbol);

// the new list from the old one and each issuer's fresh entries (null: not fetched); an issuer with no fresh entries
// keeps its old ones. Returns the list, the diff, and what each issuer gave.
export function rebuild(old, fresh, fetchedAt) {
  const issuers = [...new Set([...old.map((t) => t.issuer), ...Object.keys(fresh)])];
  const list = [];
  const kept = [];
  for (const issuer of issuers) {
    const got = fresh[issuer];
    const before = old.filter((t) => t.issuer === issuer);
    if (!Array.isArray(got) || got.length === 0) {
      list.push(...before);
      kept.push(issuer);
      continue;
    }
    const seen = new Set();
    for (const t of got) {
      if (!isMint(t.mint) || seen.has(t.mint) || typeof t.symbol !== 'string' || t.symbol.trim() === '') continue;
      seen.add(t.mint);
      const was = before.find((b) => b.mint === t.mint);
      list.push({ mint: t.mint, symbol: t.symbol.trim(), name: t.name, company: was?.company ?? t.company, issuer, sourceUrl: SOURCES[issuer] ?? was?.sourceUrl ?? '', fetchedAt });
    }
  }
  list.sort(order);
  const oldBy = new Map(old.map((t) => [t.mint, t]));
  const newBy = new Map(list.map((t) => [t.mint, t]));
  const key = (t) => `${t.issuer}|${t.symbol.toLowerCase()}`;
  const added = list.filter((t) => !oldBy.has(t.mint));
  const removed = old.filter((t) => !newBy.has(t.mint));
  // a symbol of one issuer that left one mint for another
  const reminted = added.flatMap((t) => removed.filter((r) => key(r) === key(t)).map((r) => ({ issuer: t.issuer, symbol: t.symbol, from: r.mint, to: t.mint })));
  const remintedMints = new Set(reminted.flatMap((r) => [r.from, r.to]));
  return {
    list,
    kept,
    diff: {
      added: added.filter((t) => !remintedMints.has(t.mint)).map((t) => ({ issuer: t.issuer, symbol: t.symbol, mint: t.mint, name: t.name })),
      removed: removed.filter((t) => !remintedMints.has(t.mint)).map((t) => ({ issuer: t.issuer, symbol: t.symbol, mint: t.mint, name: t.name })),
      reminted,
    },
  };
}

const counts = (list) => Object.fromEntries([...new Set(list.map((t) => t.issuer))].map((i) => [i, list.filter((t) => t.issuer === i).length]));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const dry = args.includes('--dry');
  const jsonAt = args.indexOf('--json');
  const source = readFileSync(PAIRS, 'utf8');
  const { line, list: old } = readList(source);
  const fresh = {};
  const notes = [];
  for (const [issuer, url] of Object.entries(SOURCES)) {
    try {
      const text = issuer === 'Zenrock' ? await zenrockText(url) : await get(url);
      fresh[issuer] = PARSERS[issuer](text);
      notes.push(`${issuer}: ${fresh[issuer].length} from ${url}`);
    } catch (error) {
      fresh[issuer] = null;
      notes.push(`${issuer}: NOT FETCHED (${error.message}), its ${old.filter((t) => t.issuer === issuer).length} old entries kept`);
    }
  }
  const fetchedAt = new Date().toISOString();
  const { list, kept, diff } = rebuild(old, fresh, fetchedAt);
  const was = counts(old);
  const now = counts(list);
  console.log(`stock list: ${old.length} → ${list.length}`);
  for (const n of notes) console.log(`  ${n}`);
  for (const issuer of Object.keys({ ...was, ...now })) console.log(`  ${issuer}: ${was[issuer] ?? 0} → ${now[issuer] ?? 0}${kept.includes(issuer) ? ' (kept: no fresh entries)' : ''}`);
  console.log(`added ${diff.added.length}, removed ${diff.removed.length}, re-minted ${diff.reminted.length}`);
  for (const t of diff.added) console.log(`  + ${t.issuer} ${t.symbol} ${t.mint} (${t.name})`);
  for (const t of diff.removed) console.log(`  - ${t.issuer} ${t.symbol} ${t.mint} (${t.name})`);
  for (const r of diff.reminted) console.log(`  ~ ${r.issuer} ${r.symbol} ${r.from} → ${r.to}`);
  if (jsonAt !== -1) writeFileSync(args[jsonAt + 1], JSON.stringify({ fetchedAt, from: old.length, to: list.length, counts: { was, now }, notes, diff }, null, 1));
  if (!dry) {
    writeFileSync(PAIRS, source.replace(line, encodeList(list)));
    console.log(`wrote ${PAIRS}`);
  }
}
