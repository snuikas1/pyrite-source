import { HANDLE_PATTERN, STATUS_ID_RE } from './parse.js';

const X_HOST_RE = /(^|\.)(x|twitter)\.com$/;

const X_RESERVED_NAMES = new Set([
  'i',
  'search',
  'hashtag',
  'intent',
  'home',
  'explore',
  'notifications',
  'messages',
  'settings',
  'compose',
  'share',
  'login',
  'signup',
  'logout',
  'tos',
  'privacy',
]);

export function xRefs(links) {
  const refs = {
    handles: [],
    posts: [],
  };
  for (const link of links) {
    const url = parseLinkUrl(link.url);
    if (!url || !X_HOST_RE.test(url.hostname)) {
      continue;
    }
    const [first, second, third] = url.pathname.split('/').filter(Boolean);
    if (!first) {
      continue;
    }
    // x.com/i/status/<id> and x.com/i/web/status/<id> name a post but not its account: the handle comes from the
    // post once it is read (readX)
    const byId = postIdOfAccountless(url.pathname);
    if (byId !== null) {
      if (!refs.posts.some((post) => post.id === byId)) {
        refs.posts.push({
          handle: null,
          id: byId,
        });
      }
      continue;
    }
    const handle = first.replace(/^@/, '');
    if (!X_RESERVED_NAMES.has(handle.toLowerCase()) && HANDLE_PATTERN.test(handle)) {
      if (second?.toLowerCase() === 'status' || second?.toLowerCase() === 'statuses') {
        if (third && STATUS_ID_RE.test(third) && !refs.posts.some((post) => post.id === third)) {
          refs.posts.push({
            handle,
            id: third,
          });
        }
        continue;
      }
      if (!refs.handles.some((known) => known.toLowerCase() === handle.toLowerCase())) {
        refs.handles.push(handle);
      }
    }
  }
  return refs;
}

function postIdOfAccountless(pathname) {
  const parts = pathname.split('/').filter(Boolean).map((part) => part.toLowerCase());
  const rest = parts[0] === 'i' ? (parts[1] === 'web' ? parts.slice(2) : parts.slice(1)) : null;
  return rest !== null && (rest[0] === 'status' || rest[0] === 'statuses') && rest[1] && STATUS_ID_RE.test(rest[1])
    ? rest[1]
    : null;
}

function parseLinkUrl(text) {
  const trimmed = text.trim();
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
}
