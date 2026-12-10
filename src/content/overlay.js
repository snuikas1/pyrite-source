import { deepView, elapsed } from '../shared/panel/deep-view-model.js';
import { ELAPSED_CLASS } from '../shared/panel/deep-view.js';
import { LAUNCHPAD_ELAPSED_CLASS, launchpadView } from '../shared/panel/launchpad-view-model.js';
import { NAME_ELAPSED_CLASS, nameView, pillName } from '../shared/panel/name-view-model.js';
import { agoText, panelModel, pillView } from '../shared/panel/panel-model.js';
import { panelState, renderPanel } from '../shared/panel/panel-view.js';
import { paintPill, pillParts } from '../shared/panel/pill-view.js';
import { el } from '../shared/ui/dom.js';
import { PAGE_CSS } from '../shared/ui/styles.js';
import { lookCss } from '../shared/ui/text-size.js';
import { pillDeep } from './pill-deep.js';
import { pillActs } from './pill.js';

const TICKER_LIST = 'section[aria-label="Ticker list"]';

const PILL_GAP = 6;

const REMEASURE_PX = 24;

function pillOffset(list, content, width) {
  if (content.width === 0) {
    return 4;
  }
  const dx = content.right - list.left + PILL_GAP;
  return list.left + dx + width <= list.right ? dx : null;
}

function needsRemeasure(cached, chips, right) {
  return cached === null || cached.chips !== chips || Math.abs(cached.right - right) > REMEASURE_PX;
}

const FALLBACK_SPOT = {
  x: 12,
  y: 60,
};

const EDGE_PX = 8;

const PANEL_GAP = 6;

const DRAG_PX = 4;

const AGO_REFRESH_MS = 3e4;

