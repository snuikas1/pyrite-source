import { safeHttpUrl } from '../deep-result.js';
import { markShape } from './mark.js';

export function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls !== undefined) {
    node.className = cls;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

export function button(cls, text, onClick, label) {
  const b = el('button', cls, text);
  b.type = 'button';
  if (label !== undefined) {
    b.setAttribute('aria-label', label);
  }
  b.addEventListener('click', (event) => {
    event.stopPropagation();
    onClick();
  });
  return b;
}

export const MAGNIFIER_PATH = 'M7.1 4.3a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 1 1 5.6 0M6.4 6.4 8.4 8.4';

export function icon(d) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 10 10');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

export function linkOrText(url, text, cls) {
  const safe = safeHttpUrl(url);
  if (safe === null) {
    return el('span', cls, text);
  }
  const a = el('a', cls, text);
  a.href = safe;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.referrerPolicy = 'no-referrer';
  a.title = safe;
  return a;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

// the cube buddy, the one logo (0.3.6: its unused variants removed)
export function markSvg() {
  const shape = markShape();
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', shape.viewBox);
  svg.setAttribute('class', 'mark');
  svg.setAttribute('aria-hidden', 'true');
  const add = (cls, d, width) => {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('class', cls);
    path.setAttribute('d', d);
    if (width !== undefined) {
      path.setAttribute('stroke-width', String(width));
    }
    svg.append(path);
  };
  for (const part of shape.parts) {
    if (part.kind === 'lines') {
      add('lines', part.d, part.width);
    } else if (part.kind === 'eye') {
      add('eye', part.d);
    } else {
      add(part.facet, part.d);
      if (part.shade) {
        add('shade', part.d);
      }
    }
  }
  return svg;
}
