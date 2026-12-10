import 'vite/modulepreload-polyfill';
import { parseDeepState } from '../shared/deep-state.js';
import { parseLaunchpadState } from '../shared/launchpad-state.js';
import { parseNameState } from '../shared/name-state.js';
import { POPUP_PORT_NAME } from '../shared/ports.js';
import {
  BOT_VOLUME_KEY,
  CLAUDE_ON_KEY,
  DEEP_CHECKS_KEY,
  DEEP_EFFORT_KEY,
  DEEP_KEY_PREFIX,
  DEEP_MODEL_KEY,
  DEEP_OPTION_KEYS,
  HELIUS_KEY_KEY,
  LAUNCHPAD_KEY_PREFIX,
  LAUNCHPAD_TAB_KEY,
  POPUP_SCAN_KEY,
  SCAN_LOG_KEY,
  checksMode,
  deepKey,
  deepOptions,
  launchpadKey,
  nameKey,
  deepPicks,
  isBotVolumeOn,
  isClaudeOn,
  parseLog,
  parsePopupScan,
} from '../shared/storage.js';
import { el } from '../shared/ui/dom.js';
import { TEXT_SIZE_KEY, lookCss, textSizeOf } from '../shared/ui/text-size.js';
import { claudeText, modelInfo, parseClaudeState, planText } from './claude-status.js';
import { reportText } from './report.js';
import { parseScoreboard } from '../shared/scoreboard-report.js';
import { POPUP_PAGE_CSS } from './styles.js';
import { createPopup } from './view.js';
import { browser } from 'wxt/browser';

const baseSheet = new CSSStyleSheet();

baseSheet.replaceSync(POPUP_PAGE_CSS);

const sizeSheet = new CSSStyleSheet();

document.adoptedStyleSheets = [baseSheet, sizeSheet];

const root = el('div', 'popup');

document.body.append(root);

let popupPort = null;

const openPort = () => {
  const port = browser.runtime.connect({
    name: POPUP_PORT_NAME,
  });
  port.onDisconnect.addListener(() => {
    if (popupPort === port) {
      popupPort = null;
    }
  });
  return port;
};

const popup = createPopup(root, {
  claude: (on) =>
    void browser.storage.local.set({
      [CLAUDE_ON_KEY]: on,
    }),
  deepOption: (name, value) =>
    void browser.storage.local.set({
      [DEEP_OPTION_KEYS[name]]: value,
    }),
  // the Model and Effort pickers (0.3.2)
  deepPick: (kind, value) =>
    void browser.storage.local.set({
      [kind === 'model' ? DEEP_MODEL_KEY : DEEP_EFFORT_KEY]: value,
    }),
  // the Checks picker (0.3.26)
  deepChecks: (mode) =>
    void browser.storage.local.set({
      [DEEP_CHECKS_KEY]: mode,
    }),
  bots: (on) =>
    void browser.storage.local.set({
      [BOT_VOLUME_KEY]: on,
    }),
  textSize: (size) =>
    void browser.storage.local.set({
      [TEXT_SIZE_KEY]: size,
    }),
  theme: (theme) =>
    void browser.storage.local.set({
      theme,
    }),
  saveKey: (key) =>
    void browser.storage.local.set({
      [HELIUS_KEY_KEY]: key,
    }),
  removeKey: () => void browser.storage.local.remove(HELIUS_KEY_KEY),
  check: (address, fresh, redeep) => {
    popupPort ??= openPort();
    popupPort.postMessage({
      type: 'coin',
      address,
      scanId: crypto.randomUUID(),
      ...(fresh
        ? {
            fresh,
          }
        : {}),
      ...(redeep
        ? {
            redeep: true,
          }
        : {}),
    });
  },
  closeScan: () => void browser.storage.session.remove(POPUP_SCAN_KEY),
  // the browser's own shortcut page (0.3.0): Edge's, or Chrome's elsewhere
  hotkey: () =>
    void browser.tabs.create({
      url: /\bEdg\//.test(navigator.userAgent) ? 'edge://extensions/shortcuts' : 'chrome://extensions/shortcuts',
    }),
  deep: (scanId) => {
    popupPort ??= openPort();
    popupPort.postMessage({
      type: 'deep',
      scanId,
    });
  },
  deepCancel: (mint) => {
    popupPort ??= openPort();
    popupPort.postMessage({
      type: 'deep_cancel',
      mint,
    });
  },
  // the name check's button (0.3.18)
  name: (scanId) => {
    popupPort ??= openPort();
    popupPort.postMessage({
      type: 'name',
      scanId,
    });
  },
  // the launchpad check (0.3.30): the popup's coin's launchpad, and the site in the open tab (or the launchpad of the
  // coin open in it)
  launchpad: (scanId) => {
    popupPort ??= openPort();
    popupPort.postMessage({
      type: 'launchpad',
      scanId,
    });
  },
  launchpadTab: async () => {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true }).catch(() => []);
    popupPort ??= openPort();
    popupPort.postMessage({
      type: 'launchpad_tab',
      tabId: typeof tab?.id === 'number' ? tab.id : -1,
      url: typeof tab?.url === 'string' ? tab.url.slice(0, 2048) : '',
    });
  },
  copyReport: async () => {
    const [session, local] = await Promise.all([
      browser.storage.session.get(null),
      browser.storage.local.get([HELIUS_KEY_KEY, SCAN_LOG_KEY, CLAUDE_ON_KEY, 'scoreboard', DEEP_MODEL_KEY, DEEP_EFFORT_KEY, DEEP_CHECKS_KEY]),
    ]);
    const status = parseClaudeState(session.claudeState);
    const keyed = typeof local.heliusKey === 'string' && local.heliusKey !== '';
    await navigator.clipboard.writeText(
      reportText({
        now: new Date(),
        version: browser.runtime.getManifest().version,
        // when npm run build made this bundle (scripts/build.mjs)
        build: import.meta.env.BUILD_TIME,
        userAgent: navigator.userAgent,
        claudeState: claudeText(status, isClaudeOn(local[CLAUDE_ON_KEY])),
        ...modelInfo(session.claudeState),
        picks: deepPicks(local),
        checks: checksMode(local[DEEP_CHECKS_KEY]),
        plan: planText(status.planUsage),
        keyed,
        entries: parseLog(local[SCAN_LOG_KEY]),
        deep: deepStates(session),
        scoreboard: parseScoreboard(local.scoreboard),
      }),
    );
  },
});

