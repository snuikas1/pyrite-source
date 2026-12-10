import { el, markSvg } from '../ui/dom.js';

export function pillParts() {
  const pill = el('div', 'pill');
  pill.hidden = true;
  pill.tabIndex = 0;
  pill.setAttribute('role', 'button');
  pill.setAttribute('aria-expanded', 'false');
  const slot1 = el('span', 'slot1');
  const full = el('span', 'full');
  const short = el('span', 'short');
  slot1.append(full, short);
  const sep = el('span', 'sep');
  const slot2 = el('span', 'slot2');
  const glyph = el('span', 'glyph');
  const words = el('span', 'words');
  slot2.append(glyph, words);
  pill.append(markSvg(), slot1, sep, slot2);
  return {
    pill,
    slot1,
    full,
    short,
    sep,
    slot2,
    glyph,
    words,
  };
}

const PILL_FINDING_RE = /^([✕!]) (.+)$/u;

export function paintPill(parts, view, hasActs = false) {
  parts.pill.hidden = false;
  parts.pill.dataset.tone = view.tone;
  parts.pill.title = view.title;
  parts.pill.setAttribute('aria-label', `Pyrite: ${view.title}`);
  parts.full.textContent = view.slot1 ?? '';
  parts.short.textContent = view.slot1Short ?? '';
  parts.slot1.hidden = true;
  parts.slot2.hidden = view.slot2 === '';
  parts.sep.hidden = true;
  const match = PILL_FINDING_RE.exec(view.slot2);
  parts.glyph.hidden = match === null;
  parts.glyph.textContent = match?.[1] ?? '';
  parts.words.textContent = match?.[2] ?? view.slot2;
  paintTag(parts, view.tag ?? null);
}

// The narrative-age tag (0.3.3), right after slot 2: made when a coin has one and taken out when it has none, so a
// pill without it is the same pill as before
function paintTag(parts, tag) {
  if (tag === null) {
    parts.tag?.remove();
    parts.tag = null;
    return;
  }
  if (!parts.tag) {
    parts.tag = el('span', 'tag');
    parts.slot2.after(parts.tag);
  }
  parts.tag.dataset.tone = tag.tone;
  parts.tag.textContent = tag.text;
  parts.tag.title = tag.title;
}
