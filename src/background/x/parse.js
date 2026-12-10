import { isRecord } from '../../shared/guards.js';
import { parseJson, stringOrNull } from '../util/json.js';

export const HANDLE_PATTERN = /^[A-Za-z0-9_]{1,15}$/;

export const STATUS_ID_RE = /^[0-9]{1,20}$/;

const finiteOrNull = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

const arrayOrEmpty = (value) => (Array.isArray(value) ? value : []);

const TWITTER_DATE_RE = /^[A-Z][a-z]{2} ([A-Z][a-z]{2}) (\d{2}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2}) (\d{4})$/;

const MONTH_ABBREVIATIONS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseTwitterDate(text) {
  const match = typeof text === 'string' ? TWITTER_DATE_RE.exec(text) : null;
  if (!match) {
    return null;
  }
  const month = MONTH_ABBREVIATIONS.indexOf(match[1]);
  if (month < 0) {
    return null;
  }
  const offset = (match[6] === '-' ? -1 : 1) * (Number(match[7]) * 60 + Number(match[8])) * 6e4;
  return (
    Date.UTC(Number(match[9]), month, Number(match[2]), Number(match[3]), Number(match[4]), Number(match[5])) - offset
  );
}

function verificationKind(verification) {
  return !isRecord(verification) || verification.verified !== true
    ? 'none'
    : verification.type === 'organization'
      ? 'business'
      : verification.type === 'government'
        ? 'government'
        : 'blue';
}

function facetUrls(raw) {
  const urls = [];
  for (const facet of arrayOrEmpty(isRecord(raw) ? raw.facets : undefined)) {
    if (!isRecord(facet) || facet.type !== 'url') {
      continue;
    }
    const url = stringOrNull(facet.replacement) ?? stringOrNull(facet.original);
    if (url && !urls.includes(url)) {
      urls.push(url);
    }
  }
  return urls;
}

// 0.3.12: when the account's current profile picture was uploaded. fxtwitter's avatar_url is X's picture address,
// pbs.twimg.com/profile_images/<id>/<name>, and the id is an X snowflake: its top 42 bits are milliseconds since X's
// epoch (2010-11-04T01:42:54.657Z). On an Alpenglow coin (Oct 21) the deep check left "Solana changed its X profile
// picture because of Alpenglow" unclear while @solana's picture had gone up at 03:13:56 UTC, 49 s before its "Alpenglow
// mode" post. Null for the default picture (abs.twimg.com/…/default_profile_images/…), any other address, and an id
// that is no snowflake: one from before X's ids carried a time (within a day of its epoch), or past 63 bits.
const PROFILE_IMAGE_RE = /^https?:\/\/pbs\.twimg\.com\/profile_images\/([0-9]{1,20})\//;
const X_EPOCH_MS = 1288834974657n;
const ONE_DAY_MS = 86400000n;

export function pictureTime(url) {
  const id = typeof url === 'string' ? PROFILE_IMAGE_RE.exec(url)?.[1] : undefined;
  if (id === undefined || BigInt(id) >= 2n ** 63n) {
    return null;
  }
  const sinceEpoch = BigInt(id) >> 22n;
  return sinceEpoch <= ONE_DAY_MS ? null : Number(sinceEpoch + X_EPOCH_MS);
}

export function parseXUser(user) {
  if (!isRecord(user)) {
    return null;
  }
  const id = stringOrNull(user.id);
  const handle = stringOrNull(user.screen_name);
  const joined = parseTwitterDate(user.joined);
  const followers = finiteOrNull(user.followers);
  const following = finiteOrNull(user.following);
  const statuses = finiteOrNull(user.statuses);
  if (
    !id ||
    !STATUS_ID_RE.test(id) ||
    !handle ||
    !HANDLE_PATTERN.test(handle) ||
    joined === null ||
    followers === null ||
    following === null ||
    statuses === null
  ) {
    return null;
  }
  const about = isRecord(user.about_account) ? user.about_account : null;
  const changes = about && isRecord(about.username_changes) ? about.username_changes : null;
  const count = changes ? finiteOrNull(changes.count) : null;
  const lastText = changes ? stringOrNull(changes.last_changed_at) : null;
  const lastAt = lastText === null ? NaN : Date.parse(lastText);
  return {
    exists: true,
    id,
    handle,
    name: stringOrNull(user.name) ?? '',
    joinedAt: joined,
    bio: stringOrNull(user.description) ?? '',
    bioUrls: facetUrls(user.raw_description),
    website: (isRecord(user.website) && stringOrNull(user.website.url)) || null,
    followers,
    following,
    posts: statuses,
    verified: verificationKind(user.verification),
    renames:
      count === null
        ? null
        : {
            count,
            lastAt: Number.isNaN(lastAt) ? null : lastAt,
          },
    basedIn: about ? stringOrNull(about.based_in) : null,
    pictureAt: pictureTime(user.avatar_url),
  };
}

