import { cleanControlChars, escapeMarkup } from '../text/clean.js';
import { decodeEntities } from '../text/fold.js';
import { evidenceTexts } from './evidence-texts.js';
import { byteLength, truncateBytes, xmlBlock } from './xml.js';

const SOCIAL_MAX_READS = 5;

const SOCIAL_MAX_UNREADABLE = 5;

const SOCIAL_BUDGET_MS = 5e3;

const SOCIAL_MAX_BYTES = 524288;

const SOCIAL_TEXT_BYTES = 600;

// 0.3.21: a YouTube video's description, whole where it fits: Tucker's Final Mission's is 1,854 bytes, its charity
// sentences ending at its 1,296th and 1,456th (600 cut it in its first paragraph)
const YOUTUBE_TEXT_BYTES = 2048;

// 0.3.21: the watch page, for the description and date oEmbed lacks. 20 pages read from this PC (2026-10-29) were
// 0.90 to 1.81 MB, their ytInitialPlayerResponse ending by 0.92 MB: a page past the cap is cut after the part it needs
const YOUTUBE_PAGE_BYTES = 1572864;

const SOCIAL_TITLE_BYTES = 200;

const SOCIAL_MAX_ITEMS = 3;

const SOCIAL_ITEM_BYTES = 200;

const SOCIAL_BLOCK_BYTES = 8192;

