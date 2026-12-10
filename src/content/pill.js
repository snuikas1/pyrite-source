import { MAGNIFIER_PATH, button, el, icon } from '../shared/ui/dom.js';
import { NAME_LABEL } from '../shared/panel/name-view-model.js';
import { PILL_DEEP_LABEL } from './pill-deep.js';

const PILL_ICONS = {
  deep: MAGNIFIER_PATH,
  // the name check (0.3.26): a name tag
  name: 'M1.4 1.4h3.3l3.9 3.9-3.3 3.3-3.9-3.9zM3.2 3.2h.01',
  running: 'M2.3 5h.01M5 5h.01M7.7 5h.01',
};

// The pill's buttons and words (0.3.26): the search button and the story's verdict, then the name check's own button
// and its answer. Nothing else is on the pill: what Axiom's screen already shows is left to Axiom.
export function pillActs(handlers, signal) {
  const make = (cls, label, d, onClick) => {
    const b = button(`act ${cls}`, '', onClick, label);
    b.title = label;
    const face = el('span', 'face');
    face.append(icon(d));
    b.append(face);
    b.addEventListener('pointerdown', (event) => event.stopPropagation(), {
      signal,
    });
    b.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.stopPropagation();
        }
      },
      {
        signal,
      },
    );
    return {
      b,
      face,
    };
  };
  const box = el('span', 'acts');
  box.hidden = true;
  const deep = make('act-deep', PILL_DEEP_LABEL, PILL_ICONS.deep, handlers.deep);
  deep.b.hidden = true;
  const word = el('span', 'coin');
  word.hidden = true;
  const name = make('act-deep act-name', NAME_LABEL, PILL_ICONS.name, handlers.name);
  name.b.hidden = true;
  const chip = el('span', 'coin name-chip');
  chip.hidden = true;
  let running = false;
  let nameRunning = false;
  box.append(deep.b, word, name.b, chip);
  const paintWord = (target, view) => {
    target.hidden = view === null;
    target.textContent = view?.text ?? '';
    target.dataset.tone = view?.tone ?? '';
    target.title = view?.title ?? '';
  };
  return {
    box,
    deep: deep.b,
    name: name.b,
    paintDeep: (view) => {
      paintWord(word, view.word);
      deep.b.hidden = !view.show;
      deep.b.dataset.state = view.running ? 'running' : 'idle';
      deep.b.setAttribute('aria-label', view.label);
      deep.b.title = view.label;
      if (view.running !== running) {
        deep.face.replaceChildren(icon(view.running ? PILL_ICONS.running : PILL_ICONS.deep));
      }
      running = view.running;
    },
    paintName: (view) => {
      paintWord(chip, view.chip);
      name.b.hidden = !view.show;
      name.b.disabled = view.disabled;
      name.b.dataset.state = view.running ? 'running' : 'idle';
      name.b.setAttribute('aria-label', view.label);
      name.b.title = view.label;
      if (view.running !== nameRunning) {
        name.face.replaceChildren(icon(view.running ? PILL_ICONS.running : PILL_ICONS.name));
      }
      nameRunning = view.running;
    },
  };
}
