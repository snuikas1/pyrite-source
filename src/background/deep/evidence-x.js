import { ADDRESS_IN_TEXT_RE } from '../claims/classify.js';
import { cleanControlChars, escapeMarkup } from '../text/clean.js';
import { escapeRegExp, foldText } from '../text/fold.js';
import { isRecentEnough, postBody } from '../x/posts.js';
import {
  ORIGIN_POST_CHARS,
  QUOTED_POST_CHARS,
  TIMELINE_POSTS,
  X_BIO_CHARS,
  X_POST_CHARS,
  clipText,
  pickPieces,
  rankPiece,
} from './pieces.js';
import { byteLength, isoDate, isoTime, xmlBlock } from './xml.js';

export function xEvidence(input, budget) {
  const handle = input.xHandle;
  const blocks = [];
  const sections = [];
  let left = budget;
  const origin = input.origin?.data ?? null;
  if (origin !== null && (handle === null || origin.author.handle.toLowerCase() !== handle.toLowerCase())) {
    const narrative = postBlock('narrative_post', origin.post, ORIGIN_POST_CHARS);
    if (byteLength(narrative.block) + 1 <= left) {
      blocks.push(narrative.block);
      sections.push(narrative.section);
      left -= byteLength(narrative.block) + 1;
    }
  }
  if (handle === null) {
    return blocks.length === 0
      ? null
      : {
          block: blocks.join('\n'),
          sections,
        };
  }
  const isHandle = (name) => name.toLowerCase() === handle.toLowerCase();
  const profile = input.profile?.data ?? null;
  if (profile !== null && profile.exists && isHandle(profile.handle)) {
    const bio = escapeMarkup(clipText(cleanControlChars(profile.bio).trim(), X_BIO_CHARS));
    const links = [
      ...profile.bioUrls.filter((url) => !profile.bio.includes(url)),
      ...(profile.website === null ? [] : [`[website](${profile.website})`]),
    ].map((link) => escapeMarkup(cleanControlChars(link).replace(/\s+/g, '')));
    const body = [bio, ...links].filter((line) => line !== '').join('\n');
    const block = xmlBlock(
      'x_bio',
      {
        handle: profile.handle,
        name: profile.name,
        joined: isoDate(profile.joinedAt),
        // 0.3.12: when the account's current profile picture was uploaded (x/parse.js pictureTime)
        picture_set: isoTime(profile.pictureAt),
      },
      body,
    );
    if (body !== '' && byteLength(block) + 1 <= left) {
      blocks.push(block);
      sections.push({
        source: 'x_bio',
        text: body,
        segments: [body],
        prose: bio,
        links: links.join('\n'),
        post: null,
        date: null,
      });
      left -= byteLength(block) + 1;
    }
  }
  const isFreshOwnPost = (post) =>
    isHandle(post.author) &&
    post.repostOf === null &&
    isRecentEnough(post, input) &&
    !isOtherCoinPost(post.text, input.coin, handle);
  const originData = input.origin?.data ?? null;
  const originPost =
    originData !== null && isHandle(originData.author.handle) && isFreshOwnPost(originData.post)
      ? originData.post
      : null;
  const pinned = input.pinned?.data?.post ?? null;
  const pinnedPost = pinned !== null && isFreshOwnPost(pinned) && pinned.id !== originPost?.id ? pinned : null;
  const seen = new Set();
  for (const [tag, post, max] of [
    ['origin_post', originPost, ORIGIN_POST_CHARS],
    ['x_post', pinnedPost, X_POST_CHARS],
  ]) {
    if (post === null) {
      continue;
    }
    const built = postBlock(tag, post, max);
    if (byteLength(built.block) + 1 <= left) {
      blocks.push(built.block);
      sections.push(built.section);
      seen.add(foldText(post.text));
      left -= byteLength(built.block) + 1;
    }
  }
  const timeline = input.timeline?.data ?? null;
  if (timeline !== null && isHandle(timeline.handle)) {
    const candidates = [];
    const posts = timeline.posts
      .filter(
        (post) =>
          post.repostOf === null && isHandle(post.author) && post.id !== originPost?.id && post.id !== pinnedPost?.id,
      )
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, TIMELINE_POSTS)
      .filter(isFreshOwnPost);
    for (const post of posts) {
      const folded = foldText(post.text);
      if (folded === '' || seen.has(folded)) {
        continue;
      }
      seen.add(folded);
      const built = postBlock('x_post', post, X_POST_CHARS);
      const index = candidates.length;
      candidates.push({
        piece: {
          text: built.block,
          rank: rankPiece(built.section.prose),
          line: index,
          order: index,
          bytes: byteLength(built.block) + 1,
          gap: false,
          link: false,
        },
        section: built.section,
      });
    }
    const kept = new Set(
      pickPieces(
        candidates.map((candidate) => candidate.piece),
        left,
      ),
    );
    for (const candidate of candidates) {
      if (kept.has(candidate.piece)) {
        blocks.push(candidate.piece.text);
        sections.push(candidate.section);
      }
    }
  }
  return blocks.length === 0
    ? null
    : {
        block: blocks.join('\n'),
        sections,
      };
}

