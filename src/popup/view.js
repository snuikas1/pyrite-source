import { isPublicKey } from '../shared/base58.js';
import { deepView, elapsed } from '../shared/panel/deep-view-model.js';
import { ELAPSED_CLASS } from '../shared/panel/deep-view.js';
import { LAUNCHPAD_ELAPSED_CLASS, launchpadView } from '../shared/panel/launchpad-view-model.js';
import { launchpadSection } from '../shared/panel/launchpad-view.js';
import { NAME_ELAPSED_CLASS, nameView } from '../shared/panel/name-view-model.js';
import { agoText, panelModel, pillView } from '../shared/panel/panel-model.js';
import { panelState, renderPanel } from '../shared/panel/panel-view.js';
import { paintPill, pillParts } from '../shared/panel/pill-view.js';
import { button, el, markSvg } from '../shared/ui/dom.js';
import { TEXT_SIZES } from '../shared/ui/text-size.js';
import {
  BOT_VOLUME_LABEL,
  CHECKS_HINTS,
  CHECKS_LABELS,
  DEEP_DEFAULTS,
  DEEP_OPTION_LABELS,
  EFFORT_LABELS,
  MODEL_LABELS,
  NO_KEY_TEXT,
  claudeHint,
  claudeText,
  parseHeliusKey,
  planText,
  resetText,
} from './claude-status.js';

const TAB_PAD_HINT =
  "Check launchpad: the launchpad site open in this tab, or the launchpad of the coin open in it (reads its pages, code and programs; Claude's part uses plan quota)";

const TEXT_SIZE_LABELS = {
  normal: 'A',
  large: 'A+',
  larger: 'A++',
};

function row(name, value, ...rest) {
  const line = el('div', 'row');
  line.append(el('span', 'name', name));
  if (value !== null) {
    line.append(value);
  }
  line.append(...rest);
  return line;
}

const valueEl = () => el('span', 'value');

function switchButton(label, onClick) {
  const b = button('switch', '', onClick, label);
  b.setAttribute('role', 'switch');
  return b;
}

function setSwitch(b, on) {
  b.textContent = on ? 'on' : 'off';
  b.setAttribute('aria-checked', String(on));
}

function field(type, placeholder) {
  const input = el('input', 'field');
  input.type = type;
  input.setAttribute('placeholder', placeholder);
  input.setAttribute('aria-label', placeholder);
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('spellcheck', 'false');
  return input;
}

function subLine() {
  const sub = el('div', 'sub');
  sub.hidden = true;
  return sub;
}

function setSub(el, text) {
  el.textContent = text ?? '';
  el.hidden = text === null;
}

