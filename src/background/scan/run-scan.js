import { isPublicKey } from '../../shared/base58.js';
import { freeFindings, xLinksCoin } from '../checks/findings.js';
import { pairFindings, readPairTokens } from '../checks/pairs.js';
import { AGED_COIN_MAX_MS, AGED_DOMAIN_MIN_MS, pickSiteDomain, siteRows } from '../checks/site.js';
import { isStorySite } from '../checks/story-site.js';
import { buildEvidence } from '../deep/evidence.js';
import { socialEvidence, socialReads } from '../deep/social.js';
import { storyEvidence } from '../deep/story-evidence.js';
import { hasData } from '../facts/fact.js';
import { findAddresses } from '../text/addresses.js';
import { sameHandle } from '../x/handles.js';
import { withFactCache } from './fact-cache.js';

const TIMELINE_PAGES = 2;

const PINNED_MIN_FOLLOWERS = 1e4;

// known (0.3.10 review): the coin as known when the certs are decided (the whole coin once Jupiter's coin read is in);
// `coin` in the result is the one they were decided for, which the site rows are made with. 0.3.14 (the speed round,
// item 6): the read ends without waiting for the certs: `certs` is null, and `certsRead` gives the cert fact (null
// when the certs are not read) once it lands
async function readSite(coin, ctx, steps, known = () => coin) {
  const websiteLink = coin.links.find((link) => link.type === 'website');
  const site = websiteLink ? steps.classifySite(websiteLink.url, coin.mint) : null;
  const empty = {
    site,
    page: null,
    code: null,
    finalClass: null,
    siteDomain: null,
    dns: null,
    domainAge: null,
    certs: null,
    certsRead: Promise.resolve(null),
    siteTokens: Promise.resolve(null),
    coin: known(),
  };
  if (site === null || (site.class !== 'own' && site.class !== 'free_subdomain')) {
    return empty;
  }
  const domain = site.class === 'own' ? site.domain : null;
  const domainAge = domain === null ? null : steps.checkDomainAge(domain, ctx);
  domainAge?.catch(() => {});
  // 0.3.10: the cert read starts as soon as the domain's age is known, beside the page read (0.3.9 waited for the
  // page); it is used when the page stays on that domain, the one the site's domain is unless it moves to another.
  // Whether the scan reads certs at all is still decided after the page read, at the time 0.3.9 decided it (the coin's
  // and the domain's ages are measured then): an early read that turns out unwanted is left unused, and a read wanted
  // only by then starts then, as in 0.3.9
  const domainCerts =
    domainAge === null
      ? null
      : domainAge.then((age) => (wantsCerts(known(), ctx.now(), age) ? steps.checkCerts(domain, ctx) : null));
  domainCerts?.catch(() => {});
  const [{ page: pageResult, code }, dns] = await Promise.all([
    steps.fetchSite(site.url, coin.mint, ctx),
    site.class === 'own' ? steps.checkDns(site.domain, ctx) : null,
  ]);
  const finalClass = hasData(pageResult) ? steps.classifySite(pageResult.data.finalUrl, coin.mint) : null;
  const siteDomain = pickSiteDomain(site, pageResult, finalClass);
  const addresses = hasData(pageResult) ? uniqueKeys(pageResult.data.addresses.map((address) => address.address)) : [];
  const ageForDomain =
    siteDomain === null ? null : siteDomain === domain ? domainAge : steps.checkDomainAge(siteDomain, ctx);
  const siteTokens = addresses.length > 0 ? steps.classifyAccounts(addresses, ctx) : Promise.resolve(null);
  siteTokens.catch(() => {});
  const domainAgeFact = await ageForDomain;
  const decided = known();
  const certsRead =
    siteDomain !== null && wantsCerts(decided, ctx.now(), domainAgeFact)
      ? (siteDomain === domain ? domainCerts : Promise.resolve(null)).then(
          (early) => early ?? steps.checkCerts(siteDomain, ctx),
        )
      : Promise.resolve(null);
  certsRead.catch(() => {});
  return {
    site,
    page: pageResult,
    code,
    finalClass,
    siteDomain,
    dns,
    domainAge: domainAgeFact,
    certs: null,
    certsRead,
    siteTokens,
    coin: decided,
  };
}

