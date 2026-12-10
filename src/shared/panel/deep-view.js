import { button, el, linkOrText } from '../ui/dom.js';
import { DEEP_TITLE } from './deep-view-model.js';

export const ELAPSED_CLASS = 'deep-elapsed';

export function deepControl(view, actions) {
  const control = view.control;
  if (control.running) {
    const elapsed = el('span', `deep-run ${ELAPSED_CLASS}`, control.elapsed ?? '');
    const cancel = button('deep-cancel', 'cancel', () => actions.deepCancel?.(), 'cancel the story check');
    cancel.dataset.focus = 'deep';
    return [elapsed, cancel];
  }
  return [];
}

export function stepLine(view) {
  return view.control.step === null ? null : el('div', 'deep-step', view.control.step);
}

// the proof pages: each a link that opens the page, a brand-new or unknown site saying so beside it
function proofLine(chips, label) {
  const box = el('div', 'deep-proof');
  box.append(el('span', 'deep-proof-label', label));
  const links = el('span', 'deep-chips');
  for (const chip of chips) {
    const link = linkOrText(chip.url, chip.label, 'chip');
    link.title = chip.title;
    links.append(link);
    if (chip.note !== null) {
      links.append(el('span', 'deep-proof-note', chip.note));
    }
  }
  box.append(links);
  return box;
}

// the news date (0.3.4): a line of its own, its why the tooltip; green while the news is fresh, blue when older
function newsDateLine(part) {
  const newsDate = part.newsDate ?? null;
  if (newsDate === null) {
    return null;
  }
  const line = el('p', 'deep-news', newsDate.text);
  line.dataset.tone = newsDate.tone;
  if (newsDate.title !== '') {
    line.title = newsDate.title;
  }
  return line;
}

// one answer's lines after its verdict: the situation, why, when the news came out, the proof and the address line
function answerLines(part) {
  const lines = [];
  if (part.summary !== null) {
    lines.push(el('p', 'deep-summary', part.summary));
  }
  if (part.why !== null) {
    lines.push(el('p', 'deep-why-line', part.why));
  }
  const newsDate = newsDateLine(part);
  if (newsDate !== null) {
    lines.push(newsDate);
  }
  if (part.proof.length > 0) {
    lines.push(proofLine(part.proof, part.proofLabel ?? 'Proof'));
  }
  if (part.ca) {
    const line = el('p', 'deep-ca', `${part.ca.text} `);
    line.append(linkOrText(part.ca.chip.url, part.ca.chip.label, 'chip'));
    lines.push(line);
  }
  return lines;
}

// an answer shown beside others: the quick take while the check runs, or one check of a split
function smallBlock(part) {
  const block = el('div', 'deep-vote');
  block.dataset.tone = part.answer.tone;
  const verdict = el('p', 'deep-vote-answer', `${part.label}: ${part.answer.text}`);
  verdict.dataset.tone = part.answer.tone;
  block.append(verdict, ...answerLines(part));
  if (part.took) {
    block.append(el('p', 'deep-vote-took', part.took));
  }
  return block;
}

export function deepSection(view) {
  const section = view.section;
  if (section === null) {
    return null;
  }
  const box = el('section', 'deep-box');
  const title = el('h3', 'sr-only', DEEP_TITLE);
  title.id = 'pyrite-deep-title';
  box.setAttribute('aria-labelledby', title.id);
  box.setAttribute('aria-busy', String(section.busy));
  box.append(title);
  const head = el('div', 'deep-head');
  box.append(head);
  if (section.note !== null) {
    head.append(el('p', 'deep-note', section.note));
  }
  if (section.answer !== null) {
    const answer = el('p', 'deep-answer', section.answer.text);
    answer.dataset.tone = section.answer.tone;
    head.append(answer);
  }
  head.append(...answerLines(section));
  if (section.quick !== null) {
    const early = el('div', 'deep-votes');
    early.append(smallBlock(section.quick));
    box.append(early);
  }
  if (section.split !== undefined) {
    const votes = el('div', 'deep-votes');
    votes.append(...section.split.map(smallBlock));
    box.append(votes);
  }
  const foot = el('div', 'deep-foot');
  foot.title = "Claude's opinion from web research, not a verdict";
  const footText = section.foot ?? (section.busy ? null : section.footer);
  if (footText != null && footText !== '') {
    const model = el('span', 'deep-foot-model', footText);
    // "Sonnet 5.5 · high · 45 s": the effort (0.3.2) goes after the model's name, the foot's first part
    const at = footText.indexOf(' · ');
    if (section.footEffort && section.foot === footText && at > 0) {
      model.replaceChildren(footText.slice(0, at), el('span', 'deep-foot-effort', ` · ${section.footEffort}`), footText.slice(at));
    }
    foot.append(model);
  }
  box.append(foot);
  return box;
}
