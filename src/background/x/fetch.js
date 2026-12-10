import { isRecord } from '../../shared/guards.js';
import { makeFact, unavailableFact } from '../facts/fact.js';
import { parseJson } from '../util/json.js';
import {
  HANDLE_PATTERN,
  STATUS_ID_RE,
  isOkCode,
  parseFxStatus,
  parseStatusesPage,
  parseSyndication,
  parseSyndicationTweet,
  parseXUser,
} from './parse.js';
import { FX_RACE, STATUS_RETRY } from './race-switch.js';

const SECOND_MS = 1e3;

// 0.3.14 (item 1): a timeline page with fewer posts than this is the timeline's last. Not fxtwitter's 20: its pages
// fall short of 20 before the end too (pages of 17 and 19 posts had 20 more after them in the recordings: ExampleUser3,
// swaynfa, MooDengSOL), while every page an empty one followed held 0-4 posts (the 0.3.12 study, 9 of 9) or 11 (the
// recordings, enw1nged)
const LAST_PAGE_UNDER = 12;

const FXTWITTER_API = 'https://api.fxtwitter.com/2';

const SYNDICATION_PROFILE_URL = 'https://syndication.twitter.com/srv/timeline-profile/screen-name';

// 0.3.14 (item 3): the profile read capped at 3 s (5 s before): no profile answered 200 after 2.87 s in 66 reads (the
// 0.3.10 and 0.3.12 speed studies), and the findings wait for it
// 0.3.31: `status` is one try of the coin's linked post (a race of two requests); `statusTotal` holds the try, the
// pause and the one retry (checkStatus)
const X_BUDGET_MS = {
  profile: 3 * SECOND_MS,
  timeline: 10 * SECOND_MS,
  status: 4 * SECOND_MS,
  statusTotal: 8 * SECOND_MS,
  pinned: 4 * SECOND_MS,
};

// 0.3.31: the pause before the status read's retry, and the least time the retry needs to be worth making
const STATUS_RETRY_PAUSE_MS = 1 * SECOND_MS;
const STATUS_RETRY_MIN_MS = 1500;

const httpReason = (status) => `http ${status}`;

const failureOf = (res) => ({
  reason: res.reason,
});

const unavailableFrom = (fact, res, now) => unavailableFact(fact, res.reason, now);

function fetchBefore(ctx, url, deadline) {
  const left = deadline - ctx.now();
  return left <= 0
    ? Promise.resolve({
        ok: false,
        reason: 'timeout',
        status: null,
        url,
      })
    : ctx.fetch(url, {
        timeoutMs: left,
      });
}

// 0.3.14 (the speed round, item 4): fxtwitter answers an account that exists with a false 404 on about a third of its
// reads (the 0.3.12 study: 30% of timeline pages, 37% of profiles), each request a draw of its own. With FX_RACE on, two
// identical requests go at once: the first to answer 200 is the read's and the other is stopped. When neither answers
// 200, the first request's answer is the read's, as with one request. `noStore` keeps the two out of the browser's
// HTTP cache, which would otherwise hold the second identical request until the first one's answer is in.
function fxBefore(ctx, url, deadline, race = FX_RACE) {
  if (!race || deadline - ctx.now() <= 0) {
    return fetchBefore(ctx, url, deadline);
  }
  const stops = [new AbortController(), new AbortController()];
  const reads = stops.map((stop) =>
    ctx.fetch(url, {
      timeoutMs: deadline - ctx.now(),
      signal: stop.signal,
      noStore: true,
    }),
  );
  return new Promise((resolve) => {
    let failed = 0;
    const fail = () => {
      failed++;
      if (failed === reads.length) {
        resolve(reads[0]);
      }
    };
    reads.forEach((read, i) =>
      read.then((res) => {
        if (res.ok && res.status === 200) {
          stops[1 - i].abort();
          resolve(res);
        } else {
          fail();
        }
      }, fail),
    );
  });
}

function parseItems(list, parse) {
  const items = [];
  let malformed = false;
  for (const raw of list) {
    const item = parse(raw);
    if (item === null) {
      if (!(isRecord(raw) && raw.type === 'tombstone')) {
        malformed = true;
      }
    } else {
      items.push(item);
    }
  }
  return {
    items,
    malformed,
  };
}