function wantsCerts(coin, now, domainAge) {
  return coin.createdAt === null ||
    domainAge === null ||
    !hasData(domainAge) ||
    domainAge.data.outcome !== 'registered' ||
    domainAge.data.registeredAt === null
    ? false
    : now - coin.createdAt <= AGED_COIN_MAX_MS && now - domainAge.data.registeredAt > AGED_DOMAIN_MIN_MS;
}

// 0.3.14 (item 6): whether a coin may still want the certs once more of it is known: the domain is old enough that a
// coin born now would want them (only then can the certs lower the site's age)
function domainWantsCerts(now, domainAge) {
  return wantsCerts({ createdAt: now }, now, domainAge);
}

// 0.3.14 (item 6): the site rows with the site row's age taken out (`age_pending`), while a later stage can still lower it
const AGE_STATES = new Set(['age', 'story_site']);
const withoutAge = (row) =>
  row.row === 'site' && AGE_STATES.has(row.slot1.state)
    ? { ...row, slot1: { state: 'age_pending', domain: row.slot1.domain } }
    : row;

function uniqueKeys(addresses) {
  return [...new Set(addresses)].filter(isPublicKey);
}

const NO_X_EXTRAS = {
  pair: null,
  pinned: null,
  xTokens: null,
  xWebsite: null,
};

// A post linked as x.com/i/status/<id> names no account (refs.js): its handle is the read post's author, and stays
// null when the read gave nothing.
function withPostAuthor(refs, origin) {
  const post = refs.posts[0] ?? null;
  return post === null || post.handle !== null || origin === null || !hasData(origin)
    ? refs
    : { ...refs, posts: [{ ...post, handle: origin.data.post.author }, ...refs.posts.slice(1)] };
}

// 0.3.10 (the speed build, fix 1): the X read in two parts, so the links stage no longer waits for the timeline.
// `early` is the read without the timeline (left null): the linked post, the profile and the account's extras, which
// the links stage shows first. `full` is 0.3.9's read, the timeline included: the links stage's rows are made again
// from it (and sent again when they changed), and the deep evidence, the CA places and the claim words are built from
// it alone. The timeline is still read whole (both pages; since 0.3.14 the second only after a first of 12 posts or
// more, item 1): its second page can change the deep evidence's posts, the CA's "X posts", whether a linked post's
// author is the coin's account, the narrative-post line and the bio-mint line.
// 0.3.14 (the speed round, item 5): the profile is waited for only once the account is known to be the coin's; for a
// linked post by another account nothing uses it
function readX(coin, siteDomain, ctx, steps, whole = null) {
  const reads = startX(coin, ctx, steps);
  // 0.3.31: with `whole` (Jupiter's coin read landing after resolve moved on), the whole read waits for it and reads
  // the X link Jupiter listed that the early coin lacked; the early part is the early coin's, as before
  const wholeReads = whole === null ? reads : lateX(reads, whole, ctx, steps);
  // a post author's extras, read once whichever part needs them first (the same profile and handle in both)
  let authorExtras = null;
  const xFrom = async (r, timelineResult, origin, extrasResult) => {
    const x = {
      refs: withPostAuthor(r.refs, origin),
      xHandle: null,
      profile: null,
      timeline: null,
      origin,
      ...NO_X_EXTRAS,
    };
    if (r.handle !== null) {
      x.xHandle = r.handle;
    } else if (origin !== null && hasData(origin)) {
      const posts = timelineResult !== null && hasData(timelineResult) ? timelineResult.data.posts : [];
      if (xLinksCoin(origin.data.author, [origin.data.post, ...posts], coin, await siteDomain)) {
        x.xHandle = origin.data.author.handle;
      }
    }
    if (x.xHandle === null) {
      return x;
    }
    const profileResult = await r.profile;
    x.profile = profileResult;
    x.timeline = timelineResult;
    return {
      ...x,
      ...(extrasResult ??
        (await (authorExtras ??= xExtras(coin, matchingProfile(profileResult, x.xHandle), ctx, steps)))),
    };
  };
  const early = reads.then(async (r) => {
    const [origin, extrasResult] = await Promise.all([r.status, r.extras]);
    return xFrom(r, null, origin, extrasResult);
  });
  const full = wholeReads.then(async (r) => {
    const [timelineResult, origin, extrasResult] = await Promise.all([r.timeline, r.status, r.extras]);
    return xFrom(r, timelineResult, origin, extrasResult);
  });
  let settled = false;
  full.then(
    () => (settled = true),
    () => (settled = true),
  );
  early.catch(() => {});
  return { early, full, settled: () => settled };
}

