import { hasData } from '../facts/fact.js';
import { cleanControlChars, escapeMarkup } from '../text/clean.js';
import { byteLength, isoTime, truncateBytes, xmlBlock } from './xml.js';

const LINKED_POST_BYTES = 5e3;

const QUOTED_POST_BYTES = 1200;

const LINK_BYTES = 200;

const MAX_LINKS = 6;

const clipAtWord = (text, max) => truncateBytes(text, max, true);

const postText = (text, max) => escapeMarkup(clipAtWord(cleanControlChars(text).trim(), max));

const lineText = (text, max) => clipAtWord(cleanControlChars(text).replace(/\s+/g, ' ').trim(), max);

const dayOf = (ms) => (ms === null || !Number.isFinite(ms) ? null : new Date(ms).toISOString().slice(0, 10));

// handle null: a post linked as x.com/i/status/<id> and not read, so its account is not known
const fxtwitterStatusUrl = (handle, id) => `https://api.fxtwitter.com/${handle ?? 'i'}/status/${id}`;

const LAUNCHPAD_TEXT = {
  pump: 'pump.fun',
  launchlab: 'Raydium LaunchLab',
  other: 'neither pump.fun nor Raydium LaunchLab',
  unknown: 'not known (the read failed)',
};

function marketLines(coin) {
  const lines = [`launchpad ${LAUNCHPAD_TEXT[coin.launchpad]}`];
  const platform = coin.platform;
  if (platform) {
    lines.push(
      `launch platform ${lineText(platform.name, 60)}${platform.url ? ` (${lineText(platform.url, 120)})` : ''}`,
    );
  }
  const quote = coin.quote;
  if (quote) {
    lines.push(
      `quote token ${lineText(quote.symbol, 20) || '?'}${quote.name ? ` (${lineText(quote.name, 60)})` : ''}, mint ${quote.mint}: the token this coin is priced and traded against`,
    );
  }
  return lines.map((line) => escapeMarkup(line));
}

// 0.3.29: with no link and the links not all read (linksStatus not 'complete'), the one line that says so, so the deep
// check does not take "no links" for "no site or post"; with no link and all read, no line (as before)
const LINKS_NOT_READ =
  "not read: the coin's own link file did not answer, so the coin may link a site or post that is not shown here. Do not say the coin has no site or post; say its links could not be read.";

function linkLines(coin) {
  if (coin.links.length === 0) {
    return coin.linksStatus === 'complete' ? [] : [escapeMarkup(LINKS_NOT_READ)];
  }
  return coin.links
    .slice(0, MAX_LINKS)
    .map((link) =>
      escapeMarkup(
        `${link.type} ${clipAtWord(cleanControlChars(link.url).replace(/\s+/g, ''), LINK_BYTES)} (listed in ${link.from})`,
      ),
    );
}

function mediaNote(media) {
  return media === undefined || media.items === 0
    ? null
    : `${media.items} ${media.items === 1 ? 'photo or video' : 'photos or videos'}; Pyrite does not read their words`;
}

function linkedPostBlock(post, author, own) {
  const handle = post.repostOf?.author ?? post.author;
  const attrs = {
    handle,
    id: post.id,
    date: dayOf(post.createdAt),
    reposted_by: post.repostOf === null ? null : post.author,
    author_name: lineText(author.name, 60),
    author_joined: dayOf(author.joinedAt),
    // 0.3.12: when the author's current profile picture was uploaded (x/parse.js pictureTime)
    author_picture_set: isoTime(author.pictureAt),
    author_followers: String(author.followers),
    author_x_check: author.verified,
    coin_account: own ? "yes: the coin's own account" : "no: another account's post that the coin links",
    reply_to: post.replyTo,
    x_article: post.article ? lineText(post.article.title, 200) || 'untitled' : null,
    media: mediaNote(post.media),
    read_again_at: fxtwitterStatusUrl(handle, post.id),
  };
  const parts = [postText(post.text, LINKED_POST_BYTES) || '(no words of its own)'];
  const urls = post.urls
    .filter((url) => !post.text.includes(url))
    .slice(0, MAX_LINKS)
    .map((url) => escapeMarkup(clipAtWord(cleanControlChars(url).replace(/\s+/g, ''), LINK_BYTES)));
  if (urls.length > 0) {
    parts.push(`links in the post:\n${urls.join('\n')}`);
  }
  const quoted = post.quoted;
  if (quoted !== null) {
    parts.push(
      xmlBlock(
        'quoted_post',
        {
          handle: quoted.author,
          id: quoted.id,
          media: mediaNote(quoted.media),
          read_again_at: fxtwitterStatusUrl(quoted.author, quoted.id),
        },
        postText(quoted.text, QUOTED_POST_BYTES) || '(no words of its own)',
      ),
    );
  }
  return xmlBlock('linked_post', attrs, parts.join('\n'));
}

export function storyEvidence(input) {
  const { coin } = input;
  const attrs = {
    coin: `solana:${coin.mint}`,
  };
  const market = xmlBlock('coin_market', {}, marketLines(coin).join('\n'));
  const origin = input.origin;
  let linked = null;
  if (origin !== null && hasData(origin)) {
    const own = input.xHandle !== null && origin.data.author.handle.toLowerCase() === input.xHandle.toLowerCase();
    linked = linkedPostBlock(origin.data.post, origin.data.author, own);
  } else if (input.linked !== null) {
    const status = origin === null ? 'not read' : `not read: ${origin.source.reason}`;
    linked = xmlBlock(
      'linked_post',
      {
        handle: input.linked.handle,
        id: input.linked.id,
        status,
        read_again_at: fxtwitterStatusUrl(input.linked.handle, input.linked.id),
      },
      '',
    );
  }
  const links = linkLines(coin);
  const linksBlock = links.length === 0 ? null : xmlBlock('coin_links', {}, links.join('\n'));
  const blocks = [market, linked, linksBlock].filter((block) => block !== null);
  const chosen = new Set([market]);
  const build = (set) => xmlBlock('story_evidence', attrs, blocks.filter((block) => set.has(block)).join('\n'));
  for (const block of blocks) {
    if (!chosen.has(block) && byteLength(build(new Set([...chosen, block]))) <= 10240) {
      chosen.add(block);
    }
  }
  return build(chosen);
}
