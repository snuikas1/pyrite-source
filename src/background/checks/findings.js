import { reason } from '../../shared/reasons.js';
import { DAY_MS } from '../../shared/time.js';
import { isNft, lpMintsOf } from '../chain/mint.js';
import { COMMON_MINTS } from '../chain/programs.js';
import { dedupeReceipts, hasData, isComplete } from '../facts/fact.js';
import { findAddresses, mentionsAddress, mentionsHandle } from '../text/addresses.js';
import { hostOf, isHostOrSubdomain, isLinkHub } from '../web/hosts.js';
import { sameHandle, xHandleFromUrl } from '../x/handles.js';
import { isMostlyImage, isOwnPost } from '../x/posts.js';
import { isStorySite } from './story-site.js';

function finding(id, block, reason, colour, receipts = []) {
  return {
    key: `finding:${id}`,
    row: 'finding',
    block,
    reason,
    colour,
    receipts: dedupeReceipts(receipts),
  };
}

export function siteReceipts(site) {
  if (site === null || (site.class !== 'own' && site.class !== 'free_subdomain')) {
    return [];
  }
  try {
    return dedupeReceipts([
      {
        template: 'site_page',
        host: site.host,
        path: new URL(site.url).pathname || '/',
      },
    ]);
  } catch {
    return [];
  }
}

export function xLinksCoin(profile, posts, coin, domain) {
  const websiteHost = profile.website ? hostOf(profile.website) : null;
  return (domain !== null && websiteHost !== null && isHostOrSubdomain(websiteHost, domain)) ||
    mentionsAddress([profile.bio, ...profile.bioUrls].join(' '), coin.mint)
    ? true
    : posts.some(
        (post) =>
          isOwnPost(post, profile.handle) &&
          (mentionsAddress(post.text, coin.mint) || post.urls.some((url) => mentionsAddress(url, coin.mint))),
      );
}

export function ownPage(input) {
  const page = input.page !== null && hasData(input.page) ? input.page.data : null;
  const site = input.site;
  if (page === null || site === null || (site.class !== 'own' && site.class !== 'free_subdomain')) {
    return null;
  }
  const domain = site.class === 'own' ? site.domain : site.host;
  const finalHost = hostOf(page.finalUrl);
  return finalHost === null || isHostOrSubdomain(finalHost, domain) || input.finalClass?.class === 'own' ? page : null;
}

export function mintContext(input) {
  const coin = input.coin.coin;
  const lpMints = lpMintsOf(input.lp);
  const lpSet = new Set(lpMints ?? []);
  return {
    lpKnown: lpMints !== null,
    otherMints: (accountsFact) =>
      new Map(
        accountsFact !== null && hasData(accountsFact)
          ? accountsFact.data.accounts
              .filter(
                (account) =>
                  account.kind === 'mint' &&
                  !isNft(account) &&
                  account.address !== coin.mint &&
                  !COMMON_MINTS.has(account.address) &&
                  !lpSet.has(account.address) &&
                  account.address !== coin.pool,
              )
              .map((account) => [account.address, account])
          : [],
      ),
  };
}

export function freeFindings(input) {
  const findings = [];
  const coin = input.coin.coin;
  const { lpKnown, otherMints } = mintContext(input);
  const page = ownPage(input);
  const pageComplete = isComplete(input.page);
  const receipts = siteReceipts(input.site);
  if (coin.cto) {
    findings.push(finding('cto_links', 'x', reason('cto_links', {}), 'none'));
  }
  if (page) {
    findings.push(...siteFindings(input, page, pageComplete, otherMints(input.siteTokens), receipts, lpKnown));
  }
  findings.push(...xFindings(input, page, pageComplete, otherMints(input.xTokens), lpKnown));
  return findings;
}

function siteFindings(input, page, pageComplete, others, receipts, lpKnown) {
  const findings = [];
  if (page.state !== 'ok') {
    return findings;
  }
  const mint = input.coin.coin.mint;
  const own = page.addresses.filter((address) => address.address === mint);
  const ownLabelled = own.some((address) => address.where === 'ca_label');
  const ownInText = own.some((address) => address.where !== 'code');
  const otherShown = page.addresses.filter((address) => address.where !== 'code' && others.has(address.address));
  const strongOther = otherShown.find((address) => (address.where === 'ca_label' && !ownLabelled) || !ownInText);
  const otherInCode = page.addresses.find((address) => address.where === 'code' && others.has(address.address));
  const account = (address) => ({
    template: 'solscan_account',
    address,
  });
  const shown = strongOther ?? otherShown[0];
  if (shown) {
    findings.push(
      finding(
        'other_ca_on_site',
        'site',
        reason('other_ca_on_site', {}),
        strongOther && pageComplete && lpKnown ? 'red' : 'none',
        [...receipts, account(shown.address)],
      ),
    );
  } else if (otherInCode) {
    findings.push(
      finding('other_token_in_code', 'site', reason('other_token_in_code', {}), 'none', [
        ...receipts,
        account(otherInCode.address),
      ]),
    );
  }
  const ownFound = own.length > 0;
  const unreadable = page.textFrom === 'none';
  if (unreadable) {
    findings.push(finding('site_text_unreadable', 'site', reason('site_text_unreadable', {}), 'none', receipts));
  }
  if (pageComplete && !ownFound && !unreadable) {
    findings.push(finding('ca_not_on_site', 'site', reason('ca_not_on_site', {}), 'none', receipts));
  }
  if (page.caComingSoon !== null && !ownFound) {
    findings.push(
      finding('ca_coming_soon', 'site', reason('ca_coming_soon', {}), pageComplete ? 'red' : 'none', receipts),
    );
  }
  const handle = input.coin.xHandle;
  const linksX = handle !== null && (siteLinksX(page, handle) || siteXLinkUnknown(page));
  if (pageComplete && handle !== null && !linksX && !unreadable) {
    findings.push(
      finding(
        'no_back_link:site',
        'site',
        reason('no_back_link', {
          from: 'site',
        }),
        'none',
        receipts,
      ),
    );
  }
  return findings;
}

