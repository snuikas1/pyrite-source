import { parse } from 'tldts';

const hostingHost = (host) => ({
  host,
  kind: 'hosting',
  label: host,
});

const platformHost = (host) => ({
  host,
  kind: 'platform',
  label: host,
});

const KNOWN_HOSTS = [
  ...[
    'vercel.app',
    'netlify.app',
    'pages.dev',
    'lovable.app',
    'github.io',
    'carrd.co',
    'web.app',
    'onrender.com',
    'framer.website',
    'webflow.io',
    'gitbook.io',
    'notion.site',
    'wixsite.com',
    'replit.app',
    'bolt.host',
    'surge.sh',
    'fly.dev',
    'up.railway.app',
  ].map(hostingHost),
  ...[
    'linktr.ee',
    'sites.google.com',
    'medium.com',
    'dexscreener.com',
    't.me',
    'geckoterminal.com',
    'gmgn.ai',
    'axiom.trade',
  ].map(platformHost),
  {
    host: 'pump.fun',
    kind: 'launchpad',
    label: 'pump.fun',
  },
  {
    host: 'zpad.dev',
    kind: 'launchpad',
    label: 'zpad',
  },
  ...[
    'x.com',
    'twitter.com',
    'telegram.me',
    'discord.gg',
    'discord.com',
    'youtube.com',
    'tiktok.com',
    'instagram.com',
    'github.com',
    'reddit.com',
  ].map(platformHost),
  ...['t.co', 'tinyurl.com', 'taplink.cc', 'link3.to'].map(platformHost),
  ...[
    'youtu.be',
    'twitch.tv',
    'wikipedia.org',
    'fandom.com',
    'knowyourmeme.com',
    'bulbagarden.net',
    'thelemapedia.org',
    'archive.org',
    '4plebs.org',
    'mangadex.org',
    'bbc.com',
    'forbes.com',
    'economist.com',
    'washingtonpost.com',
    'washingtontimes.com',
    'chicagotribune.com',
    'cbc.ca',
    'gq.com',
    'buzzfeednews.com',
    'fox5atlanta.com',
    'news-postseven.com',
    'wdwnt.com',
  ].map(platformHost),
  ...[
    'amazon.com',
    'apple.com',
    'popmart.com',
    'hermes.com',
    'line.me',
    'minecraft.net',
    'playstation.com',
    'hp.com',
    'adobe.com',
    'shakira.com',
    'twoblindbrothers.com',
    'onlyfans.com',
    'x.ai',
    'ichikawa.lg.jp',
    'infinitebackrooms.com',
    'mansory.com',
    'aurora.dev',
  ].map(platformHost),
  ...[
    'linkedin.com',
    'snapchat.com',
    'gitlab.com',
    'substack.com',
    'beehiiv.com',
    'primal.net',
    'moltbook.com',
    'muse.ai',
    'oncyber.io',
    'rollcall.so',
    'hack.chat',
  ].map(platformHost),
  ...[
    'coinmarketcap.com',
    'magiceden.io',
    'coinomi.com',
    'coinswitch.co',
    'rh-scan.com',
    'memedepot.com',
    'usepaid.app',
    'store.fun',
    'believe.app',
    'moonshot.com',
    'clawpump.tech',
    'perpspad.fun',
    'hackalaunch.com',
    'connect.fun',
    'coincommunities.org',
    'usegoodfees.com',
    'otcdesks.cash',
    'stonkfun.xyz',
    'fomo.family',
    'shillz.app',
    'kolscan.io',
    'holoworld.com',
  ].map(platformHost),
];

function knownHost(host) {
  const clean = host.toLowerCase().replace(/\.$/, '');
  let best = null;
  for (const entry of KNOWN_HOSTS) {
    if (
      (clean === entry.host || clean.endsWith(`.${entry.host}`)) &&
      (best === null || entry.host.length > best.host.length)
    ) {
      best = entry;
    }
  }
  return best === null
    ? null
    : {
        platform: best,
        exact: clean === best.host,
      };
}

export function parseSiteUrl(text) {
  const trimmed = text.trim();
  if (trimmed === '') {
    return null;
  }
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed.replace(/^\/\//, '')}`);
  } catch {
    return null;
  }
  if (url.protocol === 'http:') {
    url.protocol = 'https:';
  }
  return url.protocol === 'https:' && url.hostname !== '' ? url : null;
}

const PROFILE_PATH_RE = /^\/(?:u|r|t|token|coin|profile)\/[^/]|\/@[^/]/i;

const REF_QUERY_RE = /[?&]ref=/i;

export function classifySite(url, mint) {
  const parsed = parseSiteUrl(url);
  if (!parsed) {
    return null;
  }
  const host = parsed.hostname.replace(/\.$/, '');
  const info = parse(host, {
    allowPrivateDomains: true,
  });
  if (info.isIp || !(info.isIcann || info.isPrivate)) {
    return null;
  }
  const known = knownHost(host);
  if (known) {
    const { platform, exact } = known;
    if (platform.kind === 'launchpad') {
      return {
        class: 'launchpad',
        url: parsed.href,
        launchpad: platform.label,
      };
    }
    if (platform.kind === 'hosting' && !exact) {
      return {
        class: 'free_subdomain',
        url: parsed.href,
        host,
        suffix: platform.host,
      };
    }
    const hasMint = mint !== '' && parsed.pathname.includes(mint);
    return {
      class: 'platform',
      url: parsed.href,
      platform: platform.label,
      hosted: hasMint || parsed.pathname !== '/',
    };
  }
  return info.domain === null
    ? null
    : info.isPrivate && info.publicSuffix !== null
      ? {
          class: 'free_subdomain',
          url: parsed.href,
          host,
          suffix: info.publicSuffix,
        }
      : PROFILE_PATH_RE.test(parsed.pathname) || REF_QUERY_RE.test(parsed.search)
        ? {
            class: 'platform',
            url: parsed.href,
            platform: info.domain,
            hosted: true,
          }
        : {
            class: 'own',
            url: parsed.href,
            host,
            domain: info.domain,
          };
}