const SOCIAL_URL_RE =
  /(?<![\w.-])(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:reddit\.com|redd\.it|4chan(?:nel)?\.org|youtube\.com|youtu\.be|t\.me|telegram\.(?:me|dog)|instagram\.com)\/[^\s"'<>()[\]{}|\\^`]*/gi;

const REDDIT_POST_PATH_RE =
  /^\/(?:(?:r|u|user)\/[A-Za-z0-9_-]{2,21}\/)?comments\/([a-z0-9]{4,10})(?:\/[^/]+(?:\/([a-z0-9]{4,10}))?)?\/?$/i;

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

const TELEGRAM_NAME_RE = /^[A-Za-z][A-Za-z0-9_]{3,31}$/;

const TELEGRAM_RESERVED = new Set([
  'addemoji',
  'addlist',
  'addstickers',
  'addtheme',
  'bg',
  'boost',
  'confirmphone',
  'contact',
  'giftcode',
  'invoice',
  'iv',
  'joinchat',
  'login',
  'proxy',
  'setlanguage',
  'share',
  'socks',
]);

const INSTAGRAM_RESERVED = new Set([
  'about',
  'accounts',
  'developer',
  'direct',
  'explore',
  'legal',
  'reels',
  'stories',
  'web',
]);

const unreadable = (platform, url, why) => ({
  kind: 'unreadable',
  platform,
  url,
  why,
});

function parseRedditPath(path) {
  const match = REDDIT_POST_PATH_RE.exec(path);
  if (match) {
    const clean = path.replace(/\/$/, '');
    return {
      kind: 'reddit',
      url: `https://www.reddit.com${clean}/`,
      path: clean,
      id: `${match[1].toLowerCase()}/${match[2]?.toLowerCase() ?? ''}`,
    };
  }
  if (/^\/r\/[A-Za-z0-9_]{2,21}\/s\/[A-Za-z0-9]{4,20}\/?$/.test(path)) {
    return {
      kind: 'reddit_share',
      url: `https://www.reddit.com${path.replace(/\/$/, '')}`,
    };
  }
  if (path === '/' || path === '') {
    return null;
  }
  const url = `https://www.reddit.com${path}`;
  return /^\/r\/[A-Za-z0-9_]{2,21}\/?$/.test(path)
    ? unreadable('reddit', url, 'a subreddit, not a post')
    : /^\/(?:u|user)\/[A-Za-z0-9_-]{2,20}\/?$/.test(path)
      ? unreadable('reddit', url, 'a profile, not a post')
      : unreadable('reddit', url, 'not a post');
}

function parseYouTube(host, path, params) {
  const parts = path.split('/').filter(Boolean);
  const id =
    host === 'youtu.be'
      ? parts[0]
      : path === '/watch'
        ? params.get('v')
        : parts.length === 2 && ['shorts', 'live', 'embed'].includes(parts[0])
          ? parts[1]
          : null;
  return id != null && YOUTUBE_ID_RE.test(id)
    ? {
        kind: 'youtube',
        url: `https://www.youtube.com/watch?v=${id}`,
        id,
      }
    : parts.length === 0
      ? null
      : unreadable(
          'youtube',
          `https://www.youtube.com${path}`,
          parts[0].startsWith('@') || ['channel', 'c', 'user'].includes(parts[0])
            ? 'a channel, not a video'
            : 'not a video',
        );
}

function parseTelegramPath(path) {
  let parts = path.split('/').filter(Boolean);
  if (parts[0] === 's') {
    parts = parts.slice(1);
  }
  if (parts.length === 0) {
    return null;
  }
  const url = `https://t.me/${parts.join('/')}`;
  if (parts[0].startsWith('+') || parts[0] === 'joinchat') {
    return unreadable('telegram', url, 'a private invite link');
  }
  if (parts[0] === 'c') {
    return unreadable('telegram', url, "a private channel's post");
  }
  const [channel, post] = parts;
  return !TELEGRAM_NAME_RE.test(channel) ||
    TELEGRAM_RESERVED.has(channel.toLowerCase()) ||
    parts.length > 2 ||
    (post !== undefined && !/^\d{1,9}$/.test(post))
    ? unreadable('telegram', url, 'not a channel or a post')
    : {
        kind: 'telegram',
        url,
        channel,
        post: post ?? null,
      };
}

function parseInstagramPath(path) {
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 0) {
    return null;
  }
  const match = /^\/(?:[A-Za-z0-9._]{1,30}\/)?(p|reels?|tv)\/([A-Za-z0-9_-]{5,40})\/?$/.exec(path);
  return match
    ? {
        kind: 'instagram',
        url: `https://www.instagram.com/${match[1] === 'reels' ? 'reel' : match[1]}/${match[2]}/`,
      }
    : parts.length === 1 && /^[A-Za-z0-9._]{1,30}$/.test(parts[0]) && !INSTAGRAM_RESERVED.has(parts[0].toLowerCase())
      ? {
          kind: 'instagram',
          url: `https://www.instagram.com/${parts[0]}/`,
        }
      : unreadable(
          'instagram',
          `https://www.instagram.com${path}`,
          parts[0] === 'stories' ? 'a story, which needs a login' : 'not a post or a profile',
        );
}

function parseSocialUrl(url) {
  let parsed;
  try {
    parsed = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const path = parsed.pathname;
  switch (host) {
    case 'reddit.com':
    case 'old.reddit.com':
    case 'new.reddit.com':
    case 'm.reddit.com':
    case 'np.reddit.com':
      return parseRedditPath(path);
    case 'redd.it': {
      const id = /^\/([a-z0-9]{4,10})\/?$/i.exec(path)?.[1];
      return id === undefined ? null : parseRedditPath(`/comments/${id.toLowerCase()}`);
    }
    case 'boards.4chan.org':
    case 'boards.4channel.org': {
      const match = /^\/([a-z0-9]{1,6})\/thread\/(\d{1,12})(?:\/[^/]*)?\/?$/.exec(path);
      return match
        ? {
            kind: '4chan',
            url: `https://boards.4chan.org/${match[1]}/thread/${match[2]}`,
            board: match[1],
            thread: match[2],
          }
        : path === '/' || path === ''
          ? null
          : unreadable('4chan', `https://boards.4chan.org${path}`, 'a board, not a thread');
    }
    case 'youtube.com':
    case 'm.youtube.com':
    case 'youtu.be':
      return parseYouTube(host, path, parsed.searchParams);
    case 't.me':
    case 'telegram.me':
    case 'telegram.dog':
      return parseTelegramPath(path);
    case 'instagram.com':
    case 'm.instagram.com':
      return parseInstagramPath(path);
  }
  return null;
}

const socialKey = (link) =>
  link.kind === 'reddit'
    ? `reddit ${link.id}`
    : link.kind === 'youtube'
      ? `youtube ${link.id}`
      : link.url.toLowerCase();

function findSocialLinks(texts) {
  const links = [];
  const seen = new Set();
  for (const text of texts) {
    for (const match of text.matchAll(SOCIAL_URL_RE)) {
      const link = parseSocialUrl(match[0].replace(/[.,!?;:]+$/, ''));
      if (!(link === null || seen.has(socialKey(link)))) {
        seen.add(socialKey(link));
        links.push(link);
      }
    }
  }
  return links;
}

const asRecord = (value) => (typeof value === 'object' && value && !Array.isArray(value) ? value : null);

const asString = (value) => (typeof value === 'string' ? value : null);

const secondsToMs = (value) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value * 1e3 : null);

