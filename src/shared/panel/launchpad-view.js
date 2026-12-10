import { button, el, icon, linkOrText } from '../ui/dom.js';
import { LAUNCHPAD_ELAPSED_CLASS, LAUNCHPAD_ICON, LAUNCHPAD_TITLE } from './launchpad-view-model.js';

// The launchpad check's box (0.3.30): its button (a magnifier over a rocket, "Check launchpad") and, while it runs,
// its time and step; then the overall line, who can change its programs, each claim (its verdict, why and evidence),
// the programs read, the fees seen, audits, red flags, notes, and its foot with Copy report. `actions.launchpad`
// presses the button.
// each box's title its own id: the popup can show two boxes at once (its coin's and the open tab's)
let boxes = 0;

export function launchpadSection(view, actions) {
  const box = el('section', 'lp-box');
  const title = el('h3', 'sr-only', LAUNCHPAD_TITLE);
  title.id = `pyrite-lp-title-${++boxes}`;
  box.setAttribute('aria-labelledby', title.id);
  box.setAttribute('aria-busy', String(view.busy));
  box.append(title);
  const head = el('div', 'lp-head');
  const press = button('lp-check', '', () => actions.launchpad?.(), view.button.hint);
  press.append(icon(LAUNCHPAD_ICON), el('span', undefined, 'Check launchpad'));
  press.title = view.button.hint;
  press.disabled = view.button.disabled;
  press.dataset.focus = 'launchpad';
  head.append(press);
  if (view.running !== null) {
    head.append(el('span', `lp-run ${LAUNCHPAD_ELAPSED_CLASS}`, view.running.elapsed), el('span', 'lp-step', view.running.step));
  }
  box.append(head);
  if (view.target !== null) {
    box.append(el('p', 'lp-target', view.target));
  }
  for (const line of [view.answer, view.chain]) {
    if (line !== null) {
      const p = el('p', 'lp-answer', line.text);
      p.dataset.tone = line.tone;
      box.append(p);
    }
  }
  if (view.summary !== null) {
    box.append(el('p', 'lp-note', view.summary));
  }
  if (view.claims.length > 0) {
    const list = el('ul', 'lp-claims');
    for (const claim of view.claims) {
      const item = el('li', 'lp-claim');
      item.dataset.tone = claim.tone;
      const line = el('div', 'lp-line');
      line.append(el('span', 'lp-glyph', claim.glyph), el('span', 'lp-verdict', claim.verdict), el('span', 'lp-kind', claim.kind));
      item.append(line, linkOrText(claim.page, `"${claim.text}"`, 'lp-text'));
      for (const text of [claim.why, claim.said]) {
        if (text !== null) {
          item.append(el('p', 'lp-why', text));
        }
      }
      if (claim.chips.length > 0) {
        const chips = el('div', 'deep-chips lp-chips');
        chips.append(...claim.chips.map((chip) => linkOrText(chip.url, chip.label, 'chip')));
        item.append(chips);
      }
      list.append(item);
    }
    box.append(list);
  }
  const lines = (cls, heading, items) => {
    if (items.length === 0) {
      return;
    }
    const section = el('div', cls);
    section.append(el('p', 'lp-label', heading));
    section.append(...items.map((item) => linkOrText(item.url, item.text, 'lp-fact')));
    box.append(section);
  };
  lines('lp-programs', 'Programs', view.programs);
  lines('lp-fees', 'Fees', view.fees);
  if (view.audits.length > 0) {
    const chips = el('div', 'deep-chips lp-chips');
    chips.append(el('span', 'lp-label', 'Audits'), ...view.audits.map((chip) => linkOrText(chip.url, chip.label, 'chip')));
    box.append(chips);
  }
  for (const flag of view.flags) {
    box.append(el('p', 'lp-flag', flag));
  }
  for (const note of view.notes) {
    box.append(el('p', 'lp-note', note));
  }
  if (view.foot !== null || view.report !== null) {
    const foot = el('div', 'lp-foot');
    if (view.report !== null) {
      const copy = button('lp-copy', 'Copy report', () => {
        navigator.clipboard?.writeText(view.report(new Date())).then(
          () => {
            copy.textContent = 'copied';
            setTimeout(() => {
              copy.textContent = 'Copy report';
            }, 2e3);
          },
          () => {},
        );
      }, 'copy the launchpad check as text');
      foot.append(copy);
    }
    if (view.foot !== null && view.foot !== '') {
      foot.append(el('span', undefined, view.foot));
    }
    box.append(foot);
  }
  return box;
}