export function createOverlay(opts) {
  const host = document.createElement('pyrite-ui');
  host.style.cssText =
    'all: initial !important; display: block !important; position: fixed !important; top: 0 !important; left: 0 !important; width: 0 !important; height: 0 !important; z-index: 2147483000 !important;';
  const root = host.attachShadow({
    mode: 'closed',
  });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(PAGE_CSS);
  const sizeSheet = new CSSStyleSheet();
  root.adoptedStyleSheets = [sheet, sizeSheet];
  const parts = pillParts();
  const { pill, slot1 } = parts;
  const panel = el('div', 'panel');
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Pyrite');
  const live = el('div', 'sr-only');
  live.setAttribute('role', 'status');
  live.setAttribute('aria-atomic', 'true');
  root.append(pill, panel, live);
  document.documentElement.append(host);
  let scan = null;
  let last = null;
  let onScreen = false;
  let open = false;
  let spot = null;
  let raf = 0;
  let openState = panelState();
  const deeps = new Map();
  const deepOf = (s) => (s.mint === null ? null : (deeps.get(s.mint) ?? null));
  // the name check (0.3.18): each coin's state, as the deep check's
  const names = new Map();
  const nameOf = (s) => (s.mint === null ? null : (names.get(s.mint) ?? null));
  // the launchpad check (0.3.30): each coin's state, the same way
  const pads = new Map();
  const padOf = (s) => (s.mint === null ? null : (pads.get(s.mint) ?? null));
  let waiting = false;
  let cancelled = false;
  const cancel =
    opts.onDeepCancel === undefined
      ? undefined
      : () => {
          if (scan !== null && deepOf(scan)?.state === 'running') {
            cancelled = true;
          }
          live.textContent = 'Deep check cancelled.';
          opts.onDeepCancel();
        };
  let timer = null;
  const tick = () => {
    const running =
      open && scan !== null && (deepOf(scan)?.state === 'running' || nameOf(scan)?.state === 'running' || padOf(scan)?.state === 'running');
    if (running && timer === null) {
      timer = setInterval(() => {
        const deep = scan === null ? null : deepOf(scan);
        const agoEl = panel.querySelector(`.${ELAPSED_CLASS}`);
        if (deep?.state === 'running' && agoEl) {
          agoEl.textContent = elapsed(deep.startedAt, Date.now());
        }
        const name = scan === null ? null : nameOf(scan);
        const nameEl = panel.querySelector(`.${NAME_ELAPSED_CLASS}`);
        if (name?.state === 'running' && nameEl) {
          nameEl.textContent = elapsed(name.startedAt, Date.now());
        }
        const pad = scan === null ? null : padOf(scan);
        const padEl = panel.querySelector(`.${LAUNCHPAD_ELAPSED_CLASS}`);
        if (pad?.state === 'running' && padEl) {
          padEl.textContent = elapsed(pad.startedAt, Date.now());
        }
      }, 1e3);
    } else if (!running && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };
  const clamp = (p) => ({
    x: Math.round(Math.min(Math.max(p.x, EDGE_PX), innerWidth - pill.offsetWidth - EDGE_PX)),
    y: Math.round(Math.min(Math.max(p.y, EDGE_PX), innerHeight - pill.offsetHeight - EDGE_PX)),
  });
  let measured = null;
  let placement = null;
  const anchorSpot = () => {
    const list = document.querySelector(TICKER_LIST);
    const row = list?.parentElement;
    const listRect = list?.getBoundingClientRect();
    const rowRect = row?.getBoundingClientRect();
    if (!list || !listRect || !rowRect || listRect.width === 0 || rowRect.height === 0) {
      placement = {
        listW: null,
        chips: null,
        contentW: null,
        dx: null,
        mode: 'fallback',
      };
      return FALLBACK_SPOT;
    }
    const content = list.firstElementChild;
    const chips = content?.childElementCount ?? 0;
    let contentRect = {
      right: listRect.left,
      width: 0,
    };
    if (content) {
      const range = document.createRange();
      range.selectNodeContents(content);
      contentRect = range.getBoundingClientRect();
    }
    const measure =
      measured !== null && !needsRemeasure(measured, chips, contentRect.right)
        ? measured
        : {
            chips,
            right: contentRect.right,
            contentW: Math.round(contentRect.width),
            dx: pillOffset(listRect, contentRect, (pill.offsetWidth || 160) + EDGE_PX),
          };
    measured = measure;
    placement = {
      listW: Math.round(listRect.width),
      chips,
      contentW: measure.contentW,
      dx: measure.dx === null ? null : Math.round(measure.dx),
      mode: measure.dx === null ? 'under' : 'after',
    };
    return measure.dx === null
      ? {
          x: listRect.left + 4,
          y: rowRect.bottom + 4,
        }
      : {
          x: listRect.left + measure.dx,
          y: rowRect.top + (rowRect.height - pill.offsetHeight) / 2,
        };
  };
  const placePanel = () => {
    const rect = pill.getBoundingClientRect();
    panel.style.left = `${Math.round(Math.max(Math.min(rect.left, innerWidth - panel.offsetWidth - EDGE_PX), EDGE_PX))}px`;
    const below = innerHeight - rect.bottom - PANEL_GAP - EDGE_PX;
    const above = rect.top - PANEL_GAP - EDGE_PX;
    const down = below >= 240 || below >= above;
    panel.style.top = down ? `${Math.round(rect.bottom + PANEL_GAP)}px` : '';
    panel.style.bottom = down ? '' : `${Math.round(innerHeight - rect.top + PANEL_GAP)}px`;
    panel.style.maxHeight = `${Math.round(Math.max(down ? below : above, 120))}px`;
  };
  const place = () => {
    if (!host.isConnected) {
      document.documentElement.append(host);
    }
    if (pill.hidden) {
      return;
    }
    const point = clamp(spot ?? anchorSpot());
    pill.style.left = `${point.x}px`;
    pill.style.top = `${point.y}px`;
    if (open) {
      placePanel();
    }
  };
  const redraw = () => {
    if (!open || scan === null) {
      return;
    }
    const deepModel =
      opts.onDeep === undefined
        ? null
        : deepView(deepOf(scan), Date.now(), scan.ended && !scan.failed && scan.mint !== null, waiting);
    renderPanel(
      panel,
      panelModel(scan, Date.now()),
      openState,
      {
        check: opts.onCheck,
        close: () => setOpen(false),
        redraw,
        deep: opts.onDeep,
        deepCancel: cancel,
        name: opts.onName,
        launchpad: opts.onLaunchpad,
      },
      deepModel,
      opts.onName === undefined ? null : nameView(nameOf(scan), Date.now(), !scan.failed),
      opts.onLaunchpad === undefined ? null : launchpadView(padOf(scan), Date.now(), !scan.failed && scan.mint !== null),
    );
    placePanel();
    tick();
  };
  const setOpen = (next) => {
    if (next !== open) {
      open = next;
      pill.setAttribute('aria-expanded', String(next));
      panel.hidden = !next;
      if (next) {
        redraw();
      } else {
        panel.replaceChildren();
      }
      tick();
    }
  };
  const paint = () => {
    raf = 0;
    const current = scan;
    const view = current === null || !onScreen ? null : pillView(current);
    if (current === null || view === null) {
      setOpen(false);
      pill.hidden = true;
      return;
    }
    const pillDeepView = opts.onPillDeep === undefined ? null : pillDeep(deepOf(current), waiting, current.failed);
    // the name check's button (0.3.26): there as soon as the coin is on screen, with no search pressed first
    const pillNameView = opts.onName === undefined ? null : pillName(nameOf(current), !current.failed);
    const showActs =
      (pillDeepView !== null && (pillDeepView.show || pillDeepView.word !== null)) ||
      (pillNameView !== null && (pillNameView.show || pillNameView.chip !== null));
    paintPill(parts, view, showActs);
    acts.box.hidden = !showActs;
    if (pillDeepView === null) {
      acts.deep.hidden = true;
    } else {
      acts.paintDeep(pillDeepView);
    }
    if (pillNameView === null) {
      acts.name.hidden = true;
    } else {
      acts.paintName(pillNameView);
    }
    const active = root.activeElement;
    if (active !== null && acts.box.contains(active) && (acts.box.hidden || active.hidden)) {
      pill.focus({
        preventScroll: true,
      });
    }
    pill.classList.remove('short');
    if (view.slot1Short !== null && slot1.scrollWidth > slot1.clientWidth) {
      pill.classList.add('short');
    }
    place();
    redraw();
  };
  const update = (next, nextOnScreen) => {
    if (
      last === null ||
      last.scan !== next ||
      last.rows !== next?.rows ||
      last.mint !== (next?.mint ?? null) ||
      last.ended !== (next?.ended ?? false) ||
      last.failed !== (next?.failed ?? false) ||
      last.onScreen !== nextOnScreen
    ) {
      if (last !== null && last.scan?.address !== next?.address) {
        setOpen(false);
        openState = panelState();
      }
      last = {
        scan: next,
        rows: next?.rows,
        mint: next?.mint ?? null,
        ended: next?.ended ?? false,
        failed: next?.failed ?? false,
        onScreen: nextOnScreen,
      };
      scan = next;
      onScreen = nextOnScreen;
      if (raf === 0) {
        raf = requestAnimationFrame(paint);
      }
    }
  };
  const acts = pillActs(
    {
      deep: () => {
        if (scan !== null) {
          if (pillDeep(deepOf(scan), waiting, scan.failed).running) {
            return setOpen(true);
          }
          opts.onPillDeep?.();
        }
      },
      // the name check's own button: a press while it runs opens the panel
      name: () => {
        if (scan !== null) {
          if (nameOf(scan)?.state === 'running') {
            return setOpen(true);
          }
          opts.onName?.();
        }
      },
    },
    opts.signal,
  );
  pill.append(acts.box);
  let drag = null;
  const listen = {
    signal: opts.signal,
  };
  pill.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0) {
        return;
      }
      const rect = pill.getBoundingClientRect();
      drag = {
        id: event.pointerId,
        dx: event.clientX - rect.left,
        dy: event.clientY - rect.top,
        x0: event.clientX,
        y0: event.clientY,
        moved: false,
      };
      pill.setPointerCapture(event.pointerId);
    },
    listen,
  );
  pill.addEventListener(
    'pointermove',
    (event) => {
      if (drag !== null && event.pointerId === drag.id) {
        if (!(!drag.moved && Math.hypot(event.clientX - drag.x0, event.clientY - drag.y0) < DRAG_PX)) {
          drag.moved = true;
          pill.classList.add('dragging');
          spot = clamp({
            x: event.clientX - drag.dx,
            y: event.clientY - drag.dy,
          });
          place();
        }
      }
    },
    listen,
  );
  pill.addEventListener(
    'pointerup',
    (event) => {
      if (drag === null || event.pointerId !== drag.id) {
        return;
      }
      const moved = drag.moved;
      drag = null;
      pill.classList.remove('dragging');
      if (moved && spot !== null) {
        opts.onMoved(spot);
      } else {
        setOpen(!open);
      }
    },
    listen,
  );
  pill.addEventListener(
    'pointercancel',
    () => {
      drag = null;
      pill.classList.remove('dragging');
    },
    listen,
  );
  pill.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        setOpen(!open);
      }
    },
    listen,
  );
  root.addEventListener(
    'keydown',
    (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') {
        setOpen(false);
      }
    },
    listen,
  );
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && open) {
        setOpen(false);
      }
    },
    listen,
  );
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (open && !event.composedPath().includes(host)) {
        setOpen(false);
      }
    },
    {
      ...listen,
      capture: true,
      passive: true,
    },
  );
  window.addEventListener(
    'resize',
    () => {
      measured = null;
      place();
    },
    listen,
  );
  const agoTimer = setInterval(() => {
    const agoEl = open && scan !== null ? panel.querySelector('.ago') : null;
    if (agoEl) {
      agoEl.textContent = agoText(scan.updatedAt, Date.now()) ?? '';
    }
  }, AGO_REFRESH_MS);
  opts.signal.addEventListener('abort', () => {
    clearInterval(agoTimer);
    if (timer !== null) {
      clearInterval(timer);
    }
    if (raf !== 0) {
      cancelAnimationFrame(raf);
    }
    host.remove();
  });
  return {
    update,
    moveTo(point) {
      spot = point;
      place();
    },
    place,
    placement: () => placement,
    deep(mint, deep) {
      const previous = deeps.get(mint) ?? null;
      if (deep === null) {
        deeps.delete(mint);
      } else {
        deeps.set(mint, deep);
      }
      if (scan === null || scan.mint !== mint) {
        return;
      }
      const started =
        deep?.state === 'running' && (previous?.state !== 'running' || previous.startedAt !== deep.startedAt);
      const ended = previous?.state === 'running' && deep?.state !== 'running';
      if (cancelled && ended) {
        cancelled = false;
      } else if ((started || ended) && deep !== null) {
        live.textContent = deepView(deep, Date.now(), true).announce;
      }
      redraw();
      if (raf === 0) {
        raf = requestAnimationFrame(paint);
      }
    },
    // the name check's state for a coin (0.3.18), told as it starts, runs and ends
    name(mint, name) {
      const previous = names.get(mint) ?? null;
      if (name === null) {
        names.delete(mint);
      } else {
        names.set(mint, name);
      }
      if (scan === null || scan.mint !== mint) {
        return;
      }
      const started = name?.state === 'running' && (previous?.state !== 'running' || previous.startedAt !== name.startedAt);
      const ended = previous?.state === 'running' && name?.state !== 'running';
      if ((started || ended) && name !== null) {
        live.textContent = nameView(name, Date.now(), true).announce;
      }
      redraw();
      if (raf === 0) {
        raf = requestAnimationFrame(paint);
      }
    },
    // the launchpad check's state for a coin (0.3.30), told as it starts, runs and ends
    launchpad(mint, state) {
      const previous = pads.get(mint) ?? null;
      if (state === null) {
        pads.delete(mint);
      } else {
        pads.set(mint, state);
      }
      if (scan === null || scan.mint !== mint) {
        return;
      }
      const started = state?.state === 'running' && (previous?.state !== 'running' || previous.startedAt !== state.startedAt);
      const ended = previous?.state === 'running' && state?.state !== 'running';
      if ((started || ended) && state !== null) {
        live.textContent = launchpadView(state, Date.now(), true).announce;
      }
      redraw();
      if (raf === 0) {
        raf = requestAnimationFrame(paint);
      }
    },
    // the deep-check hotkey on a coin that already has a deep check (0.3.0)
    openPanel() {
      if (scan !== null && !pill.hidden) {
        setOpen(true);
      }
    },
    deepWaits(waits) {
      if (waits !== waiting) {
        waiting = waits;
        if (waits) {
          live.textContent = deepView(null, Date.now(), false, true).announce;
        }
        redraw();
        if (raf === 0) {
          raf = requestAnimationFrame(paint);
        }
      }
    },
    settings(settings) {
      sizeSheet.replaceSync(lookCss(':host', settings.textSize, settings.theme));
      if (raf === 0) {
        raf = requestAnimationFrame(paint);
      }
    },
  };
}
