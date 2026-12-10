export function foldText(text) {
  return decodeEntities(unescapeJs(text))
    .normalize('NFKC')
    .replace(FOLD_INVISIBLE_RE, '')
    .replace(SINGLE_QUOTES_RE, "'")
    .replace(DOUBLE_QUOTES_RE, '"')
    .replace(DASHES_RE, '-')
    .replace(MIDLINE_ELLIPSIS_RE, '...')
    .replace(SPACES_RE, ' ')
    .trim()
    .toLowerCase()
    .replace(/ς/g, 'σ')
    .replace(/ß/g, 'ss');
}

const JS_ESCAPE_RE = /\\(?:u\{([0-9a-fA-F]{1,6})\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|(\r\n|[\s\S]))/g;

const JS_SINGLE_ESCAPES = {
  n: '\n',
  r: '\r',
  t: '\t',
  b: '\b',
  f: '\f',
  v: '\v',
  0: '\u0000',
};

const JS_LINE_CONTINUATIONS = new Set(['\n', '\r', '\r\n', '\u2028', '\u2029']);

export function unescapeJs(text) {
  return text.includes('\\')
    ? text.replace(JS_ESCAPE_RE, (match, braced, unicode, hex, other) => {
        if (braced !== undefined) {
          const code = parseInt(braced, 16);
          return code <= 1114111 ? String.fromCodePoint(code) : match;
        }
        return unicode === undefined
          ? hex === undefined
            ? other === undefined
              ? match
              : JS_LINE_CONTINUATIONS.has(other)
                ? ''
                : (JS_SINGLE_ESCAPES[other] ?? other)
            : String.fromCharCode(parseInt(hex, 16))
          : String.fromCharCode(parseInt(unicode, 16));
      })
    : text;
}

const HTML_ENTITY_RE = /&(?:#([0-9]{1,7});?|#[xX]([0-9a-fA-F]{1,6});?|([A-Za-z][A-Za-z0-9]{1,31});)/g;

const CP1252_C1 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';

const LATIN1_ENTITY_NAMES =
  'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'.split(
    ' ',
  );

const NAMED_ENTITIES = {
  ...Object.fromEntries(LATIN1_ENTITY_NAMES.map((name, index) => [name, 160 + index])),
  quot: 34,
  amp: 38,
  apos: 39,
  lt: 60,
  gt: 62,
  QUOT: 34,
  AMP: 38,
  LT: 60,
  GT: 62,
  COPY: 169,
  REG: 174,
  Tab: 9,
  NewLine: 10,
  excl: 33,
  num: 35,
  dollar: 36,
  percnt: 37,
  lpar: 40,
  rpar: 41,
  ast: 42,
  plus: 43,
  comma: 44,
  period: 46,
  sol: 47,
  colon: 58,
  semi: 59,
  equals: 61,
  quest: 63,
  commat: 64,
  lsqb: 91,
  bsol: 92,
  rsqb: 93,
  Hat: 94,
  lowbar: 95,
  grave: 96,
  lcub: 123,
  verbar: 124,
  vert: 124,
  rcub: 125,
  OElig: 338,
  oelig: 339,
  Scaron: 352,
  scaron: 353,
  Yuml: 376,
  fnof: 402,
  circ: 710,
  tilde: 732,
  ensp: 8194,
  emsp: 8195,
  numsp: 8199,
  puncsp: 8200,
  thinsp: 8201,
  hairsp: 8202,
  zwnj: 8204,
  zwj: 8205,
  lrm: 8206,
  rlm: 8207,
  ndash: 8211,
  mdash: 8212,
  lsquo: 8216,
  rsquo: 8217,
  sbquo: 8218,
  ldquo: 8220,
  rdquo: 8221,
  bdquo: 8222,
  dagger: 8224,
  Dagger: 8225,
  bull: 8226,
  hellip: 8230,
  permil: 8240,
  prime: 8242,
  Prime: 8243,
  lsaquo: 8249,
  rsaquo: 8250,
  euro: 8364,
  trade: 8482,
  larr: 8592,
  uarr: 8593,
  rarr: 8594,
  darr: 8595,
  harr: 8596,
  minus: 8722,
  starf: 9733,
  star: 9734,
  hearts: 9829,
  check: 10003,
  cross: 10007,
};

export function decodeEntities(text) {
  return text.replace(HTML_ENTITY_RE, (match, decimal, hex, name) => {
    if (name !== undefined) {
      const code = Object.hasOwn(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : undefined;
      return code === undefined ? match : String.fromCodePoint(code);
    }
    return charFromCode(parseInt(decimal ?? hex ?? '', decimal === undefined ? 16 : 10));
  });
}

function charFromCode(code) {
  return code === 0 || code > 1114111 || (code >= 55296 && code <= 57343)
    ? '�'
    : code >= 128 && code <= 159
      ? (CP1252_C1[code - 128] ?? '�')
      : String.fromCodePoint(code);
}

const FOLD_INVISIBLE_RE = /[\p{Cf}\u034f\u115f\u1160\u3164\uffa0\ufe00-\ufe0f\u{e0100}-\u{e01ef}]/gu;

const SINGLE_QUOTES_RE = /[‘’‚‛′‵‹›ʹʻʼʽˊˋ]/g;

const DOUBLE_QUOTES_RE = /[“”„‟«»〝〞〟]/g;

const DASHES_RE = /[‐-―⁃−⸺⸻]/g;

const MIDLINE_ELLIPSIS_RE = /⋯/g;

const SPACES_RE = /[\s\u0000-\u001f\u007f-\u009f]+/g;

export function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
