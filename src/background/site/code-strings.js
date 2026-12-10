import { unescapeJs } from '../text/fold.js';

const VALUE_WINDOW = 4096;

const MAX_SITES = 2e4;

const MAX_VARS = 2e4;

const MAX_LINES = 400;

const MAX_CODE_BYTES = 24576;

const MAX_LINE_CHARS = 600;

const STOP_CHECK_EVERY = 64;

const INLINE_TAGS = new Set([
  'a',
  'span',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'code',
  'small',
  'mark',
  'sup',
  'sub',
  'abbr',
  'time',
  'kbd',
]);

export function codeStrings(code, shouldStop = () => false) {
  const vars = stringConstants(code);
  const { urls, xUnknown } = codeUrls(code, vars);
  const lines = [];
  let cut = false;
  let count = 0;
  const sites = [
    ...[...code.matchAll(TEXT_PROP_RE)].map((match) => ({
      at: (match.index ?? 0) + match[0].length,
      children: match[1] === 'children',
    })),
    ...[...code.matchAll(CREATE_ELEMENT_RE)].map((match) => ({
      at: match.index ?? 0,
      children: true,
    })),
  ].sort((a, b) => a.at - b.at);
  for (const { at, children } of sites) {
    if (!children && !/["'`]/.test(code[at] ?? '')) {
      continue;
    }
    if (count++ % STOP_CHECK_EVERY === 0 && shouldStop()) {
      cut = true;
      break;
    }
    if (count > MAX_SITES) {
      cut = true;
      break;
    }
    const value = new CodeReader(code, vars, at + VALUE_WINDOW).value(at, 0);
    if (value.text !== null) {
      for (const line of value.text.split('\n')) {
        const clean = squash(line);
        if (isUiText(clean, children)) {
          lines.push(
            clean.length > MAX_LINE_CHARS ? `${clean.slice(0, clean.lastIndexOf(' ', MAX_LINE_CHARS))} …` : clean,
          );
        }
      }
    }
  }
  const unique = dedupeLines(lines);
  let bytes = 0;
  const kept = [];
  for (const line of unique) {
    if (kept.length >= MAX_LINES || bytes + line.length + 1 > MAX_CODE_BYTES) {
      cut = true;
      break;
    }
    kept.push(line);
    bytes += line.length + 1;
  }
  return {
    lines: kept,
    urls,
    xUnknown,
    cut: cut || shouldStop(),
  };
}

const STRING_VAR_RE =
  /(?<![\w$.])([A-Za-z_$][\w$]{0,40})\s*=\s*(?:"([^"\\\n]{1,200})"|'([^'\\\n]{1,200})'|`([^`\\$\n]{1,200})`)(?=\s*[,;)}\n])/g;

function stringConstants(code) {
  const consts = new Map();
  for (const match of code.matchAll(STRING_VAR_RE)) {
    const name = match[1];
    const value = match[2] ?? match[3] ?? match[4];
    const known = consts.get(name);
    if (known === undefined) {
      if (consts.size < MAX_VARS) {
        consts.set(name, value);
      }
    } else if (known !== value) {
      consts.set(name, null);
    }
  }
  return consts;
}

const IDENT_RE = /^[A-Za-z_$][\w$]*$/;