function siteLinksX(page, handle) {
  return page.links.some((link) => sameHandle(xHandleFromUrl(link.url), handle) || intentMentions(link.url, handle))
    ? true
    : mentionsHandle(page.text, handle) || mentionsHandle(page.appText ?? '', handle);
}

function intentMentions(url, handle) {
  return !/^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/intent\/(?:tweet|post)\b/i.test(url) || !URL.canParse(url)
    ? false
    : mentionsHandle(new URL(url).searchParams.get('text') ?? '', handle);
}

function siteXLinkUnknown(page) {
  return page.links.some((link) => isLinkHub(link.url)) || page.xLinkUnknown === true || page.textFrom === 'none';
}

function timelineCoins(input, handle) {
  const timeline = input.xTimeline;
  if (timeline === null || !hasData(timeline)) {
    return {
      count: 0,
      settled: false,
    };
  }
  const own = timeline.data.posts.filter((post) => !post.repostOf && sameHandle(post.author, handle));
  const mints = new Set(own.flatMap((post) => [...findAddresses(post.text), ...post.urls.flatMap(findAddresses)]));
  const settled = isComplete(timeline) && timeline.data.since === null && timeline.data.reachedSince;
  return {
    count: mints.size,
    settled: settled || own.length >= 40,
  };
}

