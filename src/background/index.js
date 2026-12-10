import { parseDeepState } from '../shared/deep-state.js';
import { parseLaunchpadState } from '../shared/launchpad-state.js';
import { parseNameState } from '../shared/name-state.js';
import {
  CLAUDE_ON_KEY,
  DEEP_PICK_KEYS,
  LAUNCHPAD_KEY_PREFIX,
  LAUNCHPAD_TAB_KEY,
  NAME_KEY_PREFIX,
  POPUP_SCAN_KEY,
  isClaudeOn,
  nextPicks,
  parsePopupScan,
} from '../shared/storage.js';
import { runningDeep, sessionStore } from './deep/run.js';
import { keepLaunchpads, runningLaunchpad } from './launchpad/run.js';
import { keepNames, runningName } from './name/run.js';
import { onHotkey, onPagePort, onPopupPort, popupScanId } from './ports.js';
import { appendLog, restartedScans } from './scan/log.js';
import { bridge } from './state.js';
import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';

function setBridge(on) {
  if (on === true) {
    bridge.on();
  } else if (bridge.switchedOn) {
    bridge.off();
  }
}

export default defineBackground(() => {
  browser.runtime.onConnect.addListener((port) => {
    if (port.name === 'pyrite') {
      onPagePort(port);
    } else if (port.name === 'pyrite-popup') {
      onPopupPort(port);
    }
  });
  // the deep-check hotkey (0.3.0): the browser's command, so the key never reaches the page
  browser.commands.onCommand.addListener(onHotkey);
  // 0.3.21: the watch trial (0.3.0) is gone; an update from a build that had it removes the two keys it kept, once
  browser.runtime.onInstalled.addListener((details) => {
    if (details.reason === 'update') {
      void browser.storage.local.remove(['watchOn', 'watch.coins']).catch(() => {});
    }
  });
  // The service worker can be stopped at any time. On start, a popup reading, a deep check or a name check that was
  // still running belongs to the stopped worker: mark it failed so the popup and panel stop waiting for it.
  browser.storage.session.get(POPUP_SCAN_KEY).then(
    (stored) => {
      const scan = parsePopupScan(stored[POPUP_SCAN_KEY]);
      if (scan !== null && !scan.ended && popupScanId === null) {
        browser.storage.session.set({
          [POPUP_SCAN_KEY]: {
            ...scan,
            ended: true,
            failed: true,
          },
        });
      }
    },
    () => {},
  );
  browser.storage.session.get(null).then(
    (all) => {
      // 0.3.18: the coins whose name check the session keeps, so the page reads only theirs
      keepNames(Object.keys(all).filter((key) => key.startsWith(NAME_KEY_PREFIX)).map((key) => key.slice(NAME_KEY_PREFIX.length)));
      // 0.3.30: and those whose launchpad check it keeps
      keepLaunchpads(
        Object.keys(all)
          .filter((key) => key.startsWith(LAUNCHPAD_KEY_PREFIX) && key !== LAUNCHPAD_TAB_KEY)
          .map((key) => key.slice(LAUNCHPAD_KEY_PREFIX.length)),
      );
      // 0.3.6 (item 13): a scan the stopped worker was running gets its log entry, "stopped: Pyrite restarted mid-scan"
      const stopped = restartedScans(all);
      if (stopped.keys.length > 0) {
        void browser.storage.session.remove(stopped.keys).catch(() => {});
        for (const entry of stopped.entries) {
          void appendLog(browser.storage.local, entry);
        }
      }
      for (const [key, value] of Object.entries(all)) {
        const deep = key.startsWith('deep.') ? parseDeepState(value) : null;
        if (deep?.state === 'running' && runningDeep === null) {
          sessionStore.set({
            [key]: {
              mint: deep.mint,
              ticker: deep.ticker,
              startedAt: deep.startedAt,
              ran: deep.ran,
              state: 'failed',
              ms: Date.now() - deep.startedAt,
              reason: 'stopped',
            },
          });
        }
        // the name check's (0.3.18) as well
        const name = key.startsWith(NAME_KEY_PREFIX) ? parseNameState(value) : null;
        if (name?.state === 'running' && runningName === null) {
          sessionStore.set({
            [key]: {
              mint: name.mint,
              startedAt: name.startedAt,
              ...(name.ran !== undefined && {
                ran: name.ran,
              }),
              state: 'failed',
              ms: Date.now() - name.startedAt,
              reason: 'stopped',
            },
          });
        }
        // and the launchpad check's (0.3.30)
        const pad = key.startsWith(LAUNCHPAD_KEY_PREFIX) ? parseLaunchpadState(value) : null;
        if (pad?.state === 'running' && runningLaunchpad === null) {
          sessionStore.set({
            [key]: {
              startedAt: pad.startedAt,
              ...(pad.ran !== undefined && {
                ran: pad.ran,
              }),
              target: pad.target,
              state: 'failed',
              ms: Date.now() - pad.startedAt,
              reason: 'stopped',
            },
          });
        }
      }
    },
    () => {},
  );
  // 0.3.11: the next deep check's settings are read with the switch and told to the bridge before its 'on', so the
  // warm spare it starts is that check's
  browser.storage.local.get([CLAUDE_ON_KEY, ...DEEP_PICK_KEYS]).then((stored) => {
    bridge.tell(nextPicks(stored));
    setBridge(isClaudeOn(stored[CLAUDE_ON_KEY]));
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && 'claudeOn' in changes) {
      setBridge(isClaudeOn(changes[CLAUDE_ON_KEY].newValue));
    }
    // 0.3.11: Thorough, Model or Effort changed in the popup: the bridge is told, so its spare follows
    if (area === 'local' && DEEP_PICK_KEYS.some((key) => key in changes)) {
      void browser.storage.local.get(DEEP_PICK_KEYS).then(
        (stored) => bridge.tell(nextPicks(stored)),
        () => {},
      );
    }
  });
});
