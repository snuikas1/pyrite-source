// The name check's text (0.3.18): the one text block beside the picture, opening with Pyrite's own tag as the deep
// check's does. It carries what Yandex found, as data: the page titles, descriptions and addresses are strangers'
// words, escaped so none can open a tag of its own. 0.3.20 (docs/0.3.20-BRIEF.md): the coin's name and ticker go in
// too, first, as a lead to search with (an edited picture's subject is often found by them); they are the coin
// creator's words, never the answer, and escaped so neither can open a tag either.
import { cleanText } from '../../shared/text.js';
import { escapeMarkup } from '../text/clean.js';
import { byteLength, xmlBlock } from '../deep/xml.js';
import { YANDEX_LIMITS } from './yandex.js';

// 0.3.26: one question (is the subject really called that), so 10 lookups; the bridge's LIMITS.nameLookups is the same
export const NAME_LOOKUP_LIMIT = 10;

// the bridge refuses a text over 48 KB; Pyrite's stays well under
export const NAME_TEXT_BYTES = 40 * 1024;

const text = (value, max) => escapeMarkup(cleanText(value, max));

function matchBlock(site) {
  return xmlBlock(
    'match',
    {
      ...(site.same && {
        same: 'yes',
      }),
      site: site.site,
    },
    [
      xmlBlock('title', {}, text(site.title, YANDEX_LIMITS.title)),
      xmlBlock('url', {}, text(site.url, YANDEX_LIMITS.url)),
      ...(site.description === '' ? [] : [xmlBlock('description', {}, text(site.description, YANDEX_LIMITS.description))]),
    ].join('\n'),
  );
}

// The matches sent: up to YANDEX_LIMITS.matches, those with the same picture first, and only as many as fit the cap
export function sentMatches(yandex) {
  return yandex.status === 'answered' ? yandex.sites.filter((site) => byteLength(site.url) <= YANDEX_LIMITS.url).slice(0, YANDEX_LIMITS.matches) : [];
}

// 0.3.20: the coin's name and ticker, each at most this many characters
export const NAME_COIN_CHARS = 60;

// <coin name="…" ticker="…"/>: each cleaned and capped, then escaped as xmlBlock escapes every attribute (& " < >), so
// neither can end its value or open a tag; an empty one left out; null when neither is known
function coinBlock(coin) {
  const attrs = {
    name: cleanText(coin?.name, NAME_COIN_CHARS),
    ticker: cleanText(coin?.ticker, NAME_COIN_CHARS),
  };
  return attrs.name === '' && attrs.ticker === '' ? null : xmlBlock('coin', attrs, '').replace(/>\n\n<\/coin>$/, '/>');
}

// The text, and the addresses of the matches it carries (the link guard counts them as seen). `coin`: { name, ticker }
// as the scan read them (0.3.20)
export function nameCheckInput(yandex, coin = null) {
  const attrs = {
    lookup_limit: String(NAME_LOOKUP_LIMIT),
  };
  const lead = coinBlock(coin);
  const body = (inner) => (lead === null ? inner : `${lead}\n${inner}`);
  if (yandex.status !== 'answered') {
    return {
      input: xmlBlock('name_check', attrs, body(xmlBlock('yandex', { status: 'did not answer', reason: yandex.reason }, ''))),
      sent: [],
    };
  }
  const tags = yandex.tags.length === 0 ? [] : [xmlBlock('tags', {}, yandex.tags.map((tag) => xmlBlock('tag', {}, text(tag, YANDEX_LIMITS.tag))).join('\n'))];
  const matches = sentMatches(yandex);
  const build = (n) =>
    xmlBlock(
      'name_check',
      attrs,
      body(
        xmlBlock(
          'yandex',
          {
            status: 'answered',
            sites: String(yandex.sites.length),
            exact_copies: String(yandex.copies),
          },
          [...tags, ...matches.slice(0, n).map(matchBlock)].join('\n'),
        ),
      ),
    );
  let n = matches.length;
  let input = build(n);
  while (n > 0 && byteLength(input) > NAME_TEXT_BYTES) {
    n -= 1;
    input = build(n);
  }
  return {
    input,
    sent: matches.slice(0, n).map((site) => site.url),
  };
}
