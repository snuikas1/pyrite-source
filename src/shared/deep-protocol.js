import { isRecord } from './guards.js';

export const BRIDGE_STATES = ['off', 'warming', 'ready', 'checking', 'auth_needed', 'error'];

export const LOOKUP_LIMITS = [12, 24];

// The quick take (0.3.26): a deep check of this many lookups at this effort, whatever the checks run at. The bridge's
// QUICK_LOOKUPS and QUICK_EFFORT hold the same; a unit test keeps them equal.
export const QUICK_LOOKUPS = 4;

export const QUICK_EFFORT = 'low';

// The models and efforts a deep check may name (0.3.2): the popup's
// Model and Effort pickers. The bridge's DEEP_MODELS and DEEP_EFFORTS hold the same; a unit test keeps them equal.
export const DEEP_MODELS = ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'];

export const DEEP_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

// 'reask' (0.3.0): the bridge asks Claude once more, its answer under the lookup floor or without a pitch fact
export const PROGRESS_KINDS = ['search', 'read', 'reask'];

const isCount = (value) => value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0);

export function parseUsage(usage) {
  return isRecord(usage) &&
    isCount(usage.ms) &&
    isCount(usage.tokensIn) &&
    isCount(usage.tokensOut) &&
    isCount(usage.cacheRead) &&
    isCount(usage.cacheWrite)
    ? {
        ms: usage.ms,
        tokensIn: usage.tokensIn,
        tokensOut: usage.tokensOut,
        cacheRead: usage.cacheRead,
        cacheWrite: usage.cacheWrite,
      }
    : null;
}
