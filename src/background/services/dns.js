import { isRecord } from '../../shared/guards.js';
import { makeFact, unavailableFact } from '../facts/fact.js';
import { parseJson } from '../util/json.js';

export function startBudget(ctx, ms) {
  const until = ctx.now() + ms;
  return {
    left: () => Math.max(0, until - ctx.now()),
    expired: () => ctx.now() >= until,
  };
}

const DNS_MS = 3e3;

const DNS_NOERROR = 0;

const DNS_NXDOMAIN = 3;

const DNS_TYPE_A = 1;

const DNS_TYPE_AAAA = 28;

export async function checkDns(domain, ctx) {
  const budget = startBudget(ctx, DNS_MS);
  const host = domain.trim().toLowerCase().replace(/\.$/, '');
  const a = await dnsQuery(host, DNS_TYPE_A, ctx, budget);
  if ('reason' in a) {
    return unavailableFact('dns', a.reason, ctx.now());
  }
  const nxdomain = a.status === DNS_NXDOMAIN;
  if (nxdomain || a.addresses.length > 0) {
    return makeFact(
      'dns',
      {
        domain: host,
        nxdomain,
        a: a.addresses,
      },
      ctx.now(),
    );
  }
  const aaaa = await dnsQuery(host, DNS_TYPE_AAAA, ctx, budget);
  return 'reason' in aaaa
    ? makeFact(
        'dns',
        {
          domain: host,
          nxdomain,
          a: [],
        },
        ctx.now(),
        {
          partial: aaaa.reason,
        },
      )
    : makeFact(
        'dns',
        {
          domain: host,
          nxdomain,
          a: aaaa.addresses,
        },
        ctx.now(),
      );
}

async function dnsQuery(host, type, ctx, budget) {
  const res = await ctx.fetch(
    `https://dns.google/resolve?name=${encodeURIComponent(host)}&type=${type === DNS_TYPE_A ? 'A' : 'AAAA'}`,
    {
      timeoutMs: budget.left(),
    },
  );
  if (!res.ok) {
    return {
      reason: res.reason,
    };
  }
  const json = parseJson(res.body);
  if (res.status !== 200 || !isRecord(json) || typeof json.Status !== 'number') {
    return {
      reason: 'bad response',
    };
  }
  if (json.Status !== DNS_NOERROR && json.Status !== DNS_NXDOMAIN) {
    return {
      reason: 'unreachable',
    };
  }
  const addresses = (Array.isArray(json.Answer) ? json.Answer : [])
    .filter((answer) => isRecord(answer) && answer.type === type && typeof answer.data === 'string')
    .map((answer) => answer.data);
  return {
    status: json.Status,
    addresses,
  };
}
