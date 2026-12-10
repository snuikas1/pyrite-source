import { stageRows } from '../shared/rows.js';
import { LAUNCHPAD_KEY_PREFIX, LAUNCHPAD_TAB_KEY, POPUP_SCAN_KEY, launchpadKey } from '../shared/storage.js';
import { cancelDeep, runDeep, storedDeep } from './deep/run.js';
import { runLaunchpad, storedLaunchpad } from './launchpad/run.js';
import { runName, storedName } from './name/run.js';
import { isPortMessage } from './port-messages.js';
import { runPortScan } from './scan/port-scan.js';
import { scoreboardTick } from './scoreboard-tick.js';
import { bridge } from './state.js';
import { browser } from 'wxt/browser';

// The deep-check hotkey (0.3.0): the manifest's `deep-check` command reaches the background with the tab it was pressed
// in, and goes to that tab's page port as { type: 'hotkey' }. The page decides what it means (scan-controller.js).
const pagePorts = new Map();

// the coin each axiom.trade tab's page is on (0.3.30): the popup's launchpad check of the open tab checks that coin's
// launchpad when the tab is on one
const pageRecords = new Map();

export function onHotkey(command, tab) {
  if (command === 'deep-check' && typeof tab?.id === 'number') {
    const viaPort = pagePorts.get(tab.id);
    if (viaPort !== undefined) {
      return viaPort();
    }
    // 0.3.25: no page port from that tab (this worker started after the browser stopped the last one, which took every
    // port with it): the press goes to the tab as a one-off message, and its page reads the coin again (the content
    // script's listener; a tab without Pyrite's page has none, and nothing happens)
    try {
      void browser.tabs
        ?.sendMessage(tab.id, {
          type: 'hotkey',
        })
        ?.catch(() => {});
    } catch {}
  }
}

export function onPagePort(port) {
  let currentScan = null;
  let currentRecord = null;
  let lastMint = null;
  let closed = false;
  const sendDeep = (mint, deep) => {
    if (!closed) {
      port.postMessage({
        type: 'deep',
        mint,
        deep,
      });
    }
  };
  // the name check (0.3.18): each coin's, as the deep check's
  const sendName = (mint, name) => {
    if (!closed) {
      port.postMessage({
        type: 'name',
        mint,
        name,
      });
    }
  };
  // the launchpad check (0.3.30): each coin's, as the name check's
  const sendLaunchpad = (key, launchpad) => {
    if (!closed && key.startsWith(LAUNCHPAD_KEY_PREFIX) && key !== LAUNCHPAD_TAB_KEY) {
      port.postMessage({
        type: 'launchpad',
        mint: key.slice(LAUNCHPAD_KEY_PREFIX.length),
        launchpad,
      });
    }
  };
  const tabId = port.sender?.tab?.id;
  const hotkey = () => {
    if (!closed) {
      port.postMessage({
        type: 'hotkey',
      });
    }
  };
  const recordNow = () => currentRecord;
  if (typeof tabId === 'number') {
    pagePorts.set(tabId, hotkey);
    pageRecords.set(tabId, recordNow);
  }
  port.onDisconnect.addListener(() => {
    closed = true;
    currentScan = null;
    if (pagePorts.get(tabId) === hotkey) {
      pagePorts.delete(tabId);
    }
    if (pageRecords.get(tabId) === recordNow) {
      pageRecords.delete(tabId);
    }
  });
  port.onMessage.addListener((message) => {
    if (!isPortMessage(message)) {
      return;
    }
    if (message.type === 'tick') {
      return void scoreboardTick();
    }
    if (message.type === 'deep_cancel') {
      return cancelDeep(message.mint);
    }
    if (message.type === 'deep') {
      if (currentRecord !== null && message.scanId === currentRecord.scanId) {
        void runDeep(currentRecord, sendDeep).catch(() => {});
      }
      return;
    }
    if (message.type === 'name') {
      if (currentRecord !== null && message.scanId === currentRecord.scanId) {
        void runName(currentRecord, sendName);
      }
      return;
    }
    if (message.type === 'launchpad') {
      if (currentRecord !== null && message.scanId === currentRecord.scanId && currentRecord.mint !== null) {
        void runLaunchpad({ key: launchpadKey(currentRecord.mint), record: currentRecord }, sendLaunchpad);
      }
      return;
    }
    if (message.type === 'launchpad_tab') {
      return;
    }
    const scanId = message.scanId;
    currentScan = scanId;
    const isCurrent = () => currentScan === scanId;
    const record = {
      scanId,
      mint: message.address,
      ticker: null,
      // 0.3.20: the coin's name, copied from the scan as its ticker is (port-scan.js), for the name check
      name: null,
      bundle: null,
      story: null,
      extras: null,
    };
    currentRecord = record;
    runPortScan(
      message.address,
      scanId,
      message.fresh === true,
      false,
      isCurrent,
      (msg) => {
        if (isCurrent() && (port.postMessage(msg), msg.type === 'stage' && msg.message.mint !== lastMint)) {
          const mint = (lastMint = msg.message.mint);
          storedDeep(mint).then((deep) => {
            if (deep !== null && isCurrent()) {
              sendDeep(mint, deep);
            }
          });
          storedName(mint).then((name) => {
            if (name !== null && isCurrent()) {
              sendName(mint, name);
            }
          });
          storedLaunchpad(mint).then((launchpad) => {
            if (launchpad !== null && isCurrent()) {
              sendLaunchpad(launchpadKey(mint), launchpad);
            }
          });
        }
      },
      record,
    ).then(() => void scoreboardTick());
  });
}

