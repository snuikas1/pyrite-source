import { cleanControlChars } from '../text/clean.js';

function escapeAttr(value) {
  return cleanControlChars(value)
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function xmlBlock(tag, attrs, body) {
  return `<${tag}${Object.entries(attrs)
    .filter((entry) => entry[1] !== null && entry[1] !== '')
    .map(([key, value]) => ` ${key}="${escapeAttr(value)}"`)
    .join('')}>\n${body}\n</${tag}>`;
}

const TEXT_ENCODER = new TextEncoder();

export function byteLength(text) {
  return TEXT_ENCODER.encode(text).length;
}

export function truncateBytes(text, maxBytes, atWord = false) {
  if (byteLength(text) <= maxBytes) {
    return text;
  }
  let out = '';
  let used = 0;
  for (const ch of text) {
    const size = byteLength(ch);
    if (used + size > maxBytes - 4) {
      break;
    }
    out += ch;
    used += size;
  }
  const space = atWord ? out.lastIndexOf(' ') : -1;
  return `${(space > out.length * 0.8 ? out.slice(0, space) : out).trimEnd()} …`;
}

export function isoDate(ms) {
  if (ms === null || !Number.isFinite(ms)) {
    return null;
  }
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

// 0.3.12: a time to the second, UTC ("2026-10-21T03:13:56Z"); null for none (a profile read before 0.3.12 has none)
export function isoTime(ms) {
  if (ms === null || !Number.isFinite(ms)) {
    return null;
  }
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : `${date.toISOString().slice(0, 19)}Z`;
}