function pagedFact(fact, data, count, failure, now, receipts) {
  return failure
    ? count === 0
      ? unavailableFact(fact, failure.reason, now)
      : makeFact(fact, data, now, {
          partial: failure.reason,
          receipts,
        })
    : makeFact(fact, data, now, {
        receipts,
      });
}

export async function checkProfile(handle, ctx) {
  const deadline = ctx.now() + X_BUDGET_MS.profile;
  if (!HANDLE_PATTERN.test(handle)) {
    return unavailableFact('x_profile', 'bad response', ctx.now());
  }
  const res = await fxBefore(ctx, `${FXTWITTER_API}/profile/${handle}?about_account=true`, deadline);
  if (!res.ok) {
    return unavailableFrom('x_profile', res, ctx.now());
  }
  const json = parseJson(res.body);
  // 0.3.14 (item 3): fxtwitter's "no such account" is left unconfirmed, with no syndication.twitter.com read to confirm
  // it (that read answered 429 in 27 of 27 in the 0.3.12 study, and the profile waited for it)
  if (res.status === 404 && isRecord(json) && json.code === 404) {
    return unavailableFact('x_profile', 'unconfirmed', ctx.now());
  }
  if (res.status !== 200) {
    return unavailableFact('x_profile', httpReason(res.status), ctx.now());
  }
  const user = isRecord(json) && isOkCode(json) ? parseXUser(json.user) : null;
  return user
    ? makeFact('x_profile', user, ctx.now(), {
        receipts: [
          {
            template: 'x_profile',
            handle: user.handle,
          },
        ],
      })
    : unavailableFact('x_profile', 'bad response', ctx.now());
}

export async function checkTimeline(handle, opts, ctx) {
  const deadline = ctx.now() + X_BUDGET_MS.timeline;
  if (!HANDLE_PATTERN.test(handle)) {
    return unavailableFact('x_timeline', 'bad response', ctx.now());
  }
  const { since, maxPages } = opts;
  const isOwn = (post) => !post.repostOf && post.author.toLowerCase() === handle.toLowerCase();
  const posts = [];
  const seen = new Set();
  let cursor = null;
  let pages = 0;
  let reached = false;
  let failure = null;
  while (!reached && !failure) {
    if (pages >= maxPages) {
      failure = {
        reason: 'capped',
      };
      break;
    }
    const res = await fxBefore(
      ctx,
      `${FXTWITTER_API}/profile/${handle}/statuses${cursor === null ? '' : `?cursor=${encodeURIComponent(cursor)}`}`,
      deadline,
    );
    if (!res.ok) {
      failure = failureOf(res);
      break;
    }
    const page = res.status === 200 ? parseStatusesPage(parseJson(res.body)) : null;
    if (!page) {
      failure = {
        reason: res.status === 200 ? 'bad response' : httpReason(res.status),
      };
      break;
    }
    const { items, malformed } = parseItems(page.results, parseFxStatus);
    if (items.length === 0 && malformed) {
      failure = {
        reason: 'bad response',
      };
      break;
    }
    pages++;
    for (const post of items) {
      const key = post.repostOf ? `${post.id}:repost` : post.id;
      if (!seen.has(key)) {
        seen.add(key);
        posts.push(post);
      }
    }
    if (malformed) {
      failure = {
        reason: 'bad response',
      };
      break;
    }
    const lastOwn = items.findLast(isOwn);
    if (since !== null && lastOwn !== undefined && lastOwn.createdAt < since) {
      reached = true;
      break;
    }
    if (page.results.length === 0 && cursor !== null && page.bottom === cursor) {
      reached = true;
      break;
    }
    if (page.bottom === null || page.bottom === cursor) {
      failure = {
        reason: 'bad response',
      };
      break;
    }
    // 0.3.14 (item 1): a short page (under LAST_PAGE_UNDER posts) is the timeline's end, so the next one is not asked
    // for. Only where the next page would be asked: a page that is the last one read anyway ends the read as before
    if (page.results.length < LAST_PAGE_UNDER && pages < maxPages) {
      reached = true;
      break;
    }
    cursor = page.bottom;
  }
  return pagedFact(
    'x_timeline',
    {
      handle,
      posts,
      since,
      reachedSince: reached,
      pages,
    },
    pages,
    failure,
    ctx.now(),
    [
      {
        template: 'x_profile',
        handle,
      },
    ],
  );
}

