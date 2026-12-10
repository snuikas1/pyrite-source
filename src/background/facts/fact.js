import { isValidReceipt } from '../../shared/receipts.js';
import { TTL_MS } from '../../shared/time.js';

const FACT_KIND = {
  coin: 'indexer',
  mint: 'chain',
  accounts: 'chain',
  pump_curve: 'chain',
  lp: 'chain',
  fees: 'chain',
  fee_trail: 'chain',
  dns: 'dns',
  domain_age: 'registry',
  certs: 'cert',
  site_page: 'html',
  site_code: 'code',
  x_profile: 'x',
  x_timeline: 'x',
  x_status: 'x',
  x_pinned: 'x',
  x_handle_pair: 'x',
};

const FACT_TTL_MS = {
  coin: TTL_MS.web,
  mint: TTL_MS.chain,
  accounts: TTL_MS.chain,
  pump_curve: TTL_MS.chain,
  lp: TTL_MS.chain,
  fees: TTL_MS.chain,
  fee_trail: TTL_MS.chain,
  dns: TTL_MS.web,
  domain_age: TTL_MS.domain,
  certs: TTL_MS.domain,
  site_page: TTL_MS.web,
  site_code: TTL_MS.web,
  x_profile: TTL_MS.web,
  x_timeline: TTL_MS.web,
  x_status: TTL_MS.web,
  x_pinned: TTL_MS.web,
  x_handle_pair: TTL_MS.web,
};

export function makeFact(fact, data, fetchedAt, options = {}) {
  const source = options.partial
    ? {
        status: 'partial',
        reason: options.partial,
        fetchedAt,
        ttlMs: FACT_TTL_MS[fact],
      }
    : {
        status: 'complete',
        fetchedAt,
        ttlMs: FACT_TTL_MS[fact],
      };
  return {
    fact,
    kind: FACT_KIND[fact],
    source,
    data,
    receipts: options.receipts ?? [],
  };
}

export function unavailableFact(fact, reason, fetchedAt) {
  const source = {
    status: 'unavailable',
    reason,
    fetchedAt,
    ttlMs: 0,
  };
  return {
    fact,
    kind: FACT_KIND[fact],
    source,
    data: null,
    receipts: [],
  };
}

export function hasData(fact) {
  return fact.data !== null;
}

export function dedupeReceipts(receipts) {
  const seen = new Set();
  return receipts.filter((receipt) => {
    const key = JSON.stringify(receipt);
    return !isValidReceipt(receipt) || seen.has(key) ? false : (seen.add(key), true);
  });
}

export function isComplete(fact) {
  return fact?.source.status === 'complete';
}
