import { isPublicKey } from '../../shared/base58.js';

export const CODE_ADDRESS_RE = /(?<![A-Za-z0-9])[1-9A-HJ-NP-Za-km-z]{32,44}(?![A-Za-z0-9])/g;

const DATA_URI_RE = /data:[\w/+.-]+;base64,[A-Za-z0-9+/=]+/g;

export function findKeys(text) {
  const found = new Set();
  for (const match of text.replace(DATA_URI_RE, ' ').matchAll(CODE_ADDRESS_RE)) {
    if (isPublicKey(match[0])) {
      found.add(match[0]);
    }
  }
  return [...found];
}
