import { isValidReceipt } from '../../shared/receipts.js';
import { makeFact, unavailableFact } from '../facts/fact.js';
import { startBudget } from '../services/dns.js';
import { unescapeJs } from '../text/fold.js';
import { classifySite, parseSiteUrl } from '../web/classify-site.js';
import { caComingSoon } from './ca-soon.js';
import { codeStrings } from './code-strings.js';
import { mergeKeys, parseHtml, resolveUrl } from './html.js';
import { neverDeployed, parkedSignature } from './page-state.js';
import { isLibraryCode, isVendorScript, scriptStrings } from './scripts.js';
import { getDomain } from 'tldts';

const SITE_BUDGET_MS = 6e3;

const MAX_CHUNKS = 15;

const MAX_CHUNK_BYTES = 2097152;

// 0.3.10: the site's scripts are fetched up to 4 at once (0.3.9 read them one at a time), and still read one by one in
// queue order, each against the same caps (count, bytes, the site's time budget) as before
const SCRIPTS_AT_ONCE = 4;

const MAX_STRINGS = 2e3;

const DEDUPE_SCAN_LIMIT = 67108864;

const MIN_PAGE_WORDS = 25;

const MIN_APP_WORDS = 5;

const RETRY_DELAY_MS = 1e3;

export async function fetchSite(url, mint, ctx) {
  const budget = startBudget(ctx, SITE_BUDGET_MS);
  const failed = (reason) => ({
    page: unavailableFact('site_page', reason, ctx.now()),
    code: unavailableFact('site_code', reason, ctx.now()),
  });
  const target = parseSiteUrl(url);
  if (!target) {
    return failed('refused host');
  }
  let read = await readPage(target.href, ctx, budget);
  if ('reason' in read && SERVER_ERROR_RE.test(read.reason) && budget.left() > RETRY_DELAY_MS) {
    await ctx.sleep(RETRY_DELAY_MS);
    read = await readPage(target.href, ctx, budget);
  }
  if ('reason' in read) {
    return failed(read.reason);
  }
  let verdict = pageVerdict(read, target);
  const redirect = verdict.state === 'ok' && !read.doc.cut ? clientRedirect(read.doc, read.r.url) : null;
  if (redirect !== null) {
    read = await readPage(redirect, ctx, budget);
    if ('reason' in read) {
      return failed(read.reason);
    }
    verdict = pageVerdict(read, target);
  }
  const { r: res, doc } = read;
  if (verdict.state === 'ok' && (res.status === 404 || res.status === 410)) {
    return failed(`http ${res.status}`);
  }
  const finalUrl = new URL(res.url);
  const receipts = pageReceipts(target);
  const finalDomain =
    getDomain(target.hostname, {
      allowPrivateDomains: true,
    }) ?? target.hostname;
  const page = {
    url: target.href,
    finalUrl: res.url,
    finalDomain,
    status: res.status,
    state: verdict.state,
    signature: verdict.signature,
    title: doc.title,
    text: doc.text,
    links: doc.links.map((link) => ({
      url: link.url,
      text: link.text,
      from: 'html',
    })),
    addresses: doc.addresses,
    caComingSoon: caComingSoon(mint, doc.addresses, doc.text),
  };
  if (page.state !== 'ok') {
    const opts = {
      receipts,
      ...(doc.cut
        ? {
            partial: 'timeout',
          }
        : {}),
    };
    return {
      page: makeFact('site_page', page, ctx.now(), opts),
      code: makeFact(
        'site_code',
        {
          strings: [],
          chunks: 0,
          bytes: 0,
        },
        ctx.now(),
        opts,
      ),
    };
  }
  const finalClass = classifySite(res.url, mint);
  if (finalClass?.class === 'own') {
    page.finalDomain = finalClass.domain;
  }
  const code = await readScripts(doc, finalUrl, mint, ctx, budget);
  const partial = res.truncated ? 'capped' : doc.cut ? 'timeout' : code.cut;
  const pageText = `${doc.title ?? ''}\n${doc.text}`;
  const needsApp = wordCount(doc.text) < MIN_PAGE_WORDS && code.scripts.length > 0;
  const appText = needsApp ? notInText(code.ui, pageText).join('\n') : '';
  const seenUrls = new Set(page.links.map((link) => link.url));
  const codeLinks = code.urls
    .filter((url) => !seenUrls.has(url))
    .map((url) => ({
      url,
      text: '',
      from: 'code',
    }));
  const addresses = mergeKeys([
    ...page.addresses,
    ...code.addresses.map((address) => ({
      address,
      where: 'code',
    })),
  ]);
  const full = {
    ...page,
    links: [...page.links, ...codeLinks],
    addresses,
    caComingSoon: caComingSoon(mint, addresses, doc.text),
    textFrom: needsApp ? (wordCount(appText) >= MIN_APP_WORDS ? 'app' : 'none') : 'html',
    ...(appText === ''
      ? {}
      : {
          appText,
        }),
    ...(code.xUnknown
      ? {
          xLinkUnknown: true,
        }
      : {}),
  };
  const strings = notInText(code.strings.slice(0, MAX_STRINGS), `${pageText}\n${appText}`);
  const codePartial = partial ?? (code.strings.length > MAX_STRINGS ? 'capped' : null);
  return {
    page: makeFact('site_page', full, ctx.now(), {
      receipts,
      ...(partial === null
        ? {}
        : {
            partial,
          }),
    }),
    code: makeFact(
      'site_code',
      {
        strings,
        chunks: code.chunks,
        bytes: code.bytes,
      },
      ctx.now(),
      {
        receipts,
        ...(codePartial === null
          ? {}
          : {
              partial: codePartial,
            }),
      },
    ),
  };
}

