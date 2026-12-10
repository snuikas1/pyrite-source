import { isPublicKey } from '../../shared/base58.js';
import { CODE_ADDRESS_RE, findKeys } from './addresses.js';

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
  'keygen',
]);

const RAW_TEXT_TAGS = new Set([
  'script',
  'style',
  'template',
  'noscript',
  'iframe',
  'noembed',
  'noframes',
  'xmp',
  'textarea',
  'title',
]);

const BLOCK_TAGS = new Set(
  'address.article.aside.blockquote.body.caption.center.dd.details.dialog.dir.div.dl.dt.fieldset.figcaption.figure.footer.form.h1.h2.h3.h4.h5.h6.head.header.hgroup.hr.html.legend.li.main.menu.nav.ol.optgroup.option.p.pre.section.summary.table.tbody.td.tfoot.th.thead.tr.ul.br'.split(
    '.',
  ),
);

const INLINE_TAGS_GLUE = new Set(
  'b.strong.i.em.span.small.big.mark.u.s.strike.del.ins.sub.sup.font.abbr.cite.q.dfn.time.data.bdi.bdo.wbr.kbd.var.samp.tt.code'.split(
    '.',
  ),
);

const TAG_RE = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)/y;

const HIDDEN_STYLE_RE = /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i;

const SUSPENSE_ID_RE = /^S:[0-9a-z]+$/;

const KEY_IN_ATTR_RE = /[1-9A-HJ-NP-Za-km-z]{32}/;

const BLOCK_BREAK = '\n';

const WORD_BREAK = ' ';

const GLUE_MARK = '\u0001';

const STOP_CHECK_EVERY_TAGS = 512;

