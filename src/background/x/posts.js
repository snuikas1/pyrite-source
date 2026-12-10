import { DAY_MS } from '../../shared/time.js';
import { sameHandle } from './handles.js';

const LEADING_MENTIONS_RE = /^(?:@[A-Za-z0-9_]{1,15}[\s\u00a0]+)+/;

export function postBody(post) {
  return post.replyTo === null ? post.text : post.text.replace(LEADING_MENTIONS_RE, '');
}

export function isMostlyImage(post) {
  return post.media === undefined || post.media.items === 0
    ? false
    : post.media.alt
      ? true
      : (
          postBody(post)
            .replace(/https?:\/\/\S+/g, ' ')
            .replace(/[@$#][\p{L}\p{N}_]+/gu, ' ')
            .match(/[\p{L}\p{N}]+/gu) ?? []
        ).length < 4;
}

export function isOwnPost(post, handle) {
  return (
    sameHandle(post.author, handle) &&
    !post.repostOf &&
    (post.replyTo === null || sameHandle(post.replyTo, handle)) &&
    (post.quoted === null || sameHandle(post.quoted.author, handle))
  );
}

const OWN_POST_WINDOW_MS = 14 * DAY_MS;

const NO_COIN_POST_WINDOW_MS = 30 * DAY_MS;

export function isRecentEnough(post, context) {
  const coinCreatedAt = context.coin.createdAt;
  return coinCreatedAt === null
    ? post.createdAt >= context.now - NO_COIN_POST_WINDOW_MS
    : post.createdAt >= coinCreatedAt - OWN_POST_WINDOW_MS;
}