async function readPage(url, ctx, budget) {
  const res = await ctx.fetch(url, {
    timeoutMs: budget.left(),
  });
  if (!res.ok) {
    return {
      reason: res.reason,
    };
  }
  if (!isPageType(res.headers)) {
    return {
      reason: 'bad response',
    };
  }
  try {
    return {
      r: res,
      doc: parseHtml(res.body, res.url, () => budget.expired()),
    };
  } catch {
    return {
      reason: 'bad response',
    };
  }
}

async function readScripts(doc, pageUrl, mint, ctx, budget) {
  const strings = new Set();
  const urls = new Set();
  const addresses = new Set();
  const read = [];
  const ui = [];
  let xUnknown = false;
  const expired = () => budget.expired();
  let cut = null;
  const scan = (code, base) => {
    let found;
    try {
      found = scriptStrings(code, expired);
    } catch {
      cut ??= 'bad response';
      return [];
    }
    if (found.cut) {
      cut ??= 'timeout';
    }
    found.strings.forEach((text) => strings.add(text));
    found.urls.forEach((url) => urls.add(url));
    found.addresses.forEach((address) => addresses.add(address));
    const jsx = codeStrings(code, expired);
    if (jsx.cut) {
      cut ??= expired() ? 'timeout' : 'capped';
    }
    ui.push(...jsx.lines);
    jsx.urls.forEach((url) => urls.add(url));
    xUnknown ||= jsx.xUnknown;
    return found.imports.map((imported) => resolveUrl(imported, base)).filter((url) => url !== null);
  };
  for (const inline of doc.inline) {
    if (expired()) {
      cut ??= 'timeout';
      break;
    }
    scan(inline, pageUrl.href);
  }
  const seen = new Set();
  let queue = [];
  const enqueue = (script) => {
    if (!seen.has(script.url)) {
      seen.add(script.url);
      if (new URL(script.url).origin === pageUrl.origin && (isOwnTag(script) || !isVendorScript(script))) {
        queue.push(script);
      }
    }
  };
  doc.scripts.forEach(enqueue);
  const isAppChunk = queue.map((script) =>
    /\/_next\/static\/chunks\/(?:app|pages)\//.test(new URL(script.url).pathname),
  );
  queue = [...queue.filter((script, i) => isAppChunk[i]), ...queue.filter((script, i) => !isAppChunk[i])];
  let chunks = 0;
  let bytes = 0;
  // the scripts fetched ahead, in queue order: only ones a script-at-a-time read would reach by count, started while the
  // bytes and the budget leave room, each with the byte room left when it starts. The next one in line always starts
  // once the loop's own checks pass, as 0.3.9's did.
  const ahead = [];
  const fetchAhead = () => {
    while (
      ahead.length < SCRIPTS_AT_ONCE &&
      queue.length > 0 &&
      chunks + ahead.length < MAX_CHUNKS &&
      bytes < MAX_CHUNK_BYTES &&
      (ahead.length === 0 || !budget.expired())
    ) {
      const script = queue.shift();
      const room = MAX_CHUNK_BYTES - bytes;
      const fetched = ctx.fetch(script.url, {
        timeoutMs: budget.left(),
        maxBytes: room,
      });
      fetched.catch(() => {});
      ahead.push({ script, room, fetched });
    }
  };
  while (ahead.length > 0 || queue.length > 0) {
    if (chunks >= MAX_CHUNKS || bytes >= MAX_CHUNK_BYTES) {
      cut = 'capped';
      break;
    }
    if (budget.expired()) {
      cut = 'timeout';
      break;
    }
    fetchAhead();
    const next = ahead.shift();
    const script = next.script;
    const room = MAX_CHUNK_BYTES - bytes;
    let res = await next.fetched;
    // fetched with more room than is left now: kept only when its whole body fits the room left (the raw body is at
    // most its UTF-8 length plus a byte-order mark), else fetched again with the room a one-at-a-time read gives it
    if (
      res.ok &&
      res.status !== 404 &&
      res.status !== 410 &&
      next.room !== room &&
      (res.truncated || utf8Length(res.body) + 3 > room)
    ) {
      res = await ctx.fetch(script.url, {
        timeoutMs: budget.left(),
        maxBytes: room,
      });
    }
    chunks++;
    if (!res.ok) {
      cut ??= res.reason;
      continue;
    }
    if (res.status === 404 || res.status === 410) {
      continue;
    }
    read.push(script.url);
    let body = res.body;
    if (res.truncated || utf8Length(body) > room) {
      body = clipUtf8(body, room);
      cut ??= 'capped';
    }
    bytes += utf8Length(body);
    if (!(body === '' || isLibraryCode(body, isOwnTag(script) && !isVendorScript(script), mint))) {
      scan(body, script.url).forEach((url) =>
        enqueue({
          url,
          tag: false,
          nomodule: false,
        }),
      );
    }
  }
  return {
    strings: [...strings],
    urls: [...urls],
    addresses: [...addresses],
    scripts: read,
    ui: [...new Set(ui)],
    xUnknown,
    chunks,
    bytes,
    cut,
  };
}

