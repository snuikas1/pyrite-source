// npm run test:axiom: Pyrite's pill on live axiom.trade coin pages, for the build installed on this Mac. Runs in the test
// Edge (its own profile, debug port 9333), never headless: Cloudflare blocks it. Each coin opens in a new tab of that
// window. The pill sits in a closed shadow root, so it is read through a CDP session with the DOM tree pierced. A coin
// passes when the pill is visible, names that coin in its title and has left 'checking' for a verdict ('failed' fails). Claude is
// off for the run (claudeOn in chrome.storage.local) and its value is put back after. Only the tabs this script opened
// are closed. Usage: node test/browser/axiom-live.mjs [mint ...] (default: COINS). Exit 0 all pass, 1 a coin failed,
// 2 setup needed.
import { createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { isPublicKey } from '../../src/shared/base58.js';
import { CLAUDE_ON_KEY } from '../../src/shared/storage.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOME = homedir();
const INSTALLED = join(HOME, 'Library', 'Application Support', 'Pyrite', 'app', 'extension');
const PROFILE = join(HOME, '.pyrite-test', 'Edge profile');
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
const PORT = 9333;
const CDP = `http://127.0.0.1:${PORT}`;
const EXT_NAME = 'Pyrite';
const SETUP =
  'one-time setup: in the test Edge window, edge://extensions, Developer mode on, Load unpacked ~/Library/Application Support/Pyrite/app/extension';
const LOGIN = 'log the alt into Axiom in the test Edge window';
// The default coins (Solana mints), each from this repo's own recordings: BONK as test/unit/coin-path.test.mjs:6 spells
// it (the brief's spelling differs in one letter, YLB1 for YaB1); 'waldo' is test/replay/fixtures.mjs:318 and its Axiom
// logo request is test/fixtures/narrative/narrative-bahd3v.json:628; the third is test/fixtures/replay/live0313-pablo-5fwu.json:3
export const COINS = [
  'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  'BAhD3vUoHxDHWwA7D9755VAi8tyTGJerQqVw4kL76zSJ',
  '5fWUvAaZM3NWhrp7dNVGK87fqna639LvtTRHGhpRpump',
];
// Time a coin may take to leave 'checking': the chain resolve's own budget (src/background/chain/resolve.js:369, 90 s)
// and a margin. The cap is 120 s.
const WAIT_MS = 100_000;
// Time Axiom gets to move a visitor from /meme/ to /token/ (or bounce a logged-out one to its landing page)
const REDIRECT_MS = 15_000;
const POLL_MS = 1_000;
const CHALLENGE_SELECTOR = '#challenge-form, #cf-challenge-running, #challenge-running';
// the states that mean the check ended (shared/pill.js idleSlot2: clear or failed; a finding is an ended verdict too)
const ENDED = new Set(['failed', 'red', 'amber', 'clear']);
const REASON = {
  clear: 'no findings',
  red: 'a red verdict',
  amber: 'an amber verdict',
  failed: 'the check failed: an error, not a verdict',
};
// reads the pill's box in the page: a closed shadow root can only be reached through its node
const BOX =
  'function () { const r = this.getBoundingClientRect(); const s = getComputedStyle(this); return { width: r.width, height: r.height, display: s.display, visibility: s.visibility, opacity: s.opacity }; }';

// a stop with the line to print and the exit code (2 setup needed, 1 a failure)
class Stop extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(check, ms) {
  const end = Date.now() + ms;
  for (;;) {
    const found = await check();
    if (found) return found;
    if (Date.now() >= end) return null;
    await sleep(300);
  }
}

// The extension ID a manifest key gives (Chrome's rule): the first 16 bytes of the key's SHA-256, each hex digit read as a-p
export function extensionId(key) {
  const hex = createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex').slice(0, 32);
  return [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

// The short address the pill's title shows (src/shared/reasons.js:12)
export function shortMint(mint) {
  return mint.length > 12 ? `${mint.slice(0, 4)}…${mint.slice(-4)}` : mint;
}

const attr = (node, name) => {
  const list = node.attributes ?? [];
  for (let i = 0; i + 1 < list.length; i += 2) {
    if (list[i] === name) return list[i + 1];
  }
  return null;
};

// the pill is the div with class pill and role button (src/shared/panel/pill-view.js:3-8)
const isPill = (node) =>
  node.localName === 'div' &&
  (attr(node, 'class') ?? '').split(/\s+/).includes('pill') &&
  attr(node, 'role') === 'button';

// The pill in a DOM.getDocument tree read with pierce: true. The overlay's host, pyrite-ui, holds the pill in a closed
// shadow root (src/content/overlay.js:45-65). hosts counts the pyrite-ui elements; pill is the first pill inside one, or null.
export function findPill(doc) {
  let hosts = 0;
  let pill = null;
  const visit = (node, inHost) => {
    const host = inHost || node.localName === 'pyrite-ui';
    if (node.localName === 'pyrite-ui') hosts++;
    if (host && pill === null && isPill(node)) pill = node;
    for (const child of [...(node.shadowRoots ?? []), ...(node.children ?? [])]) visit(child, host);
  };
  visit(doc, false);
  return { hosts, pill };
}

// the text under a node, its text nodes in order
export function textOf(node) {
  const parts = [];
  const visit = (n) => {
    if (n.nodeType === 3) parts.push(n.nodeValue);
    for (const child of n.children ?? []) visit(child);
  };
  visit(node);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

// what the pill says: its tone (data-tone), title, aria-label, whether it has the hidden attribute, and its text
// (src/shared/panel/pill-view.js:33-37)
export function pillReading(pill) {
  return {
    tone: attr(pill, 'data-tone') ?? '',
    title: attr(pill, 'title') ?? '',
    label: attr(pill, 'aria-label') ?? '',
    hidden: attr(pill, 'hidden') !== null,
    text: textOf(pill),
  };
}

// The ended state a tone means (src/shared/panel/pill-view.js and panel-model.js pillTone): 'failed' is the error tone
// (a dashed pill reading "check failed", not a verdict), 'red' and 'amber' are findings, 'clear' is grey with none
export function pillState(tone) {
  switch (tone) {
    case 'checking':
      return 'checking';
    case 'error':
      return 'failed';
    case 'red':
    case 'amber':
      return tone;
    case 'grey':
      return 'clear';
    default:
      return 'unknown';
  }
}

// on screen: not hidden, drawn at a size, not display:none, visibility:hidden or transparent (box read in the page)
export function isVisible(reading, box) {
  return (
    !reading.hidden &&
    box.width > 0 &&
    box.height > 0 &&
    box.display !== 'none' &&
    box.visibility !== 'hidden' &&
    box.opacity !== '0'
  );
}

// the pill is for this coin when its title or label carries the coin's short address (src/shared/panel/panel-model.js:40-71)
export function namesCoin(reading, mint) {
  const short = shortMint(mint);
  return reading.title.includes(short) || reading.label.includes(short);
}

// Cloudflare's challenge page: its title, or its challenge address
export function isChallenge(title, url) {
  return (
    /just a moment|checking your browser|attention required! \| cloudflare/i.test(title) ||
    /__cf_chl|cdn-cgi\/challenge-platform/.test(url)
  );
}

// The verdict for one coin. probe: { reading (null when there is no pill), visible, challenge, error }.
export function verdict(probe, mint) {
  const { reading } = probe;
  const state = reading === null ? 'none' : pillState(reading.tone);
  if (reading === null || !ENDED.has(state)) {
    if (probe.challenge) {
      return { pass: false, state: 'challenge', reason: 'Cloudflare challenge page, still up at the time limit' };
    }
    if (reading === null) {
      return { pass: false, state, reason: `no pill on the page${probe.error ? ` (read error: ${probe.error})` : ''}` };
    }
    return { pass: false, state, reason: `no ended state at the time limit (tone "${reading.tone}")` };
  }
  if (!namesCoin(reading, mint)) {
    return { pass: false, state, reason: `the pill names another coin: "${reading.title}"` };
  }
  if (!probe.visible) {
    return { pass: false, state, reason: 'the pill is on the page but not visible' };
  }
  // an ended check that errored is what this test is for: it fails (a red or amber verdict is a working check)
  return { pass: state !== 'failed', state, reason: REASON[state] };
}

// The installed build: its version and the extension ID its manifest key gives
function installedBuild() {
  const file = join(INSTALLED, 'manifest.json');
  if (!existsSync(file)) {
    throw new Stop(`no installed Pyrite at ${file}: install the build first`, 2);
  }
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  return { version: manifest.version, id: manifest.key ? extensionId(manifest.key) : null };
}

async function cdpUp() {
  try {
    return (await fetch(`${CDP}/json/version`, { signal: AbortSignal.timeout(1_000) })).ok;
  } catch {
    return false;
  }
}

// an Edge already on this profile (pgrep finds it) without the debug port
function profileInUse() {
  try {
    execFileSync('pgrep', ['-f', PROFILE]);
    return true;
  } catch {
    return false;
  }
}

async function connect() {
  if (await cdpUp()) {
    return { browser: await chromium.connectOverCDP(CDP), launched: false };
  }
  if (profileInUse()) {
    throw new Stop(`an Edge already uses ${PROFILE} without port ${PORT}: quit that Edge window and run this again`, 2);
  }
  const edge = spawn(
    EDGE,
    [
      `--user-data-dir=${PROFILE}`,
      `--remote-debugging-port=${PORT}`,
      '--no-first-run',
      '--no-default-browser-check',
      'about:blank',
    ],
    { detached: true, stdio: 'ignore' },
  );
  edge.on('error', () => {});
  edge.unref();
  if (!(await waitFor(cdpUp, 20_000))) {
    throw new Stop(`the test Edge did not open port ${PORT} within 20 s`, 2);
  }
  return { browser: await chromium.connectOverCDP(CDP), launched: true };
}

// Pyrite's service worker, found by its manifest name. An idle worker is not listed, so a tab on the extension's own
// popup starts it; that tab is closed again.
async function pyriteWorker(ctx, id) {
  const find = async () => {
    for (const worker of ctx.serviceWorkers()) {
      const name = await worker.evaluate(() => chrome.runtime.getManifest().name).catch(() => null);
      if (name === EXT_NAME) return worker;
    }
    return null;
  };
  const listed = await waitFor(find, 3_000);
  if (listed !== null || id === null) {
    return listed;
  }
  const tab = await ctx.newPage();
  try {
    await tab.goto(`chrome-extension://${id}/popup.html`, { timeout: 8_000 }).catch(() => {});
    // 0.3.29: a port from the popup wakes a worker the page load alone left asleep (a freshly launched Edge after an
    // install read as "one-time setup" twice on 2026-12-02 with the card loaded)
    await tab.evaluate(() => void chrome.runtime.connect({ name: 'axiom-live-wake' })).catch(() => {});
    return await waitFor(find, 8_000);
  } finally {
    await tab.close().catch(() => {});
  }
}

const loadedVersion = (worker) => worker.evaluate(() => chrome.runtime.getManifest().version);

// one look at the pill through the DOM tree (pierced) and its box in the page
async function probePill(cdp) {
  try {
    const { root: doc } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    const { pill } = findPill(doc);
    if (pill === null) {
      return { reading: null, visible: false, error: null };
    }
    const reading = pillReading(pill);
    const { object } = await cdp.send('DOM.resolveNode', { backendNodeId: pill.backendNodeId });
    const { result } = await cdp.send('Runtime.callFunctionOn', {
      objectId: object.objectId,
      functionDeclaration: BOX,
      returnByValue: true,
    });
    return { reading, visible: isVisible(reading, result.value), error: null };
  } catch (error) {
    // the page may still be loading; the next look tries again
    return { reading: null, visible: false, error: error.message.split('\n')[0] };
  }
}

// One coin: a new tab at its Axiom address, read until the pill leaves 'checking' or the time limit runs out
async function checkCoin(ctx, mint) {
  const page = await ctx.newPage();
  const started = Date.now();
  try {
    const cdp = await ctx.newCDPSession(page);
    await page.goto(`https://axiom.trade/meme/${mint}`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    let probe;
    for (;;) {
      const url = page.url();
      const title = await page.title().catch(() => '');
      const challenge =
        isChallenge(title, url) ||
        (await page
          .locator(CHALLENGE_SELECTOR)
          .count()
          .catch(() => 0)) > 0;
      if (!challenge && !url.includes(mint) && Date.now() - started > REDIRECT_MS) {
        throw new Stop(`${LOGIN} (Axiom showed ${url})`, 2);
      }
      probe = { ...(await probePill(cdp)), challenge };
      if (probe.reading !== null && ENDED.has(pillState(probe.reading.tone))) break;
      if (Date.now() - started >= WAIT_MS) break;
      await sleep(POLL_MS);
    }
    return {
      mint,
      url: page.url(),
      seconds: Math.round((Date.now() - started) / 100) / 10,
      ...verdict(probe, mint),
      text: probe.reading?.text ?? null,
      title: probe.reading?.title ?? null,
    };
  } finally {
    await page.close().catch(() => {});
  }
}

function line(result) {
  const seconds = result.seconds === null ? '-' : `${result.seconds}s`;
  return `${result.pass ? 'PASS' : 'FAIL'} ${result.mint} ${result.state} ${seconds} ${result.reason}`;
}

async function setClaude(worker, value) {
  return worker.evaluate(
    async ({ key, value }) => {
      const got = await chrome.storage.local.get(key);
      await chrome.storage.local.set({ [key]: value });
      return { had: key in got, value: got[key] };
    },
    { key: CLAUDE_ON_KEY, value },
  );
}

async function restoreClaude(ctx, id, before) {
  const worker = await pyriteWorker(ctx, id);
  if (worker === null) {
    throw new Error(
      `the Pyrite worker is gone: set claudeOn back by hand (it was ${before.had ? before.value : 'unset'})`,
    );
  }
  await worker.evaluate(
    ({ key, had, value }) => (had ? chrome.storage.local.set({ [key]: value }) : chrome.storage.local.remove(key)),
    { key: CLAUDE_ON_KEY, had: before.had, value: before.value },
  );
}

// the Edge this script started: quit through the browser's own close command
async function quitEdge(browser) {
  const session = await browser.newBrowserCDPSession();
  await session.send('Browser.close').catch(() => {});
}

async function main() {
  const args = process.argv.slice(2);
  const coins = args.length > 0 ? args : COINS;
  const report = { at: new Date().toISOString(), version: null, claudeOn: null, coins: [], result: null };
  let code = 2;
  let browser = null;
  let launched = false;
  try {
    const bad = coins.filter((mint) => !isPublicKey(mint));
    if (bad.length > 0) {
      throw new Stop(`not a Solana address: ${bad.join(' ')}`, 2);
    }
    const build = installedBuild();
    report.version = build.version;
    ({ browser, launched } = await connect());
    const ctx = browser.contexts()[0];
    let worker = await pyriteWorker(ctx, build.id);
    if (worker === null) {
      throw new Stop(SETUP, 2);
    }
    if ((await loadedVersion(worker)) !== build.version) {
      // unpacked extensions reload from disk: the installed folder's files come back
      await worker.evaluate(() => setTimeout(() => chrome.runtime.reload(), 0)).catch(() => {});
      await sleep(1_000);
      worker = await pyriteWorker(ctx, build.id);
      const loaded = worker === null ? 'none' : await loadedVersion(worker);
      if (loaded !== build.version) {
        throw new Stop(`FAIL test profile loads another folder (loaded ${loaded}, installed ${build.version})`, 1);
      }
    }
    const before = await setClaude(worker, false);
    report.claudeOn = { before: before.had ? before.value : 'unset', during: false };
    try {
      let ok = 0;
      for (const mint of coins) {
        let result;
        try {
          result = await checkCoin(ctx, mint);
        } catch (error) {
          if (error instanceof Stop) throw error;
          result = { mint, pass: false, state: 'error', seconds: null, reason: error.message, text: null, title: null };
        }
        report.coins.push(result);
        if (result.pass) ok++;
        console.log(line(result));
      }
      report.result = `${ok === coins.length ? 'PASS' : 'FAIL'} ${ok}/${coins.length}`;
      console.log(report.result);
      code = ok === coins.length ? 0 : 1;
    } finally {
      await restoreClaude(ctx, build.id, before);
      report.claudeOn.restored = true;
    }
  } catch (error) {
    if (error instanceof Stop) {
      console.log(error.message);
      code = error.code;
    } else {
      console.log(`FAIL ${error.message}`);
      code = 1;
    }
  } finally {
    if (browser !== null && launched) await quitEdge(browser);
    report.exit = code;
    const dir = join(root, 'test', 'out', 'axiom-live');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${report.at.replace(/[:.]/g, '-')}.json`);
    writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`report ${file}`);
  }
  return code;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // exit here: the CDP connection would keep the process alive after main has finished
  process.exit(await main());
}