const numberText = (value) => (typeof value === 'number' && Number.isFinite(value) ? String(value) : null);

function tryParseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const htmlToText = (html) => decodeEntities(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ''));

// Reddit's post feed (0.3.6). Measured from a test PC on 2026-10-18 with an Edge user agent and no cookies: a post's
// .json gives 403 ("Blocked") at www.reddit.com and api.reddit.com, and old.reddit.com's redirects to a login; the
// post's page is a script challenge; its Atom feed, https://www.reddit.com/<path>/.rss, answers 200. Its first entry
// (id t3_…) is the post: author, subreddit (the category's label), title, published time, and its content as HTML: the
// self-text in <div class="md">, a link post's [link], and a preview.redd.it picture. The later entries (t1_…) are
// comments, in Reddit's own order. The feed has no score or comment count. Reddit allows an anonymous caller about one
// such read a minute (x-ratelimit-remaining 0.0 after one, reset ~55 s), so a post costs exactly one request.
const xmlTag = (xml, tag) => {
  const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(xml);
  return match === null ? null : match[1];
};

const xmlText = (xml, tag) => {
  const inner = xmlTag(xml, tag);
  return inner === null ? null : decodeEntities(inner.replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1')).trim();
};

const xmlAttr = (tag, name) => {
  const match = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return match === null ? null : decodeEntities(match[1]);
};

const isoToMs = (text) => {
  const ms = text === null ? NaN : Date.parse(text);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
};

const redditUser = (entry) => {
  const name = xmlText(xmlTag(entry, 'author') ?? '', 'name');
  return name === null || name === '' ? null : name.replace(/^\/?u\//, 'u/').replace(/^(?!u\/)/, 'u/');
};

// the md div's text: paragraphs on lines of their own
const mdText = (html) => {
  const md = /<div class="md">([\s\S]*?)<\/div>/.exec(html);
  return md === null ? '' : htmlToText(md[1].replace(/<\/p>\s*<p>/g, '</p>\n<p>')).trim();
};

const anchorHref = (html, label) => {
  for (const match of html.matchAll(/<a\s[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)) {
    if (match[2].trim() === label) {
      return decodeEntities(match[1]);
    }
  }
  return null;
};

const isHttps = (url) => typeof url === 'string' && /^https:\/\/[^\s"<>]+$/.test(url);

export function parseRedditRss(body) {
  if (typeof body !== 'string' || !/<feed[\s>]/.test(body)) {
    return null;
  }
  const entries = body.split('<entry>').slice(1).map((chunk) => chunk.slice(0, chunk.indexOf('</entry>')));
  const post = entries.find((entry) => /^t3_/.test(xmlText(entry, 'id') ?? ''));
  const title = post === undefined ? null : xmlText(post, 'title');
  if (post === undefined || title === null) {
    return null;
  }
  const html = decodeEntities(xmlTag(post, 'content') ?? '');
  const category = /<category\s[^>]*>/.exec(post)?.[0] ?? '';
  const where = xmlAttr(category, 'label') ?? (xmlAttr(category, 'term') === null ? null : `r/${xmlAttr(category, 'term')}`);
  const comments = xmlAttr(/<link\s[^>]*>/.exec(post)?.[0] ?? '', 'href');
  const link = anchorHref(html, '[link]');
  // a self post's [link] is the post itself
  const linkUrl = link === null || link === comments || !isHttps(link) ? null : link;
  const thumbnail = xmlAttr(/<media:thumbnail\s[^>]*>/.exec(post)?.[0] ?? '', 'url') ?? xmlAttr(/<img\s[^>]*>/.exec(html)?.[0] ?? '', 'src');
  const image = linkUrl !== null && /^https:\/\/i\.redd\.it\//.test(linkUrl) ? linkUrl : isHttps(thumbnail) ? thumbnail : null;
  const replies = entries
    .filter((entry) => /^t1_/.test(xmlText(entry, 'id') ?? ''))
    .map((entry) => ({
      author: redditUser(entry),
      posted: isoToMs(xmlText(entry, 'published') ?? xmlText(entry, 'updated')),
      text: mdText(decodeEntities(xmlTag(entry, 'content') ?? '')),
    }))
    .filter((reply) => reply.text !== '' && !['[deleted]', '[removed]'].includes(reply.text))
    .slice(0, SOCIAL_MAX_ITEMS);
  return {
    // 0.3.19: the post's own id (t3_…), for Check name's confirm (name/reddit.js); the deep check's block never shows it
    id: xmlText(post, 'id'),
    author: redditUser(post),
    where: where === null || where.trim() === '' ? null : where.trim(),
    posted: isoToMs(xmlText(post, 'published') ?? xmlText(post, 'updated')),
    title,
    text: mdText(html) || (linkUrl === null ? '' : `(a link to ${linkUrl})`),
    extra: {
      image,
    },
    items: replies,
  };
}

function parse4chanJson(body, board) {
  const posts = asRecord(tryParseJson(body))?.posts;
  if (!Array.isArray(posts) || posts.length === 0) {
    return null;
  }
  const records = posts.map(asRecord).filter((post) => post !== null);
  const op = records[0];
  if (op === undefined || typeof op.no !== 'number') {
    return null;
  }
  const authorOf = (post) => {
    const name = asString(post.name);
    return name === null ? null : htmlToText(name) + (asString(post.trip) ?? '');
  };
  const replies = records
    .slice(1)
    .filter((post) => typeof post.com === 'string')
    .slice(0, SOCIAL_MAX_ITEMS)
    .map((post) => ({
      author: authorOf(post),
      posted: secondsToMs(post.time),
      text: htmlToText(String(post.com)),
    }));
  return {
    author: authorOf(op),
    where: `/${board}/`,
    posted: secondsToMs(op.time),
    title: asString(op.sub) === null ? null : htmlToText(String(op.sub)),
    text: htmlToText(asString(op.com) ?? ''),
    extra: {
      replies: numberText(op.replies) ?? String(records.length - 1),
      archived: op.archived === 1 ? 'yes' : null,
    },
    items: replies,
  };
}

function parseYouTubeOembed(body) {
  const data = asRecord(tryParseJson(body));
  const title = asString(data?.title);
  const author = asString(data?.author_name);
  if (data === null || data.type !== 'video' || title === null || author === null) {
    return null;
  }
  const channel = /youtube\.com\/(@[A-Za-z0-9._-]{1,40})\/?$/.exec(asString(data.author_url) ?? '')?.[1] ?? null;
  return {
    author: channel === null ? author : `${author} (${channel})`,
    where: null,
    posted: null,
    title,
    text: '',
    extra: {},
    items: [],
  };
}

// 0.3.21: where the JSON object that opens at `start` (its "{") ends, its strings and their escapes stepped over; -1
// when the text stops first (a page cut short)
function jsonObjectEnd(text, start) {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') {
        i++;
      } else if (ch === '"') {
        inString = false;
      }
    } else if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return i + 1;
      }
    }
  }
  return -1;
}