// the X reads started, as 0.3.9's readX started them
async function startX(coin, ctx, steps) {
  let refs = steps.xRefs(coin.links);
  const handle = refs.handles[0] ?? null;
  let status = null;
  if (handle === null && refs.posts[0]?.handle === null) {
    // the account to read is the post's author, known only once the post is read
    status = steps.checkStatus(refs.posts[0].id, ctx);
    refs = withPostAuthor(refs, await status);
  }
  const post = refs.posts[0] ?? null;
  const account = handle ?? post?.handle ?? null;
  const profile = account === null ? null : steps.checkProfile(account, ctx);
  const timeline =
    account === null
      ? null
      : steps.checkTimeline(
          account,
          {
            since: null,
            maxPages: TIMELINE_PAGES,
          },
          ctx,
        );
  status ??= post === null ? null : steps.checkStatus(post.id, ctx);
  const extras =
    handle !== null && profile !== null
      ? profile.then((profileFact) => xExtras(coin, matchingProfile(profileFact, handle), ctx, steps))
      : null;
  for (const read of [profile, timeline, status, extras]) {
    read?.catch(() => {});
  }
  return { refs, handle, profile, timeline, status, extras };
}

// 0.3.31: the coin's X link Jupiter lists (0.3.29: chain/coin.js adds Jupiter's links to the whole coin's; the early
// coin, made while Jupiter was still out, has none of them). The story rests on the post the coin links, and a scan that never read it
// ran the story check on the coin's links alone. When the early coin names no post, once the whole coin is in:
//   - no account either: whatever X the whole coin links is read in full, as the early coin's would have been;
//   - an account (its profile and timeline already being read): the post the whole coin links is read beside them.
// Nothing new to read: the early coin's reads stand. The wait costs the scan nothing: it waits for the whole coin
// before it builds the evidence either way (afterSite), and the links stage was already sent without the timeline.
function lateX(reads, whole, ctx, steps) {
  return reads.then(async (r) => {
    if (r.refs.posts.length > 0) {
      return r;
    }
    const refs = steps.xRefs((await whole).links);
    if (r.handle === null) {
      return refs.handles.length > 0 || refs.posts.length > 0 ? startX(await whole, ctx, steps) : r;
    }
    const post = refs.posts[0];
    if (post === undefined) {
      return r;
    }
    const status = steps.checkStatus(post.id, ctx);
    status.catch(() => {});
    return { ...r, refs: { ...r.refs, posts: [post] }, status };
  });
}

async function xExtras(coin, profile, ctx, steps) {
  if (profile === null) {
    return NO_X_EXTRAS;
  }
  const bioMints = uniqueKeys(findAddresses([profile.bio, ...profile.bioUrls, profile.website ?? ''].join(' ')));
  const [pair, pinned, tokens] = await Promise.all([
    steps.checkHandlePair(profile.id, profile.handle, coin.mint, ctx),
    profile.followers >= PINNED_MIN_FOLLOWERS ? steps.checkPinned(profile.handle, ctx) : null,
    bioMints.length > 0 ? steps.classifyAccounts(bioMints, ctx) : null,
  ]);
  return {
    pair,
    pinned,
    xTokens: tokens,
    xWebsite: profile.website ? steps.classifySite(profile.website, coin.mint) : null,
  };
}

function matchingProfile(profileFact, handle) {
  return profileFact === null || !hasData(profileFact) || !profileFact.data.exists
    ? null
    : sameHandle(profileFact.data.handle, handle)
      ? profileFact.data
      : null;
}

