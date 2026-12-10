import { isRecord } from '../../shared/guards.js';
import { makeFact, unavailableFact } from '../facts/fact.js';
import { parseJson, parseTime } from '../util/json.js';

const CERTS_MS = 5e3;

const CERTS_CAP = 100;

export async function checkCerts(domain, ctx) {
  const host = domain.trim().toLowerCase().replace(/\.$/, '');
  const res = await ctx.fetch(
    `https://api.certspotter.com/v1/issuances?domain=${encodeURIComponent(host)}&include_subdomains=true&expand=dns_names`,
    {
      timeoutMs: CERTS_MS,
    },
  );
  const now = ctx.now();
  if (!res.ok) {
    return unavailableFact('certs', res.reason, now);
  }
  const list = parseJson(res.body);
  if (res.status !== 200 || !Array.isArray(list)) {
    return unavailableFact('certs', 'bad response', now);
  }
  let earliest = null;
  for (const cert of list) {
    if (
      !isRecord(cert) ||
      (Array.isArray(cert.dns_names) &&
        !cert.dns_names.some(
          (name) =>
            typeof name === 'string' &&
            ((name = name.toLowerCase().replace(/\.$/, '')),
            name === host || name === `www.${host}` || name === `*.${host}`),
        ))
    ) {
      continue;
    }
    const notBefore = parseTime(cert.not_before);
    const notAfter = parseTime(cert.not_after);
    if (!(notBefore === null || notAfter === null || notAfter <= now)) {
      if (earliest === null || notBefore < earliest.notBefore) {
        earliest = {
          notBefore,
          notAfter,
        };
      }
    }
  }
  return makeFact(
    'certs',
    {
      domain: host,
      earliest,
    },
    now,
    list.length >= CERTS_CAP
      ? {
          partial: 'capped',
        }
      : {},
  );
}
