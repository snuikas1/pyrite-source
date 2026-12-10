import { button, el, linkOrText } from '../ui/dom.js';
import { deepControl, deepSection, stepLine } from './deep-view.js';
import { launchpadSection } from './launchpad-view.js';
import { nameSection } from './name-view.js';

export function panelState() {
  return {
    open: new Set(),
    showAll: false,
  };
}

// `name` (0.3.18): the name check's box model (name-view-model.js), or null for a panel without one; `launchpad`
// (0.3.30) the launchpad check's (launchpad-view-model.js) the same way
export function renderPanel(el, model, state, actions, deep = null, name = null, launchpad = null) {
  const scroll = el.scrollTop;
  const focus = focusKey(el);
  const step = deep !== null && actions.deep !== undefined ? stepLine(deep) : null;
  el.replaceChildren(
    panelHead(model, actions, deep),
    ...(step === null ? [] : [step]),
    panelBody(model, state, actions, deep, name, launchpad),
  );
  el.scrollTop = scroll;
  if (focus !== null) {
    el.querySelector(`[data-focus="${focus}"]`)?.focus();
  }
}

function focusKey(el) {
  const active = el.getRootNode().activeElement;
  return active !== null && el.contains(active) ? (active.dataset?.focus ?? null) : null;
}

const caButton = (model, el, button) => {
  const b = button(
    'ca',
    model.shortCa,
    () => {
      navigator.clipboard?.writeText(model.ca).then(
        () => {
          b.textContent = 'copied';
          setTimeout(() => {
            b.textContent = model.shortCa;
          }, 1200);
        },
        () => {},
      );
    },
    'copy the coin address',
  );
  b.title = `${model.ca} (click to copy)`;
  return b;
};

function panelHead(model, actions, deep) {
  const head = el('div', 'head');
  head.append(
    caButton(model, el, button),
    ...(model.status === 'check failed'
      ? [button('check', 'retry', actions.check, 'run the check on this coin again')]
      : [
          button('check', 'check', actions.check, 'check this coin again: a fresh reading and a new story check'),
          ...(deep !== null && actions.deep !== undefined ? deepControl(deep, actions) : []),
        ]),
    el('span', 'ago', deep?.control.running === true ? '' : (model.checked ?? '')),
    ...(model.site ? [el('span', 'site', model.site)] : []),
    button('close', '×', actions.close, 'close'),
  );
  return head;
}

function itemEl(item) {
  const row = el('div', 'item');
  row.dataset.tone = item.tone;
  const line = el('div', 'line');
  line.append(el('span', 'glyph', item.glyph), el('span', 'reason', item.reason));
  row.append(line);
  if (item.chips.length > 0) {
    const chips = el('div', 'chips');
    chips.append(...item.chips.map((chip) => linkOrText(chip.url, chip.label, 'chip')));
    row.append(chips);
  }
  return row;
}

function panelBody(model, state, actions, deep, name, launchpad) {
  const body = findingsBody(model, state, actions);
  // the launchpad check's box (0.3.30) goes under the name check's
  if (launchpad !== null) {
    body.prepend(launchpadSection(launchpad, actions));
  }
  // the name check's box (0.3.18) goes under the deep check's, above the findings
  if (name !== null) {
    body.prepend(nameSection(name, actions));
  }
  const section = deep === null ? null : deepSection(deep);
  if (section !== null) {
    body.prepend(section);
  }
  return body;
}

function findingsBody(model, state, actions) {
  const body = el('div', 'body');
  if (model.status !== null) {
    body.append(el('div', 'status', model.status));
  }
  if (model.hint !== null) {
    body.append(el('div', 'hint', model.hint));
  }
  // 0.3.31: the coin's linked post could not be read: said above "show all", not among the findings behind it
  if (model.notice !== null && model.notice !== undefined) {
    body.append(el('div', 'status', model.notice));
  }
  // 0.3.26: the free checks' findings (site, X, pairs) are behind "show all": the story's answer comes first
  const more = el('div', 'more');
  more.append(
    button('showall', state.showAll ? 'show less' : 'show all', () => {
      state.showAll = !state.showAll;
      actions.redraw();
    }),
  );
  body.append(more);
  if (!state.showAll) {
    return body;
  }
  body.append(...model.items.map(itemEl));
  for (const block of model.blocks) {
    const section = el('section', 'block');
    section.append(el('h3', undefined, block.title));
    if (block.items.length === 0) {
      section.append(el('div', 'empty', 'nothing to add'));
    } else {
      section.append(...block.items.map(itemEl));
    }
    body.append(section);
  }
  return body;
}