// 0.3.21: the description and publish date in a watch page's ytInitialPlayerResponse, its JSON read to its end and
// parsed whole; null when the page holds no whole player response with this video's description (cut short, or none)
function parseYouTubePlayer(html, id) {
  const match = /\bytInitialPlayerResponse\s*=\s*\{/.exec(html);
  const end = match === null ? -1 : jsonObjectEnd(html, match.index + match[0].length - 1);
  const data = end === -1 ? null : asRecord(tryParseJson(html.slice(match.index + match[0].length - 1, end)));
  const details = asRecord(data?.videoDetails);
  const text = asString(details?.shortDescription);
  if (details === null || details.videoId !== id || text === null) {
    return null;
  }
  const micro = asRecord(asRecord(data.microformat)?.playerMicroformatRenderer);
  const posted = Date.parse(asString(micro?.publishDate) ?? asString(micro?.uploadDate) ?? '');
  return {
    posted: Number.isFinite(posted) ? posted : null,
    text,
  };
}

function metaContent(html, name) {
  for (const tag of html.matchAll(/<meta\s[^>]*>/gi)) {
    if (!RegExp(`(?:property|name)=["']${name}["']`, 'i').test(tag[0])) {
      continue;
    }
    const content = /content=(?:"([^"]*)"|'([^']*)')/i.exec(tag[0]);
    if (content) {
      return decodeEntities(content[1] ?? content[2] ?? '');
    }
  }
  return null;
}

