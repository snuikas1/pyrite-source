import { checkingText, slot1Text, slot2Text } from '../../shared/pill-text.js';
import { pillModel } from '../../shared/pill.js';
import { shortAddress } from '../../shared/reasons.js';
import { SCAN_LOG_KEY, parseLog } from '../../shared/storage.js';

export function placeFor(stored, scanId) {
  if (typeof stored !== 'object' || !stored) {
    return null;
  }
  const record = stored;
  return record.scanId === scanId && typeof record.place === 'object' && record.place !== null ? record.place : null;
}

// 0.3.20: `name`, the coin's name as `ticker` is its ticker, for the name check (never in the log's entry)
export const newRecord = () => ({
  ticker: null,
  name: null,
  host: null,
  launchpad: null,
  errors: [],
});

function pillText(mint, rows, status) {
  const model = pillModel(shortAddress(mint), rows, status);
  return model.phase === 'reset'
    ? checkingText(model.shortCa)
    : `${slot1Text(model.slot1)} | ${slot2Text(model.slot2)}`;
}

export function logEntry(scan) {
  const record = scan.record;
  // 0.3.6 (item 12): a scan that ended with no result is logged too, its pill text saying why ("not a coin", "stopped:
  // another scan started") instead of "checking …"
  const noResult = scan.note !== undefined && scan.note !== null && !scan.rows.some((row) => row.row === 'site');
  return {
    at: new Date(scan.at).toISOString(),
    host: record.host,
    mint: scan.mint,
    ticker: record.ticker,
    pill: noResult
      ? scan.note
      : pillText(scan.mint, scan.rows, {
          ended: true,
          failed: scan.failed,
        }),
    slot1Ms: scan.slot1Ms,
    errors: [...new Set(record.errors)],
    place: scan.place,
    launchpad: record.launchpad,
  };
}

let logQueue = Promise.resolve();

// A scan's entry again, once a later stage changed it (0.3.3: the first coin's picture, after the scan's end): the
// entry with the same time and coin is replaced; nothing happens when it is no longer in the log.
export function reviseLog(storage, was, entry) {
  logQueue = logQueue
    .then(async () => {
      const log = parseLog((await storage.get(SCAN_LOG_KEY))[SCAN_LOG_KEY]);
      const at = log.findLastIndex((old) => old.at === was.at && old.mint === was.mint);
      if (at !== -1) {
        log[at] = entry;
        await storage.set({
          [SCAN_LOG_KEY]: log,
        });
      }
    })
    .catch(() => {});
  return logQueue;
}

// 0.3.6 (item 13): a scan in progress leaves a marker in session storage (scan.running.<scanId>) until it ends, so the
// log keeps an entry for a scan the browser stopped with its service worker: on the next start, each marker another
// worker left becomes "stopped: Pyrite restarted mid-scan" (index.js). Session storage outlives the worker, not the
// browser.
export const RUNNING_KEY_PREFIX = 'scan.running.';

export const RESTARTED = 'stopped: Pyrite restarted mid-scan';

// this worker's start, on every marker it writes: a marker with another start is a stopped worker's
export const WORKER_STARTED = Date.now();

// the markers another worker left in session storage (all: its whole content), oldest first: their keys, to remove, and
// their log entries
export function restartedScans(all, worker = WORKER_STARTED) {
  const stopped = Object.entries(typeof all === 'object' && all !== null ? all : {})
    .filter(([key, marker]) => key.startsWith(RUNNING_KEY_PREFIX) && typeof marker === 'object' && marker !== null && marker.worker !== worker)
    .sort((a, b) => (a[1].at ?? 0) - (b[1].at ?? 0));
  return { keys: stopped.map(([key]) => key), entries: stopped.map(([, marker]) => restartedEntry(marker)) };
}

export function restartedEntry(marker) {
  return {
    at: new Date(typeof marker.at === 'number' ? marker.at : Date.now()).toISOString(),
    host: null,
    mint: typeof marker.address === 'string' ? marker.address : '',
    ticker: null,
    pill: RESTARTED,
    slot1Ms: null,
    errors: [RESTARTED],
    place: null,
    launchpad: null,
  };
}

export function appendLog(storage, entry) {
  logQueue = logQueue
    .then(async () => {
      const log = parseLog((await storage.get(SCAN_LOG_KEY))[SCAN_LOG_KEY]);
      log.push(entry);
      await storage.set({
        [SCAN_LOG_KEY]: log.slice(-200),
      });
    })
    .catch(() => {});
  return logQueue;
}
