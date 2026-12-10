import { BRIDGE_STATES, PROGRESS_KINDS } from '../../shared/deep-protocol.js';
import { isOneOf, isRecord } from '../../shared/guards.js';

export const NATIVE_HOST = 'com.pyrite.bridge';

export const BRIDGE_LIMITS = {
  idChars: 100,
  frameBytes: 1048576,
  evidenceBytes: 51200,
};

export const EVIDENCE_BYTES = {
  total: 30720,
  html: 12288,
  code: 6144,
  x: 10240,
  chain: 2048,
};

const ITEM_LISTS = ['facts'];

// a name check's lookups (0.3.18): it is never asked again
const NAME_PROGRESS_KINDS = ['search', 'read'];

export function isBridgeMessage(message) {
  if (!isRecord(message)) {
    return false;
  }
  switch (message.type) {
    case 'state':
      return (
        isOneOf(BRIDGE_STATES, message.state) &&
        (message.detail === null || typeof message.detail === 'string') &&
        isOptionalString(message.model) &&
        isOptionalString(message.effort) &&
        isOptionalStrings(message.models) &&
        isOptionalStrings(message.efforts) &&
        (message.name === undefined || typeof message.name === 'boolean') &&
        // 0.3.30: whether the bridge offers the launchpad check
        (message.launchpad === undefined || typeof message.launchpad === 'boolean')
      );
    case 'deep_result':
      return (
        isDeepId(message.id) &&
        'structured_output' in message &&
        (message.planUsage === undefined || isPlanUsage(message.planUsage)) &&
        // 0.3.26: the answer's addresses the bridge saw (the link guard), as the name check's
        isOptionalStrings(message.seen)
      );
    // the name check's answer (0.3.18): the answer's addresses the bridge saw (`seen`) beside it
    case 'name_result':
      return (
        isDeepId(message.id) &&
        'structured_output' in message &&
        (message.planUsage === undefined || isPlanUsage(message.planUsage)) &&
        isOptionalStrings(message.seen)
      );
    // the launchpad check's answer (0.3.30), as the name check's
    case 'launchpad_result':
      return (
        isDeepId(message.id) &&
        'structured_output' in message &&
        (message.planUsage === undefined || isPlanUsage(message.planUsage)) &&
        isOptionalStrings(message.seen)
      );
    case 'failed':
      return isDeepId(message.id) && typeof message.reason === 'string';
    case 'deep_progress':
      return isDeepId(message.id) && isOneOf(PROGRESS_KINDS, message.kind) && typeof message.text === 'string';
    case 'name_progress':
    case 'launchpad_progress':
      return isDeepId(message.id) && isOneOf(NAME_PROGRESS_KINDS, message.kind) && typeof message.text === 'string';
    case 'deep_item':
      return (
        isDeepId(message.id) &&
        isOneOf(ITEM_LISTS, message.list) &&
        Number.isSafeInteger(message.index) &&
        message.index >= 0 &&
        'item' in message
      );
    default:
      return false;
  }
}

const isOptionalString = (value) => value == null || typeof value === 'string';

// the models and efforts a bridge offers (0.3.2); a bridge from before names none
const isOptionalStrings = (value) => value == null || (Array.isArray(value) && value.every((v) => typeof v === 'string'));

function isDeepId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= BRIDGE_LIMITS.idChars;
}

function isUsageWindow(window) {
  return isRecord(window) && Number.isFinite(window.utilization) && Number.isFinite(window.resetsAt);
}

function isPlanUsage(usage) {
  return (
    isRecord(usage) &&
    typeof usage.status === 'string' &&
    (usage.fiveHour === null || isUsageWindow(usage.fiveHour)) &&
    (usage.sevenDay === null || isUsageWindow(usage.sevenDay))
  );
}