function parseTelegramPreview(html, channel, post) {
  const messages = html
    .split('<div class="tgme_widget_message_wrap')
    .slice(1)
    .map((chunk) => {
      const posted = Date.parse(/<time datetime="([^"]+)"/.exec(chunk)?.[1] ?? '');
      return {
        id: /data-post="([^"]+)"/.exec(chunk)?.[1]?.toLowerCase() ?? '',
        posted: Number.isFinite(posted) ? posted : null,
        text: htmlToText(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(chunk)?.[1] ?? ''),
      };
    });
  const title = metaContent(html, 'og:title');
  const where = `@${channel}`;
  if (post !== null) {
    const message = messages.find((message) => message.id === `${channel}/${post}`.toLowerCase());
    return message === undefined
      ? null
      : {
          author: title,
          where,
          posted: message.posted,
          title: null,
          text: message.text,
          extra: {},
          items: [],
        };
  }
  if (title === null && messages.length === 0) {
    return null;
  }
  const recent = messages
    .filter((message) => message.text.trim() !== '')
    .slice(-3)
    .reverse()
    .map((message) => ({
      author: null,
      posted: message.posted,
      text: message.text,
    }));
  return {
    author: title,
    where,
    posted: null,
    title: null,
    text: metaContent(html, 'og:description') ?? '',
    extra: {},
    items: recent,
  };
}

function parseInstagramPage(html) {
  const title = metaContent(html, 'og:title');
  const description = metaContent(html, 'og:description');
  return (title === null || /^\s*(?:Instagram|Login\b.*)\s*$/i.test(title)) &&
    (description === null || description.trim() === '')
    ? null
    : {
        author: null,
        where: null,
        posted: null,
        title,
        text: description ?? '',
        extra: {},
        items: [],
      };
}

// 0.3.6: Reddit's rate limit is its own status, not "blocked": it lets an anonymous reader about one feed read a minute
export const REDDIT_RATE_LIMIT = 'Reddit rate limit: press ↻ in a minute';

