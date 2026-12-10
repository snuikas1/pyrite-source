// The launchpad check's code read (0.3.30): the JavaScript the launchpad's own front page loads, read as text (never
// run), for the Solana addresses its transactions are built from: the programs it calls and the wallets it pays. Each
// address is counted (how often the code names it) and marked when the code names it beside a fee word, so the
// programs and fee wallets rank first. The site check's own script reader (site/scripts.js) gives the prose strings
// (an app whose page is drawn by its scripts keeps its claims there) and the chunks a script imports.
import { CODE_ADDRESS_RE, findKeys } from '../site/addresses.js';
import { resolveUrl } from '../site/html.js';
import { isLibraryCode, isVendorScript, scriptStrings } from '../site/scripts.js';

export const CODE_LIMITS = {
  scripts: 25,
  bytes: 8 * 1024 * 1024,
  perScript: 3 * 1024 * 1024,
  atOnce: 4,
  addresses: 150,
  strings: 400,
};

const SCRIPT_MS = 8e3;

// framework files that never hold an app's addresses (React, Next's runtime), skipped to save the time
const FRAMEWORK_RE = /\/_next\/static\/chunks\/(?:framework|main|main-app|webpack|polyfills)[-.][^/]*\.js$|\/_(?:buildManifest|ssgManifest)\.js$/;

// Next.js names the page's chunks in its inline payload ("static/chunks/123-abc.js"), not always as script tags
const NEXT_CHUNK_RE = /(?:\/_next\/)?static\/chunks\/[\w/.~-]+?\.js/g;

const FEE_WORD_RE = /fee|treasury|recipient|vault|revenue|referr|platform|protocol|creator/i;

const NEAR_CHARS = 80;

// Every address in a piece of code with how often it is named and whether a fee word stands near it, into `into`:
// Map address → { mentions, fee }
export function countAddresses(code, into) {
  const keys = new Set(findKeys(code));
  if (keys.size === 0) {
    return into;
  }
  for (const match of code.matchAll(CODE_ADDRESS_RE)) {
    if (!keys.has(match[0])) {
      continue;
    }
    const entry = into.get(match[0]) ?? { mentions: 0, fee: false };
    entry.mentions++;
    if (!entry.fee) {
      const around = code.slice(Math.max(0, match.index - NEAR_CHARS), match.index + match[0].length + NEAR_CHARS);
      entry.fee = FEE_WORD_RE.test(around.replace(match[0], ' '));
    }
    into.set(match[0], entry);
  }
  return into;
}

// The scripts to read from a page, its own first: same-site scripts (any subdomain of the launchpad's domain), framework
// files left out, and the chunks Next.js names in the page's inline payload
export function scriptQueue(page, domain) {
  const own = (url) => {
    try {
      const host = new URL(url).hostname.toLowerCase();
      return domain !== null && (host === domain || host.endsWith(`.${domain}`));
    } catch {
      return false;
    }
  };
  const out = [];
  const seen = new Set();
  const add = (url, nomodule = false) => {
    if (url !== null && !seen.has(url) && own(url) && !FRAMEWORK_RE.test(new URL(url).pathname) && !nomodule) {
      seen.add(url);
      out.push(url);
    }
  };
  for (const script of page.scripts) {
    add(script.url, script.nomodule);
  }
  for (const inline of page.inline) {
    for (const match of inline.matchAll(NEXT_CHUNK_RE)) {
      const path = match[0].startsWith('/_next/') ? match[0] : `/_next/${match[0]}`;
      add(resolveUrl(path, page.url));
    }
  }
  // the app's own chunks before vendor ones, as the site check reads them
  const vendor = (url) => isVendorScript({ url, nomodule: false, tag: false });
  return [...out.filter((url) => !vendor(url)), ...out.filter(vendor)];
}

// The front page's code: { addresses: Map, strings: [], read: [urls], bytes, cut } where `cut` says why the read
// stopped early ('capped', 'timeout', a fetch's reason) or is null
export async function readCode(page, domain, ctx, budget) {
  const addresses = new Map();
  const strings = new Set();
  const read = [];
  let bytes = 0;
  let cut = null;
  const stop = () => budget.expired();
  const scan = (code, base, library) => {
    countAddresses(code, addresses);
    if (library) {
      return [];
    }
    let found;
    try {
      found = scriptStrings(code, stop);
    } catch {
      return [];
    }
    for (const text of found.strings) {
      if (strings.size < CODE_LIMITS.strings) {
        strings.add(text);
      }
    }
    return found.imports.map((imported) => resolveUrl(imported, base)).filter((url) => url !== null);
  };
  for (const inline of page.inline) {
    scan(inline, page.url, false);
  }
  const queue = scriptQueue(page, domain);
  const queued = new Set(queue);
  while (queue.length > 0) {
    if (read.length >= CODE_LIMITS.scripts || bytes >= CODE_LIMITS.bytes) {
      cut = 'capped';
      break;
    }
    if (budget.expired()) {
      cut = 'timeout';
      break;
    }
    const batch = queue.splice(0, Math.min(CODE_LIMITS.atOnce, CODE_LIMITS.scripts - read.length));
    const answers = await Promise.all(
      batch.map((url) =>
        ctx.fetch(url, { timeoutMs: Math.min(budget.left(), SCRIPT_MS), maxBytes: Math.min(CODE_LIMITS.perScript, Math.max(1, CODE_LIMITS.bytes - bytes)) }),
      ),
    );
    answers.forEach((res, i) => {
      if (!res.ok) {
        cut ??= res.reason ?? 'unreachable';
        return;
      }
      if (res.status === 404 || res.status === 410 || typeof res.body !== 'string') {
        return;
      }
      read.push(batch[i]);
      bytes += res.body.length;
      if (res.truncated) {
        cut ??= 'capped';
      }
      for (const url of scan(res.body, batch[i], isLibraryCode(res.body, false, ''))) {
        if (!queued.has(url) && scriptQueue({ url: page.url, scripts: [{ url, nomodule: false }], inline: [] }, domain).length > 0) {
          queued.add(url);
          queue.push(url);
        }
      }
    });
  }
  return { addresses, strings: [...strings], read, bytes, cut };
}
