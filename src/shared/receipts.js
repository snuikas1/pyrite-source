import { hasExactKeys, isRecord, matchesPattern } from './guards.js';

const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const X_HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;

const X_STATUS_ID_RE = /^[0-9]{1,20}$/;

const HOSTNAME_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

const SITE_PATH_RE = /^\/[A-Za-z0-9\-._~!$&'()*+,;=:@%/]{0,300}$/;

export function isValidReceipt(receipt) {
  if (!isRecord(receipt)) {
    return false;
  }
  switch (receipt.template) {
    case 'solscan_account':
      return hasExactKeys(receipt, ['template', 'address']) && matchesPattern(MINT_RE, receipt.address);
    // 0.3.3: a coin's page on axiom.trade, by its pool's address (or its mint)
    case 'axiom_pool':
      return hasExactKeys(receipt, ['template', 'address']) && matchesPattern(MINT_RE, receipt.address);
    case 'x_post':
      return (
        hasExactKeys(receipt, ['template', 'handle', 'id']) &&
        matchesPattern(X_HANDLE_RE, receipt.handle) &&
        matchesPattern(X_STATUS_ID_RE, receipt.id)
      );
    case 'x_profile':
      return hasExactKeys(receipt, ['template', 'handle']) && matchesPattern(X_HANDLE_RE, receipt.handle);
    case 'site_page':
      return (
        hasExactKeys(receipt, ['template', 'host', 'path']) &&
        matchesPattern(HOSTNAME_RE, receipt.host) &&
        matchesPattern(SITE_PATH_RE, receipt.path)
      );
    default:
      return false;
  }
}