const TEMPLATE_URL_RE = /`(https?:\/\/[^`\\$\s]{1,200})((?:\$\{[^{}`]{0,80}\}[^`\\$\s]{0,200})+)`/g;

const X_URL_CONCAT_RE =
  /(["'`])(https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/)\1\s*\+\s*([A-Za-z_$][\w$]*)(?![\w$(.[])/g;

const X_ROOT_URL_RE = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/$/i;

function codeUrls(code, consts) {
  const urls = new Set();
  let xUnknown = false;
  const constOf = (name) => (IDENT_RE.test(name) ? (consts.get(name) ?? null) : null);
  for (const match of code.matchAll(TEMPLATE_URL_RE)) {
    let url = match[1];
    let resolved = true;
    for (const part of match[2].matchAll(/\$\{([^{}`]*)\}([^`\\$\s]*)/g)) {
      const value = constOf(part[1].trim());
      if (value === null) {
        resolved = false;
      }
      url += (value ?? '') + part[2];
    }
    if (resolved && URL.canParse(url)) {
      urls.add(url);
    } else if (!resolved && X_ROOT_URL_RE.test(match[1])) {
      xUnknown = true;
    }
  }
  for (const match of code.matchAll(X_URL_CONCAT_RE)) {
    const value = constOf(match[3]);
    if (value !== null && URL.canParse(match[2] + value)) {
      urls.add(match[2] + value);
    } else {
      xUnknown = true;
    }
  }
  return {
    urls: [...urls],
    xUnknown,
  };
}

const TEXT_PROP_RE =
  /(?<![\w$.])(children|title|subtitle|description|desc|text|label|heading|headline|caption|tagline|question|answer|placeholder|alt|content)\s*:\s*/g;

const CREATE_ELEMENT_RE =
  /\(\s*0\s*,\s*[A-Za-z_$][\w$]*\.createElement\s*\)\s*\(|(?<![\w$.])(?:[A-Za-z_$][\w$]*\.)?createElement\s*\(/g;

const ELEMENT_CALL_RE =
  /\(\s*0\s*,\s*[A-Za-z_$][\w$]*\.(jsxs?|jsxDEV|createElement)\s*\)\s*\(|(?:[A-Za-z_$][\w$]*\.)?(jsxs?|jsxDEV|createElement)\s*\(/y;

const IDENT_STICKY_RE = /[A-Za-z_$][\w$]*/y;

const NO_VALUE = {
  text: null,
  end: -1,
};

function joinTexts(parts) {
  let text = '';
  let previous = null;
  for (const part of parts) {
    if (previous !== null && (previous.el || part.el) && /\S$/.test(text) && /^\S/.test(part.text)) {
      text += ' ';
    }
    text += part.text;
    previous = part;
  }
  return text;
}

const CodeReader = class {
  code;
  consts;
  stop;
  constructor(code, consts, stop) {
    this.code = code;
    this.consts = consts;
    this.stop = Math.min(stop, code.length);
  }
  value(at, depth) {
    const code = this.code;
    at = this.space(at);
    if (at >= this.stop) {
      return NO_VALUE;
    }
    const ch = code[at];
    if (ch === '"' || ch === "'") {
      const end = this.quoted(at);
      return end < 0
        ? NO_VALUE
        : {
            text: unescapeJs(code.slice(at + 1, end - 1)),
            end,
          };
    }
    if (ch === '`') {
      return this.template(at);
    }
    if (ch === '[') {
      return this.array(at, depth);
    }
    ELEMENT_CALL_RE.lastIndex = at;
    const call = ELEMENT_CALL_RE.exec(code);
    if (call !== null) {
      return this.element(ELEMENT_CALL_RE.lastIndex, (call[1] ?? call[2]) === 'createElement', depth);
    }
    IDENT_STICKY_RE.lastIndex = at;
    const ident = IDENT_STICKY_RE.exec(code);
    if (ident !== null) {
      const identEnd = IDENT_STICKY_RE.lastIndex;
      const next = code[this.space(identEnd)];
      if (next === ',' || next === ']' || next === '}' || next === ')') {
        return {
          text: this.consts.get(ident[0]) ?? null,
          end: identEnd,
        };
      }
    }
    return NO_VALUE;
  }
  array(at, depth) {
    const code = this.code;
    const items = [];
    for (at++; ;) {
      at = this.space(at);
      if (at >= this.stop) {
        return NO_VALUE;
      }
      if (code[at] === ']') {
        return {
          text: joinTexts(items),
          end: at + 1,
        };
      }
      const item = this.value(at, depth);
      if (item.text !== null || item.el === true) {
        items.push({
          text: item.text ?? '',
          el: item.el === true,
        });
      }
      const end = item.end >= 0 ? item.end : this.skip(at);
      if (end < 0) {
        return NO_VALUE;
      }
      at = this.space(end);
      if (code[at] === ',') {
        at++;
      } else if (code[at] !== ']') {
        return NO_VALUE;
      }
    }
  }
  element(at, isCreateElement, depth) {
    const code = this.code;
    at = this.space(at);
    let inline = false;
    if (code[at] === '"' || code[at] === "'" || code[at] === '`') {
      const end = code[at] === '`' ? this.skipTemplate(at) : this.quoted(at);
      if (end < 0) {
        return NO_VALUE;
      }
      const tag = code.slice(at + 1, end - 1).toLowerCase();
      if (tag === 'br') {
        return {
          text: '\n',
          end: this.close(end),
        };
      }
      inline = INLINE_TAGS.has(tag);
    }
    if (depth >= 3) {
      return {
        ...NO_VALUE,
        el: true,
      };
    }
    let pos = this.skip(at);
    const parts = [];
    if (pos >= 0 && code[pos] === ',') {
      pos = this.space(pos + 1);
      if (code[pos] === '{') {
        const props = this.props(pos, depth);
        if (props === null) {
          return NO_VALUE;
        }
        if (props.text !== null) {
          parts.push({
            text: props.text,
            el: false,
          });
        }
        pos = props.end;
      } else {
        pos = this.skip(pos);
      }
      while (isCreateElement && pos >= 0 && code[pos] === ',') {
        const child = this.value(pos + 1, depth + 1);
        if (child.text !== null || child.el === true) {
          parts.push({
            text: child.text ?? '',
            el: child.el === true,
          });
        }
        pos = child.end >= 0 ? this.space(child.end) : this.skip(pos + 1);
      }
    }
    if (pos < 0) {
      return NO_VALUE;
    }
    const closeEnd = this.close(pos);
    if (closeEnd < 0) {
      return NO_VALUE;
    }
    const text = joinTexts(parts);
    return {
      text: inline ? text : `\n${text}\n`,
      end: closeEnd,
      el: true,
    };
  }
  props(at, depth) {
    const code = this.code;
    let children = null;
    for (at++; ;) {
      at = this.space(at);
      if (at >= this.stop) {
        return null;
      }
      if (code[at] === '}') {
        return {
          text: children,
          end: this.space(at + 1),
        };
      }
      IDENT_STICKY_RE.lastIndex = at;
      const ident = IDENT_STICKY_RE.exec(code);
      const after = ident === null ? -1 : this.space(IDENT_STICKY_RE.lastIndex);
      let end;
      if (ident !== null && ident[0] === 'children' && code[after] === ':') {
        const value = this.value(after + 1, depth + 1);
        children = value.text;
        end = value.end >= 0 ? value.end : this.skip(after + 1);
      } else {
        end = this.skip(at);
      }
      if (end < 0) {
        return null;
      }
      at = this.space(end);
      if (code[at] === ',') {
        at++;
      } else if (code[at] !== '}') {
        return null;
      }
    }
  }
  close(at) {
    const code = this.code;
    while (true) {
      at = this.space(at);
      if (at < 0 || at >= this.stop) {
        return -1;
      }
      if (code[at] === ')') {
        return at + 1;
      }
      if (code[at] !== ',' || ((at = this.skip(at + 1)), at < 0)) {
        return -1;
      }
    }
  }
  template(at) {
    const code = this.code;
    let text = '';
    let start = at + 1;
    let i = at + 1;
    while (i < this.stop) {
      const ch = code[i];
      if (ch === '\\') {
        i += 2;
      } else if (ch === '`') {
        return {
          text: text + unescapeJs(code.slice(start, i)),
          end: i + 1,
        };
      } else if (ch === '$' && code[i + 1] === '{') {
        text += unescapeJs(code.slice(start, i));
        const end = this.skip(i + 2);
        if (end < 0 || code[end] !== '}') {
          return NO_VALUE;
        }
        const expr = code.slice(i + 2, end).trim();
        text += (IDENT_RE.test(expr) ? this.consts.get(expr) : null) ?? '…';
        start = i = end + 1;
      } else {
        i++;
      }
    }
    return NO_VALUE;
  }
  quoted(at) {
    const code = this.code;
    const quote = code[at];
    for (let i = at + 1; i < this.stop; i++) {
      const ch = code[i];
      if (ch === '\\') {
        i++;
      } else if (ch === quote) {
        return i + 1;
      } else if (ch === '\n' || ch === '\r') {
        return -1;
      }
    }
    return -1;
  }
  skip(at) {
    const code = this.code;
    let depth = 0;
    let i = at;
    while (i < this.stop) {
      const ch = code[i];
      if (ch === '"' || ch === "'") {
        i = this.quoted(i);
        if (i < 0) {
          return -1;
        }
        continue;
      }
      if (ch === '`') {
        i = this.skipTemplate(i);
        if (i < 0) {
          return -1;
        }
        continue;
      }
      if (ch === '(' || ch === '[' || ch === '{') {
        depth++;
      } else if (ch === ')' || ch === ']' || ch === '}') {
        if (depth === 0) {
          return i;
        }
        depth--;
      } else if (ch === ',' && depth === 0) {
        return i;
      }
      i++;
    }
    return -1;
  }
  skipTemplate(at, depth = 0) {
    const code = this.code;
    if (depth > 8) {
      return -1;
    }
    let i = at + 1;
    while (i < this.stop) {
      const ch = code[i];
      if (ch === '\\') {
        i += 2;
      } else if (ch === '`') {
        return i + 1;
      } else if (ch === '$' && code[i + 1] === '{') {
        const end = this.skip(i + 2);
        if (end < 0 || code[end] !== '}') {
          return -1;
        }
        i = end + 1;
      } else {
        i++;
      }
    }
    return -1;
  }
  space(at) {
    const code = this.code;
    while (at < this.stop && at < code.length && code.charCodeAt(at) <= 32) {
      at++;
    }
    return at;
  }
};

const CAMEL_RE = /^[a-z]+[A-Z][A-Za-z]*$/;

const CSS_WORD_RE = /^[a-z0-9[\]():%#_./!,-]+$/;

function squash(text) {
  return text.replace(/\s+/g, ' ').trim();
}

function isUiText(text, fromChildren) {
  if (text.length < 2 || text === '…' || /[{}<>]|=>/.test(text)) {
    return false;
  }
  const compact = text.replace(/ /g, '');
  const letters = compact.match(/\p{L}/gu)?.length ?? 0;
  if (letters === 0 || letters / compact.length < 0.5) {
    return false;
  }
  const words = text.split(' ');
  const wordy = words.filter((word) => /\p{L}/u.test(word)).length;
  return (!fromChildren && wordy < 2) ||
    words.filter((word) => CAMEL_RE.test(word)).length >= 2 ||
    (words.length >= 2 &&
      !/[A-Z.!?'’]/.test(text) &&
      words.every((word) => CSS_WORD_RE.test(word)) &&
      words.some((word) => /[-:/[]/.test(word)))
    ? false
    : words.length !== 1 || (!CAMEL_RE.test(text) && !/[_/]|\.\w/.test(text));
}

function dedupeLines(lines) {
  const seen = new Set();
  const kept = [];
  for (const line of lines) {
    const key = line.toLowerCase();
    if (
      !seen.has(key) &&
      (seen.add(key),
      kept.push({
        line,
        key,
      }),
      kept.length >= MAX_LINES * 2)
    ) {
      break;
    }
  }
  return kept
    .filter(
      (entry) =>
        !kept.some((other) => other !== entry && other.key.length > entry.key.length && other.key.includes(entry.key)),
    )
    .map((entry) => entry.line);
}