function readFailure(res, site, notFound) {
  return !res.ok && res.reason === 'challenge'
    ? `blocked by ${site}: a bot wall`
    : res.status === 404 || res.status === 410
      ? `${notFound} (http ${res.status})`
      : res.status === 429 && site === 'Reddit'
        ? REDDIT_RATE_LIMIT
        : res.status === 401 || res.status === 403 || res.status === 429
          ? `blocked by ${site} (http ${res.status})`
          : res.ok
            ? `not read: http ${res.status}`
            : `not read: ${res.reason}`;
}

const pathOf = (url) => {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
};

const isLoginUrl = (url) => /^\/(?:accounts\/|account\/)?login\b/.test(pathOf(url));

// 0.3.21: what the watch page adds to oEmbed's post (its description and date, or the page's summary), and the status
// that says what it could not add: the post is oEmbed's alone, as 0.3.20 had it, when the page was not read
function readYouTubePage(page, id) {
  const titleOnly = (why) => ({
    post: {},
    status: `read in part: title and channel only (the video page: ${why})`,
  });
  if (page === null) {
    return titleOnly('not read');
  }
  if (!page.ok) {
    return titleOnly(page.reason === 'challenge' ? 'a bot wall' : page.reason);
  }
  if (page.status !== 200) {
    return titleOnly(`http ${page.status}`);
  }
  let url = null;
  try {
    url = new URL(page.url);
  } catch {}
  if (url?.hostname !== 'www.youtube.com' || url.pathname !== '/watch' || url.searchParams.get('v') !== id) {
    return titleOnly(/^consent\./.test(url?.hostname ?? '') ? 'a consent page' : 'not the video page');
  }
  const player = parseYouTubePlayer(page.body, id);
  if (player !== null) {
    return {
      post: player,
      status: null,
    };
  }
  const summary = metaContent(page.body, 'description');
  return summary === null || summary.trim() === ''
    ? titleOnly('no description in it')
    : {
        post: {
          text: summary,
        },
        status:
          "read in part: the page's summary, cut short by YouTube (its own blurb when a video has none); no full description or date in the page",
      };
}

// 0.3.6: a Reddit post's feed, one request (its .json doors are shut to a reader without a login: see parseRedditRss).
// 0.3.19: its own function, so Check name's confirm (name/reddit.js) reads a post through the same door and parser;
// `get` is the caller's safe fetch with its time and byte caps. The post, or the status that says why there is none
export async function readRedditFeed(get, path) {
  const res = await get(`https://www.reddit.com${path}/.rss`);
  const ok = res.ok && res.status === 200;
  if (ok && !isLoginUrl(res.url)) {
    const parsed = parseRedditRss(res.body);
    return parsed !== null
      ? { post: parsed, status: null }
      : { post: null, status: /<feed[\s>]/.test(res.body) ? 'not read: the feed holds no post' : 'blocked by Reddit: it answered a page, not the post' };
  }
  return {
    post: null,
    status: ok ? 'blocked by Reddit: it asks for a login' : readFailure(res, 'Reddit', 'not found: deleted, removed or private'),
  };
}

