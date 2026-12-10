import { isPublicKey } from './base58.js';
import { DEEP_EFFORTS, DEEP_MODELS } from './deep-protocol.js';

export const DEEP_KEY_PREFIX = 'deep.';

export const deepKey = (mint) => `${DEEP_KEY_PREFIX}${mint}`;

// the name check (0.3.18): each coin's answer, kept in the session as the deep check's is
export const NAME_KEY_PREFIX = 'name.';

export const nameKey = (mint) => `${NAME_KEY_PREFIX}${mint}`;

// the launchpad check (0.3.30): a coin's, kept in the session per coin as the name check's is, and the popup's check of
// the site in the open tab under its own key
export const LAUNCHPAD_KEY_PREFIX = 'lp.';

export const launchpadKey = (mint) => `${LAUNCHPAD_KEY_PREFIX}${mint}`;

export const LAUNCHPAD_TAB_KEY = `${LAUNCHPAD_KEY_PREFIX}tab`;

export const SCAN_LOG_KEY = 'scan.log';

export const SCAN_PLACE_KEY = 'scan.place';

export function parseLog(list) {
  return Array.isArray(list)
    ? list.filter((entry) => typeof entry === 'object' && !!entry && typeof entry.mint === 'string')
    : [];
}

export const CLAUDE_ON_KEY = 'claudeOn';

export const isClaudeOn = (value) => value !== false;

export const DEEP_OPTION_KEYS = {
  thorough: 'deepThorough',
  fees: 'deepFees',
};

export function deepOptions(stored) {
  return {
    thorough: stored[DEEP_OPTION_KEYS.thorough] !== false,
    fees: true,
  };
}

export const lookupLimit = (options) => (options.thorough ? 24 : 12);

// The popup's Model and Effort picks (0.3.2). Unset, the deep check runs on the bridge's own defaults: the model
// config.json names and effort high.
export const DEEP_MODEL_KEY = 'deepModel';

export const DEEP_EFFORT_KEY = 'deepEffort';

export function deepPicks(stored) {
  return {
    model: DEEP_MODELS.includes(stored[DEEP_MODEL_KEY]) ? stored[DEEP_MODEL_KEY] : null,
    effort: DEEP_EFFORTS.includes(stored[DEEP_EFFORT_KEY]) ? stored[DEEP_EFFORT_KEY] : null,
  };
}

// The picks a deep request carries: only those the bridge says it offers (its state message's models and efforts),
// so a bridge from before 0.3.2 is never sent a field it would refuse
export function offeredPicks(picks, offers) {
  return {
    model: picks.model !== null && offers.models?.includes(picks.model) ? picks.model : null,
    effort: picks.effort !== null && offers.efforts?.includes(picks.effort) ? picks.effort : null,
  };
}

// What the next deep check will carry (0.3.11): its lookup limit and the popup's Model and Effort picks, read from
// these keys. The background tells the bridge at connect and on every change, so its warm spare is started for that
// check; the check itself still sends its own, as offeredPicks allows.
export const DEEP_PICK_KEYS = [DEEP_OPTION_KEYS.thorough, DEEP_MODEL_KEY, DEEP_EFFORT_KEY];

export function nextPicks(stored) {
  return {
    lookups: lookupLimit(deepOptions(stored)),
    ...deepPicks(stored),
  };
}

// How many checks a press runs (0.3.26): the popup's Checks row, 'one' until another is picked (deep-state.js CHECK_MODES)
export const DEEP_CHECKS_KEY = 'deepChecks';

export const checksMode = (value) => (value === 'two' || value === 'tiebreak' ? value : 'one');

export const BOT_VOLUME_KEY = 'botVolume';

export const isBotVolumeOn = (value) => value !== false;

export const HELIUS_KEY_KEY = 'heliusKey';

export const POPUP_SCAN_KEY = 'popup.scan';

export function parsePopupScan(value) {
  if (typeof value !== 'object' || !value) {
    return null;
  }
  const scan = value;
  return typeof scan.address === 'string' &&
    isPublicKey(scan.address) &&
    typeof scan.scanId === 'string' &&
    (scan.mint === null || typeof scan.mint === 'string') &&
    Array.isArray(scan.rows) &&
    typeof scan.ended === 'boolean' &&
    typeof scan.failed === 'boolean' &&
    (scan.updatedAt === null || typeof scan.updatedAt === 'number') &&
    (scan.bots === undefined || typeof scan.bots === 'string')
    ? scan
    : null;
}

export const PILL_POSITION_KEY = 'pill.position';
