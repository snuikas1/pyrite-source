import { reason } from '../../shared/reasons.js';
import { DAY_MS } from '../../shared/time.js';
import { hasData, isComplete } from '../facts/fact.js';
import { hostOf } from '../web/hosts.js';
import { siteReceipts } from './findings.js';
import { isStorySite } from './story-site.js';

export const AGED_COIN_MAX_MS = 10 * DAY_MS;

export const AGED_DOMAIN_MIN_MS = 90 * DAY_MS;

const CERT_MIN_MS = 30 * DAY_MS;

const CERT_BEFORE_COIN_MS = 3 * DAY_MS;

export function pickSiteDomain(site, pageFact, finalClass) {
  const domain = site?.class === 'own' ? site.domain : null;
  const page = pageFact !== null && hasData(pageFact) ? pageFact.data : null;
  return page !== null && page.state === 'ok' && finalClass?.class === 'own' ? finalClass.domain : domain;
}

function siteFinding(id, reason, colour, receipts) {
  return {
    key: `finding:${id}`,
    row: 'finding',
    block: 'site',
    reason,
    colour,
    receipts,
  };
}

export function siteRows(input) {
  const { slot1, findings } = siteState(input);
  return [
    {
      key: 'site',
      row: 'site',
      slot1,
      receipts: siteReceipts(input.site),
    },
    ...findings,
  ];
}

function siteState(input) {
  const site = input.site;
  const coin = input.coin.coin;
  if (site === null) {
    return coin.links.some((link) => link.type === 'website')
      ? {
          slot1: {
            state: 'link_not_checkable',
          },
          findings: [],
        }
      : {
          slot1: {
            state: coin.linksStatus === 'complete' ? 'no_site' : 'links_unavailable',
          },
          findings: [],
        };
  }
  switch (site.class) {
    case 'launchpad':
      return {
        slot1: {
          state: 'launchpad_page',
          launchpad: site.launchpad,
        },
        findings: [
          siteFinding(
            'no_own_presence',
            reason('no_own_presence', {
              platform: site.launchpad,
            }),
            'none',
            [],
          ),
        ],
      };
    case 'platform':
      return {
        slot1: {
          state: 'no_own_site',
        },
        findings: site.hosted
          ? [
              siteFinding(
                'hosted_page',
                reason('hosted_page', {
                  platform: site.platform,
                }),
                'none',
                [],
              ),
            ]
          : [],
      };
    case 'free_subdomain':
    case 'own':
      return ownSiteState(input, site);
  }
}

function ownSiteState(input, site) {
  const receipts = siteReceipts(site);
  const findings = [];
  const pageFact = input.page;
  const page = pageFact !== null && hasData(pageFact) ? pageFact.data : null;
  if (pageFact !== null && !hasData(pageFact)) {
    const failure = pageFact.source.reason;
    const serverError = /^http (5\d\d)$/.exec(failure);
    findings.push(
      failure === 'challenge'
        ? siteFinding('bot_wall', reason('bot_wall', {}), 'none', receipts)
        : serverError === null
          ? siteFinding('site_unreachable', reason('site_unreachable', {}), 'none', receipts)
          : siteFinding(
              'site_down',
              reason('site_down', {
                status: Number(serverError[1]),
              }),
              'none',
              receipts,
            ),
    );
  }
  if (page !== null && page.state === 'parked') {
    findings.push(
      siteFinding('parked_domain', reason('parked_domain', {}), isComplete(pageFact) ? 'red' : 'none', receipts),
    );
  }
  if (page !== null && page.state === 'never_deployed') {
    findings.push(
      siteFinding(
        'never_deployed',
        reason('never_deployed', {
          host: hostOf(page.finalUrl) ?? site.host,
        }),
        'none',
        receipts,
      ),
    );
  }
  const domain = site.class === 'own' ? site.domain : site.host;
  if (page !== null && page.finalDomain !== '' && page.finalDomain.toLowerCase() !== domain.toLowerCase()) {
    findings.push(
      siteFinding(
        'site_redirects',
        reason('site_redirects', {
          from: domain,
          to: page.finalDomain,
        }),
        'none',
        receipts,
      ),
    );
  }
  const age = input.domainAge !== null && hasData(input.domainAge) ? input.domainAge.data : null;
  const dns = input.dns !== null && isComplete(input.dns) && hasData(input.dns) ? input.dns.data : null;
  return age !== null &&
    age.outcome === 'not_found' &&
    isComplete(input.domainAge) &&
    dns !== null &&
    dns.nxdomain &&
    dns.domain.toLowerCase() === age.domain.toLowerCase()
    ? (findings.push(siteFinding('domain_not_registered', reason('domain_not_registered', {}), 'red', [])),
      {
        slot1: {
          state: 'no_domain',
        },
        findings,
      })
    : (site.class === 'own' &&
        dns !== null &&
        (dns.nxdomain || dns.a.length === 0) &&
        findings.push(siteFinding('dead_dns', reason('dead_dns', {}), 'none', receipts)),
      age !== null && age.outcome === 'registered' && age.registeredAt !== null
        ? isStorySite(input.coin.coin, site, input.domainAge, pageFact)
          ? (findings.push(siteFinding('story_site', reason('story_site', {}), 'none', receipts)),
            {
              slot1: {
                state: 'story_site',
                ageMs: Math.max(input.coin.now - age.registeredAt, 0),
                domain: age.domain,
              },
              findings,
            })
          : {
              slot1: siteAge(input, age.domain, age.registeredAt),
              findings,
            }
        : age !== null && age.outcome === 'no_rdap'
          ? {
              slot1: {
                state: 'age_unknown',
                tld: age.tld,
              },
              findings,
            }
          : site.class === 'free_subdomain'
            ? {
                slot1: {
                  state: 'free_subdomain',
                  suffix: site.suffix,
                },
                findings,
              }
            : pageFact !== null && !hasData(pageFact)
              ? {
                  slot1: {
                    state: pageFact.source.reason === 'challenge' ? 'site_blocks_check' : 'site_unreachable',
                  },
                  findings,
                }
              : {
                  slot1: {
                    state: 'age_check_failed',
                  },
                  findings,
                });
}

function siteAge(input, domain, registeredAt) {
  const now = input.coin.now;
  const domainAge = now - registeredAt;
  const createdAt = input.coin.coin.createdAt;
  const coinAge = input.coin.ageMs;
  const certs = input.certs !== null && isComplete(input.certs) && hasData(input.certs) ? input.certs.data : null;
  if (
    coinAge !== null &&
    createdAt !== null &&
    coinAge <= AGED_COIN_MAX_MS &&
    domainAge > AGED_DOMAIN_MIN_MS &&
    certs !== null &&
    certs.earliest !== null &&
    certs.domain.toLowerCase() === domain.toLowerCase()
  ) {
    const { notBefore, notAfter } = certs.earliest;
    if (notAfter - notBefore >= CERT_MIN_MS && notBefore >= createdAt - CERT_BEFORE_COIN_MS) {
      return {
        state: 'aged_domain',
        siteAgeMs: Math.max(now - notBefore, 0),
        domainYear: new Date(registeredAt).getUTCFullYear(),
        domain,
      };
    }
  }
  return {
    state: 'age',
    ageMs: Math.max(domainAge, 0),
    domain,
  };
}
