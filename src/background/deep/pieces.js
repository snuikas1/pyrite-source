import { ADDRESS_IN_TEXT_RE, classifyClaim } from '../claims/classify.js';
import { cleanControlChars, escapeMarkup } from '../text/clean.js';
import { foldText } from '../text/fold.js';
import { byteLength, xmlBlock } from './xml.js';

const PIECE_CHARS = 400;

export const X_POST_CHARS = 1200;

export const ORIGIN_POST_CHARS = 2400;

export const QUOTED_POST_CHARS = 280;

export const X_BIO_CHARS = 600;

export const TIMELINE_POSTS = 40;

const LINK_LABEL_CHARS = 80;

export function rankPiece(text) {
  const claim = classifyClaim(text);
  const objects = claim.objects.filter((object) => object !== 'url');
  return claim.keywords.length === 0 && objects.length === 0 && isGibberish(text)
    ? -1
    : 1 +
        3 * claim.types.length +
        (objects.includes('address') ? 2 : 0) +
        claim.keywords.length +
        +(objects.length > 0);
}

function isGibberish(text) {
  if (text.length < 40) {
    return false;
  }
  const compact = text.replace(/\s/g, '');
  const letters = compact.match(/\p{L}/gu)?.length ?? 0;
  const words = text.split(/\s+/).filter((word) => word !== '');
  const wordy = words.filter((word) => /\p{L}{3}/u.test(word)).length;
  return letters < 0.4 * compact.length || wordy < 0.5 * words.length;
}

function splitSentences(text) {
  return text.length <= PIECE_CHARS
    ? [text]
    : text
        .split(/(?<=[.!?。！？…])\s+/)
        .flatMap((sentence) => {
          const parts = [];
          let rest = sentence;
          while (rest.length > PIECE_CHARS) {
            let cut = rest.lastIndexOf(' ', PIECE_CHARS);
            if (cut < PIECE_CHARS / 2) {
              cut = PIECE_CHARS;
            }
            if (/[\ud800-\udbff]/.test(rest[cut - 1] ?? '')) {
              cut--;
            }
            parts.push(rest.slice(0, cut).trim());
            rest = rest.slice(cut).trim();
          }
          parts.push(rest);
          return parts;
        })
        .filter((part) => part !== '');
}

export function clipText(text, max) {
  if (text.length <= max) {
    return text;
  }
  let cut = text.lastIndexOf(' ', max);
  if (cut < max / 2) {
    cut = max;
  }
  if (/[\ud800-\udbff]/.test(text[cut - 1] ?? '')) {
    cut--;
  }
  return `${text.slice(0, cut).trimEnd()} …`;
}

function textPieces(lines, isDuplicate, overhead) {
  const pieces = [];
  const seen = new Set();
  let gap = false;
  lines.forEach((line, lineIndex) => {
    for (const sentence of splitSentences(
      cleanControlChars(line)
        .replace(/[ \t]+/g, ' ')
        .trim(),
    )) {
      const folded = foldText(sentence);
      if (folded === '') {
        continue;
      }
      if (seen.has(folded) || isDuplicate(folded)) {
        gap = true;
        continue;
      }
      seen.add(folded);
      const text = escapeMarkup(sentence);
      pieces.push({
        text,
        rank: rankPiece(sentence),
        line: lineIndex,
        order: pieces.length,
        bytes: byteLength(text) + 1 + overhead,
        gap,
        link: false,
      });
      gap = false;
    }
  });
  return pieces;
}

export function pickPieces(pieces, budget) {
  let left = budget;
  const kept = new Set();
  for (const piece of [...pieces].sort((a, b) => b.rank - a.rank || a.order - b.order)) {
    if (!(piece.rank < 0 || piece.bytes > left)) {
      kept.add(piece);
      left -= piece.bytes;
    }
  }
  return pieces.filter((piece) => kept.has(piece));
}

function joinPieces(pieces, prose) {
  let text = '';
  let segment = '';
  const segments = [];
  let previous = null;
  for (const piece of pieces) {
    if (previous === null) {
      text = segment = piece.text;
    } else {
      const sameLine = piece.line === previous.line;
      const joined =
        !piece.link && !previous.link && !piece.gap && piece.order === previous.order + 1 && (prose || sameLine);
      const separator = joined ? (sameLine ? ' ' : '\n') : prose && !piece.link && !previous.link ? '\n\n' : '\n';
      text += separator + piece.text;
      if (joined) {
        segment += separator + piece.text;
      } else {
        segments.push(segment);
        segment = piece.text;
      }
    }
    previous = piece;
  }
  if (previous !== null) {
    segments.push(segment);
  }
  return {
    text,
    segments,
  };
}

const STRONG_LINK_HOSTS =
  /^(?:apps\.apple\.com|testflight\.apple\.com|play\.google\.com|github\.com|t\.me|telegram\.me|x\.com|twitter\.com|solscan\.io|explorer\.solana\.com|solana\.fm)$/;

const URL_HOST_RE = /^https?:\/\/(?:[^/?#@]*@)?([^/?#:]+)/i;

function linkHost(url) {
  return (
    URL_HOST_RE.exec(url)?.[1]
      ?.toLowerCase()
      .replace(/^www\./, '') ?? null
  );
}

function linkPieces(links, ownHost, firstLine, foldedText) {
  const seen = new Set();
  const pieces = [];
  for (const link of links) {
    const url = cleanControlChars(link.url).replace(/\s+/g, '');
    if (url === '' || seen.has(url)) {
      continue;
    }
    seen.add(url);
    const label = cleanControlChars(link.text).replace(/\s+/g, ' ').trim();
    const shownLabel = label !== '' && foldedText.includes(foldText(label)) ? clipText(label, LINK_LABEL_CHARS) : '';
    const text = escapeMarkup(shownLabel === '' ? url : `[${shownLabel}](${url})`);
    const host = linkHost(url);
    const rank =
      host !== null && (STRONG_LINK_HOSTS.test(host) || ADDRESS_IN_TEXT_RE.test(url)) ? 4 : host === ownHost ? 0 : 1;
    const line = firstLine + pieces.length;
    pieces.push({
      text,
      rank,
      line,
      order: line,
      bytes: byteLength(text) + 1,
      gap: false,
      link: true,
    });
  }
  return pieces;
}

export function textBlock(tag, url, lines, links, isDuplicate, budget, foldedText, boostBefore = 0) {
  const emptyBlock = xmlBlock(
    tag,
    {
      url,
    },
    '',
  );
  const prose = tag !== 'code';
  const pieces = textPieces(lines, isDuplicate, +!!prose).map((piece) =>
    piece.line < boostBefore && piece.rank >= 0
      ? {
          ...piece,
          rank: piece.rank + 2,
        }
      : piece,
  );
  const kept = pickPieces(
    [...pieces, ...linkPieces(links, url === null ? null : linkHost(url), pieces.length, foldedText)],
    budget - byteLength(emptyBlock),
  );
  if (kept.length === 0) {
    return null;
  }
  const joined = joinPieces(kept, prose);
  const source = tag;
  return {
    block: xmlBlock(
      tag,
      {
        url,
      },
      joined.text,
    ),
    sections: [
      {
        source,
        text: joined.text,
        segments: joined.segments,
        post: null,
        date: null,
        prose: joinPieces(
          kept.filter((piece) => !piece.link),
          prose,
        ).text,
        links: kept
          .filter((piece) => piece.link)
          .map((piece) => piece.text)
          .join('\n'),
      },
    ],
  };
}
