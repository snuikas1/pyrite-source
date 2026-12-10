import { isPublicKey } from '../shared/base58.js';

const SCAN_ID_RE = /^[A-Za-z0-9-]{1,64}$/;

export function isPortMessage(message) {
  if (typeof message !== 'object' || !message) {
    return false;
  }
  const msg = message;
  // the axiom.trade tab's tick every few minutes (0.3.0): the scoreboard's prices
  if (msg.type === 'tick') {
    return true;
  }
  // the popup's launchpad check of the site in the open tab (0.3.30): that tab's id and address, as the popup read them
  if (msg.type === 'launchpad_tab') {
    return Number.isSafeInteger(msg.tabId) && typeof msg.url === 'string' && msg.url.length <= 2048;
  }
  return msg.type === 'deep_cancel'
    ? typeof msg.mint === 'string' && isPublicKey(msg.mint)
    : typeof msg.scanId !== 'string' || !SCAN_ID_RE.test(msg.scanId)
      ? false
      : msg.type === 'deep' ||
        // the name check's button (0.3.18)
        msg.type === 'name' ||
        // the launchpad check's button (0.3.30)
        msg.type === 'launchpad' ||
        (msg.type === 'coin' &&
          typeof msg.address === 'string' &&
          isPublicKey(msg.address) &&
          (msg.fresh === undefined || typeof msg.fresh === 'boolean'));
}
