// The launchpad check's claims (0.3.30): what a launchpad says about itself on its own pages, sentence by sentence:
// its fees and where they go, burns, buybacks, creator rewards, locked or burnt liquidity, anti-snipe, graduation,
// refunds, and the code claims a chain read can test (immutable, open source, audited). Every claim is a sentence the
// page holds, kept word for word (cleaned and capped), with the page it is on. Plain functions: no fetch here.
import { cleanText } from '../../shared/text.js';
import { CLAIM_LIMITS } from '../../shared/launchpad-state.js';

// One kind per sentence, the most specific first: "the LP is burned" is about liquidity, not a token burn; "1% of fees
// go to holders" is about where fees go, not their size.
const RULES = [
  [
    'liquidity',
    /\b(?:liquidity|lp)(?:\s+(?:tokens?|pool|positions?))?\s+(?:is\s+|are\s+|will\s+be\s+|gets?\s+|being\s+)?(?:permanently\s+|forever\s+|automatically\s+|then\s+)?(?:locked|lock|burn(?:ed|t)|burns)\b|\b(?:locked|burn(?:ed|t)|permanent)\s+(?:liquidity|lp)\b/i,
  ],
  [
    'immutable',
    /\b(?:immutable|non[\s-]?upgradeable|not\s+upgradeable|cannot\s+be\s+(?:changed|upgraded|modified)|can(?:no|')t\s+be\s+(?:changed|upgraded|modified)|renounced|no\s+admin\s+keys?|no\s+upgrade\s+authority|upgrade\s+authority\s+(?:is\s+)?(?:revoked|burned|removed|renounced))\b/i,
  ],
  [
    'open_source',
    /\b(?:open[\s-]sourced?|source\s+code\s+(?:is\s+)?(?:public|available|published|on\s+github)|verified\s+(?:build|program|contracts?|source)|verifiable\s+builds?)\b/i,
  ],
  ['audit', /\baudit(?:ed|s|or|ors|ing)?\b/i],
  [
    'anti_snipe',
    /\banti[\s-]?(?:snip(?:e|er|ers|ing)|bots?|bundl\w*|mev|rug)\b|\bsnip(?:e|er|ers|ing)\s+(?:protection|tax|fees?)\b|\bno\s+(?:snipers?|bundl(?:e|es|ing|ers?)|bots)\b|\bfair\s+launch(?:es|ed)?\b/i,
  ],
  ['refund', /\brefund(?:s|ed|able|ing)?\b|\bmoney[\s-]back\b|\bget\s+(?:your\s+)?(?:sol|money|funds)\s+back\b/i],
  ['buyback', /\bbuy[\s-]?backs?\b/i],
  [
    'fee_split',
    /\bfees?\b(?:[^.]|\.\d){0,60}?\b(?:go(?:es)?|sent|paid|distributed|shared|split|routed|flows?|allocated)\b(?:[^.]|\.\d){0,30}?\b(?:to|between|with|among|across)\b|\b(?:holders?|stakers?|treasury|community)\s+(?:get|receive|earn)s?\b(?:[^.]|\.\d){0,40}\bfees?\b|\brevenue[\s-]shar(?:e|ing)\b/i,
  ],
  [
    'creator_rewards',
    /\bcreators?\s+(?:rewards?|fees?|revenue|earn(?:s|ings)?|gets?|receives?|incentives?|cashback)\b|\b(?:earn|get|receive)\b[^.]{0,30}\bas\s+(?:a|the)\s+creator\b/i,
  ],
  [
    'fees',
    /\b\d+(?:\.\d+)?\s?%\s*(?:of\s+(?:each|every|the)\s+\w+\s+)?(?:trading|swap|platform|protocol|transaction|buy|sell|creation|launch|listing)?\s*fees?\b|\bfees?\b[^.]{0,40}?\b\d+(?:\.\d+)?\s?%|\b(?:no|zero|0%)\s+(?:platform\s+|trading\s+|hidden\s+|launch\s+|creation\s+)?fees?\b|\bfees?\s+(?:of|is|are)\s+\d+(?:\.\d+)?\s*(?:sol|%)|\b(?:costs?|pay)\s+\d+(?:\.\d+)?\s*sol\b/i,
  ],
  [
    'graduation',
    /\bgraduat(?:e|es|ed|ion|ing)\b|\bmigrat(?:e|es|ed|ion|ing)\b[^.]{0,40}\b(?:raydium|pumpswap|pump\s?swap|meteora|orca|amm|dex)\b|\bbonding\s+curve\b[^.]{0,40}\b(?:complete[sd]?|fills?|reach(?:es)?|ends?)\b/i,
  ],
  ['burn', /\bburn(?:s|ed|t|ing)?\b/i],
];

export const claimKind = (sentence) => RULES.find(([, re]) => re.test(sentence))?.[0] ?? null;

const MIN_CHARS = 20;
const MAX_SENTENCE_CHARS = 400;

// A page's text as sentences: split at line breaks and at a stop followed by a space and a capital or digit, so
// "0.5%" and "pump.fun" stay whole. Questions (an FAQ's headings) are not claims; their answers are.
export function sentences(text) {
  const out = [];
  for (const line of String(text).split(/\n+/)) {
    for (const part of line.split(/(?<=[.!?])\s+(?=["'“(]?[A-Z0-9])/)) {
      const s = part.replace(/\s+/g, ' ').trim();
      const words = s.match(/[\p{L}\p{N}%]+/gu)?.length ?? 0;
      // a sentence: ended with a stop, or long enough to be one (a table's cell or a menu's words are neither)
      if (s.length >= MIN_CHARS && s.length <= MAX_SENTENCE_CHARS && !s.endsWith('?') && words >= 4 && (/[.!]["'”)]?$/.test(s) || words >= 8)) {
        out.push(s);
      }
    }
  }
  return out;
}

const CODE_MIN_WORDS = 7;

const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, ' ').trim();

// The claims on the pages read, in page order: [{ url, text, from? }] → [{ id, kind, text, url, from }], each kind at
// most CLAIM_LIMITS.perKind, CLAIM_LIMITS.claims in all, each sentence once
export function findClaims(pages) {
  const seen = new Set();
  const perKind = new Map();
  const out = [];
  for (const page of pages) {
    for (const s of sentences(page.text ?? '')) {
      if (out.length >= CLAIM_LIMITS.claims) {
        break;
      }
      // a string from an app's code is a claim only when it is a whole sentence, not a button's or a table's words
      if (page.from === 'code' && (s.match(/[\p{L}\p{N}%]+/gu)?.length ?? 0) < CODE_MIN_WORDS) {
        continue;
      }
      const kind = claimKind(s);
      const key = norm(s);
      if (kind === null || seen.has(key) || (perKind.get(kind) ?? 0) >= CLAIM_LIMITS.perKind) {
        continue;
      }
      seen.add(key);
      perKind.set(kind, (perKind.get(kind) ?? 0) + 1);
      out.push({ kind, text: cleanText(s, CLAIM_LIMITS.text), url: page.url, from: page.from === 'code' ? 'code' : 'page' });
    }
  }
  return out.map((claim, i) => ({ id: `c${i + 1}`, ...claim }));
}

// The pages worth reading beside the front page: links whose address or words point at docs, an FAQ, fees or the
// tokenomics, on the launchpad's own domain (any subdomain) or a docs host it links to; then docs.<domain> when it is
// not linked. At most `max`, fee and FAQ pages first.
const DOC_WORDS_RE = /\b(?:docs?|documentation|faq|faqs|fees?|pricing|tokenomics|how[\s-]?it[\s-]?works|about|learn|guide|help|support|terms|creators?|rewards?|whitepaper|litepaper|launch(?:ing)?)\b/i;
export const FIRST_RE = /\b(?:fees?|pricing|faq|faqs|tokenomics|how[\s-]?it[\s-]?works)\b/i;
const DOC_HOSTS = ['gitbook.io', 'gitbook.com', 'notion.site', 'mintlify.app'];
const ASSET_RE = /\.(?:png|jpe?g|gif|webp|svg|ico|css|js|mjs|json|xml|pdf|zip|mp4|webm)$/i;

export function docLinks(home, links, domain, max = 5) {
  const homeUrl = new URL(home);
  const picked = new Map();
  for (const link of links) {
    let u;
    try {
      u = new URL(link.url);
    } catch {
      continue;
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') {
      continue;
    }
    u.protocol = 'https:';
    u.hash = '';
    const host = u.hostname.toLowerCase();
    const own = domain !== null && (host === domain || host.endsWith(`.${domain}`));
    const docsHost = DOC_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
    if (!(own || docsHost) || ASSET_RE.test(u.pathname) || (u.origin === homeUrl.origin && u.pathname.replace(/\/+$/, '') === homeUrl.pathname.replace(/\/+$/, ''))) {
      continue;
    }
    let path = u.pathname;
    try {
      path = decodeURIComponent(path);
    } catch {}
    const words = `${path.replace(/[-_/]/g, ' ')} ${host.split('.')[0]} ${link.text ?? ''}`;
    if (!DOC_WORDS_RE.test(words) || picked.has(u.href)) {
      continue;
    }
    picked.set(u.href, FIRST_RE.test(words) ? 0 : 1);
  }
  const guess = domain === null ? null : `https://docs.${domain}/`;
  const list = [...picked].sort((a, b) => a[1] - b[1]).map(([url]) => url);
  if (guess !== null && !list.some((url) => new URL(url).hostname === `docs.${domain}`)) {
    list.push(guess);
  }
  return list.slice(0, max);
}
