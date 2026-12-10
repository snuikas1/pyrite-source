import { unescapeJs } from '../text/fold.js';
import { findKeys } from './addresses.js';

const NESTED_MIN_CHARS = 200;

const STOP_CHECK_CHARS = 4096;

export function scriptStrings(code, shouldStop = () => false) {
  const addresses = findKeys(code);
  const imports = scriptImports(code);
  const strings = new Set();
  const urls = new Set();
  const take = (text) => {
    for (const match of text.matchAll(URL_IN_CODE_RE)) {
      const url = trimUrl(match[0]);
      if (!IGNORED_URL_RE.test(url)) {
        urls.add(url);
      }
    }
    const plain = text.includes('<') ? text.replace(/<[^<>]*>/g, ' ') : text;
    if (isProse(plain)) {
      strings.add(squashSpaces(plain));
    }
  };
  for (const literal of stringLiterals(code, shouldStop)) {
    take(literal);
    if (literal.length >= NESTED_MIN_CHARS && /["'`]/.test(literal)) {
      for (const inner of stringLiterals(literal, shouldStop)) {
        take(inner);
      }
    }
  }
  return {
    strings: [...strings],
    urls: [...urls],
    addresses,
    imports,
    cut: shouldStop(),
  };
}

const WORD_RE = /^[\p{L}][\p{L}'’]*[.,!?:;]?$/u;

const CAMEL_WORD_RE = /^[a-z]+[A-Z][A-Za-z]*$/;

function isProse(text) {
  const clean = squashSpaces(text);
  if (clean.length < 8 || clean.length > 2e3 || /[{}]/.test(clean)) {
    return false;
  }
  const words = clean.split(' ');
  if (
    words.filter((word) => WORD_RE.test(word)).length < 3 ||
    words.filter((word) => CAMEL_WORD_RE.test(word)).length >= 2
  ) {
    return false;
  }
  const compact = clean.replace(/ /g, '');
  return (compact.match(/\p{L}/gu)?.length ?? 0) / compact.length >= 0.6;
}

function squashSpaces(text) {
  return text.replace(/\s+/g, ' ').trim();
}

const URL_IN_CODE_RE = /https?:\/\/[^\s"'`<>\\{}|^]+/g;

const IGNORED_URL_RE =
  /^https?:\/\/(?:www\.)?(?:w3\.org|react\.dev\/errors|reactjs\.org\/docs\/error|vuejs\.org\/error|schema\.org)\b|\$\{/;

const TRAILING_PUNCT = '.,;:!?)]}';

function trimUrl(url) {
  let end = url.length;
  while (end > 0 && TRAILING_PUNCT.includes(url[end - 1])) {
    end--;
  }
  return url.slice(0, end);
}

const IMPORT_RE = /(?:\bfrom|\bimport)\s*(?:\(\s*)?(["'`])((?:\.{1,2}\/|\/)[^"'`\s]+?\.m?js)\1/g;

function scriptImports(code) {
  return [...new Set([...code.matchAll(IMPORT_RE)].map((match) => match[2]))];
}

const VENDOR_FILE_RE =
  /(?:^|[_.-])(?:react-dom|polyfills?|vendors?|chunk-vendors|wallet-adapter|solana-web3|web3)[._~-]/i;

const FRAMEWORK_PATH_RE =
  /\/_next\/static\/(?:chunks\/(?:framework|main|main-app|webpack|polyfills)[-.][^/]*\.js|[^/]+\/_(?:buildManifest|ssgManifest)\.js|immutable\/chunks\/turbopack-[^/]*\.js)$/;

export function isVendorScript(script) {
  const path = new URL(script.url).pathname;
  const file = path.slice(path.lastIndexOf('/') + 1);
  return script.nomodule || (/\.m?js$/i.test(file) && VENDOR_FILE_RE.test(file)) || FRAMEWORK_PATH_RE.test(path);
}

const LIBRARY_MARKERS_RE =
  /__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED|__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE|react\.dev\/errors\/|reactjs\.org\/docs\/error-decoder|zloirock\/core-js|WalletNotReadyError|@solana\/wallet-adapter|@solana\/web3\.js|drbg: tried 1000 values|redISqr works only with red numbers|i18next::|\[MetaMaskSDK: /;

const SOCIAL_LINK_RE =
  /https?:\/\/(?:x|twitter)\.com\/(?!intent\b|share\b|home\b|i\/)[A-Za-z0-9_]{1,15}|https?:\/\/t\.me\/[A-Za-z]/;

export function isLibraryCode(code, skip, mint) {
  return skip || !LIBRARY_MARKERS_RE.test(code)
    ? false
    : !(mint !== '' && code.includes(mint)) && !SOCIAL_LINK_RE.test(code);
}

function* stringLiterals(code, shouldStop = () => false) {
  const length = code.length;
  let restart = 0;
  let allowTemplates = true;
  while (true) {
    let i = restart;
    let prev = allowTemplates ? '' : '`';
    const badQuote = {
      '"': -1,
      "'": -1,
    };
    let regexBlockedUntil = -1;
    const templates = [];
    let parts = [];
    let nextCheck = i + STOP_CHECK_CHARS;
    while (i < length) {
      if (i >= nextCheck) {
        if (shouldStop()) {
          return;
        }
        nextCheck = i + STOP_CHECK_CHARS;
      }
      const top = templates.at(-1);
      const ch = code[i];
      if (top !== undefined && !top.inExpr) {
        if (ch === '\\') {
          i += 2;
        } else if (ch === '`') {
          parts.push(unescapeJs(code.slice(top.from, i)));
          templates.pop();
          i++;
          prev = 'string';
          if (templates.length === 0) {
            yield* parts;
            parts = [];
          }
        } else if (ch === '$' && code[i + 1] === '{') {
          parts.push(unescapeJs(code.slice(top.from, i)));
          top.inExpr = true;
          top.braces = 0;
          i += 2;
          prev = '{';
        } else {
          i++;
        }
        continue;
      }
      if (ch === '/' && code[i + 1] === '/') {
        const newline = code.indexOf('\n', i);
        i = newline < 0 ? length : newline;
        continue;
      }
      if (ch === '/' && code[i + 1] === '*') {
        const end = code.indexOf('*/', i + 2);
        i = end < 0 ? length : end + 2;
        continue;
      }
      if (ch === '/' && i > regexBlockedUntil && regexCanFollow(prev)) {
        const regexEnd = findRegexEnd(code, i);
        if (regexEnd < 0) {
          regexBlockedUntil = lineEnd(code, i);
        } else {
          i = regexEnd;
          prev = 'regex';
          continue;
        }
      }
      if (ch === '"' || ch === "'") {
        if (i < badQuote[ch]) {
          i++;
        } else {
          const [text, end] = readQuoted(code, i);
          if (text === null) {
            badQuote[ch] = end;
            i++;
          } else {
            if (templates.length > 0) {
              parts.push(text);
            } else {
              yield text;
            }
            i = end;
          }
        }
        prev = 'string';
        continue;
      }
      if (ch === '`' && allowTemplates) {
        templates.push({
          start: i,
          from: i + 1,
          braces: 0,
          inExpr: false,
        });
        i++;
        continue;
      }
      if (top !== undefined && (ch === '{' || ch === '}')) {
        if (ch === '{') {
          top.braces++;
        } else if (top.braces === 0) {
          top.inExpr = false;
          top.from = i + 1;
          i++;
          continue;
        } else {
          top.braces--;
        }
        prev = ch;
        i++;
        continue;
      }
      const charCode = code.charCodeAt(i);
      if (charCode <= 32) {
        i++;
        continue;
      }
      if (isIdentChar(charCode)) {
        let j = i + 1;
        while (
          j < length &&
          (isIdentChar(code.charCodeAt(j)) || (code.charCodeAt(j) >= 48 && code.charCodeAt(j) <= 57))
        ) {
          j++;
        }
        prev = code.slice(i, j);
        i = j;
        continue;
      }
      prev = ch;
      i++;
    }
    if (templates.length === 0) {
      return;
    }
    restart = templates[0].start + 1;
    allowTemplates = false;
  }
}

function isIdentChar(code) {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95 || code === 36;
}

const REGEX_AFTER_WORDS = new Set([
  'return',
  'typeof',
  'case',
  'do',
  'else',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'throw',
  'instanceof',
  'yield',
  'await',
]);

function regexCanFollow(prev) {
  return prev === '' || REGEX_AFTER_WORDS.has(prev) ? true : prev.length === 1 && '(,=:[!&|?{};+-*%<>~^'.includes(prev);
}

function lineEnd(code, at) {
  const newline = code.indexOf('\n', at);
  return newline < 0 ? code.length : newline;
}

function findRegexEnd(code, at) {
  let i = at + 1;
  let inClass = false;
  while (i < code.length) {
    const ch = code[i];
    if (ch === '\n') {
      return -1;
    }
    if (ch === '\\') {
      i += 2;
    } else {
      if (ch === '[') {
        inClass = true;
      } else if (ch === ']') {
        inClass = false;
      } else if (ch === '/' && !inClass) {
        for (i++; i < code.length && /[a-z]/i.test(code[i]);) {
          i++;
        }
        return i;
      }
      i++;
    }
  }
  return -1;
}

function readQuoted(code, at) {
  const quote = code[at];
  let i = at + 1;
  while (i < code.length) {
    const ch = code[i];
    if (ch === '\\') {
      i += 2;
    } else if (ch === quote) {
      return [unescapeJs(code.slice(at + 1, i)), i + 1];
    } else if (ch === '\n' || ch === '\r') {
      return [null, i];
    } else {
      i++;
    }
  }
  return [null, code.length];
}
