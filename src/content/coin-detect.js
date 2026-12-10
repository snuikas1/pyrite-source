import { isPublicKey } from '../shared/base58.js';

// 0.3.28: Axiom moved coin pages to /token/ (2026-11-28)
const MEME_PATH_RE = /^\/(?:meme|token)\/([1-9A-HJ-NP-Za-km-z]{32,44})\/?$/;

const MAX_LINK_ANCESTORS = 6;

export function coinFromUrl(href, base) {
  let target;
  let baseUrl;
  try {
    baseUrl = new URL(base);
    target = new URL(href, baseUrl);
  } catch {
    return null;
  }
  if (target.origin !== baseUrl.origin) {
    return null;
  }
  const match = MEME_PATH_RE.exec(target.pathname);
  if (match === null) {
    return null;
  }
  const chain = target.searchParams.get('chain');
  return chain !== null && chain.toLowerCase() !== 'sol' ? null : isPublicKey(match[1]) ? match[1] : null;
}

function isElement(value) {
  return typeof value === 'object' && !!value && typeof value.getAttribute === 'function';
}

export function coinFromPath(path, pageUrl) {
  const offCoin = coinFromUrl(pageUrl, pageUrl) === null;
  let fromData = null;
  let scanned = 0;
  for (const node of path) {
    if (!isElement(node)) {
      continue;
    }
    const href = node.getAttribute('href');
    if (href !== null) {
      const target = (node.getAttribute('target') ?? '').trim().toLowerCase();
      return target !== '' && target !== '_self' ? null : coinFromUrl(href, pageUrl);
    }
    if (offCoin) {
      fromData ??= coinFromData(node, pageUrl);
    }
    if (++scanned > MAX_LINK_ANCESTORS) {
      break;
    }
  }
  return fromData;
}

function coinFromData(el, pageUrl) {
  for (const name of el.getAttributeNames?.() ?? []) {
    if (!name.toLowerCase().startsWith('data-')) {
      continue;
    }
    const value = (el.getAttribute(name) ?? '').trim();
    if (isPublicKey(value)) {
      return value;
    }
    const fromUrl = value.includes('/meme/') || value.includes('/token/') ? coinFromUrl(value, pageUrl) : null;
    if (fromUrl !== null) {
      return fromUrl;
    }
  }
  return null;
}

export function isPlainClick(event) {
  return event.isTrusted && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

// 0.3.24: the coin on screen. On a coin page its address is the truth, whatever was clicked before: 0.3.23 kept a
// coin clicked on a coinless page (Pulse) for 3 s and took the next address as that coin's, so a quick second pick
// stayed on the first. A click starts a coin early only on a coinless page; on a coin page the address does.
export const CoinTracker = class {
  current = null;
  lastUrl = null;
  retry = false;
  get coin() {
    return this.current;
  }
  // the coin in the page's address (null off a coin page)
  url(url) {
    const changed = url !== this.lastUrl;
    this.lastUrl = url;
    if (url === null) {
      if (changed) this.current = null;
      return null;
    }
    return url === this.current ? null : this.announce(url);
  }
  // a plain click on a coin; onCoinPage: the page's address names a coin at the click
  click(coin, onCoinPage) {
    if (coin === this.current) {
      if (!this.retry) return null;
      this.retry = false;
      return coin;
    }
    return onCoinPage ? null : this.announce(coin);
  }
  failed(coin) {
    if (coin === this.current) this.retry = true;
  }
  announce(coin) {
    this.current = coin;
    this.retry = false;
    return coin;
  }
};