export function parseHtml(html, baseUrl, shouldStop = () => false) {
  let base = baseUrl;
  let baseSet = false;
  let title = null;
  const visible = [];
  const hidden = [];
  const links = new Map();
  const scripts = new Map();
  const inline = [];
  const assets = new Set();
  let refresh = null;
  const attrKeys = new Map();
  const hider = hiddenStack();
  let anchor = null;
  const emit = (text) => {
    (hider.hiding() ? hidden : visible).push(text);
    if (anchor) {
      anchor.text.push(text);
    }
  };
  const closeAnchor = () => {
    if (!anchor) {
      return;
    }
    const label = collapseSpaces(anchor.text.join('').replaceAll(GLUE_MARK, ' ')) || anchor.label;
    if (!links.has(anchor.url) || links.get(anchor.url) === '') {
      links.set(anchor.url, label);
    }
    anchor = null;
  };
  const addAsset = (url) => {
    const resolved = resolveUrl(url, base);
    if (resolved) {
      assets.add(resolved);
    }
  };
  const addRefresh = (content) => {
    const refreshTarget = parseRefresh(content, base);
    if (refreshTarget) {
      if (!links.has(refreshTarget.url)) {
        links.set(refreshTarget.url, '');
      }
      if (refresh === null && refreshTarget.delay <= 5) {
        refresh = refreshTarget.url;
      }
    }
  };
  let pos = 0;
  let tags = 0;
  let cut = false;
  while (pos < html.length) {
    if (++tags % STOP_CHECK_EVERY_TAGS === 0 && shouldStop()) {
      cut = true;
      break;
    }
    const lt = html.indexOf('<', pos);
    if (lt < 0) {
      emit(decodeHtml(html.slice(pos)));
      break;
    }
    if (lt > pos) {
      emit(decodeHtml(html.slice(pos, lt)));
    }
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      pos = end < 0 ? html.length : end + 3;
      continue;
    }
    if (html[lt + 1] === '!' || html[lt + 1] === '?') {
      const end = html.indexOf('>', lt);
      pos = end < 0 ? html.length : end + 1;
      continue;
    }
    const tag = readTag(html, lt);
    if (tag === null) {
      emit('<');
      pos = lt + 1;
      continue;
    }
    if (tag.end < 0) {
      break;
    }
    pos = tag.end;
    const name = tag.name;
    if (tag.closing) {
      hider.close(name);
      if (name === 'a') {
        closeAnchor();
      }
      emit(separatorFor(name));
      continue;
    }
    const attrs = parseAttrs(tag.attrs);
    const hiddenTag =
      (name === 'svg' && !/(?:^|[\s"'])\/$/.test(tag.attrs.trimEnd())) ||
      (attrs.has('hidden') && !SUSPENSE_ID_RE.test(attrs.get('id') ?? '')) ||
      HIDDEN_STYLE_RE.test(attrs.get('style') ?? '');
    collectAttrKeys(attrs, attrKeys, hider.hiding() || hiddenTag);
    if (attrs.has('src')) {
      addAsset(attrs.get('src'));
    }
    if (RAW_TEXT_TAGS.has(name)) {
      const closeRe = RegExp(`</${name}\\s*>`, 'ig');
      closeRe.lastIndex = pos;
      const close = closeRe.exec(html);
      const inner = html.slice(pos, close ? close.index : html.length);
      pos = close ? close.index + close[0].length : html.length;
      if (name === 'title' && title === null && !hider.has('svg')) {
        title = collapseSpaces(decodeHtml(inner)) || null;
      }
      if (name === 'script') {
        const src = attrs.get('src');
        if (src === undefined) {
          if (inner.trim() !== '') {
            inline.push(inner);
          }
        } else {
          addScript(scripts, src, base, true, attrs.has('nomodule'));
        }
      }
      if (name === 'textarea') {
        if (hiddenTag) {
          hidden.push(decodeHtml(inner));
        } else {
          emit(WORD_BREAK);
          emit(decodeHtml(inner));
          emit(WORD_BREAK);
        }
      }
      if (name === 'template' || name === 'noscript') {
        hidden.push(inner);
      }
      if (name === 'noscript') {
        for (const content of noscriptRefreshes(inner)) {
          addRefresh(content);
        }
      }
      continue;
    }
    if (name === 'base' && !baseSet && attrs.has('href')) {
      base = resolveUrl(attrs.get('href'), baseUrl) ?? base;
      baseSet = true;
    }
    if (name === 'link') {
      const rel = (attrs.get('rel') ?? '').toLowerCase();
      const href = attrs.get('href');
      if (href !== undefined) {
        addAsset(href);
        if (rel.includes('modulepreload') || (rel.includes('preload') && attrs.get('as') === 'script')) {
          addScript(scripts, href, base, false, false);
        }
      }
    }
    if (name === 'meta' && (attrs.get('http-equiv') ?? '').toLowerCase() === 'refresh') {
      addRefresh(attrs.get('content') ?? '');
    }
    if ((name === 'a' || name === 'area') && attrs.has('href')) {
      const href = resolveUrl(attrs.get('href'), base);
      if (href && name === 'a') {
        closeAnchor();
        anchor = {
          url: href,
          text: [],
          label: collapseSpaces(attrs.get('aria-label') ?? attrs.get('title') ?? ''),
        };
      } else if (href && !links.has(href)) {
        links.set(href, collapseSpaces(attrs.get('alt') ?? ''));
      }
    }
    emit(separatorFor(name));
    if (
      name === 'input' &&
      /^(?:|text|button|submit|reset|search|url)$/i.test(attrs.get('type') ?? '') &&
      attrs.has('value')
    ) {
      if (hiddenTag) {
        hidden.push(attrs.get('value'));
      } else {
        emit(attrs.get('value'));
        emit(WORD_BREAK);
      }
    }
    if (!VOID_TAGS.has(name)) {
      hider.open(name, hiddenTag);
    }
  }
  closeAnchor();
  const raw = visible.join('');
  const text = cleanPageText(raw.replaceAll(GLUE_MARK, ' '));
  const found = [];
  if (
    !textKeys(text, found, shouldStop) ||
    !textKeys(cleanPageText(raw.replaceAll(GLUE_MARK, '')), found, shouldStop)
  ) {
    cut = true;
  }
  const addresses = mergeKeys([
    ...found,
    ...(title === null
      ? []
      : findKeys(title).map((address) => ({
          address,
          where: 'text',
        }))),
    ...[...attrKeys].map(([address, where]) => ({
      address,
      where,
    })),
    ...findKeys(hidden.join(' ').replaceAll(GLUE_MARK, '')).map((address) => ({
      address,
      where: 'code',
    })),
  ]);
  return {
    title,
    text,
    links: [...links].map(([url, text]) => ({
      url,
      text,
    })),
    scripts: [...scripts.values()],
    inline,
    addresses,
    assets: [...assets],
    refresh,
    cut,
  };
}

function readTag(html, at) {
  TAG_RE.lastIndex = at;
  const match = TAG_RE.exec(html);
  if (!match) {
    return null;
  }
  const start = at + match[0].length;
  const tag = {
    closing: match[1] === '/',
    name: match[2].toLowerCase(),
    attrs: '',
    end: -1,
  };
  let afterEquals = false;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (ch === '>') {
      tag.attrs = html.slice(start, i);
      tag.end = i + 1;
      return tag;
    }
    if (afterEquals && (ch === '"' || ch === "'")) {
      const close = html.indexOf(ch, i + 1);
      if (close < 0) {
        return tag;
      }
      i = close;
      afterEquals = false;
    } else if (ch === '=') {
      afterEquals = true;
    } else if (!isHtmlSpace(ch)) {
      afterEquals = false;
    }
  }
  return tag;
}

function isHtmlSpace(ch) {
  return ch === ' ' || ch === '\n' || ch === '\t' || ch === '\r' || ch === '\f';
}

function parseAttrs(text) {
  const attrs = new Map();
  let i = 0;
  while (i < text.length) {
    while (i < text.length && (isHtmlSpace(text[i]) || text[i] === '/')) {
      i++;
    }
    if (i >= text.length) {
      break;
    }
    const start = i++;
    while (i < text.length && !isHtmlSpace(text[i]) && text[i] !== '/' && text[i] !== '=') {
      i++;
    }
    const name = text.slice(start, i).toLowerCase();
    let j = i;
    while (j < text.length && isHtmlSpace(text[j])) {
      j++;
    }
    let value = '';
    if (text[j] === '=') {
      for (j++; j < text.length && isHtmlSpace(text[j]);) {
        j++;
      }
      const quote = text[j];
      if (quote === '"' || quote === "'") {
        const close = text.indexOf(quote, j + 1);
        const end = close < 0 ? text.length : close;
        value = text.slice(j + 1, end);
        j = end + 1;
      } else {
        const start = j;
        while (j < text.length && !isHtmlSpace(text[j])) {
          j++;
        }
        value = text.slice(start, j);
      }
      i = j;
    }
    if (!attrs.has(name)) {
      attrs.set(name, decodeHtml(value));
    }
  }
  return attrs;
}

function hiddenStack() {
  const stack = [];
  const byName = new Map();
  const top = (name) => byName.get(name)?.at(-1) ?? -1;
  return {
    hiding: () => stack.length > 0,
    has: (name) => top(name) >= 0,
    open(name, hidden) {
      if (hidden) {
        stack.push({
          name,
          depth: 1,
        });
        const list = byName.get(name);
        if (list) {
          list.push(stack.length - 1);
        } else {
          byName.set(name, [stack.length - 1]);
        }
        return;
      }
      const index = top(name);
      if (index >= 0) {
        stack[index].depth++;
      }
    },
    close(name) {
      const index = top(name);
      if (!(index < 0 || --stack[index].depth > 0)) {
        while (stack.length > index) {
          byName.get(stack.pop().name).pop();
        }
      }
    },
  };
}

function separatorFor(tag) {
  return BLOCK_TAGS.has(tag) ? BLOCK_BREAK : INLINE_TAGS_GLUE.has(tag) ? GLUE_MARK : WORD_BREAK;
}

const META_REFRESH_RE = /^\s*(\d+)(?:\.\d*)?\s*(?:[;,]\s*)?(?:url\s*=\s*)?(['"]?)([^'"\s]+)\2/i;

function parseRefresh(content, base) {
  const match = META_REFRESH_RE.exec(content);
  const url = match ? resolveUrl(match[3], base) : null;
  return match && url !== null
    ? {
        delay: Number(match[1]),
        url,
      }
    : null;
}

function noscriptRefreshes(html) {
  const out = [];
  const re = /<meta\b/gi;
  for (let match = re.exec(html); match !== null; match = re.exec(html)) {
    const tag = readTag(html, match.index);
    if (tag === null || tag.end < 0) {
      break;
    }
    const attrs = parseAttrs(tag.attrs);
    if ((attrs.get('http-equiv') ?? '').toLowerCase() === 'refresh') {
      out.push(attrs.get('content') ?? '');
    }
    re.lastIndex = tag.end;
  }
  return out;
}

function collectAttrKeys(attrs, found, hidden) {
  let copyish = null;
  for (const [name, value] of attrs) {
    if (name === 'style' || name === 'integrity' || name === 'nonce' || !KEY_IN_ATTR_RE.test(value)) {
      continue;
    }
    copyish ??= !hidden && [...attrs].some(([otherName, otherValue]) => isCopyHint(otherName, otherValue));
    const labelled = !hidden && (isCopyAttr(name) || copyish);
    for (const address of findKeys(value)) {
      if (found.get(address) !== 'ca_label') {
        found.set(address, labelled ? 'ca_label' : 'code');
      }
    }
  }
}

const COPY_RE = /copy(?!right)|clipboard/i;

function isCopyAttr(name) {
  return COPY_RE.test(name) || /^data-(?:ca|contract|token)$/.test(name);
}

function isCopyHint(name, value) {
  return isCopyAttr(name)
    ? true
    : name === 'onclick'
      ? COPY_RE.test(value)
      : name === 'aria-label' || name === 'title'
        ? /\bcopy\b|clipboard/i.test(value)
        : name === 'class' || name === 'id'
          ? value.split(/\s+/).some(isCopyClass)
          : false;
}

const COPY_WORDS = new Set(['copy', 'clipboard']);

const COPY_TARGETS = new Set([
  'btn',
  'button',
  'icon',
  'ca',
  'address',
  'addr',
  'contract',
  'mint',
  'token',
  'clip',
  'clipboard',
]);

function isCopyClass(token) {
  const parts = token
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((part) => part !== '');
  return parts.length === 1
    ? /^(?:copy|clipboard|(?:ca|address|addr|contract|mint|token)copy|copy(?:ca|address|addr|contract|mint|token|btn|button|icon))$/.test(
        parts[0],
      )
    : parts.some((part) => COPY_WORDS.has(part)) && parts.some((part) => part !== 'copy' && COPY_TARGETS.has(part));
}

const CA_LABEL_RE =
  /(?:\bCA|\bC\.A\.?|\bcontract(?:\s*address)?|\btoken\s*(?:address|CA|contract|mint)|\bmint(?:\s*address)?)\s*(?:is)?\s*[:：=|>→\-–—]*\s*$/i;

const COPY_AFTER_RE = /^\s*[[(]?\s*(?:copy|📋)/i;

const LABEL_BEFORE_CHARS = 64;

const LABEL_AFTER_CHARS = 16;

function textKeys(text, out, shouldStop) {
  const lines = text.split('\n');
  let count = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const match of line.matchAll(CODE_ADDRESS_RE)) {
      if (++count % STOP_CHECK_EVERY_TAGS === 0 && shouldStop()) {
        return false;
      }
      if (!isPublicKey(match[0])) {
        continue;
      }
      const start = match.index;
      const end = start + match[0].length;
      const before =
        start === 0 ? (lines[i - 1] ?? '').slice(-64) : line.slice(Math.max(0, start - LABEL_BEFORE_CHARS), start);
      const after =
        end === line.length
          ? (lines[i + 1] ?? '').slice(0, LABEL_AFTER_CHARS)
          : line.slice(end, end + LABEL_AFTER_CHARS);
      out.push({
        address: match[0],
        where: CA_LABEL_RE.test(before) || COPY_AFTER_RE.test(after) ? 'ca_label' : 'text',
      });
    }
  }
  return true;
}

const WHERE_RANK = {
  ca_label: 3,
  text: 2,
  code: 1,
};

export function mergeKeys(list) {
  const best = new Map();
  for (const item of list) {
    const current = best.get(item.address);
    if (current === undefined || WHERE_RANK[item.where] > WHERE_RANK[current]) {
      best.set(item.address, item.where);
    }
  }
  return [...best].map(([address, where]) => ({
    address,
    where,
  }));
}

function addScript(scripts, src, base, fromTag, nomodule) {
  const url = resolveUrl(src, base);
  if (url === null) {
    return;
  }
  const existing = scripts.get(url);
  if (existing) {
    existing.tag ||= fromTag;
  } else {
    scripts.set(url, {
      url,
      tag: fromTag,
      nomodule,
    });
  }
}

export function resolveUrl(href, base) {
  const text = href.trim();
  if (text === '' || text.startsWith('#')) {
    return null;
  }
  try {
    const url = new URL(text, base);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

function cleanPageText(text) {
  return text
    .replace(/[\p{Cf}\u00ad]/gu, '')
    .split('\n')
    .map((line) =>
      collapseSpaces(line)
        .replace(/ ([.,;:!?%)\]])/g, '$1')
        .replace(/([([$#@]) /g, '$1'),
    )
    .filter((line) => line !== '')
    .join('\n');
}

function collapseSpaces(text) {
  return text.replace(/[\s\u00a0]+/g, ' ').trim();
}

const PAGE_ENTITY_RE = /&(?:#([0-9]{1,7});?|#[xX]([0-9a-fA-F]{1,6});?|([A-Za-z][A-Za-z0-9]{1,31});)/g;

const PAGE_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  copy: '©',
  reg: '®',
  trade: '™',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  middot: '·',
  bull: '•',
  times: '×',
  divide: '÷',
  deg: '°',
  plusmn: '±',
  euro: '€',
  pound: '£',
  yen: '¥',
  cent: '¢',
  sect: '§',
  para: '¶',
  larr: '←',
  rarr: '→',
  uarr: '↑',
  darr: '↓',
  harr: '↔',
  hearts: '♥',
  star: '☆',
  starf: '★',
  check: '✓',
  cross: '✗',
  dollar: '$',
  percnt: '%',
  num: '#',
  excl: '!',
  quest: '?',
  lpar: '(',
  rpar: ')',
  comma: ',',
  period: '.',
  colon: ':',
  semi: ';',
  sol: '/',
  bsol: '\\',
  commat: '@',
  lowbar: '_',
  verbar: '|',
  lsqb: '[',
  rsqb: ']',
  lcub: '{',
  rcub: '}',
  ast: '*',
  plus: '+',
  equals: '=',
  Hat: '^',
  grave: '`',
  shy: '\u00ad',
  ensp: ' ',
  emsp: ' ',
  thinsp: ' ',
  zwnj: '',
  zwj: '',
};

function decodeHtml(text) {
  return text.includes('&')
    ? text.replace(PAGE_ENTITY_RE, (match, decimal, hex, name) => {
        if (name !== undefined) {
          return Object.hasOwn(PAGE_ENTITIES, name) ? PAGE_ENTITIES[name] : match;
        }
        const code = parseInt(decimal ?? hex ?? '', decimal === undefined ? 16 : 10);
        return code > 0 && code <= 1114111 && (code < 55296 || code > 57343) ? String.fromCodePoint(code) : '�';
      })
    : text;
}
