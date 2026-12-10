// What a launchpad check checks (0.3.30): the site open in the tab, or on a coin, the coin's own launchpad: the one the
// scan's coin_market names (chain/coin.js: pump.fun, Raydium LaunchLab, the launch platform LaunchLab or Jupiter
// names) and the program that holds the coin's pool.
import { isPublicKey } from '../../shared/base58.js';
import { LAUNCHLAB_PROGRAM, PUMP_PROGRAM } from '../chain/programs.js';
import { parseSiteUrl } from '../web/classify-site.js';
import { KNOWN_LAUNCHPADS, knownLaunchpad } from './known.js';
import { getDomain } from 'tldts';

// hosts that are never a launchpad's own site: Axiom (where Pyrite runs), the chart and explorer sites
const NOT_LAUNCHPADS = ['axiom.trade', 'dexscreener.com', 'solscan.io', 'birdeye.so', 'gmgn.ai', 'x.com', 'twitter.com', 'google.com'];

const hostOf = (url) => url.hostname.toLowerCase().replace(/\.$/, '');

const isUnder = (host, domain) => host === domain || host.endsWith(`.${domain}`);

// The site in a tab: { ok, target } or { ok: false, reason }. The check reads from the site's own front page.
export function siteTarget(raw) {
  const url = typeof raw === 'string' && /^https?:\/\//i.test(raw.trim()) ? parseSiteUrl(raw) : null;
  if (url === null) {
    return { ok: false, reason: 'no site' };
  }
  const host = hostOf(url);
  if (NOT_LAUNCHPADS.some((domain) => isUnder(host, domain))) {
    return { ok: false, reason: 'not a launchpad' };
  }
  const known = knownLaunchpad(host);
  // a launchpad Pyrite knows is read from its own launch page (Raydium's is raydium.io/launchpad/) when the tab is on
  // that site
  const knownSite = known === null ? null : new URL(known.site);
  const bare = (h) => h.replace(/^www\./, '');
  return {
    ok: true,
    target: {
      kind: 'site',
      url: knownSite !== null && bare(knownSite.hostname) === bare(host) ? knownSite.href : `${url.origin}/`,
      host,
      domain: getDomain(host) ?? host,
      name: known?.name ?? host.replace(/^www\./, ''),
      programs: known?.programs ?? [],
      coinPrograms: [],
      coin: null,
    },
  };
}

// A launch platform's name as Jupiter gives it ("pump.fun", "stonk.fun") is its site when it looks like one
const SITE_NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

function platformUrl(platform) {
  if (platform === null || typeof platform !== 'object') {
    return null;
  }
  if (typeof platform.url === 'string' && platform.url !== '') {
    return parseSiteUrl(platform.url);
  }
  return typeof platform.name === 'string' && SITE_NAME_RE.test(platform.name.trim()) ? parseSiteUrl(platform.name.trim()) : null;
}

// A coin's launchpad, from what its scan read: `record.launchpad` ('pump', 'launchlab', 'other', 'unknown'),
// `record.platform` ({ name, url } or null) and `record.pool` (its pool's address or null)
export function coinTarget(record) {
  const mint = typeof record?.mint === 'string' && isPublicKey(record.mint) ? record.mint : null;
  if (mint === null) {
    return { ok: false, reason: 'no coin' };
  }
  const fromPlatform = platformUrl(record.platform ?? null);
  const pad = record.launchpad;
  const known =
    (fromPlatform !== null ? knownLaunchpad(hostOf(fromPlatform)) : null) ??
    (pad === 'pump' ? KNOWN_LAUNCHPADS[0] : pad === 'launchlab' ? KNOWN_LAUNCHPADS.find((k) => k.name === 'Raydium LaunchLab') : null);
  const url = fromPlatform ?? (known === null ? null : new URL(known.site));
  // the program the scan saw the coin launched on, and the others Pyrite knows its launchpad by
  const coinPrograms = pad === 'pump' ? [PUMP_PROGRAM] : pad === 'launchlab' ? [LAUNCHLAB_PROGRAM] : [];
  const programs = (known?.programs ?? []).filter((p) => !coinPrograms.includes(p));
  const pool = typeof record.pool === 'string' && isPublicKey(record.pool) ? record.pool : null;
  if (url === null && coinPrograms.length === 0 && programs.length === 0 && pool === null) {
    return { ok: false, reason: 'launchpad unknown' };
  }
  const host = url === null ? null : hostOf(url);
  const platformName = typeof record.platform?.name === 'string' && record.platform.name.trim() !== '' ? record.platform.name.trim().slice(0, 60) : null;
  return {
    ok: true,
    target: {
      kind: 'coin',
      url: url === null ? null : url.pathname === '/' ? `${url.origin}/` : url.href,
      host,
      domain: host === null ? null : (getDomain(host) ?? host),
      name: known?.name ?? platformName ?? host?.replace(/^www\./, '') ?? "this coin's launchpad",
      programs: [...new Set(programs)],
      coinPrograms,
      coin: {
        mint,
        ticker: typeof record.ticker === 'string' ? record.ticker.slice(0, 20) : '',
        pool,
      },
    },
  };
}
