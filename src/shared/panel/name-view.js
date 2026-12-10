import { button, el, linkOrText } from '../ui/dom.js';
import { NAME_ELAPSED_CLASS, NAME_TITLE } from './name-view-model.js';

// The name check's box (0.3.26): its button and, while it runs, its time and latest lookup; then its answer (the
// verdict, who or what the picture shows, why, the pages that name it), a note (a failure, Yandex not answering) and
// its foot. `actions.name` presses the button.
export function nameSection(view, actions) {
  const box = el('section', 'name-box');
  const title = el('h3', 'sr-only', NAME_TITLE);
  title.id = 'pyrite-name-title';
  box.setAttribute('aria-labelledby', title.id);
  box.setAttribute('aria-busy', String(view.busy));
  box.append(title);
  const head = el('div', 'name-head');
  const press = button('name-check', 'Check name', () => actions.name?.(), view.button.hint);
  press.title = view.button.hint;
  press.disabled = view.button.disabled;
  press.dataset.focus = 'name';
  head.append(press);
  if (view.running !== null) {
    head.append(el('span', `name-run ${NAME_ELAPSED_CLASS}`, view.running.elapsed), el('span', 'name-step', view.running.step));
  }
  if (view.answer !== null) {
    const answer = el('span', 'name-answer', view.answer.text);
    answer.dataset.tone = view.answer.tone;
    head.append(answer);
  }
  box.append(head);
  for (const line of [view.detail, view.subject === null ? null : `The picture: ${view.subject}.`, view.why]) {
    if (line !== null) {
      box.append(el('p', 'name-note', line));
    }
  }
  if (view.chips.length > 0) {
    const chips = el('div', 'deep-chips name-chips');
    chips.append(...view.chips.map((chip) => linkOrText(chip.url, chip.label, 'chip')));
    box.append(chips);
  }
  for (const note of view.notes) {
    box.append(el('p', 'name-note', note));
  }
  if (view.foot !== null && view.foot !== '') {
    box.append(el('div', 'name-foot', view.foot));
  }
  return box;
}