function parseReposter(user) {
  if (!isRecord(user)) {
    return null;
  }
  const id = stringOrNull(user.id);
  const handle = stringOrNull(user.screen_name);
  return id && STATUS_ID_RE.test(id) && handle && HANDLE_PATTERN.test(handle)
    ? {
        id,
        handle,
      }
    : null;
}

export function parseFxStatus(status) {
  if (!isRecord(status) || status.type !== 'status' || !isRecord(status.author)) {
    return null;
  }
  const id = stringOrNull(status.id);
  const handle = stringOrNull(status.author.screen_name);
  const authorId = stringOrNull(status.author.id);
  const text = stringOrNull(status.text);
  const timestamp = finiteOrNull(status.created_timestamp);
  const createdAt = timestamp === null ? parseTwitterDate(status.created_at) : timestamp * 1e3;
  if (
    !id ||
    !STATUS_ID_RE.test(id) ||
    !handle ||
    !HANDLE_PATTERN.test(handle) ||
    !authorId ||
    text === null ||
    createdAt === null
  ) {
    return null;
  }
  const reposter = isRecord(status.reposted_by) ? parseReposter(status.reposted_by) : null;
  if (isRecord(status.reposted_by) && !reposter) {
    return null;
  }
  const media = parseMedia(status.media);
  const article = parseArticle(status.article);
  return {
    id,
    author: reposter ? reposter.handle : handle,
    authorId: reposter ? reposter.id : authorId,
    text: postWithArticle(text, article),
    createdAt,
    replyTo: isRecord(status.replying_to) ? stringOrNull(status.replying_to.screen_name) : null,
    repostOf: reposter
      ? {
          author: handle,
          id,
        }
      : null,
    quoted: parseQuoted(status.quote),
    urls: facetUrls(status.raw_text),
    ...(media === null
      ? {}
      : {
          media,
        }),
    ...(article === null
      ? {}
      : {
          article: {
            title: article.title,
          },
        }),
  };
}

const MAX_POST_CHARS = 25e3;

function parseArticle(article) {
  if (!isRecord(article)) {
    return null;
  }
  const title = (stringOrNull(article.title) ?? '').trim();
  const body = (isRecord(article.content) ? arrayOrEmpty(article.content.blocks) : [])
    .map((block) => (isRecord(block) && block.type !== 'atomic' ? (stringOrNull(block.text) ?? '').trim() : ''))
    .filter((text) => text !== '')
    .join('\n');
  return title === '' && body === ''
    ? null
    : {
        title,
        body,
      };
}

function postWithArticle(text, article) {
  if (article === null) {
    return text;
  }
  const joined = [text.trim(), article.title, article.body].filter((part) => part !== '').join('\n\n');
  const chars = [...joined];
  return chars.length <= MAX_POST_CHARS ? joined : chars.slice(0, MAX_POST_CHARS).join('');
}

function parseMedia(media) {
  const items = isRecord(media) ? arrayOrEmpty(media.all).filter(isRecord) : [];
  return items.length === 0
    ? null
    : {
        items: items.length,
        alt: items.some((item) => typeof item.altText === 'string' && item.altText.trim() !== ''),
      };
}

function parseQuoted(quote) {
  if (!isRecord(quote) || quote.type !== 'status' || !isRecord(quote.author)) {
    return null;
  }
  const handle = stringOrNull(quote.author.screen_name);
  const id = stringOrNull(quote.id);
  const text = stringOrNull(quote.text);
  if (!handle || !HANDLE_PATTERN.test(handle) || !id || !STATUS_ID_RE.test(id) || text === null) {
    return null;
  }
  const media = parseMedia(quote.media);
  return {
    author: handle,
    id,
    text: postWithArticle(text, parseArticle(quote.article)),
    ...(media === null
      ? {}
      : {
          media,
        }),
  };
}

