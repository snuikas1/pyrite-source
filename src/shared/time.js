const MINUTE_MS = 6e4;

export const HOUR_MS = 60 * MINUTE_MS;

export const DAY_MS = 24 * HOUR_MS;

export const TTL_MS = {
  chain: 5 * MINUTE_MS,
  web: 30 * MINUTE_MS,
  domain: 24 * HOUR_MS,
};

export const WEEK_MS = 7 * DAY_MS;