async function readSocial(link, ctx) {
  const deadline = ctx.now() + SOCIAL_BUDGET_MS;
  const get = (url, maxBytes = SOCIAL_MAX_BYTES) =>
    ctx.fetch(url, {
      timeoutMs: Math.max(deadline - ctx.now(), 1),
      maxBytes,
    });
  const isOk = (res) => res.ok && res.status === 200;
  let key = socialKey(link);
  const result = (platform, url, post, status) => ({
    key,
    read: {
      platform,
      url,
      post,
      status,
    },
  });
  if (link.kind === 'reddit' || link.kind === 'reddit_share') {
    let reddit = link.kind === 'reddit' ? link : null;
    if (link.kind === 'reddit_share') {
      const res = await get(link.url, 1024);
      const target = parseSocialUrl(res.url);
      if (target?.kind !== 'reddit') {
        return result(
          'reddit',
          link.url,
          null,
          res.ok && res.status === 200
            ? 'unreadable: the share link leads to no post'
            : readFailure(res, 'Reddit', 'not found'),
        );
      }
      reddit = target;
      key = socialKey(target);
    }
    const target = reddit;
    const feed = await readRedditFeed(get, target.path);
    return result('reddit', target.url, feed.post, feed.status);
  }
  if (link.kind === '4chan') {
    const res = await get(`https://a.4cdn.org/${link.board}/thread/${link.thread}.json`);
    if (!isOk(res)) {
      return result('4chan', link.url, null, readFailure(res, '4chan', 'gone: deleted, or out of the archive'));
    }
    const parsed = parse4chanJson(res.body, link.board);
    return result('4chan', link.url, parsed, parsed === null ? 'not read: bad response' : null);
  }
  if (link.kind === 'youtube') {
    // 0.3.21: the watch page beside oEmbed, in the same budget; oEmbed still decides whether the video is there
    const [res, page] = await Promise.all([
      get(`https://www.youtube.com/oembed?url=${encodeURIComponent(link.url)}&format=json`, 65536),
      get(link.url, YOUTUBE_PAGE_BYTES).catch(() => null),
    ]);
    if (!isOk(res)) {
      return result(
        'youtube',
        link.url,
        null,
        readFailure(res, 'YouTube', 'not found: removed, private or no such video'),
      );
    }
    const parsed = parseYouTubeOembed(res.body);
    if (parsed === null) {
      return result('youtube', link.url, null, 'not read: bad response');
    }
    const fromPage = readYouTubePage(page, link.id);
    return result(
      'youtube',
      link.url,
      {
        ...parsed,
        ...fromPage.post,
      },
      fromPage.status,
    );
  }
  if (link.kind === 'telegram') {
    const res = await get(`https://t.me/s/${link.channel}${link.post === null ? '' : `/${link.post}`}`);
    if (!isOk(res)) {
      return result('telegram', link.url, null, readFailure(res, 'Telegram', 'not found'));
    }
    if (!pathOf(res.url).startsWith('/s/')) {
      return result(
        'telegram',
        link.url,
        null,
        'unreadable: no public preview (a group, a bot, a person or no such channel)',
      );
    }
    const parsed = parseTelegramPreview(res.body, link.channel, link.post);
    return result(
      'telegram',
      link.url,
      parsed,
      parsed === null
        ? link.post === null
          ? 'not read: an empty preview'
          : "not found in the channel's public preview"
        : null,
    );
  }
  const res = await get(link.url);
  if (isOk(res) && !isLoginUrl(res.url)) {
    const parsed = parseInstagramPage(res.body);
    if (parsed !== null) {
      return result('instagram', link.url, parsed, null);
    }
  }
  return result(
    'instagram',
    link.url,
    null,
    isOk(res) || isLoginUrl(res.url) ? 'not readable without login' : readFailure(res, 'Instagram', 'not found'),
  );
}

const readableLinks = (links) => links.filter((link) => link.kind !== 'unreadable').slice(0, SOCIAL_MAX_READS);

async function readSocials(links, read) {
  const readable = readableLinks(links);
  const platformOf = (link) => (link.kind === 'reddit_share' ? 'reddit' : link.kind);
  const results = await Promise.all(
    readable.map((link) =>
      read(link).catch(() => ({
        key: socialKey(link),
        read: {
          platform: platformOf(link),
          url: link.url,
          post: null,
          status: 'not read',
        },
      })),
    ),
  );
  const seen = new Set();
  const unique = results
    .filter(({ key, read }) => read.post === null || (!seen.has(key) && (seen.add(key), true)))
    .map((result) => result.read);
  const others = links
    .filter((link) => link.kind === 'unreadable')
    .slice(0, SOCIAL_MAX_UNREADABLE)
    .map((link) => ({
      platform: link.platform,
      url: link.url,
      post: null,
      status: `unreadable: ${link.why}`,
    }));
  return [...unique, ...others];
}