// 0.3.31: the coin's linked post, the story's own words, is the one X read a story check cannot do without, and its
// read was a single request: fxtwitter's false 404 (a draw of its own on each request, 0.3.14) left the post unread
// on a coin that links it, and the story check then ran on the coin's links alone. Now each try is a race of two
// requests, as the profile and the timeline pages have been since 0.3.14, and a try that fails the way fxtwitter's
// passing failures do is made once more after a pause, inside X_BUDGET_MS.statusTotal. A rate limit, a challenge
// page, a refused host and a post that is really gone (fxtwitter's tombstone) are answers, not draws: not retried.
export async function checkStatus(id, ctx) {
  if (!STATUS_ID_RE.test(id)) {
    return unavailableFact('x_status', 'bad response', ctx.now());
  }
  const end = ctx.now() + X_BUDGET_MS.statusTotal;
  let read = await readStatus(id, ctx, Math.min(ctx.now() + X_BUDGET_MS.status, end));
  if (STATUS_RETRY && read.retry && end - ctx.now() - STATUS_RETRY_PAUSE_MS >= STATUS_RETRY_MIN_MS) {
    await ctx.sleep(STATUS_RETRY_PAUSE_MS);
    read = await readStatus(id, ctx, Math.min(ctx.now() + X_BUDGET_MS.status, end));
  }
  return read.fact;
}

// one try: the fact, and whether a second try is worth making
async function readStatus(id, ctx, deadline) {
  const res = await fxBefore(ctx, `${FXTWITTER_API}/status/${id}`, deadline);
  if (!res.ok) {
    return {
      fact: unavailableFrom('x_status', res, ctx.now()),
      retry: res.reason === 'timeout' || res.reason === 'unreachable' || (typeof res.status === 'number' && res.status >= 500),
    };
  }
  if (res.status !== 200) {
    return {
      fact: unavailableFact('x_status', httpReason(res.status), ctx.now()),
      retry: res.status === 404,
    };
  }
  const json = parseJson(res.body);
  const raw = isRecord(json) && isOkCode(json) ? json.status : undefined;
  if (isRecord(raw) && raw.type === 'tombstone') {
    return {
      fact: unavailableFact('x_status', 'empty answer', ctx.now()),
      retry: false,
    };
  }
  const post = parseFxStatus(raw);
  const author = parseXUser(isRecord(json) && json.author ? json.author : isRecord(raw) ? raw.author : undefined);
  return !post || !author
    ? {
        fact: unavailableFact('x_status', 'bad response', ctx.now()),
        retry: true,
      }
    : {
        fact: makeFact(
          'x_status',
          {
            post,
            author,
          },
          ctx.now(),
          {
            receipts: [
              {
                template: 'x_post',
                handle: post.author,
                id: post.id,
              },
            ],
          },
        ),
        retry: false,
      };
}

export async function checkPinned(handle, ctx) {
  const deadline = ctx.now() + X_BUDGET_MS.pinned;
  if (!HANDLE_PATTERN.test(handle)) {
    return unavailableFact('x_pinned', 'bad response', ctx.now());
  }
  const res = await fetchBefore(ctx, `${SYNDICATION_PROFILE_URL}/${handle}`, deadline);
  if (!res.ok) {
    return unavailableFrom('x_pinned', res, ctx.now());
  }
  if (res.status !== 200) {
    return unavailableFact('x_pinned', httpReason(res.status), ctx.now());
  }
  const page = parseSyndication(res.body);
  if (!page) {
    return unavailableFact('x_pinned', 'bad response', ctx.now());
  }
  const entry = page.entries[0];
  if (!page.hasResults || entry === undefined) {
    return unavailableFact('x_pinned', 'empty answer', ctx.now());
  }
  const post = isRecord(entry) && isRecord(entry.content) ? parseSyndicationTweet(entry.content.tweet) : null;
  return post
    ? makeFact(
        'x_pinned',
        {
          handle,
          post,
        },
        ctx.now(),
        {
          receipts: [
            {
              template: 'x_post',
              handle: post.author,
              id: post.id,
            },
          ],
        },
      )
    : unavailableFact('x_pinned', 'bad response', ctx.now());
}