function isOwnTag(script) {
  return script.tag && !/^\/_(?:next|nuxt)\//.test(new URL(script.url).pathname);
}

function isPageType(headers) {
  const type = headers.get('content-type');
  return type === null || /html|xml|text\/plain/i.test(type);
}

const SERVER_ERROR_RE = /^http 5\d\d$/;

function wordCount(text) {
  return text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
}

function utf8Length(text) {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 128) {
      bytes += 1;
    } else if (code < 2048) {
      bytes += 2;
    } else if (code >= 55296 && code <= 56319) {
      bytes += 4;
      i++;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function clipUtf8(text, max) {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const size = code < 128 ? 1 : code < 2048 ? 2 : code >= 55296 && code <= 56319 ? 4 : 3;
    if (bytes + size > max) {
      return text.slice(0, i);
    }
    bytes += size;
    if (size === 4) {
      i++;
    }
  }
  return text;
}

function notInText(lines, text) {
  const folded = foldSpaces(text);
  let scanned = 0;
  return lines.filter((line) => {
    scanned += folded.length;
    return scanned > DEDUPE_SCAN_LIMIT || !folded.includes(foldSpaces(line));
  });
}

function foldSpaces(text) {
  return text.replace(/\s+/g, ' ').toLowerCase();
}

function pageReceipts(url) {
  const receipt = {
    template: 'site_page',
    host: url.hostname,
    path: url.pathname,
  };
  return isValidReceipt(receipt) ? [receipt] : [];
}

const JS_REDIRECT_RE =
  /\blocation(?:\.href)?\s*=\s*(["'`])([^"'`\s]{1,2048})\1|\blocation\.(?:replace|assign)\(\s*(["'`])([^"'`\s]{1,2048})\3\s*\)/;

function clientRedirect(doc, url) {
  const origin = new URL(url).origin;
  if (doc.text !== '' || doc.scripts.some((script) => script.tag && new URL(script.url).origin === origin)) {
    return null;
  }
  let target = doc.refresh;
  for (const inline of doc.inline) {
    if (target !== null) {
      break;
    }
    const match = JS_REDIRECT_RE.exec(inline);
    if (match) {
      target = resolveUrl(unescapeJs(match[2] ?? match[4]), url);
    }
  }
  const parsed = target === null ? null : parseSiteUrl(target);
  return parsed === null || parsed.href === url ? null : parsed.href;
}

function pageVerdict({ r: res, doc }, target) {
  const url = new URL(res.url);
  const never = neverDeployed(res.headers, doc, url);
  if (never !== null) {
    return {
      state: 'never_deployed',
      signature: never,
    };
  }
  const parked = parkedSignature(res.headers, doc, target, url);
  return parked === null
    ? {
        state: 'ok',
        signature: null,
      }
    : {
        state: 'parked',
        signature: parked,
      };
}