const socialTime = (ms) => `${new Date(ms).toISOString().slice(0, 16)}Z`;

const socialText = (text, maxBytes) =>
  escapeMarkup(
    truncateBytes(
      cleanControlChars(text)
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim(),
      maxBytes,
    ),
  );

function socialPostBlock(read) {
  const post = read.post;
  if (post === null) {
    return xmlBlock(
      'post',
      {
        platform: read.platform,
        url: read.url,
        status: read.status,
      },
      '',
    );
  }
  const itemTag = read.platform === 'telegram' ? 'message' : 'reply';
  const items = post.items.map((item) =>
    xmlBlock(
      itemTag,
      {
        author: item.author,
        posted: item.posted === null ? null : socialTime(item.posted),
      },
      socialText(item.text, SOCIAL_ITEM_BYTES) || '(no text)',
    ),
  );
  return xmlBlock(
    'post',
    {
      platform: read.platform,
      url: read.url,
      author: post.author,
      where: post.where,
      posted: post.posted === null ? null : socialTime(post.posted),
      title: post.title === null ? null : truncateBytes(cleanControlChars(post.title).trim(), SOCIAL_TITLE_BYTES),
      // 0.3.21: a post read in part says so (a YouTube video whose page was not read whole); null for every other read
      status: read.status,
      ...post.extra,
    },
    [
      socialText(post.text, read.platform === 'youtube' ? YOUTUBE_TEXT_BYTES : SOCIAL_TEXT_BYTES) || '(no text)',
      ...items,
    ].join('\n'),
  );
}

function socialBlock(reads) {
  if (reads.length === 0) {
    return xmlBlock(
      'social_posts',
      {},
      "(none: the coin's evidence links no Reddit, 4chan, YouTube, Telegram or Instagram page)",
    );
  }
  let used = 0;
  return xmlBlock(
    'social_posts',
    {},
    reads
      .map((read) => {
        let block = socialPostBlock(read);
        if (used + byteLength(block) > SOCIAL_BLOCK_BYTES) {
          block = xmlBlock(
            'post',
            {
              platform: read.platform,
              url: read.url,
              status: 'not shown: the block is full',
            },
            '',
          );
        }
        used += byteLength(block);
        return block;
      })
      .join('\n'),
  );
}

const PLATFORM_NAMES = {
  reddit: 'Reddit',
  '4chan': '4chan',
  youtube: 'YouTube',
  telegram: 'Telegram',
  instagram: 'Instagram',
};

export function socialPlaces(block) {
  return [...block.matchAll(/<post platform="([a-z0-9]+)"[\s\S]*?\n<\/post>/g)].map((match) => ({
    place: PLATFORM_NAMES[match[1]] ?? match[1],
    text: match[0],
  }));
}

// 0.3.14 (the speed round, item 2): a scan's social reads, each link read once. `start` reads the links in the evidence
// known so far as soon as it is known (run-scan.js), and socialEvidence at the bundle, given `read`, reads only the links
// not read yet (the ones only the X timeline's posts carry): its block is made from the whole evidence, as before
export function socialReads(ctx) {
  const reads = new Map();
  const read = (link) => {
    const key = socialKey(link);
    if (!reads.has(key)) {
      reads.set(key, readSocial(link, ctx));
    }
    return reads.get(key);
  };
  return {
    read,
    start: (input) => {
      try {
        for (const link of readableLinks(findSocialLinks(evidenceTexts(input)))) {
          read(link).catch(() => {});
        }
      } catch {}
    },
  };
}

export async function socialEvidence(input, ctx, read = (link) => readSocial(link, ctx)) {
  try {
    return socialBlock(await readSocials(findSocialLinks(evidenceTexts(input)), read));
  } catch {
    return xmlBlock('social_posts', {}, '(not read: the read stopped on an error)');
  }
}
