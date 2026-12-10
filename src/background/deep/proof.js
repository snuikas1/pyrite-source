// What Pyrite checks about a story answer's pages itself (0.3.26): how old each proof site is, and whether the page Claude names really shows the coin's
// address. Neither asks Claude anything.
import { DAY_MS } from '../../shared/time.js';
import { hostOf } from '../../shared/deep-result.js';
import { hasData } from '../facts/fact.js';
import { checkDomainAge } from '../services/rdap.js';
import { parse } from 'tldts';

// hosts whose age says nothing about a page on them: the big platforms anyone posts on
const PLATFORM_DOMAINS = new Set([
  'x.com',
  'twitter.com',
  'fxtwitter.com',
  'youtube.com',
  'youtu.be',
  'reddit.com',
  'instagram.com',
  'tiktok.com',
  'facebook.com',
  'threads.net',
  'bsky.app',
  'truthsocial.com',
  't.me',
  'telegram.org',
  'linkedin.com',
  'medium.com',
  'substack.com',
  'github.com',
  'wikipedia.org',
  'archive.org',
  '4chan.org',
  '4cdn.org',
]);

const domainOf = (host) => parse(host, { allowPrivateDomains: false }).domain ?? null;

// The ages known this session, by registrable domain: days at the time read (a number), or null when it has none
const ages = new Map();

// How old a host's domain is, in days, or null: a platform, a domain with no registration date, or a read that failed
export async function siteAge(ctx, host) {
  const domain = domainOf(host);
  if (domain === null || PLATFORM_DOMAINS.has(domain)) {
    return null;
  }
  if (!ages.has(domain)) {
    ages.set(
      domain,
      Promise.resolve()
        .then(() => checkDomainAge(domain, ctx))
        .then((fact) => (hasData(fact) && fact.data.outcome === 'registered' && typeof fact.data.registeredAt === 'number' ? fact.data.registeredAt : null))
        .catch(() => null)
        .then((registeredAt) => {
          // a read that found nothing is asked again next time
          if (registeredAt === null) {
            ages.delete(domain);
          }
          return registeredAt;
        }),
    );
  }
  const registeredAt = await ages.get(domain);
  return registeredAt === null ? null : Math.max(0, (ctx.now() - registeredAt) / DAY_MS);
}

export const PROOF_AGE_MS = 3000;

// The proof pages' site ages, all read at once and waited for PROOF_AGE_MS at most: ageOf(host) → days, or undefined
export async function proofAges(ctx, proof, capMs = PROOF_AGE_MS) {
  const hosts = [...new Set(proof.map((page) => page.host))];
  const found = new Map();
  if (hosts.length === 0) {
    return () => undefined;
  }
  await Promise.race([
    Promise.all(
      hosts.map(async (host) => {
        const days = await siteAge(ctx, host).catch(() => null);
        if (days !== null) {
          found.set(host, days);
        }
      }),
    ),
    ctx.sleep(capMs),
  ]);
  return (host) => found.get(host);
}

// Pages that list every coin: the coin's address there says nothing about the story
const LISTING_DOMAINS = new Set([
  'axiom.trade',
  'dexscreener.com',
  'pump.fun',
  'birdeye.so',
  'solscan.io',
  'solana.fm',
  'solana.com',
  'gmgn.ai',
  'tinyastro.io',
  'bullx.io',
  'jup.ag',
  'raydium.io',
  'meteora.ag',
  'geckoterminal.com',
  'coingecko.com',
  'coinmarketcap.com',
  'dextools.io',
  'letsbonk.fun',
  'bonk.fun',
  'believe.app',
  'bags.fm',
  'moonshot.money',
  'rugcheck.xyz',
  'defined.fi',
  'photon-sol.tinyastro.io',
  't.me',
  'telegram.org',
]);

const X_DOMAINS = new Set(['x.com', 'twitter.com', 'fxtwitter.com', 'vxtwitter.com', 'fixupx.com']);

const X_POST_RE = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d{5,25})(?:\/|$)/;

export const ADDRESS_MS = 4000;

export const ADDRESS_BYTES = 512 * 1024;

// Whether the page at `url` really shows the coin's address: Pyrite reads the page itself (an X post through
// fxtwitter's API, which answers its text) and looks for the exact address. Never a listing page, the coin's own site
// (own.site: its domain) or the coin's own X account (own.x: its handle). → { url, host } or null
export async function addressShown(ctx, url, mint, own = {}) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = hostOf(url);
  const domain = domainOf(host);
  if (domain === null || LISTING_DOMAINS.has(domain) || LISTING_DOMAINS.has(host)) {
    return null;
  }
  const ownSite = typeof own.site === 'string' && own.site !== '' ? domainOf(own.site.toLowerCase()) : null;
  if (ownSite !== null && ownSite === domain) {
    return null;
  }
  let target = parsed.href;
  if (X_DOMAINS.has(domain)) {
    const post = X_POST_RE.exec(parsed.pathname);
    if (post === null || (typeof own.x === 'string' && own.x.replace(/^@/, '').toLowerCase() === post[1].toLowerCase())) {
      return null;
    }
    target = `https://api.fxtwitter.com/${post[1]}/status/${post[2]}`;
  } else if (parsed.protocol !== 'https:') {
    return null;
  }
  const res = await ctx.fetch(target, { timeoutMs: ADDRESS_MS, maxBytes: ADDRESS_BYTES }).catch(() => null);
  if (res === null || !res.ok || res.status !== 200 || typeof res.body !== 'string' || !res.body.includes(mint)) {
    return null;
  }
  // an X post by the coin's own account under another address form (x.com/i/status/<id> names no handle)
  if (X_DOMAINS.has(domain) && typeof own.x === 'string') {
    const author = /"screen_name"\s*:\s*"([A-Za-z0-9_]{1,15})"/.exec(res.body)?.[1];
    if (author !== undefined && author.toLowerCase() === own.x.replace(/^@/, '').toLowerCase()) {
      return null;
    }
  }
  return {
    url: parsed.href,
    host,
  };
}