function deepStates(session) {
  return Object.entries(session)
    .filter(([key]) => key.startsWith(DEEP_KEY_PREFIX))
    .map(([, value]) => parseDeepState(value))
    .filter((deep) => deep !== null);
}

let deepRunning = false;
let nameRunning = false;
let padRunning = false;

const DEEP_SETTING_KEYS = [...Object.values(DEEP_OPTION_KEYS), BOT_VOLUME_KEY, DEEP_MODEL_KEY, DEEP_EFFORT_KEY, DEEP_CHECKS_KEY];

async function refresh() {
  const [session, local] = await Promise.all([
    browser.storage.session.get(['claudeState', POPUP_SCAN_KEY]),
    browser.storage.local.get([
      HELIUS_KEY_KEY,
      TEXT_SIZE_KEY,
      SCAN_LOG_KEY,
      CLAUDE_ON_KEY,
      'theme',
      ...DEEP_SETTING_KEYS,
    ]),
  ]);
  const size = textSizeOf(local[TEXT_SIZE_KEY]);
  // the deep-check hotkey's combo as the browser has it (empty when the user removed it)
  const commands = await Promise.resolve(browser.commands?.getAll?.() ?? []).catch(() => []);
  const hotkey = commands.find((command) => command.name === 'deep-check')?.shortcut ?? '';
  sizeSheet.replaceSync(lookCss(':root', size, local.theme));
  const scan = parsePopupScan(session[POPUP_SCAN_KEY]);
  const key = scan?.mint ? deepKey(scan.mint) : null;
  const deep = key === null ? null : parseDeepState((await browser.storage.session.get(key).catch(() => ({})))[key]);
  deepRunning = deep?.state === 'running';
  // the name check's state (0.3.18), kept per coin as the deep check's
  const nKey = scan?.mint ? nameKey(scan.mint) : null;
  const name = nKey === null ? null : parseNameState((await browser.storage.session.get(nKey).catch(() => ({})))[nKey]);
  nameRunning = name?.state === 'running';
  // the launchpad check's states (0.3.30): the popup's coin's and the open tab's
  const padKeys = [LAUNCHPAD_TAB_KEY, ...(scan?.mint ? [launchpadKey(scan.mint)] : [])];
  const pads = await browser.storage.session.get(padKeys).catch(() => ({}));
  const launchpad = scan?.mint ? parseLaunchpadState(pads[launchpadKey(scan.mint)]) : null;
  const launchpadTab = parseLaunchpadState(pads[LAUNCHPAD_TAB_KEY]);
  padRunning = launchpad?.state === 'running' || launchpadTab?.state === 'running';
  popup.update({
    on: isClaudeOn(local[CLAUDE_ON_KEY]),
    status: parseClaudeState(session.claudeState),
    keyed: typeof local.heliusKey === 'string' && local.heliusKey !== '',
    textSize: size,
    scan,
    now: Date.now(),
    deep,
    name,
    launchpad,
    launchpadTab,
    hotkey,
    deepOptions: deepOptions(local),
    // the Model and Effort picks (0.3.2), and the bridge's own defaults for what is not picked
    picks: deepPicks(local),
    checks: checksMode(local[DEEP_CHECKS_KEY]),
    defaults: modelInfo(session.claudeState),
    bots: isBotVolumeOn(local[BOT_VOLUME_KEY]),
    theme: local.theme,
  });
}

let frame = 0;

const scheduleRefresh = () => {
  if (frame === 0) {
    frame = requestAnimationFrame(() => {
      frame = 0;
      refresh();
    });
  }
};

browser.storage.onChanged.addListener((changes, area) => {
  if (
    (area === 'session'
      ? ['claudeState', 'popup.scan']
      : area === 'local'
        ? ['heliusKey', 'textSize', 'scan.log', 'claudeOn', 'theme', ...DEEP_SETTING_KEYS]
        : []
    ).some((key) => key in changes) ||
    (area === 'session' &&
      Object.keys(changes).some((key) => key.startsWith('deep.') || key.startsWith('name.') || key.startsWith(LAUNCHPAD_KEY_PREFIX)))
  ) {
    scheduleRefresh();
  }
});

setInterval(() => {
  if (deepRunning || nameRunning || padRunning) {
    refresh();
  }
}, 1e3);

refresh();