export const isOkCode = (json) => typeof json.code !== 'number' || json.code === 200;

export function parseStatusesPage(json) {
  return !isRecord(json) || !isOkCode(json) || !Array.isArray(json.results)
    ? null
    : {
        results: json.results,
        bottom: (isRecord(json.cursor) && stringOrNull(json.cursor.bottom)) || null,
      };
}

const NEXT_DATA_RE = /<script[^>]*\bid="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/;

export function parseSyndication(html) {
  const match = NEXT_DATA_RE.exec(html);
  const data = match ? parseJson(match[1]) : undefined;
  const pageProps =
    isRecord(data) && isRecord(data.props) && isRecord(data.props.pageProps) ? data.props.pageProps : null;
  const hasResults =
    pageProps && isRecord(pageProps.contextProvider) ? pageProps.contextProvider.hasResults : undefined;
  return !pageProps || typeof hasResults !== 'boolean'
    ? null
    : {
        hasResults,
        entries: isRecord(pageProps.timeline) ? arrayOrEmpty(pageProps.timeline.entries) : [],
      };
}

export function parseSyndicationTweet(tweet) {
  if (!isRecord(tweet) || !isRecord(tweet.user)) {
    return null;
  }
  const id = stringOrNull(tweet.id_str);
  const handle = stringOrNull(tweet.user.screen_name);
  const authorId = stringOrNull(tweet.user.id_str);
  const createdAt = parseTwitterDate(tweet.created_at);
  if (!id || !STATUS_ID_RE.test(id) || !handle || !HANDLE_PATTERN.test(handle) || !authorId || createdAt === null) {
    return null;
  }
  const retweeted = isRecord(tweet.retweeted_status) ? tweet.retweeted_status : null;
  const repostOf = retweeted ? tweetRef(retweeted) : null;
  if (retweeted && !repostOf) {
    return null;
  }
  const source = retweeted ?? tweet;
  const quotedRaw = isRecord(source.quoted_status) ? source.quoted_status : null;
  const quoted = quotedRaw ? tweetRef(quotedRaw) : null;
  return {
    id,
    author: handle,
    authorId,
    text: tweetText(source),
    createdAt,
    replyTo: stringOrNull(tweet.in_reply_to_screen_name),
    repostOf,
    quoted:
      quotedRaw && quoted
        ? {
            ...quoted,
            text: tweetText(quotedRaw),
          }
        : null,
    urls: arrayOrEmpty(isRecord(source.entities) ? source.entities.urls : undefined)
      .map((url) => (isRecord(url) ? stringOrNull(url.expanded_url) : null))
      .filter((url) => url !== null),
  };
}

function tweetRef(tweet) {
  const handle = isRecord(tweet.user) ? stringOrNull(tweet.user.screen_name) : null;
  const id = stringOrNull(tweet.id_str);
  return handle && HANDLE_PATTERN.test(handle) && id && STATUS_ID_RE.test(id)
    ? {
        author: handle,
        id,
      }
    : null;
}

function tweetText(tweet) {
  let text = stringOrNull(tweet.full_text) ?? stringOrNull(tweet.text) ?? '';
  const entities = isRecord(tweet.entities) ? tweet.entities : {};
  for (const url of arrayOrEmpty(entities.urls)) {
    const short = isRecord(url) ? stringOrNull(url.url) : null;
    const expanded = isRecord(url) ? stringOrNull(url.expanded_url) : null;
    if (short && expanded) {
      text = text.split(short).join(expanded);
    }
  }
  for (const media of arrayOrEmpty(entities.media)) {
    const short = isRecord(media) ? stringOrNull(media.url) : null;
    if (short) {
      text = text.split(short).join('');
    }
  }
  return decodeXEntities(text).trim();
}

const X_ENTITY_RE = /&(?:(amp|lt|gt|quot|apos)|#([0-9]{1,7})|#[xX]([0-9a-fA-F]{1,6}));/g;

const X_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function decodeXEntities(text) {
  return text.replace(X_ENTITY_RE, (match, name, decimal, hex) => {
    if (name !== undefined) {
      return X_ENTITIES[name] ?? match;
    }
    const code = decimal === undefined ? parseInt(hex ?? '', 16) : parseInt(decimal, 10);
    return code > 0 && code <= 1114111 && (code < 55296 || code > 57343) ? String.fromCodePoint(code) : match;
  });
}
