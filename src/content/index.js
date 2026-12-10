import { PAGE_PORT_NAME } from '../shared/ports.js';
import { PILL_POSITION_KEY, SCAN_PLACE_KEY } from '../shared/storage.js';
import { TEXT_SIZE_KEY, textSizeOf } from '../shared/ui/text-size.js';
import { CoinTracker, coinFromPath, coinFromUrl, isPlainClick } from './coin-detect.js';
import { createOverlay } from './overlay.js';
import { createScanController } from './scan-controller.js';
import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';

export default defineContentScript({
  matches: ['https://axiom.trade/*', 'https://*.axiom.trade/*'],
  runAt: 'document_end',
  noScriptStartedPostMessage: true,
  main(ctx) {
    try {
      startPyrite(ctx);
    } catch (error) {
      console.warn('[pyrite] coin detection did not start', error);
    }
  },
});

const BACKGROUND_TICK_MS = 5 * 60 * 1000;

function startPyrite(ctx) {
  const tracker = new CoinTracker();
  const overlay = createOverlay({
    signal: ctx.signal,
    onMoved: (pos) => void savePosition(location.hostname, pos),
    onCheck: () => controller.check(),
    onDeep: () => controller.deep(),
    onDeepCancel: () => controller.deepCancel(),
    onName: () => controller.name(),
    onLaunchpad: () => controller.launchpad(),
    onPillDeep: () => controller.pillDeep(),
  });
  const controller = createScanController({
    claudeOn: () =>
      browser.storage.local.get('claudeOn').then(
        (stored) => stored.claudeOn !== false,
        () => true,
      ),
    connect: (onMessage, onDisconnect) => {
      const port = browser.runtime.connect({
        name: PAGE_PORT_NAME,
      });
      port.onMessage.addListener(onMessage);
      port.onDisconnect.addListener(onDisconnect);
      return port;
    },
    overlay,
    onScreen: (address) => tracker.coin === address,
    failed: (address) => tracker.failed(address),
    newId: () => crypto.randomUUID(),
    now: () => Date.now(),
    shown: onShown,
  });
  loadPosition(location.hostname).then((pos) => {
    if (pos !== null) {
      overlay.moveTo(pos);
    }
  });
  const loadSettings = async () => {
    try {
      const stored = await browser.storage.local.get([TEXT_SIZE_KEY, 'theme']);
      overlay.settings({
        textSize: textSizeOf(stored[TEXT_SIZE_KEY]),
        theme: stored.theme,
      });
    } catch {}
  };
  const onChanged = (changes, area) => {
    if (area === 'local' && ('textSize' in changes || 'theme' in changes)) {
      loadSettings();
    }
  };
  loadSettings();
  browser.storage.onChanged.addListener(onChanged);
  ctx.signal.addEventListener('abort', () => browser.storage.onChanged.removeListener(onChanged));
  // 0.3.25: the hotkey on a tab with no page port (the browser stopped the worker, and the press started a new one
  // that knows no tab): the background sends it as a one-off message instead (ports.js onHotkey)
  const onRuntimeMessage = (message) => {
    if (typeof message === 'object' && message !== null && message.type === 'hotkey') {
      controller.hotkey();
    }
  };
  browser.runtime.onMessage.addListener(onRuntimeMessage);
  ctx.signal.addEventListener('abort', () => browser.runtime.onMessage.removeListener(onRuntimeMessage));
  ctx.addEventListener(
    document,
    'click',
    (event) => {
      if (!isPlainClick(event)) {
        return;
      }
      const coin = coinFromPath(event.composedPath(), location.href);
      if (coin !== null) {
        controller.announce(tracker.click(coin, coinFromUrl(location.href, location.href) !== null));
      }
    },
    {
      capture: true,
      passive: true,
    },
  );
  const tick = () => {
    controller.announce(tracker.url(coinFromUrl(location.href, location.href)));
    controller.show();
    overlay.place();
    const scan = controller.scan();
    if (scan !== null && tracker.coin === scan.address) {
      savePlace(scan, overlay.placement());
    }
  };
  tick();
  ctx.setInterval(tick, 500);
  // the background's tick (0.3.0): the scoreboard's prices, every few minutes while this tab is open (a service worker
  // keeps no timer of its own)
  ctx.setInterval(() => controller.tick(), BACKGROUND_TICK_MS);
  globalThis.navigation?.addEventListener(
    'currententrychange',
    () => {
      controller.announce(tracker.url(coinFromUrl(location.href, location.href)));
      controller.show();
    },
    {
      signal: ctx.signal,
    },
  );
}

async function loadPosition(host) {
  try {
    const pos = (await browser.storage.local.get(PILL_POSITION_KEY))[PILL_POSITION_KEY]?.[host];
    return typeof pos?.x === 'number' && typeof pos.y === 'number' && Number.isFinite(pos.x) && Number.isFinite(pos.y)
      ? {
          x: pos.x,
          y: pos.y,
        }
      : null;
  } catch {
    return null;
  }
}

async function savePosition(host, pos) {
  try {
    const stored = (await browser.storage.local.get(PILL_POSITION_KEY))[PILL_POSITION_KEY];
    await browser.storage.local.set({
      [PILL_POSITION_KEY]: {
        ...(typeof stored === 'object' && stored ? stored : {}),
        [host]: pos,
      },
    });
  } catch {}
}

function onShown(scan) {}

let lastPlace = '';

function savePlace(scan, place) {
  if (place === null) {
    return;
  }
  const key = JSON.stringify([scan.scanId, place]);
  if (key !== lastPlace) {
    lastPlace = key;
    browser.storage.local
      .set({
        [SCAN_PLACE_KEY]: {
          scanId: scan.scanId,
          place,
        },
      })
      .catch(() => {});
  }
}
