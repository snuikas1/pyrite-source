// Loads a build's extension folder unpacked into Chromium (the engine Edge uses) and reads back what the browser
// made of it: the extension ID (from the manifest key), the service worker starting, the manifest it parsed, and the
// popup page rendering. Usage: node test/browser/load.mjs <extension folder>
import { chromium } from 'playwright-core';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// how long the popup may take to show the worker's Claude state
const CLAUDE_STATE_MS = 10000;

export async function loadExtension(dir) {
  const profile = mkdtempSync(join(tmpdir(), 'pyrite-load-'));
  const context = await chromium.launchPersistentContext(profile, {
    headless: true,
    channel: 'chromium', // the full browser in new headless mode; the headless shell runs no extensions
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 15000 }));
    const id = new URL(worker.url()).host;
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`chrome-extension://${id}/popup.html`);
    await page.waitForSelector('.popup', { timeout: 10000 });
    // The worker writes storage.session.claudeState once its native-host connect settles, and the popup redraws on
    // that change. Until then the Claude row shows 'off', so read the text only after the popup shows the stored
    // state ('off' is right only when that state is 'off' or the Claude switch is off).
    const claude = () =>
      page.evaluate(async () => {
        const { claudeState } = await chrome.storage.session.get('claudeState');
        const { claudeOn } = await chrome.storage.local.get('claudeOn');
        const row = [...document.querySelectorAll('.popup .row')].find((r) => r.querySelector('.name')?.textContent === 'Claude');
        const shown = row?.querySelector('.value')?.textContent ?? null;
        return { claudeState: claudeState ?? null, shown, settled: claudeState !== undefined && (shown !== 'off' || claudeState.state === 'off' || claudeOn === false) };
      });
    const until = Date.now() + CLAUDE_STATE_MS;
    let state = await claude();
    while (!state.settled && Date.now() < until) {
      await page.waitForTimeout(50);
      state = await claude();
    }
    if (!state.settled) {
      errors.push(`load test: the popup did not show the worker's Claude state within ${CLAUDE_STATE_MS} ms (storage.session.claudeState ${JSON.stringify(state.claudeState)}, Claude row '${state.shown}')`);
    }
    const popupText = (await page.textContent('.popup')).replace(/\s+/g, ' ').trim();
    const manifest = await page.evaluate(() => chrome.runtime.getManifest());
    const out = { id, worker: worker.url(), version: manifest.version, permissions: manifest.permissions, popupText, errors };
    if (manifest.commands) out.hotkey = await hotkeyProof(context, page, id);
    return out;
  } finally {
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

// The deep-check hotkey (0.3.0), as far as headless Chromium shows it: the command the browser read from the manifest;
// the combo it holds once assigned the way its own shortcut page assigns it (headless Chromium leaves a suggested key
// unassigned); and the page the popup's "change" button opens.
async function hotkeyProof(context, popup, id) {
  const commands = await popup.evaluate(() => chrome.commands.getAll());
  const shortcuts = await context.newPage();
  await shortcuts.goto('chrome://extensions/shortcuts');
  const assigned = await shortcuts.evaluate(async (extensionId) => {
    try {
      await chrome.developerPrivate.updateExtensionCommand({ extensionId, commandName: 'deep-check', keybinding: 'Alt+Shift+P' });
      return null;
    } catch (e) {
      return String(e);
    }
  }, id);
  await shortcuts.close();
  const after = await popup.evaluate(() => chrome.commands.getAll());
  // the popup redraws on the next refresh; then the Hotkey row shows the combo and its button opens the shortcut page
  await popup.reload();
  await popup.waitForSelector('.popup');
  await popup.waitForFunction(() => [...document.querySelectorAll('.popup .row')].some((r) => r.querySelector('.name')?.textContent === 'Hotkey' && r.querySelector('.value')?.textContent === 'Alt+Shift+P'), null, { timeout: 5000 }).catch(() => {});
  const row = await popup.evaluate(() => [...document.querySelectorAll('.popup .row')].find((r) => r.querySelector('.name')?.textContent === 'Hotkey')?.textContent ?? null);
  const opened = context.waitForEvent('page', { timeout: 5000 }).catch(() => null);
  await popup.click('.popup .hotkey');
  const tab = await opened;
  return {
    command: commands.find((c) => c.name === 'deep-check') ?? null,
    assigned: assigned ?? (after.find((c) => c.name === 'deep-check')?.shortcut ?? null),
    row,
    opens: tab === null ? null : tab.url(),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(JSON.stringify(await loadExtension(resolve(process.argv[2])), null, 1));
