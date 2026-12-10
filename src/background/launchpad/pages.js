// The launchpad check's pages (0.3.30): the launchpad's front page, then the pages it links that say how it works
// (docs, FAQ, fees, tokenomics: claims.js docLinks), each read once through the safe fetch (https only, public hosts,
// no cookies) and parsed by the site check's own HTML reader. A page's text is only ever data: it is searched for
// claims here and quoted to Claude inside the evidence block, never followed.
import { parseHtml } from '../site/html.js';
import { FIRST_RE, docLinks } from './claims.js';

const MAX_DOC_PAGES = 5;

// all the pages one check reads, the front page with them
const MAX_PAGES = 7;

// a page at most this long to answer, so one slow docs host never eats the whole time
const PAGE_MS = 6e3;

const isPageType = (headers) => {
  const type = headers?.get?.('content-type') ?? null;
  return type === null || /html|xml|text\/plain/i.test(type);
};

const words = (text) => text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;

// One page: { url, status, title, text, links, scripts, inline }, status 'read' or why it was not ('challenge',
// 'http 403', 'timeout', 'not a page'); a page with almost no text (an app drawn by its scripts) is 'app'
export async function readPage(url, ctx, budget) {
  const failed = (status, finalUrl = url) => ({ url: finalUrl, status, title: null, text: '', links: [], scripts: [], inline: [] });
  const left = budget.left();
  if (left <= 0) {
    return failed('timeout');
  }
  const res = await ctx.fetch(url, { timeoutMs: Math.min(left, PAGE_MS) });
  if (!res.ok) {
    return failed(res.reason ?? 'unreachable');
  }
  if (res.status === 404 || res.status === 410) {
    return failed(`http ${res.status}`, res.url);
  }
  if (!isPageType(res.headers)) {
    return failed('not a page', res.url);
  }
  let doc;
  try {
    doc = parseHtml(res.body, res.url, () => budget.expired());
  } catch {
    return failed('bad response', res.url);
  }
  return {
    url: res.url,
    status: words(doc.text) < 25 ? 'app' : 'read',
    title: doc.title,
    text: doc.text,
    links: doc.links,
    scripts: doc.scripts,
    inline: doc.inline,
  };
}

// The front page, then up to MAX_DOC_PAGES of its docs pages at once, then the fee and FAQ pages those docs link (a
// front page behind a bot wall still has its docs read): [front, ...docs], front first. No front page (a coin whose
// launchpad has no site Pyrite knows) is [].
export async function readPages(target, ctx, budget) {
  if (target.url === null) {
    return [];
  }
  const front = await readPage(target.url, ctx, budget);
  const domain = target.domain;
  const docs = docLinks(front.url, front.links, domain, MAX_DOC_PAGES).filter((url) => url !== front.url);
  const read = await Promise.all(docs.map((url) => readPage(url, ctx, budget)));
  const had = new Set([front.url, ...docs, ...read.map((p) => p.url)]);
  const next = [
    ...new Set(
      read
        .filter((p) => p.status === 'read')
        .flatMap((p) => docLinks(p.url, p.links, domain, MAX_DOC_PAGES))
        .filter((url) => !had.has(url) && FIRST_RE.test(decodeSafe(new URL(url).pathname).replace(/[-_/]/g, ' '))),
    ),
  ].slice(0, Math.max(0, MAX_PAGES - 1 - read.length));
  const more = budget.expired() ? [] : await Promise.all(next.map((url) => readPage(url, ctx, budget)));
  return [front, ...read, ...more];
}

function decodeSafe(path) {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}
