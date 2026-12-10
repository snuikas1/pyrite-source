import { BRIDGE_STATES } from '../shared/deep-protocol.js';

const NO_CLAUDE_STATE = {
  state: 'off',
  detail: null,
  planUsage: null,
};

const isUsageWindowOrNull = (value) =>
  value === null ||
  (typeof value === 'object' &&
    typeof value.utilization === 'number' &&
    Number.isFinite(value.utilization) &&
    typeof value.resetsAt === 'number' &&
    Number.isFinite(value.resetsAt));

export function parseClaudeState(value) {
  if (typeof value !== 'object' || !value) {
    return NO_CLAUDE_STATE;
  }
  const state = value;
  if (!BRIDGE_STATES.includes(state.state)) {
    return NO_CLAUDE_STATE;
  }
  const usage = state.planUsage;
  const planUsage =
    typeof usage === 'object' &&
    usage &&
    typeof usage.status === 'string' &&
    isUsageWindowOrNull(usage.fiveHour ?? null) &&
    isUsageWindowOrNull(usage.sevenDay ?? null)
      ? {
          status: usage.status,
          fiveHour: usage.fiveHour ?? null,
          sevenDay: usage.sevenDay ?? null,
        }
      : null;
  return {
    state: state.state,
    detail: typeof state.detail === 'string' ? state.detail : null,
    planUsage,
  };
}

const CLAUDE_STATE_TEXT = {
  off: 'off',
  warming: 'warming',
  ready: 'ready',
  checking: 'checking',
  auth_needed: 'auth needed',
  error: 'error',
};

export function claudeText(status, on) {
  return on ? CLAUDE_STATE_TEXT[status.state] : 'off';
}

export const DEEP_DEFAULTS = {
  thorough: true,
  fees: true,
};

// the popup's Checks picker (0.3.26): how many checks one press runs (deep-state.js CHECK_MODES)
export const CHECKS_LABELS = {
  one: '1',
  two: '2',
  tiebreak: '1 + tiebreak',
};

export const CHECKS_HINTS = {
  one: 'one check: the fastest',
  two: 'two checks at once, compared',
  tiebreak: 'one check, and a second only when it disagrees with the quick take',
};

export const DEEP_OPTION_LABELS = {
  thorough: 'Thorough (24 lookups)',
  fees: 'Fees on-chain',
};

// the popup's Model and Effort pickers (0.3.2): each button's word
export const MODEL_LABELS = {
  'claude-sonnet-5-5': 'Sonnet',
  'claude-opus-5-5': 'Opus',
  'claude-haiku-5-5': 'Haiku',
};

export const EFFORT_LABELS = {
  low: 'low',
  medium: 'med',
  high: 'high',
  xhigh: 'xhigh',
  max: 'max',
};

export const BOT_VOLUME_LABEL = 'Organic score in the panel';

const NO_HELPER_TEXT =
  "The Claude helper isn't installed. Windows: double-click Install Pyrite.cmd in your Pyrite folder. Mac: run install-mac.sh.";

export function claudeHint(status, on) {
  return on
    ? status.state === 'auth_needed'
      ? 'Log in to Claude Code with your plan (run claude), then switch off and on.'
      : status.state === 'error'
        ? status.detail !== null && /native messaging host not found/i.test(status.detail)
          ? NO_HELPER_TEXT
          : status.detail
        : null
    : null;
}

const percent = (fraction) => `${Math.round(fraction * 100)}%`;

function untilText(ms) {
  const minutes = Math.max(Math.ceil(ms / 6e4), 1);
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  return minutes % 60 == 0 || hours >= 10 ? `${hours} h` : `${hours} h ${minutes % 60} min`;
}

export function planText(usage) {
  if (usage === null) {
    return 'shows after the first Claude check';
  }
  const parts = [];
  if (usage.fiveHour !== null) {
    parts.push(`5-hour ${percent(usage.fiveHour.utilization)}`);
  }
  if (usage.sevenDay !== null) {
    parts.push(`7-day ${percent(usage.sevenDay.utilization)}`);
  }
  if (parts.length === 0) {
    parts.push('no usage figures yet');
  }
  if (usage.status === 'allowed_warning') {
    parts.push('near limit');
  }
  if (usage.status === 'rejected') {
    parts.push('limit reached');
  }
  return parts.join(' · ');
}

export function resetText(usage, now) {
  if (usage === null || usage.status === 'allowed') {
    return null;
  }
  const windows = [usage.fiveHour, usage.sevenDay].filter((window) => window !== null && window.resetsAt > now);
  return windows.length === 0
    ? null
    : `resets in ${untilText(windows.reduce((best, window) => (window.utilization > best.utilization ? window : best)).resetsAt - now)}`;
}

export const NO_KEY_TEXT = 'no key';

export function parseHeliusKey(text) {
  const trimmed = text.trim();
  const key = /[?&]api-key=([^&#\s]+)/i.exec(trimmed)?.[1] ?? trimmed;
  return /^[A-Za-z0-9-]{16,128}$/.test(key) ? key : null;
}

export function modelInfo(state) {
  const info = typeof state === 'object' && state ? state : {};
  return {
    model: typeof info.model === 'string' ? info.model : null,
    effort: typeof info.effort === 'string' ? info.effort : null,
  };
}