function lenientPath(url) {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`).pathname;
  } catch {
    return '';
  }
}

function xFindings(input, page, pageComplete, others, lpKnown) {
  const findings = [];
  const handle = input.coin.xHandle;
  const origin = input.origin !== null && hasData(input.origin) ? input.origin.data : null;
  const posts = input.xTimeline !== null && hasData(input.xTimeline) ? input.xTimeline.data.posts : [];
  // 0.3.31: the coin links a post and it could not be read (after the race and the retry, x/fetch.js checkStatus): the
  // story check then runs without the story's own words. Said in the panel, with what to do. A post that is gone
  // (fxtwitter's tombstone, 'empty answer') is an answer, not a failed read: nothing to press ↻ for
  if (
    (input.linkedPost ?? null) !== null &&
    origin === null &&
    !(input.origin?.source.reason === 'empty answer')
  ) {
    findings.push(finding('x_post_unread', 'x', reason('x_post_unread', {}), 'none'));
  }
  if (
    origin !== null &&
    !sameHandle(origin.author.handle, handle) &&
    !xLinksCoin(origin.author, [origin.post, ...posts], input.coin.coin, input.coin.siteDomain)
  ) {
    findings.push(
      finding(
        'narrative_post',
        'x',
        reason('narrative_post', {
          handle: origin.author.handle,
        }),
        'none',
        [
          {
            template: 'x_post',
            handle: origin.author.handle,
            id: origin.post.id,
          },
        ],
      ),
    );
  }
  if (origin !== null && isMostlyImage(origin.post)) {
    findings.push(
      finding('linked_post_image', 'x', reason('news_image', {}), 'none', [
        {
          template: 'x_post',
          handle: origin.author.handle,
          id: origin.post.id,
        },
      ]),
    );
  }
  const profileFact = input.xProfile;
  const profile = profileFact !== null && isComplete(profileFact) && hasData(profileFact) ? profileFact.data : null;
  if (handle === null || profile === null) {
    return findings;
  }
  if (!profile.exists) {
    return [
      ...findings,
      finding(
        'x_not_found',
        'x',
        reason('x_not_found', {
          handle: profile.handle,
        }),
        'none',
      ),
    ];
  }
  if (!sameHandle(profile.handle, handle)) {
    return findings;
  }
  const account = profile;
  const receipts = [
    {
      template: 'x_profile',
      handle: account.handle,
    },
  ];
  findings.push(...xHandleFindings(profileFact, input.pair, input.coin, handle));
  const bioText = [account.bio, ...account.bioUrls].join(' ');
  const bioMint = [...others.keys()].find((mint) => mentionsAddress(bioText, mint));
  if (bioMint !== undefined) {
    const coins = timelineCoins(input, account.handle);
    const red = lpKnown && coins.settled && !mentionsAddress(bioText, input.coin.coin.mint);
    if (coins.count >= 3) {
      findings.push(
        finding(
          'shared_account',
          'x',
          reason('shared_account', {
            coins: coins.count,
          }),
          'none',
          receipts,
        ),
      );
    } else {
      findings.push(
        finding('x_bio_other_mint', 'x', reason('x_bio_other_mint', {}), red ? 'red' : 'none', [
          ...receipts,
          {
            template: 'solscan_account',
            address: bioMint,
          },
        ]),
      );
    }
  }
  const website = input.xWebsite;
  const domains = [
    input.coin.siteDomain,
    input.site?.class === 'own' ? input.site.domain : null,
    page?.finalDomain ?? null,
  ].filter((domain) => !!domain);
  const hasSite = input.site !== null && (input.site.class === 'own' || input.site.class === 'free_subdomain');
  if (website !== null && website.class === 'own') {
    if (domains.some((domain) => isHostOrSubdomain(website.host, domain)) || input.site === null) {
      return findings;
    }
    const linksX = page !== null && siteLinksX(page, handle);
    const unknown = page !== null && siteXLinkUnknown(page);
    const red =
      hasSite &&
      pageComplete &&
      page !== null &&
      page.state === 'ok' &&
      !linksX &&
      !unknown &&
      !isStorySite(input.coin.coin, input.site, input.domainAge, input.page);
    findings.push(
      finding(
        'x_links_other_site',
        'x',
        reason('x_links_other_site', {
          domain: website.domain,
        }),
        red ? 'red' : 'none',
        receipts,
      ),
    );
    return findings;
  }
  if (
    website !== null &&
    website.class === 'free_subdomain' &&
    input.site?.class === 'free_subdomain' &&
    website.host === input.site.host
  ) {
    return findings;
  }
  if (website !== null) {
    const label =
      website.class === 'platform'
        ? website.platform
        : website.class === 'launchpad'
          ? website.launchpad
          : website.host;
    const otherMint = findAddresses(lenientPath(website.url)).find((mint) => others.has(mint));
    findings.push(
      otherMint === undefined
        ? finding(
            'x_links_host',
            'x',
            reason('x_links_host', {
              host: label,
            }),
            'none',
            receipts,
          )
        : finding('x_links_other_ca', 'x', reason('x_links_other_ca', {}), lpKnown ? 'red' : 'none', [
            ...receipts,
            {
              template: 'solscan_account',
              address: otherMint,
            },
          ]),
    );
    return findings;
  }
  const bioLinksSite = domains.some((domain) =>
    account.bioUrls.some((url) => {
      const host = hostOf(url);
      return host !== null && isHostOrSubdomain(host, domain);
    }),
  );
  if (hasSite && domains.length > 0 && !bioLinksSite) {
    findings.push(
      finding(
        'no_back_link:x',
        'x',
        reason('no_back_link', {
          from: 'x',
        }),
        'none',
        receipts,
      ),
    );
  }
  return findings;
}

const RENAME_AFTER_JOIN_MS = 7 * DAY_MS;

const RENAME_BEFORE_COIN_MS = 14 * DAY_MS;

function xHandleFindings(profileFact, pairFact, coinInput, handle) {
  if (profileFact === null || !isComplete(profileFact) || !hasData(profileFact) || !profileFact.data.exists) {
    return [];
  }
  const profile = profileFact.data;
  if (!sameHandle(profile.handle, handle)) {
    return [];
  }
  const receipts = dedupeReceipts([
    {
      template: 'x_profile',
      handle: profile.handle,
    },
  ]);
  const findings = [
    {
      key: 'finding:x:x_joined',
      row: 'finding',
      block: 'x',
      colour: 'none',
      reason: reason('x_joined', {
        at: profile.joinedAt,
      }),
      receipts,
    },
  ];
  const swapped = {
    key: 'finding:x:x_swapped',
    row: 'finding',
    block: 'x',
    colour: 'red',
    reason: reason('x_swapped', {}),
    receipts,
  };
  const pair =
    pairFact !== null && isComplete(pairFact) && hasData(pairFact) && pairFact.data.id === profile.id
      ? pairFact.data
      : null;
  if (pair !== null && pair.storedId !== null && pair.storedId !== pair.id) {
    return [...findings, swapped];
  }
  const lastRename = profile.renames?.lastAt ?? null;
  const createdAt = coinInput.coin.createdAt;
  if (
    lastRename === null ||
    createdAt === null ||
    !(lastRename - profile.joinedAt > RENAME_AFTER_JOIN_MS && lastRename >= createdAt - RENAME_BEFORE_COIN_MS)
  ) {
    return findings;
  }
  const nameSwapped = pair !== null && pair.storedHandle !== null && !sameHandle(pair.storedHandle, pair.handle);
  findings.push(
    nameSwapped
      ? swapped
      : {
          key: 'finding:x:x_renamed',
          row: 'finding',
          block: 'x',
          colour: 'amber',
          reason: reason('x_renamed', {
            days: Math.max(Math.floor((coinInput.now - lastRename) / DAY_MS), 0),
          }),
          receipts,
        },
  );
  return findings;
}