export let popupScanId = null;

let popupRecord = null;

export function onPopupPort(port) {
  port.onMessage.addListener((message) => {
    if (!isPortMessage(message)) {
      return;
    }
    if (message.type === 'deep_cancel') {
      return cancelDeep(message.mint);
    }
    if (message.type === 'deep') {
      if (popupRecord !== null && message.scanId === popupRecord.scanId) {
        runDeep(popupRecord, () => {});
      }
      return;
    }
    // the popup reads the name check's state from the session, as the deep check's
    if (message.type === 'name') {
      if (popupRecord !== null && message.scanId === popupRecord.scanId) {
        void runName(popupRecord, () => {});
      }
      return;
    }
    // the launchpad check (0.3.30): the popup's coin's, or the open tab's: the coin that tab's page is on, else the
    // site in it; the popup reads its state from the session
    if (message.type === 'launchpad') {
      if (popupRecord !== null && message.scanId === popupRecord.scanId && popupRecord.mint !== null) {
        void runLaunchpad({ key: launchpadKey(popupRecord.mint), record: popupRecord }, () => {});
      }
      return;
    }
    if (message.type === 'launchpad_tab') {
      const record = pageRecords.get(message.tabId)?.() ?? null;
      void runLaunchpad(record !== null && typeof record.mint === 'string' ? { key: LAUNCHPAD_TAB_KEY, record } : { key: LAUNCHPAD_TAB_KEY, url: message.url }, () => {});
      return;
    }
    const scanId = message.scanId;
    popupScanId = scanId;
    const record = {
      scanId,
      mint: message.address,
      ticker: null,
      // 0.3.20: the coin's name, copied from the scan as its ticker is (port-scan.js), for the name check
      name: null,
      bundle: null,
      story: null,
      extras: null,
    };
    popupRecord = record;
    const isCurrent = () => popupScanId === scanId;
    // the scan's rows by stage (0.3.10: a stage can come again)
    const merge = stageRows();
    let scan = {
      address: message.address,
      scanId,
      mint: null,
      rows: [],
      ended: false,
      failed: false,
      updatedAt: null,
    };
    const save = () =>
      void browser.storage.session
        .set({
          [POPUP_SCAN_KEY]: scan,
        })
        .catch(() => {});
    save();
    runPortScan(
      message.address,
      scanId,
      message.fresh === true,
      true,
      isCurrent,
      (msg) => {
        if (isCurrent() && msg.type !== 'deep') {
          scan =
            msg.type === 'end'
              ? {
                  ...scan,
                  ended: true,
                  failed: msg.failed,
                }
              : {
                  ...scan,
                  mint: msg.message.mint,
                  rows: merge(msg.message),
                  updatedAt: Date.now(),
                  ...(msg.message.bots !== undefined && {
                    bots: msg.message.bots,
                  }),
                };
          save();
        }
      },
      record,
    ).then(() => {
      if (message.redeep === true && isCurrent() && scan.ended && !scan.failed && bridge.switchedOn) {
        runDeep(record, () => {});
      }
    });
  });
}