// checkLp (0.3.10 review): the LP read to use
async function readChain(coin, ctx, steps, checkLp = steps.checkLp) {
  const [mint, curve, lp] = await Promise.all([
    steps.checkMint(coin.mint, ctx),
    coin.launchpad === 'pump' || coin.launchpad === 'unknown' ? steps.checkPumpCurve(coin.mint, ctx) : null,
    checkLp(coin, ctx),
  ]);
  return {
    mint,
    curve,
    lp,
  };
}

// 0.3.14 (item 6): what `read` gave when it has landed already, else null (also when it failed)
const NOT_YET = Symbol('not yet');
async function landed(read) {
  try {
    const value = await Promise.race([read, NOT_YET]);
    return value === NOT_YET ? null : value;
  } catch {
    return null;
  }
}

// 0.3.14 (item 2): the evidence the social read can start from before the X timeline is in: the coin's links, the
// linked post, the site's page and code, and the bio (in the evidence only when the account is the coin's), as the
// whole evidence will have them, ahead of the X posts
const EARLY_SOCIAL = ['html', 'code', 'narrative_post', 'x_bio'];

function earlySocial(coin, siteRead, xRead, now) {
  const { sections } = buildEvidence({
    coin,
    now,
    page: siteRead.page,
    code: siteRead.code,
    xHandle: xRead.xHandle,
    profile: xRead.profile,
    timeline: null,
    origin: xRead.origin,
    pinned: null,
    mint: null,
    curve: null,
  });
  return {
    coin,
    sections: sections.filter((section) => EARLY_SOCIAL.includes(section.source)),
    origin: xRead.origin,
  };
}

function coinInput(site, x, coin, now) {
  return {
    coin,
    now,
    ageMs: coin.createdAt === null ? null : now - coin.createdAt,
    siteDomain: site.siteDomain,
    xHandle: x?.xHandle ?? null,
  };
}

function siteInput(coinInput, site) {
  return {
    coin: coinInput,
    site: site.site,
    dns: site.dns,
    domainAge: site.domainAge,
    certs: site.certs,
    page: site.page,
  };
}

function linksInput(coinInput, site, siteTokens, x, chain) {
  return {
    coin: coinInput,
    site: site.site,
    page: site.page,
    siteTokens,
    xProfile: x.profile,
    xTimeline: x.timeline,
    xTokens: x.xTokens,
    xWebsite: x.xWebsite,
    origin: x.origin,
    // 0.3.31: the post the coin links, as named (its reading may have failed: checks/findings.js x_post_unread)
    linkedPost: x.refs.posts[0] ?? null,
    pair: x.pair,
    lp: chain.lp,
    finalClass: site.finalClass,
    domainAge: site.domainAge,
  };
}

function once(make) {
  let value = null;
  return () => (value ??= make());
}

// 0.3.10 review: the LP read made once a scan for what it reads (chain/lp.js reads the launchpad, mint and pool, none
// of them from Jupiter), so the early coin's read serves the whole coin, whose fact is kept under the whole coin's key
// as 0.3.9 kept it (the fact cache's key is the whole coin)
function lpOnce(checkLp) {
  const reads = new Map();
  return (coin, ctx) => {
    const key = `${coin.launchpad} ${coin.mint} ${coin.pool}`;
    if (!reads.has(key)) {
      reads.set(key, checkLp(coin, ctx));
    }
    return reads.get(key);
  };
}

const siteRow = (slot1) => ({
  key: 'site',
  row: 'site',
  slot1,
  receipts: [],
});

function stoppableCtx(ctx, isCurrent) {
  let skipped = 0;
  return {
    ...ctx,
    // 0.3.10: the scan's account reads, so the mint and curve are read once (chain/rpc.js, scanAccount)
    accounts: new Map(),
    // 0.3.10: whether the user is still on the coin, so a left scan takes no Jupiter slot (services/jupiter.js)
    isCurrent,
    fetch: (url, opts) =>
      isCurrent()
        ? ctx.fetch(url, opts)
        : Promise.resolve({
            ok: false,
            reason: 'timeout',
            status: null,
            url,
          }),
    now: () => ctx.now() + skipped,
    sleep: async (ms) => {
      if (isCurrent()) {
        return ctx.sleep(ms);
      }
      skipped += Math.max(ms, 0);
    },
  };
}

