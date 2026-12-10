import { parseDeepState } from '../shared/deep-state.js';
import { parseLaunchpadState } from '../shared/launchpad-state.js';
import { parseNameState } from '../shared/name-state.js';

export function isBackgroundMessage(message) {
  if (typeof message !== 'object' || !message) {
    return false;
  }
  const msg = message;
  if (msg.type === 'end') {
    return typeof msg.scanId === 'string' && typeof msg.failed === 'boolean';
  }
  if (msg.type === 'deep') {
    return typeof msg.mint === 'string' && (msg.deep === null || parseDeepState(msg.deep) !== null);
  }
  // the name check's state (0.3.18)
  if (msg.type === 'name') {
    return typeof msg.mint === 'string' && (msg.name === null || parseNameState(msg.name) !== null);
  }
  // the launchpad check's state (0.3.30)
  if (msg.type === 'launchpad') {
    return typeof msg.mint === 'string' && (msg.launchpad === null || parseLaunchpadState(msg.launchpad) !== null);
  }
  // the deep-check hotkey (0.3.0)
  if (msg.type === 'hotkey') {
    return true;
  }
  if (msg.type !== 'stage' || typeof msg.message !== 'object' || msg.message === null) {
    return false;
  }
  const data = msg.message;
  return (
    typeof data.mint === 'string' &&
    typeof data.scanId === 'string' &&
    typeof data.stage === 'string' &&
    Array.isArray(data.rows) &&
    (data.bots === undefined || typeof data.bots === 'string')
  );
}
