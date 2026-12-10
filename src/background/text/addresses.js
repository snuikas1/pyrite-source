import { escapeRegExp } from './fold.js';

const BASE58_CHARS = '1-9A-HJ-NP-Za-km-z';

export function mentionsAddress(text, address) {
  return address !== '' && RegExp(`(?<![${BASE58_CHARS}])${escapeRegExp(address)}(?![${BASE58_CHARS}])`).test(text);
}

export function findAddresses(text) {
  return [
    ...new Set(text.match(RegExp(`(?<![${BASE58_CHARS}])[${BASE58_CHARS}]{32,44}(?![${BASE58_CHARS}])`, 'g')) ?? []),
  ];
}

export function mentionsHandle(text, handle) {
  return handle !== '' && RegExp(`(?<![A-Za-z0-9_])@${escapeRegExp(handle)}(?![A-Za-z0-9_])`, 'i').test(text);
}