function postBlock(tag, post, max) {
  const text = escapeMarkup(clipText(cleanControlChars(post.text).trim(), max));
  const urls = post.urls
    .filter((url) => !post.text.includes(url))
    .map((url) => escapeMarkup(cleanControlChars(url).replace(/\s+/g, '')));
  const body = [text, ...urls].filter((line) => line !== '').join('\n');
  const quoted =
    post.quoted === null
      ? []
      : [
          xmlBlock(
            'quoted_post',
            {
              author: post.quoted.author,
              id: post.quoted.id,
            },
            escapeMarkup(clipText(cleanControlChars(post.quoted.text).trim(), QUOTED_POST_CHARS)),
          ),
        ];
  return {
    block: xmlBlock(
      tag,
      tag === 'x_post'
        ? {
            id: post.id,
            date: isoDate(post.createdAt),
            reply_to: post.replyTo,
          }
        : {
            id: post.id,
            handle: post.author,
            date: isoDate(post.createdAt),
            reply_to: post.replyTo,
          },
      [body, ...quoted].join('\n'),
    ),
    section: {
      source: tag,
      text: body,
      segments: [body],
      prose: postBody({
        text,
        replyTo: post.replyTo,
      }),
      links: urls.join('\n'),
      post: {
        handle: post.author,
        id: post.id,
      },
      date: post.createdAt,
    },
  };
}

const BASE_TICKERS = new Set(['sol', 'wsol', 'usdc', 'usdt', 'btc', 'eth']);

const CASHTAG_RE = /(?<![\w$])\$([A-Za-z][A-Za-z0-9]{0,9})(?![\w])/g;

const ADDRESS_GLOBAL_RE = new RegExp(ADDRESS_IN_TEXT_RE.source, 'g');

const CA_LABEL_BEFORE_RE = /\b(?:ca|contract|token address|mint)\b\W{0,3}$/i;

function isOtherCoinPost(text, coin, handle) {
  const addresses = [...text.matchAll(ADDRESS_GLOBAL_RE)];
  if (addresses.some((match) => match[0] === coin.mint)) {
    return false;
  }
  const symbol = coin.symbol.toLowerCase();
  const tags = [...text.matchAll(CASHTAG_RE)].map((match) => match[1].toLowerCase());
  if (tags.includes(symbol)) {
    return false;
  }
  const folded = foldText(text);
  const name = foldText(coin.name);
  return (name.length >= 4 && RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(name)}(?![\\p{L}\\p{N}])`, 'u').test(folded)) ||
    RegExp(`(?<![a-z0-9_])@${escapeRegExp(handle.toLowerCase())}(?![a-z0-9_])`).test(folded)
    ? false
    : tags.some((tag) => !BASE_TICKERS.has(tag))
      ? true
      : addresses.some(
          (match) =>
            /(?:pump|bonk)$/.test(match[0]) ||
            CA_LABEL_BEFORE_RE.test(text.slice(Math.max(0, (match.index ?? 0) - 24), match.index)),
        );
}
