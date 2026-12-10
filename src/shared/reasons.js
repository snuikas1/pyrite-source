import { formatAge } from './pill-text.js';

export function reason(id, params) {
  return {
    id,
    params,
  };
}

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function shortAddress(address) {
  return address.length > 12 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

function possessive(name) {
  return name.endsWith('s') ? `${name}'` : `${name}'s`;
}

function monthYear(ms) {
  const date = new Date(ms);
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

function fitLabel(prefix, middle, suffix, max = 22) {
  const room = max - prefix.length - suffix.length;
  return middle.length <= room
    ? `${prefix}${middle}${suffix}`
    : `${prefix}${room > 1 ? `${middle.slice(0, room - 1)}…` : '…'}${suffix}`;
}

// 0.3.3, an earlier coin's launch (the copycat check's `seen`: at, ageMs as of the check, pic): "Oct 15 20:07 UTC",
// with the year when it is not the check's
export function seenWhen(seen) {
  const date = new Date(seen.at);
  const year = date.getUTCFullYear() === new Date(seen.at + seen.ageMs).getUTCFullYear() ? '' : ` ${date.getUTCFullYear()}`;
  const pad = (n) => String(n).padStart(2, '0');
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}${year} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`;
}

// "2d ago"; "2d+ ago" when a search came back full (an older coin could be missing)
export const seenAgo = (seen, capped) => `${formatAge(seen.ageMs)}${capped ? '+' : ''} ago`;

export const PICTURE_NOTE = {
  other: ', another picture',
  unknown: ', picture not checked',
};

// "first with this picture: Oct 15 20:07 UTC, 2d ago" or "first named Waldo: Sep 22 13:51 UTC, 26d ago, another picture"
function seenText(symbol, seen, capped) {
  return seen.pic === 'same'
    ? `first with this picture: ${seenWhen(seen)}, ${seenAgo(seen, capped)}`
    : `first named ${symbol}: ${seenWhen(seen)}, ${seenAgo(seen, capped)}${PICTURE_NOTE[seen.pic] ?? ''}`;
}

// 0.3.6, a coin first in its 24-hour wave: "first of 19 coins named ELOGE in 24h" ("no other coin named ELOGE in 24h"
// alone), and the older coin before the window: "an older ELOGE launched Aug 2 14:05 UTC, 77d ago, another picture",
// or "an older ELOGE with this picture launched …" when it has this coin's picture
const waveText = (params) =>
  params.total === 1 ? `no other coin named ${params.symbol} in 24h` : `first of ${params.total}${params.capped ? '+' : ''} coins named ${params.symbol} in 24h`;

const olderText = (symbol, seen, capped) =>
  seen.pic === 'same'
    ? `an older ${symbol} with this picture launched ${seenWhen(seen)}, ${seenAgo(seen, capped)}`
    : `an older ${symbol} launched ${seenWhen(seen)}, ${seenAgo(seen, capped)}${PICTURE_NOTE[seen.pic] ?? ''}`;

const REASON_TEXT = {
  pair_fake: (params) =>
    params.issuers.length === 1
      ? `fake ${params.symbol}: not ${possessive(params.issuers[0])} mint, ${params.date} list`
      : `fake ${params.symbol}: no listed issuer's mint, ${params.date} list`,
  pair_unlisted: (params) => `pair ${params.symbol}: on no issuer's ${params.date} list`,
  pair_unread: (params) => `pair ${params.symbol}: on-chain symbol not read`,
  // 0.3.6: the chain read failed for every pair
  pair_check_failed: (params) => `pair check could not run (chain read: ${params.why}): no fake-stock test`,
  x_not_found: (params) => `X account @${params.handle} not found`,
  x_renamed: (params) => `X handle changed ${params.days}d ago`,
  x_swapped: () => "X handle changed since Pyrite's last visit",
  other_ca_on_site: () => "site shows another token's address",
  ca_coming_soon: () => 'site says contract coming soon; coin is live',
  x_bio_other_mint: () => "X bio carries another token's address",
  x_links_other_site: (params) => `X links ${params.domain}, a different site`,
  domain_not_registered: () => 'site domain is not registered',
  parked_domain: () => 'site is a parked or for-sale page',
  other_token_in_code: () => 'other token address in site code',
  ca_not_on_site: () => 'CA not found on site',
  no_back_link: (params) => (params.from === 'site' ? 'site does not link this X' : 'X does not link this site'),
  x_links_host: (params) => `X links ${params.host}`,
  shared_account: (params) => `shared account (${params.coins} coins)`,
  cto_links: () => 'community takeover: links replaced',
  narrative_post: (params) => `narrative post by @${params.handle}`,
  news_image: () => "post is an image; its text isn't read",
  // 0.3.31: the post the coin links could not be read (checks/findings.js)
  x_post_unread: () => 'X post unread, press ↻',
  no_own_presence: (params) => `no own X/site (${params.platform} page)`,
  hosted_page: (params) => `hosted page on ${params.platform}`,
  x_joined: (params) => `X joined ${monthYear(params.at)}`,
  never_deployed: (params) => `${params.host} was never deployed`,
  site_unreachable: () => 'site unreachable',
  site_down: (params) => `site down (${params.status})`,
  site_text_unreadable: () => 'site text not readable: app needs JavaScript',
  bot_wall: () => 'site blocks the check',
  story_site: () => "the story's site, not the coin's",
  dead_dns: () => 'site domain has no DNS records',
  x_links_other_ca: () => 'X website links another token',
  site_redirects: (params) => `${params.from} redirects to ${params.to}`,
  // the copycat check (0.3.0)
  // 0.3.3: with the earlier coin it is about (`seen`), the line names only that coin, the one its chips open
  // 0.3.6: a coin first in its 24-hour wave (rank 1) reads as that, its earlier coins being older than the window:
  // "first of 19 coins named ELOGE in 24h; an older ELOGE launched Aug 2 14:05 UTC, 77d ago, another picture". "copy #N"
  // only when N-1 coins with the name launched before it inside the 24 hours
  copycat: (params) =>
    params.rank === 1
      ? `${waveText(params)}; ${params.seen ? olderText(params.symbol, params.seen, params.capped) : `an older one: ${shortAddress(params.first)}`}`
      : params.seen
        ? `${params.rank === null ? `copy: ${params.earlier} earlier ${params.earlier === 1 ? 'coin' : 'coins'} named ${params.symbol}` : `copy #${params.rank} of ${params.total}${params.capped ? '+' : ''} named ${params.symbol} in 24h`}; ${seenText(params.symbol, params.seen, params.capped)}`
        : params.rank === null
          ? `copy: ${params.earlier} earlier ${params.earlier === 1 ? 'coin' : 'coins'} named ${params.symbol}, first ${shortAddress(params.first)}`
          : `copy #${params.rank} of ${params.total}${params.capped ? '+' : ''} named ${params.symbol} in 24h; first ${shortAddress(params.first)}`,
  // 0.3.3: the first coin with the name, when the first with the picture is another
  copycat_name_first: (params) => seenText(params.symbol, params.seen, params.capped),
  copycat_first: (params) =>
    params.others === 0
      ? `no other coin named ${params.symbol} in 24h`
      : `first of ${params.others + 1}${params.capped ? '+' : ''} coins named ${params.symbol} in 24h`,
  copycat_unknown: (params) => `copies: unknown (${params.why})`,
  impersonates_verified: (params) => `carries the verified token ${params.symbol}'s name (${shortAddress(params.mint)}); it is not that token`,
  impersonation_unknown: (params) => `verified-name check: unknown (${params.why})`,
  // 0.3.12: the OG, the oldest earlier coin with this coin's ticker and picture: "OG: Sep 24 11:40 UTC,
  // 27d ago"
  copycat_og: (params) => `OG: ${seenWhen(params.seen)}, ${seenAgo(params.seen, params.capped)}`,
};

const PILL_REASON_TEXT = {
  pair_fake: (params) => fitLabel('fake ', params.symbol, ' pair'),
  x_renamed: (params) => `X renamed ${params.days}d ago`,
  x_swapped: () => 'X handle swapped',
  other_ca_on_site: () => 'other CA on site',
  ca_coming_soon: () => 'site: CA coming soon',
  x_bio_other_mint: () => 'other CA in X bio',
  x_links_other_site: () => 'X links another site',
  domain_not_registered: () => 'domain not registered',
  parked_domain: () => 'parked domain',
  x_links_other_ca: () => 'X links another coin',
  // 0.3.6: a coin first in its wave is on the pill only when an older coin has its picture (amber)
  copycat: (params) =>
    params.rank === null
      ? 'copy of another coin'
      : params.rank === 1
        ? params.seen?.pic === 'same'
          ? 'copy of an older coin'
          : `first of ${params.total} in 24h`
        : `copy #${params.rank} of ${params.total}`,
  impersonates_verified: (params) => fitLabel('poses as ', params.symbol, ''),
};

export function reasonText(reason) {
  return REASON_TEXT[reason.id](reason.params);
}

export function pillReasonText(reason) {
  const short = PILL_REASON_TEXT[reason.id];
  const text = short ? short(reason.params) : reasonText(reason);
  return text.length <= 22 ? text : `${text.slice(0, 21)}…`;
}
