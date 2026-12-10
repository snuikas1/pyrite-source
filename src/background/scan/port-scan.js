import { stageRows } from '../../shared/rows.js';
import {
  BOT_VOLUME_KEY,
  HELIUS_KEY_KEY,
  SCAN_PLACE_KEY,
  isBotVolumeOn,
} from '../../shared/storage.js';
import { factStore, localStore, scanCtx } from '../state.js';
import { writeOnlyStore } from './fact-cache.js';
import { RUNNING_KEY_PREFIX, WORKER_STARTED, appendLog, logEntry, newRecord, placeFor, reviseLog } from './log.js';
import { runScan } from './run-scan.js';
import { STEPS } from './steps.js';
import { browser } from 'wxt/browser';

// scans running now (0.3.0): the verdict scoreboard looks up prices only when none is
let running = 0;

export const scansRunning = () => running;

export async function runPortScan(address, scanId, fresh, fromPopup, isCurrent, send, record) {
  // counted from here to its end message (no extra await, so its timing stays 0.2.23's)
  running++;
  let failed = true;
  const log = newRecord();
  const startedAt = Date.now();
  let rows = [];
  // the rows by stage (0.3.10: a stage can come again)
  const merge = stageRows();
  let mint = address;
  let staged = false;
  let slot1Ms = null;
  // the scan log's entry once written, and how to write it again from new rows (0.3.3: a stage after the scan's end)
  let logged = null;
  // 0.3.6 (item 12): why a scan ended with no result
  let note;
  // 0.3.6 (item 13): the scan's marker, so a scan the browser stops with the service worker still gets its log entry
  const runningKey = `${RUNNING_KEY_PREFIX}${scanId}`;
  void browser.storage.session.set({ [runningKey]: { address, at: startedAt, fromPopup, worker: WORKER_STARTED } }).catch(() => {});
  const forward = (msg) => {
    if (msg.type === 'stage') {
      staged = true;
      mint = msg.message.mint;
      rows = merge(msg.message);
      record.mint = mint;
      record.ticker = log.ticker;
      record.name = log.name;
      // 0.3.30: the coin's launchpad, launch platform and pool, for the launchpad check
      record.launchpad = log.launchpad;
      record.platform = log.platform ?? null;
      record.pool = log.pool ?? null;
      if (msg.message.stage === 'site') {
        slot1Ms ??= Date.now() - startedAt;
      }
      if (logged !== null) {
        const entry = logged.make(rows);
        if (JSON.stringify(entry) !== JSON.stringify(logged.entry)) {
          void reviseLog(localStore, logged.entry, entry);
          logged.entry = entry;
        }
      }
    }
    send(msg);
  };
  try {
    const stored = await localStore.get([HELIUS_KEY_KEY, BOT_VOLUME_KEY]);
    const heliusKey = stored[HELIUS_KEY_KEY];
    const opts = {
      engine: STEPS,
      ctx: {
        ...scanCtx,
        heliusKey: typeof heliusKey === 'string' && heliusKey !== '' ? heliusKey : null,
      },
      evidence: fresh ? writeOnlyStore(factStore) : factStore,
      record: log,
      bots: isBotVolumeOn(stored[BOT_VOLUME_KEY]),
      bundle: (bundle, story, extras) => {
        record.bundle = bundle;
        record.story = story;
        record.extras = extras;
        // 0.3.10 review: the coin's ticker as the bundle was made (the whole coin's, once Jupiter's coin read is in);
        // 0.3.20: its name the same way
        record.ticker = log.ticker;
        record.name = log.name;
      },
    };
    ({ failed, note } = await runScan(
      address,
      scanId,
      opts,
      (message) =>
        forward({
          type: 'stage',
          message,
        }),
      isCurrent,
    ));
  } catch (error) {
    log.errors.push(`scan stopped: ${String(error?.message ?? error).slice(0, 120)}`);
  }
  running--;
  send({
    type: 'end',
    scanId,
    failed,
  });
  void browser.storage.session.remove(runningKey).catch(() => {});
  // 0.3.6 (item 12): a scan that ended with no stage and no failure is logged too, saying why
  if (!staged && !failed) {
    note ??= isCurrent() ? 'no result' : 'stopped: another scan started';
  }
  if (failed && log.errors.length === 0) {
    log.errors.push('scan failed');
  }
  const place = fromPopup
    ? null
    : placeFor((await localStore.get(SCAN_PLACE_KEY).catch(() => ({})))[SCAN_PLACE_KEY], scanId);
  const at = Date.now();
  const make = (rowsNow) =>
    logEntry({
      at,
      mint,
      rows: rowsNow,
      failed,
      slot1Ms,
      record: log,
      place,
      note,
    });
  logged = { make, entry: make(rows) };
  await appendLog(localStore, logged.entry);
}
