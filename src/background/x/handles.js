import { hostOf } from '../web/hosts.js';

const X_HOSTS = new Set(['x.com', 'twitter.com', 'www.x.com', 'www.twitter.com', 'mobile.x.com', 'mobile.twitter.com']);

const X_RESERVED_PATHS = new Set([
  'i',
  'intent',
  'home',
  'search',
  'hashtag',
  'share',
  'explore',
  'settings',
  'messages',
  'notifications',
]);

const X_HANDLE_PATTERN = /^[A-Za-z0-9_]{1,15}$/;

export function xHandleFromUrl(url) {
  const host = hostOf(url);
  if (host === null || !X_HOSTS.has(host)) {
    return null;
  }
  let parsed;
  try {
    parsed = new URL(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`);
  } catch {
    return null;
  }
  const first = (parsed.pathname.split('/').filter(Boolean)[0] ?? '').toLowerCase();
  if (first === 'intent') {
    const screenName = parsed.searchParams.get('screen_name');
    return screenName !== null && X_HANDLE_PATTERN.test(screenName) ? screenName.toLowerCase() : null;
  }
  return X_HANDLE_PATTERN.test(first) && !X_RESERVED_PATHS.has(first) ? first : null;
}

export function sameHandle(a, b) {
  return typeof a === 'string' && typeof b === 'string' && a !== '' && a.toLowerCase() === b.toLowerCase();
}
