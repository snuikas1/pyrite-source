import { isRecord } from '../../shared/guards.js';
import { makeFact, unavailableFact } from '../facts/fact.js';
import { parseJson, parseTime, stringOrNull } from '../util/json.js';
import { startBudget } from './dns.js';
import { parse } from 'tldts';

const RDAP_MS = 4e3;

const RDAP_BOOTSTRAP_URL = 'https://data.iana.org/rdap/dns.json';

const RDAP_BOOTSTRAP_KEY = 'rdap.bootstrap';

const RDAP_BOOTSTRAP_TTL_MS = 6048e5;

const RDAP_FALLBACK_SERVERS = {
  io: 'https://rdap.identitydigital.services/rdap/',
  me: 'https://rdap.identitydigital.services/rdap/',
  sh: 'https://rdap.identitydigital.services/rdap/',
  ac: 'https://rdap.identitydigital.services/rdap/',
  ag: 'https://rdap.identitydigital.services/rdap/',
  co: 'https://rdap.registry.co/co/',
  us: 'https://rdap.nic.us/',
  so: 'https://rdap.nic.so/',
};

export async function checkDomainAge(domain, ctx) {
  const budget = startBudget(ctx, RDAP_MS);
  const info = parse(domain.trim().toLowerCase().replace(/\.$/, ''), {
    allowPrivateDomains: true,
  });
  if (info.isIp || info.isPrivate || !info.isIcann || info.domain === null) {
    return unavailableFact('domain_age', 'refused host', ctx.now());
  }
  const registrable = info.domain;
  const tld = registrable.slice(registrable.lastIndexOf('.') + 1);
  const bootstrap = await rdapBootstrap(ctx, budget);
  if ('reason' in bootstrap) {
    return unavailableFact('domain_age', bootstrap.reason, ctx.now());
  }
  const server = bootstrap.servers[tld] ?? RDAP_FALLBACK_SERVERS[tld];
  if (server === undefined) {
    return makeFact(
      'domain_age',
      {
        domain: registrable,
        outcome: 'no_rdap',
        tld,
      },
      ctx.now(),
    );
  }
  if (budget.expired()) {
    return unavailableFact('domain_age', 'timeout', ctx.now());
  }
  const res = await ctx.fetch(`${server}domain/${encodeURIComponent(registrable)}`, {
    timeoutMs: budget.left(),
  });
  const now = ctx.now();
  if (!res.ok) {
    return unavailableFact('domain_age', res.reason, now);
  }
  const serverHost = new URL(res.url).hostname;
  if (res.status === 404) {
    return makeFact(
      'domain_age',
      {
        domain: registrable,
        outcome: 'not_found',
        server: serverHost,
      },
      now,
    );
  }
  const json = parseJson(res.body);
  if (res.status !== 200 || !isRecord(json) || !Array.isArray(json.events)) {
    return unavailableFact('domain_age', 'bad response', now);
  }
  const registration = json.events.find((event) => isRecord(event) && event.eventAction === 'registration');
  return makeFact(
    'domain_age',
    {
      domain: registrable,
      outcome: 'registered',
      registeredAt: isRecord(registration) ? parseTime(registration.eventDate) : null,
      server: serverHost,
    },
    now,
  );
}

async function rdapBootstrap(ctx, budget) {
  const stored = await ctx.store.get(RDAP_BOOTSTRAP_KEY).then(
    (got) => got[RDAP_BOOTSTRAP_KEY],
    () => undefined,
  );
  const cached = isBootstrap(stored) ? stored : null;
  if (cached && ctx.now() - cached.fetchedAt < RDAP_BOOTSTRAP_TTL_MS) {
    return cached;
  }
  const res = await ctx.fetch(RDAP_BOOTSTRAP_URL, {
    timeoutMs: budget.left(),
  });
  const servers = res.ok && res.status === 200 ? parseBootstrap(parseJson(res.body)) : null;
  if (servers === null) {
    return (
      cached ?? {
        reason: res.ok ? 'bad response' : res.reason,
      }
    );
  }
  const fresh = {
    fetchedAt: ctx.now(),
    servers,
  };
  await ctx.store
    .set({
      [RDAP_BOOTSTRAP_KEY]: fresh,
    })
    .catch(() => undefined);
  return fresh;
}

function parseBootstrap(json) {
  if (!isRecord(json) || !Array.isArray(json.services)) {
    return null;
  }
  const servers = {};
  for (const service of json.services) {
    if (!Array.isArray(service) || !Array.isArray(service[0]) || !Array.isArray(service[1])) {
      continue;
    }
    const urls = service[1].map(stringOrNull).filter((url) => url !== null);
    const server =
      urls.find((url) => url.startsWith('https://')) ??
      urls.find((url) => url.startsWith('http://'))?.replace(/^http:/, 'https:');
    if (server !== undefined) {
      for (const tld of service[0]) {
        if (typeof tld === 'string') {
          servers[tld.toLowerCase()] = server.endsWith('/') ? server : `${server}/`;
        }
      }
    }
  }
  return Object.keys(servers).length > 0 ? servers : null;
}

function isBootstrap(value) {
  return isRecord(value) && typeof value.fetchedAt === 'number' && isRecord(value.servers);
}