export function createPopup(root, actions) {
  const top = el('div');
  const keyInput = field('password', 'paste your Helius key');
  const keyNote = subLine();
  const saveKey = () => {
    const key = parseHeliusKey(keyInput.value);
    keyInput.value = '';
    setSub(keyNote, key === null ? 'That is not a Helius key.' : null);
    if (key !== null) {
      actions.saveKey(key);
    }
  };
  keyInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      saveKey();
    }
  });
  const save = button('save', 'save', saveKey, 'save the Helius key');
  const remove = button('remove', 'remove key', () => actions.removeKey(), 'remove the Helius key');
  const keyRow = row('Key', null, keyInput, save, remove);
  const coinInput = field('text', 'paste a Solana address');
  const coinNote = subLine();
  const checkCoin = () => {
    const address = coinInput.value.trim();
    const ok = isPublicKey(address);
    setSub(coinNote, ok ? null : 'That is not a Solana address.');
    if (ok) {
      actions.check(address, false);
    }
  };
  coinInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      checkCoin();
    }
  });
  coinInput.addEventListener('input', (event) => {
    if (event.inputType === 'insertFromPaste') {
      checkCoin();
    }
  });
  const coinRow = row('Coin', null, coinInput, button('go', 'check', checkCoin, 'check this address'));
  const result = el('div', 'result');
  const pill = pillParts();
  pill.pill.setAttribute('role', 'status');
  pill.pill.tabIndex = -1;
  const panel = el('div', 'panel');
  let openState = panelState();
  let shownAddress = null;
  let last = null;
  let lastKey = null;
  const live = el('div', 'sr-only');
  live.setAttribute('role', 'status');
  live.setAttribute('aria-atomic', 'true');
  let liveDeep = null;
  let liveName = null;
  const render = (state) => {
    const scan = state.scan;
    if (scan === null) {
      result.replaceChildren();
      shownAddress = null;
      return;
    }
    if (shownAddress !== scan.address) {
      openState = panelState();
    }
    shownAddress = scan.address;
    const view = pillView(scan);
    if (view === null) {
      result.replaceChildren(el('div', 'sub', 'Not a coin: a wallet or a program.'));
      return;
    }
    paintPill(pill, view);
    const mint = scan.mint;
    const deepModel =
      actions.deep === undefined
        ? null
        : deepView(state.deep ?? null, state.now, scan.ended && !scan.failed && mint !== null);
    renderPanel(
      panel,
      panelModel(scan, state.now),
      openState,
      {
        check: () => actions.check(scan.address, true, state.on !== false && state.deep?.state !== 'running'),
        close: () => actions.closeScan(),
        redraw: () => {
          if (last !== null) {
            render(last);
          }
        },
        deep: () => actions.deep?.(scan.scanId),
        deepCancel: () => {
          if (mint !== null) {
            live.textContent = 'Story check cancelled.';
            actions.deepCancel?.(mint);
          }
        },
        name: () => actions.name?.(scan.scanId),
        launchpad: () => actions.launchpad?.(scan.scanId),
      },
      deepModel,
      actions.name === undefined ? null : nameView(state.name ?? null, state.now, mint !== null),
      actions.launchpad === undefined ? null : launchpadView(state.launchpad ?? null, state.now, mint !== null),
    );
    result.replaceChildren(pill.pill, panel);
  };
  const announce = (deep, now) => {
    const previous = liveDeep;
    liveDeep = deep;
    const started =
      deep?.state === 'running' && (previous?.state !== 'running' || previous.startedAt !== deep.startedAt);
    const ended = previous?.state === 'running' && deep?.state !== 'running';
    if (!(live.textContent === 'Story check cancelled.' && ended)) {
      if ((started || ended) && deep !== null) {
        live.textContent = deepView(deep, now, true).announce;
      }
    }
  };
  // the name check's start and end (0.3.18), heard as the deep check's are
  const announceName = (name, now) => {
    const previous = liveName;
    liveName = name;
    const started = name?.state === 'running' && (previous?.state !== 'running' || previous.startedAt !== name.startedAt);
    const ended = previous?.state === 'running' && name?.state !== 'running';
    if ((started || ended) && name !== null) {
      live.textContent = nameView(name, now, true).announce;
    }
  };
  const brand = el('div', 'brand');
  brand.append(markSvg(), el('span', undefined, 'Pyrite'));
  const claudeValue = valueEl();
  const claudeSwitch = switchButton('Claude checks', () => {
    if (last !== null) {
      actions.claude(!last.on);
    }
  });
  const claudeNote = subLine();
  const deepGroup = el('div', 'deep-switches');
  deepGroup.setAttribute('role', 'group');
  deepGroup.setAttribute('aria-label', 'Story check');
  const deepSwitches = ['thorough'].map((name, i) => {
    const toggle = switchButton(DEEP_OPTION_LABELS[name], () => {
      if (last !== null) {
        actions.deepOption?.(name, !(last.deepOptions?.[name] ?? DEEP_DEFAULTS[name]));
      }
    });
    deepGroup.append(row(i === 0 ? 'Deep' : '', el('span', 'value', DEEP_OPTION_LABELS[name]), toggle));
    return {
      name,
      b: toggle,
    };
  });
  // the Model and Effort pickers (0.3.2): a click saves the pick, and the next deep check runs on it
  const pickRow = (name, kind, labels) => {
    const box = el('span', 'text-sizes deep-picks');
    const buttons = Object.entries(labels).map(([value, word]) => {
      const b = button('size', word, () => actions.deepPick?.(kind, value), `deep check ${kind} ${value}`);
      box.append(b);
      return {
        value,
        b,
      };
    });
    deepGroup.append(row(name, null, box));
    return buttons;
  };
  // the Checks picker (0.3.26): one check, two, or one and a tiebreak
  const checksBox = el('span', 'text-sizes deep-picks');
  const checksButtons = Object.entries(CHECKS_LABELS).map(([value, word]) => {
    const b = button('size', word, () => actions.deepChecks?.(value), `story checks per press: ${CHECKS_HINTS[value]}`);
    b.title = CHECKS_HINTS[value];
    checksBox.append(b);
    return {
      value,
      b,
    };
  });
  deepGroup.append(row('Checks', null, checksBox));
  const modelButtons = pickRow('Model', 'model', MODEL_LABELS);
  const effortButtons = pickRow('Effort', 'effort', EFFORT_LABELS);
  deepGroup.hidden = actions.deepOption === undefined;
  // the deep-check hotkey (0.3.0): its combo, and a button to the browser's own shortcut page to change it
  const hotkeyValue = valueEl();
  const hotkeyRow = row(
    'Hotkey',
    hotkeyValue,
    button('hotkey', 'change', () => actions.hotkey?.(), 'change the deep-check hotkey in the browser\'s shortcut settings'),
  );
  hotkeyRow.hidden = actions.hotkey === undefined;
  const botSwitch = switchButton('Bot volume', () => {
    if (last !== null) {
      actions.bots?.(!(last.bots ?? true));
    }
  });
  const botRow = row('Bot volume', el('span', 'value', BOT_VOLUME_LABEL), botSwitch);
  botRow.hidden = true;
  const planValue = valueEl();
  const planHint = subLine();
  const keyValue = valueEl();
  keyValue.textContent = NO_KEY_TEXT;
  const keyRow2 = row('Helius', keyValue);
  const sizes = el('span', 'text-sizes');
  const sizeButtons = Object.keys(TEXT_SIZES).map((size) => {
    const b = button('size', TEXT_SIZE_LABELS[size], () => actions.textSize(size), `text size ${size}`);
    sizes.append(b);
    return {
      size,
      b,
    };
  });
  const themes = el('span', 'text-sizes');
  const themeButtons = ['paper', 'night', 'dark'].map((theme) => {
    const b = button(
      'size',
      {
        paper: 'Paper',
        night: 'Night',
        dark: 'Dark',
      }[theme],
      () => actions.theme?.(theme),
      `theme ${theme}`,
    );
    themes.append(b);
    return {
      th: theme,
      b,
    };
  });
  // an empty value keeps the Copy report button at the row's end, where it has always been (the scan count that
  // 0.2.23 meant to show here was always empty and is gone since 0.3.0)
  const reportValue = valueEl();
  const copy = button(
    'copy',
    'Copy report',
    () => {
      actions.copyReport?.().then(
        () => {
          copy.textContent = 'copied';
          setTimeout(() => {
            copy.textContent = 'Copy report';
          }, 2e3);
        },
        () => {},
      );
    },
    'copy the scan report',
  );
  const reportRow = row('Report', reportValue, copy);
  reportRow.hidden = actions.copyReport === undefined;
  top.append(
    brand,
    row('Claude', claudeValue, claudeSwitch),
    claudeNote,
    deepGroup,
    hotkeyRow,
    botRow,
    row('Plan', planValue),
    planHint,
    keyRow2,
    row('Text', null, sizes),
    row('Theme', null, themes),
    reportRow,
  );
  // the launchpad check of the open tab (0.3.30): its own box under the coin row, for a launchpad's site (or the coin
  // open in the tab)
  const tabPad = el('div', 'tab-lp');
  tabPad.hidden = actions.launchpadTab === undefined;
  let lastPadKey = null;
  root.append(top, keyRow, keyNote, coinRow, coinNote, tabPad, result, live);
  return {
    update(state) {
      last = state;
      claudeValue.textContent = claudeText(state.status, state.on);
      setSwitch(claudeSwitch, state.on);
      for (const { name, b } of deepSwitches) {
        setSwitch(b, state.deepOptions?.[name] ?? DEEP_DEFAULTS[name]);
      }
      // the pick, or else the bridge's own default (config.json's model, effort high)
      const model = state.picks?.model ?? state.defaults?.model ?? null;
      const effort = state.picks?.effort ?? state.defaults?.effort ?? null;
      for (const { value, b } of modelButtons) {
        b.setAttribute('aria-pressed', String(value === model));
      }
      for (const { value, b } of effortButtons) {
        b.setAttribute('aria-pressed', String(value === effort));
      }
      for (const { value, b } of checksButtons) {
        b.setAttribute('aria-pressed', String(value === (state.checks ?? 'one')));
      }
      setSwitch(botSwitch, state.bots ?? true);
      setSub(claudeNote, claudeHint(state.status, state.on));
      planValue.textContent = planText(state.status.planUsage);
      setSub(planHint, resetText(state.status.planUsage, state.now));
      hotkeyValue.textContent = state.hotkey ? state.hotkey : 'not set';
      keyRow2.hidden = state.keyed;
      for (const { size, b } of sizeButtons) {
        b.setAttribute('aria-pressed', String(size === state.textSize));
      }
      for (const { th: theme, b } of themeButtons) {
        b.setAttribute('aria-pressed', String(theme === (state.theme ?? 'paper')));
      }
      keyInput.hidden = state.keyed;
      save.hidden = state.keyed;
      remove.hidden = !state.keyed;
      const deep = state.deep ?? null;
      const name = state.name ?? null;
      const key =
        state.scan === null
          ? ''
          : JSON.stringify([state.scan, agoText(state.scan.updatedAt, state.now), deep, name, state.launchpad ?? null]);
      if (key !== lastKey) {
        lastKey = key;
        render(state);
      }
      const padKey = JSON.stringify(state.launchpadTab ?? null);
      if (actions.launchpadTab !== undefined && padKey !== lastPadKey) {
        lastPadKey = padKey;
        tabPad.replaceChildren(
          launchpadSection(launchpadView(state.launchpadTab ?? null, state.now, true, TAB_PAD_HINT), {
            launchpad: () => actions.launchpadTab(),
          }),
        );
      }
      announce(deep, state.now);
      announceName(name, state.now);
      const elapsedEl = deep?.state === 'running' ? panel.querySelector(`.${ELAPSED_CLASS}`) : null;
      if (elapsedEl && deep?.state === 'running') {
        elapsedEl.textContent = elapsed(deep.startedAt, state.now);
      }
      const nameEl = name?.state === 'running' ? panel.querySelector(`.${NAME_ELAPSED_CLASS}`) : null;
      if (nameEl && name?.state === 'running') {
        nameEl.textContent = elapsed(name.startedAt, state.now);
      }
      for (const [box, pad] of [
        [panel, state.launchpad ?? null],
        [tabPad, state.launchpadTab ?? null],
      ]) {
        const padEl = pad?.state === 'running' ? box.querySelector(`.${LAUNCHPAD_ELAPSED_CLASS}`) : null;
        if (padEl) {
          padEl.textContent = elapsed(pad.startedAt, state.now);
        }
      }
    },
  };
}
