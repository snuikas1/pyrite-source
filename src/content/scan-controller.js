import { parseDeepState } from '../shared/deep-state.js';
import { parseLaunchpadState } from '../shared/launchpad-state.js';
import { parseNameState } from '../shared/name-state.js';
import { stageRows } from '../shared/rows.js';
import { isBackgroundMessage } from './messages.js';

export function createScanController(deps) {
  const deepOf = new Map();
  let port = null;
  // 0.3.25: the port this scan's coin went out on. The background keeps a scan's record with its port, so once that
  // port is gone (the browser stopped the worker; a later tick opens a new one) a deep or name request for this scan
  // reaches nobody: until 0.3.25 the panel's button, the pill's magnifier and the hotkey then did nothing, and the pill
  // could wait for good. The coin is read again first (revive), and the request goes out at that scan's end.
  let scanPort = null;
  let scan = null;
  // the scan's rows by stage (0.3.10: a stage can come again), one per scan
  let merge = stageRows();
  let queued = null;
  // the name check's press, held while the coin is read again (0.3.25): the coin's address
  let nameQueued = null;
  // the launchpad check's press (0.3.30), held the same way
  let padQueued = null;
  const setQueued = (q) => {
    queued = q;
    deps.overlay.deepWaits(q !== null);
  };
  const show = (s) => {
    deps.overlay.update(s, deps.onScreen(s.address));
    deps.shown?.(s);
  };
  const connect = () => {
    const opened = deps.connect(
      (message) => receive(message),
      () => {
        if (port === opened) {
          port = null;
        }
        if (queued?.sent) {
          setQueued(null);
        }
        if (scan !== null && !scan.ended) {
          scan.ended = true;
          scan.failed = true;
          deps.failed(scan.address);
          show(scan);
          sendQueued();
          sendNameQueued();
          sendPadQueued();
        }
      },
    );
    return opened;
  };
  const announce = (address, fresh = false) => {
    if (address !== null) {
      if (queued !== null && queued.address !== address) {
        setQueued(null);
      }
      if (nameQueued !== address) {
        nameQueued = null;
      }
      if (padQueued !== address) {
        padQueued = null;
      }
      merge = stageRows();
      scan = {
        address,
        scanId: deps.newId(),
        mint: null,
        rows: [],
        ended: false,
        failed: false,
        updatedAt: null,
      };
      show(scan);
      port ??= connect();
      scanPort = port;
      port.postMessage({
        type: 'coin',
        address,
        scanId: scan.scanId,
        ...(fresh
          ? {
              fresh,
            }
          : {}),
      });
    }
  };
  // whether the background still holds this scan's record: its coin went out on the port open now
  const linked = () => port !== null && scanPort === port;
  // the coin read again on a new port, so the background holds its record again; false when no port could be opened
  const revive = () => {
    try {
      announce(scan.address);
      return true;
    } catch {
      scan.ended = true;
      scan.failed = true;
      show(scan);
      return false;
    }
  };
  const sendNameQueued = () => {
    if (nameQueued !== null && scan !== null && scan.address === nameQueued && scan.ended) {
      nameQueued = null;
      if (!scan.failed && scan.mint !== null && linked()) {
        port.postMessage({
          type: 'name',
          scanId: scan.scanId,
        });
      }
    }
  };
  const sendPadQueued = () => {
    if (padQueued !== null && scan !== null && scan.address === padQueued && scan.ended) {
      padQueued = null;
      if (!scan.failed && scan.mint !== null && linked()) {
        port.postMessage({
          type: 'launchpad',
          scanId: scan.scanId,
        });
      }
    }
  };
  const sendQueued = () => {
    if (queued !== null && !queued.sent && scan !== null && scan.address === queued.address && scan.ended) {
      if (scan.failed || scan.mint === null) {
        return setQueued(null);
      }
      if (!linked()) {
        if (!revive()) {
          setQueued(null);
        }
        return;
      }
      port.postMessage({
        type: 'deep',
        scanId: scan.scanId,
      });
      queued = {
        address: queued.address,
        sent: true,
      };
    }
  };
  // The deep-check hotkey (0.3.0), pressed on this tab: on a coin with no deep check yet it starts one, as the pill's
  // magnifier does (queued until the coin is read); on a coin that has one (done, failed, running or queued) it only
  // opens the panel, since re-runs stay on ↻.
  const hotkey = () => {
    if (scan === null) {
      return;
    }
    const state = scan.mint === null ? undefined : deepOf.get(scan.mint);
    if (state !== undefined || queued !== null) {
      deps.overlay.openPanel?.();
      return;
    }
    setQueued({
      address: scan.address,
      sent: false,
    });
    sendQueued();
  };
  const receive = (message) => {
    if (!isBackgroundMessage(message) || scan === null) {
      return;
    }
    const msg = message;
    if (msg.type === 'hotkey') {
      return hotkey();
    }
    if (msg.type === 'deep') {
      if (msg.deep === null) {
        deepOf.delete(msg.mint);
      } else {
        deepOf.set(msg.mint, msg.deep.state);
      }
      if (queued?.sent && msg.mint === scan.mint) {
        setQueued(null);
      }
      deps.overlay.deep(msg.mint, msg.deep === null ? null : parseDeepState(msg.deep));
      return;
    }
    // the name check's state (0.3.18)
    if (msg.type === 'name') {
      deps.overlay.name?.(msg.mint, msg.name === null ? null : parseNameState(msg.name));
      return;
    }
    // the launchpad check's state (0.3.30)
    if (msg.type === 'launchpad') {
      deps.overlay.launchpad?.(msg.mint, msg.launchpad === null ? null : parseLaunchpadState(msg.launchpad));
      return;
    }
    if (msg.type === 'end') {
      if (msg.scanId !== scan.scanId) {
        return;
      }
      scan.ended = true;
      scan.failed = msg.failed;
      if (msg.failed) {
        deps.failed(scan.address);
      }
      show(scan);
      sendQueued();
      sendNameQueued();
      sendPadQueued();
      return;
    }
    if (msg.message.scanId === scan.scanId) {
      scan.mint = msg.message.mint;
      scan.rows = merge(msg.message);
      if (msg.message.bots !== undefined) {
        scan.bots = msg.message.bots;
      }
      scan.updatedAt = deps.now();
      show(scan);
    }
  };
  return {
    scan: () => scan,
    // the tab's tick every few minutes (0.3.0): wakes the background for the scoreboard's prices
    tick: () => {
      port ??= connect();
      port.postMessage({
        type: 'tick',
      });
    },
    announce,
    show: () => {
      if (scan !== null) {
        show(scan);
      }
    },
    check: () => {
      if (scan === null) {
        return;
      }
      const deepState = scan.mint === null ? undefined : deepOf.get(scan.mint);
      const address = scan.address;
      announce(address, true);
      if (deepState !== 'running') {
        deps.claudeOn().then((on) => {
          if (on && scan !== null && scan.address === address) {
            setQueued({
              address,
              sent: false,
            });
            sendQueued();
          }
        });
      }
    },
    deep: () => {
      if (scan === null) {
        return;
      }
      if (linked()) {
        port.postMessage({
          type: 'deep',
          scanId: scan.scanId,
        });
        return;
      }
      // 0.3.25: the scan's port is gone, so the coin is read again and the check starts at its end
      setQueued({
        address: scan.address,
        sent: false,
      });
      sendQueued();
    },
    // the name check's button (0.3.18): the background runs it on this tab's coin
    name: () => {
      if (scan === null) {
        return;
      }
      if (linked()) {
        port.postMessage({
          type: 'name',
          scanId: scan.scanId,
        });
        return;
      }
      // 0.3.25: as the deep check's button: the coin is read again, and the name check starts at its end
      nameQueued = scan.address;
      if (!revive()) {
        nameQueued = null;
      }
    },
    // the launchpad check's button (0.3.30): the background checks this tab's coin's launchpad
    launchpad: () => {
      if (scan === null) {
        return;
      }
      if (linked()) {
        port.postMessage({
          type: 'launchpad',
          scanId: scan.scanId,
        });
        return;
      }
      padQueued = scan.address;
      if (!revive()) {
        padQueued = null;
      }
    },
    // the hotkey sent as a one-off message (0.3.25): a tab whose port is gone has none for the background to reach
    hotkey,
    pillDeep: () => {
      if (scan !== null) {
        setQueued({
          address: scan.address,
          sent: false,
        });
        sendQueued();
      }
    },
    deepCancel: () => {
      if (queued !== null && !queued.sent) {
        return setQueued(null);
      }
      if (scan?.mint && port !== null) {
        port.postMessage({
          type: 'deep_cancel',
          mint: scan.mint,
        });
      }
    },
  };
}