export async function runScan(address, scanId, opts, send, isCurrent) {
  const ctx = stoppableCtx(opts.ctx, isCurrent);
  const fresh = new Map();
  const engine = { ...opts.engine, checkLp: lpOnce(opts.engine.checkLp) };
  const steps = opts.evidence ? withFactCache(engine, await opts.evidence.load(address), fresh, isCurrent) : engine;
  let mint = address;
  const stage = (name, rows, bots) => {
    if (isCurrent()) {
      send({
        mint,
        scanId,
        stage: name,
        rows,
        ...(bots === undefined
          ? {}
          : {
              bots,
            }),
      });
    }
  };
  // 0.3.10 review (finding 1): resolve moves on without Jupiter's coin read once that read is past JUPITER_RESOLVE_MS
  // (onEarly: the coin without it, and why), and still gives the whole coin once the read lands, when 0.3.9's resolve
  // ended; `why` stays null when resolve had the read
  let early;
  const resolving = steps.resolveCoin(
    address,
    ctx,
    () =>
      stage('resolve', [
        siteRow({
          state: 'waiting_for_index',
        }),
      ]),
    (fact, why) => early({ fact, why }),
  );
  const { fact: coinFact, why } = await new Promise((resolve, reject) => {
    early = resolve;
    resolving.then((fact) => resolve({ fact, why: null }), reject);
  });
  if (!hasData(coinFact)) {
    const reason = coinFact.source.reason;
    return reason === 'not a coin'
      ? {
          failed: false,
          // 0.3.6 (item 12): the scan log says why it ended with no result
          note: 'not a coin',
        }
      : (stage('resolve', [
          siteRow({
            state: reason === 'not indexed' ? 'not_indexed' : 'links_unavailable',
          }),
        ]),
        opts.record?.errors.push(`resolve: ${reason}`),
        {
          failed: true,
        });
  }
  const coin = coinFact.data;
  mint = coin.mint;
  if (opts.record) {
    opts.record.ticker = coin.symbol;
    // 0.3.20: the coin's name too, for the name check
    opts.record.name = coin.name;
    opts.record.launchpad = coin.launchpad;
    // 0.3.30: the coin's launch platform and pool too, for the launchpad check (never in the log's entry)
    opts.record.platform = coin.platform ?? null;
    opts.record.pool = coin.pool ?? null;
  }
  stage('resolve', [], undefined);
  if (!isCurrent()) {
    return {
      failed: false,
    };
  }
  // the whole coin once Jupiter's coin read lands (the early coin if that read stopped on an error), null when resolve
  // had the read; and the coin as known now
  const whole =
    why === null
      ? null
      : resolving.then(
          (fact) => (hasData(fact) ? fact.data : coin),
          () => coin,
        );
  let coinNow = coin;
  whole?.then((wholeCoin) => {
    coinNow = wholeCoin;
    if (opts.record) {
      opts.record.ticker = wholeCoin.symbol;
      opts.record.name = wholeCoin.name;
      opts.record.platform = wholeCoin.platform ?? null;
      opts.record.pool = wholeCoin.pool ?? null;
    }
  });
  const site = readSite(coin, ctx, steps, () => coinNow);
  const x = readX(
    coin,
    site.then((read) => read.siteDomain),
    ctx,
    steps,
    whole,
  );
  // without the whole coin, the LP read is not kept under the early coin's key (it is under the whole coin's, below)
  const chain = readChain(coin, ctx, steps, whole === null ? steps.checkLp : engine.checkLp);
  // 0.3.6 (item 12): a read that stopped on an error says so, as a failed chain read does
  const pairs = readPairTokens(coin, ctx).catch(() =>
    (coin.pairs ?? []).length === 0 ? null : { facts: coin.pairs.map((token) => ({ token, listed: null, onchain: null, failed: 'the check stopped on an error' })), list: null },
  );
  // 0.3.14 (item 2): the social reads start as soon as their links are known (the whole coin's, once Jupiter's coin
  // read is in); the bundle's social read takes them and reads only the links the rest of the evidence adds
  const socials = socialReads(ctx);
  Promise.all([site, x.early, whole])
    .then(([siteRead, xEarly, wholeCoin]) => {
      if (isCurrent()) {
        socials.start(earlySocial(wholeCoin ?? coin, siteRead, xEarly, ctx.now()));
      }
    })
    .catch(() => {});
  // 0.3.26: the copycat check, its pictures stage and the
  // fee read are gone; the scan reads the site, X, the chain and the pair tokens, and nothing about other coins
  for (const promise of [x.early, x.full, chain]) {
    promise.catch(() => {});
  }
  return await afterSite();
  async function afterSite() {
    const siteRead = await site;
    if (opts.record) {
      opts.record.host = siteRead.siteDomain;
    }
    if (!isCurrent()) {
      return {
        failed: false,
      };
    }
    // the site rows, sent again when they changed. 0.3.14 (the speed round, item 6): first without the certs, which
    // neither the links stage nor the deep evidence waits for, then with them once the cert read lands; with them at
    // once when the cert read was done before the page (the row sent once, as 0.3.13 sent it). No site age goes out that
    // a later stage can lower (a domain years old, bought for the coin hours ago, is hours old by its certs): while the
    // cert read for the coin shown is out, and while Jupiter's coin read is out on a domain old enough that the whole
    // coin may want the certs, the site row goes without its age (withoutAge); it gets it once the cert read lands,
    // ends or fails
    let siteCoin = siteRead.coin;
    let siteCerts = null;
    let siteSent = null;
    let siteReady = false;
    let awaitingCerts = true;
    let awaitingWhole =
      whole !== null && siteRead.siteDomain !== null && domainWantsCerts(ctx.now(), siteRead.domainAge);
    const flush = () => {
      if (!siteReady) {
        return;
      }
      const rows = siteRows(
        siteInput(coinInput(siteRead, null, siteCoin, ctx.now()), { ...siteRead, certs: siteCerts }),
      );
      const shown = awaitingCerts || awaitingWhole ? rows.map(withoutAge) : rows;
      if (JSON.stringify(shown) !== siteSent) {
        siteSent = JSON.stringify(shown);
        stage('site', shown);
      }
    };
    const showSite = (c, certs) => {
      siteCoin = c;
      siteCerts = certs;
      flush();
    };
    let certsNow = null;
    const certsIn = siteRead.certsRead.then(
      (certs) => {
        certsNow = certs;
        if (siteCoin === siteRead.coin) {
          awaitingCerts = false;
          showSite(siteRead.coin, certs);
        }
        return certs;
      },
      (error) => {
        if (siteCoin === siteRead.coin) {
          awaitingCerts = false;
          flush();
        }
        throw error;
      },
    );
    certsIn.catch(() => {});
    let certsLate = certsIn;
    // 0.3.10 review: once Jupiter's coin read lands, the site rows made again with the whole coin, its certs decided for
    // it as 0.3.9 decided them (the read already made, else made now); with the certs known so far, and again once
    // they land when they are still out
    const siteAgain =
      whole === null
        ? null
        : whole
            .then((wholeCoin) => {
              awaitingWhole = false;
              if (wholeCoin === siteRead.coin || !isCurrent()) {
                flush();
                return;
              }
              const wanted = siteRead.siteDomain !== null && wantsCerts(wholeCoin, ctx.now(), siteRead.domainAge);
              awaitingCerts = wanted && certsNow === null;
              showSite(wholeCoin, wanted ? certsNow : null);
              if (wanted) {
                certsLate = certsIn
                  .then(async (certs) => {
                    const wholeCerts = certs ?? (await steps.checkCerts(siteRead.siteDomain, ctx));
                    if (siteCoin === wholeCoin) {
                      awaitingCerts = false;
                      showSite(wholeCoin, wholeCerts);
                    }
                  })
                  .catch(() => {
                    awaitingCerts = false;
                    flush();
                  });
              }
            })
            .catch(() => {});
    // the first send, once a cert read or a whole coin already in is taken (landed())
    await landed(siteRead.certsRead);
    siteReady = true;
    flush();
    // the cert update done (or stopped on an error)
    let siteSettled = false;
    const siteDone = Promise.resolve(siteAgain)
      .then(() => certsLate)
      .catch(() => {})
      .then(() => {
        siteSettled = true;
      });
    const [xEarly, chainRead, pairRead, siteTokens] = await Promise.all([x.early, chain, pairs, siteRead.siteTokens]);
    if (!isCurrent()) {
      return {
        failed: false,
      };
    }
    const linksRows = (xRead, c = coin, chainNow = chainRead) => {
      const input = linksInput(coinInput(siteRead, xRead, c, ctx.now()), siteRead, siteTokens, xRead, chainNow);
      return { input, rows: [...freeFindings(input), ...pairFindings(pairRead)] };
    };
    // 0.3.10: the findings are shown without the X timeline when it is still being read, and made again once it is in
    // (sent again only when they changed); the deep evidence and everything after it wait for the whole read, as before.
    // 0.3.10 review: and as known now while Jupiter's reads are out (the coin, and the copycat check)
    let shown = null;
    if (!x.settled()) {
      const early = linksRows(xEarly, coinNow, chainRead).rows;
      shown = JSON.stringify(early);
      stage('links', early);
    }
    let xRead;
    try {
      xRead = await x.full;
    } catch (error) {
      // the whole read failed where 0.3.9's did: its rows are taken back, so the scan ends as 0.3.9's did, with no links
      if (shown !== null) {
        stage('links', []);
      }
      throw error;
    }
    if (!isCurrent()) {
      return {
        failed: false,
      };
    }
    // 0.3.10 review: with Jupiter's reads still out, the findings with the whole X read as known now; then made again
    // from the whole coin and its copycat check (the LP fact kept under the whole coin's key), after the site rows
    let coinIn = coin;
    let chainIn = chainRead;
    if (whole !== null) {
      if (coinNow === coin) {
        const known = linksRows(xRead, coinNow).rows;
        if (JSON.stringify(known) !== shown) {
          shown = JSON.stringify(known);
          stage('links', known);
        }
      }
      coinIn = await whole;
      chainIn = { ...chainRead, lp: await steps.checkLp(coinIn, ctx) };
      await siteAgain;
      if (!isCurrent()) {
        return {
          failed: false,
        };
      }
    }
    const { rows } = linksRows(xRead, coinIn, chainIn);
    if (JSON.stringify(rows) !== shown) {
      stage('links', rows);
    }
    const evidence = buildEvidence({
      coin: coinIn,
      now: ctx.now(),
      page: siteRead.page,
      code: siteRead.code,
      xHandle: xRead.xHandle,
      profile: xRead.profile,
      timeline: xRead.timeline,
      origin: xRead.origin,
      pinned: xRead.pinned,
      mint: chainRead.mint,
      curve: chainRead.curve,
    });
    const social = once(() =>
      socialEvidence(
        {
          coin: coinIn,
          sections: evidence.sections,
          origin: xRead.origin,
        },
        ctx,
        socials.read,
      ),
    );
    social();
    opts.bundle?.(
      evidence.text,
      storyEvidence({
        coin: coinIn,
        xHandle: xRead.xHandle,
        linked: xRead.refs.posts[0] ?? null,
        origin: xRead.origin,
      }),
      {
        social,
        // 0.3.26: the coin's own site and X account, where its address proves nothing (deep/proof.js)
        own: {
          site: siteRead.siteDomain,
          x: xRead.xHandle,
        },
      },
    );
    // 0.3.14 (item 6): a cert fact still out when the save starts is saved again once it lands (decided before the save:
    // one that lands while the save is under way may come after the save took its facts)
    const certsOut = !siteSettled;
    await opts.evidence?.save(address, fresh);
    if (certsOut) {
      void siteDone.then(() => opts.evidence?.save(address, fresh));
    }
    return {
      failed: false,
    };
  }
}
