// The name check's reverse image search (0.3.18, docs/0.3.18-BRIEF.md). Yandex, asked with the picture's public
// address, answers a plain fetch (200, no captcha, 1.4-2.3 s while scoping, 2026-10-27) with a page that holds its
// findings as JSON in a data-state attribute: the sites showing the picture (title, description, address), the tags it
// sees in it, and the other sizes of the same picture it found. Bing's visual search turned into a text search, and
// Google Lens and TinEye need JavaScript, so they are not asked.
import { safeHttpUrl } from '../../shared/deep-result.js';
import { cleanText } from '../../shared/text.js';

// the read's caps: the page is about 550 KB (the original Doge photo's, with 281 sites), the time Pyrite waits, and
// what of the page goes to Claude
export const YANDEX_LIMITS = {
  bytes: 1024 * 1024,
  ms: 8000,
  matches: 40,
  tags: 8,
  title: 150,
  description: 200,
  url: 400,
  tag: 60,
};

export const yandexUrl = (picture) => `https://yandex.com/images/search?rpt=imageview&url=${encodeURIComponent(picture)}`;

const ENTITIES = {
  quot: '"',
  amp: '&',
  apos: "'",
  lt: '<',
  gt: '>',
  nbsp: ' ',
};

// HTML's character references, read once: the attribute's own, then again inside the JSON's strings, where Yandex
// leaves the page titles' (`&#039;`) as it found them
export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,6});/gi, (whole, name) => {
    if (name[0] !== '#') {
      return ENTITIES[name.toLowerCase()] ?? whole;
    }
    const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
  });
}

// Query parts that only say who sent the visitor (Yandex adds utm_medium and utm_source to every site's address)
const TRACKING_RE = /^_?(?:utm_[a-z0-9_]*|fbclid|gclid|yclid|ysclid|igshid)$/i;

// An http or https address without its tracking tail; null for anything else
export function stripTracking(raw) {
  const safe = typeof raw === 'string' ? safeHttpUrl(raw.trim()) : null;
  if (safe === null) {
    return null;
  }
  const u = new URL(safe);
  for (const key of [...u.searchParams.keys()]) {
    if (TRACKING_RE.test(key)) {
      u.searchParams.delete(key);
    }
  }
  return u.href.replace(/\?$/, '');
}

// The page's findings: { sites, tags, copies }, or null when the page holds none (not a search page, or one Yandex
// changed). sites: { title, description, url, site, same } in the page's order, those with the same picture at
// another size (`same`) first; tags: what Yandex thinks the picture shows; copies: how many other sizes of the same
// picture it found.
export function parseYandex(html) {
  if (typeof html !== 'string') {
    return null;
  }
  let state = null;
  for (const match of html.matchAll(/data-state="([^"]*)"/g)) {
    if (!match[1].includes('cbirSites')) {
      continue;
    }
    try {
      state = JSON.parse(decodeEntities(match[1]))?.initialState ?? null;
    } catch {
      state = null;
    }
    if (state !== null && typeof state === 'object' && Array.isArray(state.cbirSites?.sites)) {
      break;
    }
    state = null;
  }
  if (state === null) {
    return null;
  }
  const sizes = state.cbirOtherSizes?.items;
  const copies = new Set(
    (typeof sizes === 'object' && sizes !== null ? Object.values(sizes) : [])
      .flatMap((list) => (Array.isArray(list) ? list : []))
      .map((item) => (typeof item?.url === 'string' ? item.url : null))
      .filter((url) => url !== null),
  );
  const seen = new Set();
  const sites = [];
  for (const raw of state.cbirSites.sites) {
    const url = typeof raw?.url === 'string' ? stripTracking(raw.url) : null;
    if (url === null || seen.has(url)) {
      continue;
    }
    seen.add(url);
    sites.push({
      title: cleanText(decodeEntities(String(raw.title ?? '')), YANDEX_LIMITS.title),
      description: cleanText(decodeEntities(String(raw.description ?? '')), YANDEX_LIMITS.description),
      url,
      site: cleanText(String(raw.domain ?? '') || new URL(url).hostname, 80),
      same: typeof raw.originalImage?.url === 'string' && copies.has(raw.originalImage.url),
    });
  }
  const tags = (Array.isArray(state.cbirTags?.tags) ? state.cbirTags.tags : [])
    .map((tag) => cleanText(decodeEntities(String(tag?.text ?? '')), YANDEX_LIMITS.tag))
    .filter((tag) => tag !== '');
  return {
    sites: [...sites.filter((s) => s.same), ...sites.filter((s) => !s.same)],
    tags: [...new Set(tags)].slice(0, YANDEX_LIMITS.tags),
    copies: copies.size,
  };
}

// Yandex asked about the picture at `picture` (its public address): { status: 'answered', sites, tags, copies }, or
// { status: 'failed', reason } (timeout, unreachable, captcha, challenge, unreadable, http <code>, refused host). The
// check runs either way; the answer says when Yandex did not answer.
export async function readYandex(ctx, picture, signal) {
  const res = await ctx
    .fetch(yandexUrl(picture), {
      timeoutMs: YANDEX_LIMITS.ms,
      maxBytes: YANDEX_LIMITS.bytes,
      signal,
    })
    .catch(() => null);
  if (res === null) {
    return {
      status: 'failed',
      reason: 'unreachable',
    };
  }
  if (!res.ok) {
    return {
      status: 'failed',
      reason: res.reason,
    };
  }
  let path = '';
  try {
    path = new URL(res.url).pathname;
  } catch {
    path = '';
  }
  if (/showcaptcha/i.test(path)) {
    return {
      status: 'failed',
      reason: 'captcha',
    };
  }
  if (res.status !== 200) {
    return {
      status: 'failed',
      reason: `http ${res.status}`,
    };
  }
  const page = parseYandex(res.body);
  return page === null
    ? {
        status: 'failed',
        reason: 'unreadable',
      }
    : {
        status: 'answered',
        ...page,
      };
}
